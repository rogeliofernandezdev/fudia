package application

import (
	"context"
	"errors"
	"fmt"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/idempotency"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
	"strings"
	"time"
)

type Scope = requestscope.Scope
type Authorizer interface {
	Authorize(context.Context, Scope, string) error
	AuthorizeLocation(context.Context, Scope, string, string) error
}
type Access interface {
	ModuleEntitled(context.Context, string, string) (bool, error)
}
type Location struct {
	ID        string   `json:"id"`
	Name      string   `json:"name"`
	Timezone  string   `json:"timezone"`
	Country   string   `json:"country"`
	Latitude  *float64 `json:"-"`
	Longitude *float64 `json:"-"`
}
type Holiday struct {
	Date   string `json:"date"`
	Name   string `json:"name"`
	Source string `json:"source"`
}
type Snapshot struct {
	ObservedAt time.Time              `json:"observedAt"`
	Location   Location               `json:"location"`
	Employees  []domain.Employee      `json:"employees"`
	Journeys   []domain.Journey       `json:"journeys"`
	Policies   []domain.PolicyVersion `json:"policies"`
	Holidays   []Holiday              `json:"holidays"`
	Users      []domain.Option        `json:"users"`
	Locations  []domain.Option        `json:"locations"`
}
type Filter struct {
	From, To   string
	View       string
	EmployeeID string
}
type Repository interface {
	Snapshot(context.Context, Scope, Filter, bool) (Snapshot, error)
	ScheduleBase(context.Context, Scope, Filter, bool) (ScheduleBase, error)
	JourneysForEmployees(context.Context, Scope, Filter, []string) ([]domain.Journey, error)
	SaveEmployee(context.Context, Scope, string, domain.Employee) (string, error)
	SavePolicy(context.Context, Scope, domain.PolicyVersion) error
	SaveSchedule(context.Context, Scope, domain.Schedule, []domain.Journey) error
	SaveJourney(context.Context, Scope, domain.Journey) (string, error)
	LockJourney(context.Context, Scope, string) (domain.Journey, Location, time.Time, error)
	UpdateJourney(context.Context, Scope, domain.Journey) error
	LockEmployee(context.Context, Scope, string) error
	HasPayable(context.Context, Scope, domain.Journey) (bool, error)
	InvalidatePayables(context.Context, Scope, domain.Journey) error
	SavePayable(context.Context, Scope, string, string, string, string, int64, domain.Estimate) error
}
type Service struct {
	repo     Repository
	work     unitofwork.Manager
	auth     Authorizer
	access   Access
	finances contracts.Finances
}

func New(r Repository, w unitofwork.Manager, a Authorizer, x Access) *Service {
	return &Service{repo: r, work: w, auth: a, access: x}
}
func (a *Service) WithFinances(f contracts.Finances) *Service { a.finances = f; return a }
func invalid(message string) error {
	return apperror.New(apperror.Invalid, "invalid_attendance", message)
}
func conflict(message string) error {
	return apperror.New(apperror.Conflict, "attendance_conflict", message)
}
func (a *Service) permitted(ctx context.Context, s Scope, p string) bool {
	return a.auth.Authorize(ctx, s, p) == nil
}
func (a *Service) guard(ctx context.Context, s Scope, p string) error {
	on, err := a.access.ModuleEntitled(ctx, s.OrganizationID, "personal")
	if err != nil {
		return err
	}
	if !on {
		return apperror.New(apperror.Forbidden, "attendance_disabled", "Asistencias no está habilitado para esta empresa.")
	}
	return a.auth.Authorize(ctx, s, p)
}
func validDate(s string) bool { _, e := time.Parse("2006-01-02", s); return e == nil }
func CheckRange(f Filter) error {
	start, e := time.Parse("2006-01-02", f.From)
	end, e2 := time.Parse("2006-01-02", f.To)
	if e != nil || e2 != nil || end.Before(start) || end.Sub(start) > 61*24*time.Hour {
		return invalid("Consulta un período de hasta 62 días.")
	}
	return nil
}

