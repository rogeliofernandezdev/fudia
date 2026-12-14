package application

import (
	"context"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/attendance/domain"
	"strings"
)

type DirectoryRepository interface {
	ListEmployees(context.Context, Scope) ([]domain.Employee, string, error)
}

func toContractTerms(items []domain.Terms) []contracts.EmploymentTerms {
	out := make([]contracts.EmploymentTerms, 0, len(items))
	for _, t := range items {
		rates := map[int]int64{}
		for k, v := range t.WeekdayRates {
			rates[k] = v
		}
		out = append(out, contracts.EmploymentTerms{
			EffectiveFrom: t.EffectiveFrom,
			JobTitle:      t.JobTitle,
			LocationID:    t.LocationID,
			Active:        t.Active,
			Mode:          t.Mode,
			Rate:          t.Rate,
			WeekdayRates:  rates,
		})
	}
	return out
}

func fromContractEmployee(in contracts.EmploymentRecord) domain.Employee {
	terms := make([]domain.Terms, 0, len(in.Terms))
	for _, t := range in.Terms {
		rates := map[int]int64{}
		for k, v := range t.WeekdayRates {
			rates[k] = v
		}
		terms = append(terms, domain.Terms{
			EffectiveFrom: t.EffectiveFrom,
			JobTitle:      strings.TrimSpace(t.JobTitle),
			LocationID:    strings.TrimSpace(t.LocationID),
			Active:        t.Active,
			Mode:          strings.TrimSpace(t.Mode),
			Rate:          t.Rate,
			WeekdayRates:  rates,
		})
	}
	return domain.Employee{
		ID:       strings.TrimSpace(in.ID),
		Document: in.Document,
		Name:     in.Name,
		Contact:  in.Contact,
		UserID:   strings.TrimSpace(in.UserID),
		Terms:    terms,
	}
}

func directoryCatalogs() map[string][]contracts.Option {
	raw := catalogs()
	out := map[string][]contracts.Option{}
	for _, key := range []string{"modes", "weekdays", "documentTypes"} {
		items := make([]contracts.Option, 0, len(raw[key]))
		for _, opt := range raw[key] {
			items = append(items, contracts.Option{Value: opt.Value, Label: opt.Label})
		}
		out[key] = items
	}
	return out
}

// Directory lee el padrón laboral de la empresa dentro de la transacción activa
// cuando el módulo `personal` está habilitado.
func (a *Service) Directory(ctx context.Context, s Scope) (contracts.DirectorySnapshot, error) {
	out := contracts.DirectorySnapshot{Employees: []contracts.EmploymentRecord{}, Catalogs: map[string][]contracts.Option{}}
	on, err := a.access.ModuleEntitled(ctx, s.OrganizationID, "personal")
	if err != nil {
		return out, err
	}
	out.Enabled = on
	out.Catalogs = directoryCatalogs()
	canRead := a.permitted(ctx, s, "attendance.read")
	canManage := a.permitted(ctx, s, "attendance.manage")
	canReadPeople := a.permitted(ctx, s, "users.read") || a.permitted(ctx, s, "users.manage")
	if !canRead && !canManage && !canReadPeople {
		return out, nil
	}
	reader, ok := a.repo.(DirectoryRepository)
	if !ok {
		return out, nil
	}
	employees, today, err := reader.ListEmployees(ctx, s)
	if err != nil {
		return out, err
	}
	out.Today = today
	for _, e := range employees {
		if !canManage && !canReadPeople {
			t, _ := e.At(today)
			if t.LocationID != s.LocationID {
				continue
			}
		}
		active := true
		if e.BasicActive != nil {
			active = *e.BasicActive
		}
		terms := toContractTerms(e.Terms)
		if !canRead && !canManage {
			terms = nil
		}
		out.Employees = append(out.Employees, contracts.EmploymentRecord{Active: active,
			ID:       e.ID,
			Document: e.Document,
			Name:     e.Name,
			Contact:  e.Contact,
			UserID:   e.UserID,
			Terms:    terms,
		})
	}
	return out, nil
}

// SaveEmployeeInTx valida y guarda una ficha laboral dentro de la transacción
// ya abierta por el caso de uso unificado de Personal.
func (a *Service) SaveEmployeeInTx(ctx context.Context, s Scope, id string, rec contracts.EmploymentRecord) (string, error) {
	if err := a.guard(ctx, s, "attendance.manage"); err != nil {
		return "", err
	}
	in := fromContractEmployee(rec)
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
	if id != "" {
		if err := a.repo.LockEmployee(ctx, s, id); err != nil {
			return "", err
		}
		if reader, ok := a.repo.(DirectoryRepository); ok {
			existing, _, err := reader.ListEmployees(ctx, s)
			if err != nil {
				return "", err
			}
			for _, e := range existing {
				if e.ID == id {
					for _, old := range e.Terms {
						if err = a.auth.AuthorizeLocation(ctx, s, old.LocationID, "attendance.manage"); err != nil {
							return "", err
						}
					}
				}
			}
		}
	}
	return a.repo.SaveEmployee(ctx, s, id, in)
}

// SetEmployeeActiveInTx actualiza el estado activo del colaborador respetando
// el historial de vigencias y el permiso en sus locales.
func (a *Service) SetEmployeeActiveInTx(ctx context.Context, s Scope, id string, active bool) error {
	// A basic directory entry has no employment or attendance configuration.
	// Managing its identity must remain possible with users.manage alone.
	if a.auth.Authorize(ctx, s, "users.manage") != nil {
		if err := a.guard(ctx, s, "attendance.manage"); err != nil {
			return err
		}
	}
	if err := a.repo.LockEmployee(ctx, s, id); err != nil {
		return err
	}
	reader, ok := a.repo.(DirectoryRepository)
	if !ok {
		return NotFound()
	}
	existing, today, err := reader.ListEmployees(ctx, s)
	if err != nil {
		return err
	}
	var target *domain.Employee
	for i := range existing {
		if existing[i].ID == id {
			target = &existing[i]
			break
		}
	}
	if target == nil {
		return NotFound()
	}
	if len(target.Terms) == 0 {
		currentActive := target.BasicActive == nil || *target.BasicActive
		if currentActive == active {
			return nil
		}
		saver, ok := a.repo.(interface {
			SavePerson(context.Context, Scope, string, contracts.BasicPerson) (string, error)
		})
		if !ok {
			return NotFound()
		}
		_, err = saver.SavePerson(ctx, s, id, contracts.BasicPerson{
			Name:     target.Name,
			Document: target.Document,
			Contact:  target.Contact,
			UserID:   target.UserID,
			Active:   active,
		})
		return err
	}
	if err := a.guard(ctx, s, "attendance.manage"); err != nil {
		return err
	}
	for _, old := range target.Terms {
		if err = a.auth.AuthorizeLocation(ctx, s, old.LocationID, "attendance.manage"); err != nil {
			return err
		}
	}
	latest := target.Terms[len(target.Terms)-1]
	if latest.Active == active {
		return nil
	}
	next := latest
	next.Active = active
	if today > next.EffectiveFrom {
		next.EffectiveFrom = today
	}
	updated := *target
	updated.Terms = []domain.Terms{next}
	_, err = a.repo.SaveEmployee(ctx, s, id, updated)
	return err
}
