package application

import (
	"context"
	"fmt"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/domain"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"net/url"
	"strings"
	"time"
)

type HolidayImport struct {
	Year   int       `json:"year"`
	Source string    `json:"source"`
	Items  []Holiday `json:"items"`
}
type HolidayRepository interface {
	ImportHolidays(context.Context, Scope, HolidayImport) error
	ListHolidays(context.Context, Scope, int) ([]Holiday, error)
}

func (a *Service) HolidayCalendar(ctx context.Context, s Scope, year int) ([]Holiday, error) {
	if err := a.guard(ctx, s, "attendance.manage"); err != nil {
		return nil, err
	}
	if year < 2000 || year > 2200 {
		return nil, invalid("Selecciona un año válido.")
	}
	return a.repo.(HolidayRepository).ListHolidays(ctx, s, year)
}

func (a *Service) Holidays(ctx context.Context, s Scope, in HolidayImport) error {
	if err := a.guard(ctx, s, "attendance.manage"); err != nil {
		return err
	}
	in.Source = strings.TrimSpace(in.Source)
	if in.Source == "" {
		in.Source = "Registro del local"
	} else if strings.HasPrefix(in.Source, "http://") || strings.HasPrefix(in.Source, "https://") {
		source, e := url.Parse(in.Source)
		if e != nil || source.Scheme != "https" || source.Host == "" {
			return invalid("Si incluyes un enlace de referencia, debe usar HTTPS válido.")
		}
	}
	if len(in.Source) > 500 || in.Year < 2000 || in.Year > 2200 || len(in.Items) < 1 || len(in.Items) > 100 {
		return invalid("Indica un año válido y al menos un feriado.")
	}
	for i := range in.Items {
		in.Items[i].Name = strings.TrimSpace(in.Items[i].Name)
		h := in.Items[i]
		if !validDate(h.Date) || !strings.HasPrefix(h.Date, fmt.Sprintf("%04d-", in.Year)) || len(h.Name) < 2 || len(h.Name) > 180 {
			return invalid("Revisa las fechas y nombres de los feriados del año.")
		}
	}
	repo, ok := a.repo.(HolidayRepository)
	if !ok {
		return invalid("La carga de feriados no está disponible.")
	}
	return repo.ImportHolidays(ctx, s, in)
}
func (a *Service) HolidayMark(ctx context.Context, s Scope, in MarkInput) (domain.Journey, error) {
	var out domain.Journey
	if err := a.guard(ctx, s, "attendance.self"); err != nil {
		return out, err
	}
	if in.Kind != "entry" {
		return out, invalid("La jornada no programada comienza con una entrada.")
	}
	tx, err := idempotency.Begin[domain.Journey](ctx, a.work, s, "attendance.holiday-mark", in)
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	ctx = tx.Context()
	// Obtain the local calendar date from the same server clock used for marking.
	current := time.Now().UTC()
	snap, err := a.repo.Snapshot(ctx, s, Filter{From: current.Add(-48 * time.Hour).Format("2006-01-02"), To: current.Add(48 * time.Hour).Format("2006-01-02")}, false)
	if err != nil {
		return out, err
	}
	zone, err := time.LoadLocation(snap.Location.Timezone)
	if err != nil {
		return out, err
	}
	date := snap.ObservedAt.In(zone).Format("2006-01-02")
	holiday := ""
	for _, h := range snap.Holidays {
		if h.Date == date {
			holiday = h.Name
		}
	}
	if holiday == "" {
		return out, conflict("Hoy no figura como feriado oficial en el calendario cargado.")
	}
	if len(snap.Employees) != 1 {
		return out, conflict("Tu usuario no está vinculado a un colaborador.")
	}
	employee := snap.Employees[0]
	if err = a.repo.LockEmployee(ctx, s, employee.ID); err != nil {
		return out, err
	}
	// Read again after the employee lock so concurrent attempts cannot create two journeys.
	snap, err = a.repo.Snapshot(ctx, s, Filter{From: snap.ObservedAt.In(zone).AddDate(0, 0, -1).Format("2006-01-02"), To: date}, true)
	if err != nil {
		return out, err
	}
	for _, j := range snap.Journeys {
		if j.EmployeeID == employee.ID && !j.Cancelled && (j.Date == date || j.Segments[len(j.Segments)-1].End.After(snap.ObservedAt)) {
			return out, conflict("Ya existe una jornada programada o iniciada para esta fecha.")
		}
	}
	terms, ok := employee.At(date)
	if !ok || !terms.Active {
		return out, conflict("El colaborador no está activo.")
	}
	p := PolicyAt(snap.Policies, s.LocationID, date)
	if snap.Location.Latitude == nil || snap.Location.Longitude == nil {
		return out, conflict("Configura la ubicación del local.")
	}
	if err = domain.ValidatePosition(in.Latitude, in.Longitude, in.Accuracy, *snap.Location.Latitude, *snap.Location.Longitude, p); err != nil {
		return out, invalid(err.Error())
	}
	out = domain.Journey{EmployeeID: employee.ID, LocationID: s.LocationID, Date: date, Kind: "ordinary", Activity: "Trabajo en feriado no programado", Unscheduled: true, Holiday: holiday, Terms: terms, Policy: p, Segments: []domain.Segment{{Start: snap.ObservedAt, End: snap.ObservedAt.Add(24 * time.Hour)}}, Marks: []domain.Mark{{Kind: "entry", At: snap.ObservedAt, Latitude: &in.Latitude, Longitude: &in.Longitude, Accuracy: &in.Accuracy}}, Revisions: []domain.Revision{}}
	out.ID, err = a.repo.SaveJourney(ctx, s, out)
	if err != nil {
		return out, err
	}
	return out, tx.CommitResult(ctx, out)
}