type Row struct {
	domain.Journey
	Calculation domain.Calculation `json:"calculation"`
}
type Summary struct {
	EmployeeID string          `json:"employeeId"`
	Name       string          `json:"name"`
	Estimate   domain.Estimate `json:"estimate"`
}
type Workspace struct {
	Snapshot
	Rows      []Row                      `json:"rows"`
	Summaries []Summary                  `json:"summaries"`
	Balances  []contracts.Balance        `json:"balances"`
	Catalogs  map[string][]domain.Option `json:"catalogs"`
}

func catalogs() map[string][]domain.Option {
	option := func(value, label string) domain.Option { return domain.Option{Value: value, Label: label} }
	return map[string][]domain.Option{
		"modes": {option("monthly", "Mensual"), option("daily", "Diaria"), option("hourly", "Por horas")}, "breakModes": {option("none", "Ninguno"), option("fixed", "Fijo"), option("marked", "Marcado")},
		"weekdays":     {option("1", "Lunes"), option("2", "Martes"), option("3", "Miércoles"), option("4", "Jueves"), option("5", "Viernes"), option("6", "Sábado"), option("0", "Domingo")},
		"statuses":     {option("pending", "Pendiente"), option("on_time", "Puntual"), option("late", "Tardanza"), option("absent", "Ausente"), option("justified", "Justificada"), option("incomplete", "Incompleta"), option("corrected", "Corregida"), option("cancelled", "Cancelada")},
		"documentTypes": {option("DNI", "DNI"), option("CE", "Carné de extranjería"), option("PASAPORTE", "Pasaporte")},
		"monthlyRules":  {option("calendar_days", "Días calendario; distribución por minutos programados en cada local")}, "absenceRules": {option("none", "Sin descuento automático"), option("calendar_proration", "Descuento diario sobre días calendario (validar régimen)")},
	}
}
func (a *Service) Workspace(ctx context.Context, s Scope, f Filter) (Workspace, error) {
	var out Workspace
	if err := CheckRange(f); err != nil {
		return out, err
	}
	switch f.View {
	case "", "full", "marks", "calendar":
	default:
		return out, invalid("Vista de asistencias no reconocida.")
	}
	includeSummary := f.View == "" || f.View == "full"
	all := a.permitted(ctx, s, "attendance.read")
	p := "attendance.self"
	if all {
		p = "attendance.read"
	}
	if err := a.guard(ctx, s, p); err != nil {
		return out, err
	}
	tx, err := a.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	ctx = tx.Context()
	snap, err := a.repo.Snapshot(ctx, s, f, all)
	if err != nil {
		return out, err
	}
	out.Snapshot = snap
	out.Rows = []Row{}
	out.Summaries = []Summary{}
	out.Balances = []contracts.Balance{}
	out.Catalogs = catalogs()
	for _, j := range snap.Journeys {
		if j.LocationID == s.LocationID {
			out.Rows = append(out.Rows, Row{j, domain.Calculate(j, snap.ObservedAt)})
		}
	}
	if all && includeSummary {
		for _, e := range snap.Employees {
			participates := false
			for _, j := range snap.Journeys {
				if j.EmployeeID == e.ID && j.LocationID == s.LocationID && !j.Cancelled {
					participates = true
					break
				}
			}
			if !participates {
				continue
			}
			out.Summaries = append(out.Summaries, Summary{e.ID, e.Name, domain.EstimateJourneys(snap.Journeys, e, s.LocationID, f.From, f.To, snap.ObservedAt)})
		}
	}
	// Other locations are used only for cost allocation; never expose their journeys.
	out.Journeys = []domain.Journey{}
	out.Policies = []domain.PolicyVersion{}
	for _, v := range snap.Policies {
		if v.LocationID == "" || v.LocationID == s.LocationID {
			out.Policies = append(out.Policies, v)
		}
	}
	if !all {
		out.Policies = []domain.PolicyVersion{}
		out.Users = []domain.Option{}
		out.Locations = []domain.Option{}
		for i := range out.Employees {
			date := snap.ObservedAt.Format("2006-01-02")
			if zone, err := time.LoadLocation(snap.Location.Timezone); err == nil {
				date = snap.ObservedAt.In(zone).Format("2006-01-02")
			}
			t, ok := out.Employees[i].At(date)
			out.Employees[i].Terms = []domain.Terms{}
			if ok {
				out.Employees[i].Terms = append(out.Employees[i].Terms, t)
			}
		}
	}
	if all && includeSummary && a.finances != nil {
		out.Balances, err = a.finances.AttendanceBalances(ctx, s)
		if err != nil {
			return out, err
		}
	}
	if !a.permitted(ctx, s, "attendance.manage") {
		visible := []domain.Employee{}
		for _, e := range out.Employees {
			t, _ := e.At(snap.ObservedAt.Format("2006-01-02"))
			show := t.LocationID == s.LocationID
			for _, j := range out.Rows {
				show = show || j.EmployeeID == e.ID
			}
			if show {
				visible = append(visible, e)
			}
		}
		out.Employees = visible
		out.Users = []domain.Option{}
		out.Locations = []domain.Option{}
	}
	return out, tx.Commit(ctx)
}
func PolicyAt(versions []domain.PolicyVersion, local, date string) domain.Policy {
	var company, override domain.Policy
	cf, lf := "", ""
	for _, v := range versions {
		if v.EffectiveFrom > date {
			continue
		}
		if v.LocationID == "" && v.EffectiveFrom >= cf {
			company = v.Policy
			cf = v.EffectiveFrom
		}
		if v.LocationID == local && v.EffectiveFrom >= lf {
			override = v.Policy
			lf = v.EffectiveFrom
		}
	}
	return domain.Merge(company, override)
}
func (a *Service) Employee(ctx context.Context, s Scope, id string, in domain.Employee) (string, error) {
	if err := a.guard(ctx, s, "attendance.manage"); err != nil {
		return "", err
	}
	in.Name = strings.TrimSpace(in.Name)
	in.Document = strings.ToUpper(strings.TrimSpace(in.Document))
	in.Contact = strings.TrimSpace(in.Contact)
	if len(in.Name) < 2 || len(in.Name) > 160 || len(in.Document) < 3 || len(in.Document) > 32 || len(in.Contact) > 180 || len(in.Terms) != 1 {
		return "", invalid("Completa identificación, nombre y condiciones vigentes.")
	}
	t := in.Terms[0]
	if err := a.auth.AuthorizeLocation(ctx, s, t.LocationID, "attendance.manage"); err != nil {
		return "", err
	}
	if !validDate(t.EffectiveFrom) || t.JobTitle == "" || t.LocationID == "" || (t.Mode != "monthly" && t.Mode != "daily" && t.Mode != "hourly") || t.Rate <= 0 || t.Rate > 100000000 {
		return "", invalid("Revisa vigencia, cargo, local y tarifa.")
	}
	for day, rate := range t.WeekdayRates {
		if day < 0 || day > 6 || rate < 0 || rate > 100000000 {
			return "", invalid("Revisa las tarifas por día.")
		}
	}
	tx, err := idempotency.Begin[string](ctx, a.work, s, "attendance.employee:"+id, in)
	if err != nil {
		return "", err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	ctx = tx.Context()
	if id != "" {
		if err = a.repo.LockEmployee(ctx, s, id); err != nil {
			return "", err
		}
		snap, err := a.repo.Snapshot(ctx, s, Filter{From: t.EffectiveFrom, To: t.EffectiveFrom}, true)
		if err != nil {
			return "", err
		}
		for _, e := range snap.Employees {
			if e.ID == id {
				for _, old := range e.Terms {
					if err = a.auth.AuthorizeLocation(ctx, s, old.LocationID, "attendance.manage"); err != nil {
						return "", err
					}
				}
			}
		}
	}
	saved, err := a.repo.SaveEmployee(ctx, s, id, in)
	if err != nil {
		return "", err
	}
	return saved, tx.CommitResult(ctx, saved)
}
func (a *Service) Policy(ctx context.Context, s Scope, in domain.PolicyVersion) error {
	if err := a.guard(ctx, s, "attendance.manage"); err != nil {
		return err
	}
	p := in.Policy
	if !validDate(in.EffectiveFrom) || in.LocationID != "" && in.LocationID != s.LocationID {
		return invalid("Revisa la vigencia y el local de la política.")
	}
	if p.RadiusMeters != nil && (*p.RadiusMeters <= 0 || *p.RadiusMeters > 10000) || p.MaxAccuracyMeters != nil && (*p.MaxAccuracyMeters <= 0 || *p.MaxAccuracyMeters > 1000) || p.ToleranceMinutes != nil && (*p.ToleranceMinutes < 0 || *p.ToleranceMinutes > 240) || p.FixedBreakMinutes != nil && (*p.FixedBreakMinutes < 0 || *p.FixedBreakMinutes > 480) {
		return invalid("Revisa los límites de ubicación, tolerancia y descanso.")
	}
	if p.BreakMode != "" && p.BreakMode != "none" && p.BreakMode != "fixed" && p.BreakMode != "marked" || p.MonthlyRule != "" && p.MonthlyRule != "calendar_days" || p.AbsenceRule != "" && p.AbsenceRule != "none" && p.AbsenceRule != "calendar_proration" {
		return invalid("La regla seleccionada no es válida.")
	}
	if p.ExtraHourlyRate != nil && (*p.ExtraHourlyRate < 0 || *p.ExtraHourlyRate > 100000000) || p.HolidayHourlyRate != nil && (*p.HolidayHourlyRate < 0 || *p.HolidayHourlyRate > 100000000) {
		return invalid("La valorización debe ser un importe válido.")
	}
	return a.repo.SavePolicy(ctx, s, in)
}

type ScheduleInput struct {
	domain.Schedule
	Kind     string `json:"kind"`
	Activity string `json:"activity"`
	Amount   int64  `json:"amount"`
}

func (a *Service) Schedule(ctx context.Context, s Scope, in ScheduleInput, key string) error {
	if err := a.guard(ctx, s, "attendance.manage"); err != nil {
		return err
	}
	if !validDate(in.From) || !validDate(in.To) || in.From > in.To || in.LocationID != s.LocationID || len(in.Slots) < 1 || len(in.Slots) > 28 {
		return invalid("Selecciona colaborador, vigencia y tramos del local activo.")
	}
	if in.Kind != "ordinary" && in.Kind != "eventual" {
		return invalid("Selecciona turno o jornal.")
	}
	if in.Kind == "eventual" && (in.From != in.To || in.Amount <= 0 || in.Amount > 100000000 || strings.TrimSpace(in.Activity) == "") {
		return invalid("El jornal requiere fecha, actividad y monto pactado.")
	}
	from, _ := time.Parse("2006-01-02", in.From)
	to, _ := time.Parse("2006-01-02", in.To)
	if to.Sub(from) > 366*24*time.Hour {
		return invalid("La vigencia máxima es un año.")
	}
	for _, slot := range in.Slots {
		if slot.Weekday < 0 || slot.Weekday > 6 || slot.Start == slot.End {
			return invalid("Revisa días y horas de los tramos.")
		}
	}
	tx, err := idempotency.Begin[bool](ctx, a.work, s, "attendance.schedule:"+key, in)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return nil
	}
	ctx = tx.Context()
	if err = a.repo.LockEmployee(ctx, s, in.EmployeeID); err != nil {
		return err
	}
	snap, err := a.repo.Snapshot(ctx, s, Filter{From: in.From, To: in.To}, true)
	if err != nil {
		return err
	}
	zone, err := time.LoadLocation(snap.Location.Timezone)
	if err != nil {
		return err
	}
	var employee domain.Employee
	for _, e := range snap.Employees {
		if e.ID == in.EmployeeID {
			employee = e
		}
	}
	if employee.ID == "" {
		return invalid("El colaborador no existe en tu empresa.")
	}
	journeys := []domain.Journey{}
	for day := from; !day.After(to); day = day.AddDate(0, 0, 1) {
		date := day.Format("2006-01-02")
		segments, err := domain.Expand(date, in.Slots, zone)
		if err != nil {
			return invalid(err.Error())
		}
		if len(segments) == 0 {
			continue
		}
		if !segments[0].Start.After(snap.ObservedAt) {
			return invalid("Programa el trabajo antes de que comience.")
		}
		terms, ok := employee.At(date)
		if !ok || !terms.Active {
			return conflict("No se pueden crear asignaciones para un colaborador inactivo o sin condiciones vigentes.")
		}
		for _, j := range snap.Journeys {
			if j.EmployeeID != employee.ID || j.Cancelled {
				continue
			}
			for _, old := range j.Segments {
				for _, next := range segments {
					if next.Start.Before(old.End) && old.Start.Before(next.End) && !(in.ID != "" && j.ScheduleID == in.ID && j.Kind == "ordinary" && j.LocationID == s.LocationID && len(j.Marks) == 0 && len(j.Revisions) == 0) {
						return conflict("El colaborador ya tiene un turno o jornal que se superpone, incluso en otro local.")
					}
				}
			}
		}
		holiday := ""
		for _, h := range snap.Holidays {
			if h.Date == date {
				holiday = h.Name
			}
		}
		journeys = append(journeys, domain.Journey{EmployeeID: employee.ID, LocationID: s.LocationID, Date: date, Kind: in.Kind, Activity: strings.TrimSpace(in.Activity), AgreedAmount: in.Amount, Segments: segments, Marks: []domain.Mark{}, Revisions: []domain.Revision{}, Holiday: holiday, Policy: PolicyAt(snap.Policies, s.LocationID, date), Terms: terms})
	}
	if len(journeys) == 0 {
		return invalid("No hay días laborables en la vigencia elegida.")
	}
	if err = a.repo.SaveSchedule(ctx, s, in.Schedule, journeys); err != nil {
		return err
	}
	return tx.CommitResult(ctx, true)
}

type MarkInput struct {
	Kind      string  `json:"kind"`
	Latitude  float64 `json:"latitude"`
	Longitude float64 `json:"longitude"`
	Accuracy  float64 `json:"accuracy"`
}

func (a *Service) Mark(ctx context.Context, s Scope, id string, in MarkInput) (domain.Journey, error) {
	var out domain.Journey
	if err := a.guard(ctx, s, "attendance.self"); err != nil {
		return out, err
	}
	tx, err := idempotency.Begin[domain.Journey](ctx, a.work, s, "attendance.mark:"+id, in)
	if err != nil {
		return out, err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return tx.Result, nil
	}
	ctx = tx.Context()
	j, l, now, err := a.repo.LockJourney(ctx, s, id)
	if err != nil {
		return out, err
	}
	if j.EmployeeUserID != s.UserID {
		return out, apperror.New(apperror.Forbidden, "attendance_self_only", "Solo puedes marcar tu propia asistencia.")
	}
	if len(j.Revisions) > 0 {
		return out, conflict("Esta jornada fue corregida; solicita revisión al supervisor.")
	}
	if l.Latitude == nil || l.Longitude == nil {
		return out, conflict("Configura la ubicación del local antes de marcar.")
	}
	if err = domain.ValidatePosition(in.Latitude, in.Longitude, in.Accuracy, *l.Latitude, *l.Longitude, j.Policy); err != nil {
		return out, invalid(err.Error())
	}
	if j.Policy.ToleranceMinutes == nil || j.Policy.BreakMode == "" || (j.Policy.BreakMode == "fixed" && j.Policy.FixedBreakMinutes == nil) {
		return out, conflict("Completa la tolerancia y la política de descanso vigente antes de marcar.")
	}
	allowed := false
	for _, option := range domain.Calculate(j, now).NextActions {
		if option.Value == in.Kind {
			allowed = true
		}
	}
	if !allowed {
		return out, conflict("La acción no está habilitada. Revisa el inicio del turno y la secuencia de marcaciones.")
	}
	mark := domain.Mark{Kind: in.Kind, At: now, Latitude: &in.Latitude, Longitude: &in.Longitude, Accuracy: &in.Accuracy}
	j.Marks = append(j.Marks, mark)
	j.Validated = false
	if err = a.repo.UpdateJourney(ctx, s, j); err != nil {
		return out, err
	}
	if err = tx.CommitResult(ctx, j); err != nil {
		return out, err
	}
	return j, nil
}

type ReviewInput struct {
	Action      string        `json:"action"`
	Reason      string        `json:"reason"`
	Marks       []domain.Mark `json:"marks"`
	Justified   bool          `json:"justified"`
	PaidAbsence bool          `json:"paidAbsence"`
}

func (a *Service) Review(ctx context.Context, s Scope, id string, in ReviewInput) error {
	permission := "attendance.correct"
	if in.Action == "validate" {
		permission = "attendance.validate"
	}
	if in.Action == "cancel" {
		permission = "attendance.manage"
	}
	if err := a.guard(ctx, s, permission); err != nil {
		return err
	}
	in.Reason = strings.TrimSpace(in.Reason)
	if len(in.Reason) < 4 || len(in.Reason) > 500 {
		return invalid("Documenta el motivo (4 a 500 caracteres).")
	}
	tx, err := idempotency.Begin[bool](ctx, a.work, s, "attendance.review:"+id, in)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return nil
	}
	ctx = tx.Context()
	j, _, now, err := a.repo.LockJourney(ctx, s, id)
	if err != nil {
		return err
	}
	if j.EmployeeUserID == s.UserID {
		return apperror.New(apperror.Forbidden, "attendance_self_review", "No puedes corregir ni validar tu propia asistencia.")
	}
	original := append([]domain.Mark{}, domain.EffectiveMarks(j)...)
	switch in.Action {
	case "correct":
		if len(in.Marks) > 40 {
			return invalid("Demasiadas marcaciones.")
		}
		if err = domain.ValidateSequence(in.Marks, j.Policy.BreakMode); err != nil {
			return invalid(err.Error())
		}
		for _, m := range in.Marks {
			if m.At.After(now) || m.At.Before(j.Segments[0].Start) || m.At.After(j.Segments[len(j.Segments)-1].End.Add(24*time.Hour)) {
				return invalid("La corrección debe corresponder a esta jornada y no puede estar en el futuro.")
			}
		}
		j.Revisions = append(j.Revisions, domain.Revision{Action: in.Action, Actor: s.Name, At: now, Reason: in.Reason, Original: original, Corrected: in.Marks})
		j.Validated = false
	case "justify":
		if len(original) > 0 || now.Before(j.Segments[len(j.Segments)-1].End) {
			return conflict("Solo se justifica una ausencia ya ocurrida.")
		}
		j.Justified = in.Justified
		j.PaidAbsence = in.PaidAbsence
		j.Justification = in.Reason
		j.Revisions = append(j.Revisions, domain.Revision{Action: in.Action, Actor: s.Name, At: now, Reason: in.Reason, Original: original, Corrected: original, Justified: in.Justified, PaidAbsence: in.PaidAbsence})
		j.Validated = false
	case "validate":
		c := domain.Calculate(j, now)
		completed := c.ShiftStatus == "finished" || (j.Unscheduled && len(original) > 1 && original[len(original)-1].Kind == "exit")
		if !completed && !j.Justified {
			return conflict("Completa o justifica la jornada antes de validarla.")
		}
		j.Validated = true
	case "cancel":
		if len(original) > 0 || !now.Before(j.Segments[0].Start) {
			return conflict("Solo se cancelan turnos futuros sin marcaciones.")
		}
		j.Cancelled = true
	default:
		return invalid("La acción de revisión no es válida.")
	}
	if in.Action == "validate" || in.Action == "cancel" {
		j.Revisions = append(j.Revisions, domain.Revision{Action: in.Action, Actor: s.Name, At: now, Reason: in.Reason, Original: original, Corrected: original})
	}
	if err = a.repo.UpdateJourney(ctx, s, j); err != nil {
		return err
	}
	if in.Action != "validate" {
		if err = a.repo.InvalidatePayables(ctx, s, j); err != nil {
			return err
		}
	}
	if j.Kind == "eventual" && j.Validated {
		if err = a.repo.SavePayable(ctx, s, j.EmployeeID, j.ID, j.Date, j.Date, j.AgreedAmount, domain.Estimate{Eventual: j.AgreedAmount, Total: j.AgreedAmount, Pending: []string{}}); err != nil {
			return err
		}
	}
	return tx.CommitResult(ctx, true)
}

type SettlementInput struct {
	EmployeeID string `json:"employeeId"`
	From       string `json:"from"`
	To         string `json:"to"`
}

func (a *Service) Settle(ctx context.Context, s Scope, in SettlementInput) error {
	if err := a.guard(ctx, s, "attendance.validate"); err != nil {
		return err
	}
	if err := CheckRange(Filter{From: in.From, To: in.To}); err != nil {
		return err
	}
	tx, err := idempotency.Begin[bool](ctx, a.work, s, "attendance.settle", in)
	if err != nil {
		return err
	}
	defer tx.Rollback(ctx)
	if tx.Replay {
		return nil
	}
	ctx = tx.Context()
	if err = a.repo.LockEmployee(ctx, s, in.EmployeeID); err != nil {
		return err
	}
	snap, err := a.repo.Snapshot(ctx, s, Filter{From: in.From, To: in.To}, true)
	if err != nil {
		return err
	}
	var e domain.Employee
	for _, employee := range snap.Employees {
		if employee.ID == in.EmployeeID {
			e = employee
		}
	}
	if e.ID == "" {
		return invalid("El colaborador no existe.")
	}
	if e.UserID == s.UserID {
		return apperror.New(apperror.Forbidden, "attendance_self_review", "No puedes validar tu propia remuneración.")
	}
	estimate := domain.EstimateJourneys(snap.Journeys, e, s.LocationID, in.From, in.To, snap.ObservedAt)
	amount := estimate.Total - estimate.Eventual
	if amount <= 0 || len(estimate.Pending) > 0 {
		return conflict("Resuelve las incidencias y reglas pendientes de valorización antes de habilitar el pago.")
	}
	if a.finances != nil {
		balances, err := a.finances.AttendanceBalances(ctx, s)
		if err != nil {
			return err
		}
		for _, b := range balances {
			if b.EmployeeID == e.ID && b.Kind == "habitual" && b.From == in.From && b.To == in.To && b.Paid > amount {
				return conflict("La corrección se conserva, pero el nuevo cálculo es inferior a lo pagado. Revisa el ajuste antes de habilitar más desembolsos.")
			}
		}
	}
	// Future ordinary shifts are not accrued. Monthly salary may be validated as an advance.
	for _, j := range snap.Journeys {
		if j.EmployeeID == e.ID && j.LocationID == s.LocationID && !j.Cancelled && j.Kind == "ordinary" && j.Terms.Mode != "monthly" && !j.Validated {
			return conflict("Valida las jornadas del período antes de habilitar su pago.")
		}
	}
	if err = a.repo.SavePayable(ctx, s, e.ID, "", in.From, in.To, amount, estimate); err != nil {
		return err
	}
	return tx.CommitResult(ctx, true)
}

var ErrNotFound = errors.New("attendance record not found")

func NotFound() error {
	return apperror.New(apperror.NotFound, "attendance_not_found", "El registro no existe en este local.")
}
func StorageError(err error) error {
	if err == nil {
		return nil
	}
	var app *apperror.Error
	if errors.As(err, &app) {
		return err
	}
	if errors.Is(err, ErrNotFound) {
		return NotFound()
	}
	return apperror.Wrap(apperror.Unavailable, "attendance_unavailable", "No pudimos completar la operación de asistencias.", fmt.Errorf("attendance: %w", err))
}
