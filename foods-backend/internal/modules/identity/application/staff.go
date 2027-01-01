package application

import (
	"context"
	"errors"
	"sort"
	"strings"

	attendance "github.com/foods-platform/foods-backend/internal/modules/attendance/contracts"
	"github.com/foods-platform/foods-backend/internal/modules/identity/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
	"github.com/foods-platform/foods-backend/internal/platform/unitofwork"
)

func (a *Administration) requirePermission(ctx context.Context, s requestscope.Scope, permission string) error {
	if a.authorizer == nil {
		return failure(apperror.Forbidden, "forbidden", "No tienes permisos para realizar esta acción.")
	}
	return a.authorizer.Authorize(ctx, s, permission)
}

func (a *Administration) hasPermission(ctx context.Context, s requestscope.Scope, permission string) bool {
	return a.requirePermission(ctx, s, permission) == nil
}

func toDomainEmployment(e attendance.EmploymentRecord) domain.StaffEmploymentRecord {
	terms := make([]domain.StaffEmploymentTerms, 0, len(e.Terms))
	for _, t := range e.Terms {
		rates := map[int]int64{}
		for k, v := range t.WeekdayRates {
			rates[k] = v
		}
		terms = append(terms, domain.StaffEmploymentTerms{
			EffectiveFrom: t.EffectiveFrom,
			JobTitle:      t.JobTitle,
			LocationID:    t.LocationID,
			Active:        t.Active,
			Mode:          t.Mode,
			Rate:          t.Rate,
			WeekdayRates:  rates,
		})
	}
	return domain.StaffEmploymentRecord{Active: e.Active,
		ID:       e.ID,
		Document: e.Document,
		Name:     e.Name,
		Contact:  e.Contact,
		UserID:   e.UserID,
		Terms:    terms,
	}
}

func toDomainCatalogs(in map[string][]attendance.Option) map[string][]domain.StaffCatalogOption {
	out := map[string][]domain.StaffCatalogOption{}
	for key, items := range in {
		opts := make([]domain.StaffCatalogOption, 0, len(items))
		for _, opt := range items {
			opts = append(opts, domain.StaffCatalogOption{Value: opt.Value, Label: opt.Label})
		}
		out[key] = opts
	}
	return out
}

func employmentTermsAt(e domain.StaffEmploymentRecord, today string) (domain.StaffEmploymentTerms, bool) {
	if len(e.Terms) == 0 {
		return domain.StaffEmploymentTerms{}, false
	}
	chosen := e.Terms[0]
	for _, t := range e.Terms {
		if today == "" || t.EffectiveFrom <= today {
			chosen = t
		}
	}
	return chosen, true
}

func staffMatchesQuery(m domain.StaffMember, q, today string) bool {
	if q == "" {
		return true
	}
	needle := strings.ToLower(q)
	if strings.Contains(strings.ToLower(m.FullName), needle) || strings.Contains(strings.ToLower(m.Email), needle) {
		return true
	}
	if m.Employment != nil {
		if strings.Contains(strings.ToLower(m.Employment.Document), needle) ||
			strings.Contains(strings.ToLower(m.Employment.Contact), needle) {
			return true
		}
		if t, ok := employmentTermsAt(*m.Employment, today); ok && strings.Contains(strings.ToLower(t.JobTitle), needle) {
			return true
		}
	}
	return false
}

// Staff devuelve el directorio unificado de Personal y roles: combina cuentas
// con acceso a FudIA y fichas laborales de Asistencias en una sola lectura.
func (a *Administration) Staff(ctx context.Context, s requestscope.Scope, f UserFilter) (domain.StaffPage, error) {
	f.Query = strings.TrimSpace(f.Query)
	f.Status = strings.TrimSpace(f.Status)
	if f.Page < 1 {
		f.Page = 1
	}
	if f.Size <= 0 {
		f.Size = 20
	}
	out := domain.StaffPage{
		Items:    []domain.StaffMember{},
		Page:     f.Page,
		PageSize: f.Size,
		Catalogs: map[string][]domain.StaffCatalogOption{},
	}
	canReadUsers := a.hasPermission(ctx, s, "users.read") || a.hasPermission(ctx, s, "users.manage")
	canReadAttendance := a.hasPermission(ctx, s, "attendance.read") || a.hasPermission(ctx, s, "attendance.manage")
	canManageAttendance := a.hasPermission(ctx, s, "attendance.manage")
	if !canReadUsers && !canReadAttendance {
		return out, a.requirePermission(ctx, s, "users.read")
	}

	tx, err := a.work.Begin(ctx, unitofwork.Options{ReadOnly: true, RepeatableRead: true})
	if err != nil {
		return out, failure(apperror.Unavailable, "staff_unavailable", "No pudimos cargar el personal.")
	}
	defer tx.Rollback(ctx)

	var dir attendance.DirectorySnapshot
	if a.staff != nil {
		dir, err = a.staff.Directory(tx.Context(), s)
		if err != nil {
			return out, failure(apperror.Unavailable, "staff_unavailable", "No pudimos cargar las fichas laborales.")
		}
		out.AttendanceEnabled = dir.Enabled
		out.Today = dir.Today
		if dir.Catalogs != nil {
			out.Catalogs = toDomainCatalogs(dir.Catalogs)
		}
	}

	empByUser := make(map[string]attendance.EmploymentRecord, len(dir.Employees))
	for _, e := range dir.Employees {
		if e.UserID != "" {
			empByUser[e.UserID] = e
		}
	}

	members := []domain.StaffMember{}
	matchedEmp := map[string]bool{}
	if canReadUsers {
		users, err := a.repo.Users(tx.Context(), s.OrganizationID, UserFilter{Page: 1, Size: 5000})
		if err == nil {
			err = a.markManageable(tx.Context(), s, &users)
		}
		if err != nil {
			return out, failure(apperror.Unavailable, "staff_unavailable", "No pudimos cargar el personal.")
		}
		for _, u := range users.Items {
			member := domain.StaffMember{
				ID:            u.ID,
				UserID:        u.ID,
				HasAccess:     true,
				FullName:      u.FullName,
				Email:         u.Email,
				Active:        u.Active,
				PlatformAdmin: u.PlatformAdmin,
				Assignments:   u.Assignments,
				Manageable:    u.Manageable,
			}
			if member.Assignments == nil {
				member.Assignments = []domain.UserAssignment{}
			}
			if emp, ok := empByUser[u.ID]; ok {
				mapped := toDomainEmployment(emp)
				member.EmployeeID = emp.ID
				member.Employment = &mapped
				matchedEmp[emp.ID] = true
			}
			members = append(members, member)
		}
	}

	if canReadUsers || canReadAttendance {
		for _, e := range dir.Employees {
			if matchedEmp[e.ID] {
				continue
			}
			mapped := toDomainEmployment(e)
			terms, ok := employmentTermsAt(mapped, dir.Today)
			active := e.Active
			if ok {
				active = terms.Active
			}
			members = append(members, domain.StaffMember{
				ID:          e.ID,
				UserID:      e.UserID,
				EmployeeID:  e.ID,
				HasAccess:   e.UserID != "",
				FullName:    e.Name,
				Active:      active,
				Assignments: []domain.UserAssignment{},
				Manageable:  canManageAttendance || (len(e.Terms) == 0 && a.hasPermission(ctx, s, "users.manage")),
				Employment:  &mapped,
			})
		}
	}

	filtered := make([]domain.StaffMember, 0, len(members))
	for _, m := range members {
		if f.Status == "active" && !m.Active {
			continue
		}
		if f.Status == "inactive" && m.Active {
			continue
		}
		if !staffMatchesQuery(m, f.Query, dir.Today) {
			continue
		}
		filtered = append(filtered, m)
	}

	sort.Slice(filtered, func(i, j int) bool {
		aName := strings.ToLower(filtered[i].FullName)
		bName := strings.ToLower(filtered[j].FullName)
		if aName != bName {
			return aName < bName
		}
		return filtered[i].ID < filtered[j].ID
	})

	out.Total = len(filtered)
	start := (f.Page - 1) * f.Size
	if start >= len(filtered) {
		return out, nil
	}
	end := start + f.Size
	if end > len(filtered) {
		end = len(filtered)
	}
	out.Items = filtered[start:end]
	return out, nil
}

// SaveStaff crea o actualiza de forma atómica un integrante del equipo: puede
// incluir solo acceso a FudIA, solo condiciones laborales o ambos vinculados.
func (a *Administration) SaveStaff(ctx context.Context, s requestscope.Scope, id string, in domain.StaffInput) (domain.StaffSaveResult, error) {
	var out domain.StaffSaveResult
	id = strings.TrimSpace(id)
	in.FullName = strings.TrimSpace(in.FullName)
	in.UserID = strings.TrimSpace(in.UserID)
	in.EmployeeID = strings.TrimSpace(in.EmployeeID)
	if in.FullName == "" || len(in.FullName) > 180 {
		return out, failure(apperror.Invalid, "invalid_staff", "Ingresa los nombres y apellidos del integrante.")
	}
	if in.Access == nil && in.Employment == nil && in.Person == nil {
		return out, failure(apperror.Invalid, "invalid_staff", "Activa el acceso a FudIA o las condiciones laborales para registrar al integrante.")
	}
	if in.Person != nil {
		if err := a.requirePermission(ctx, s, "users.manage"); err != nil {
			return out, err
		}
	}
	if in.Access != nil {
		if err := a.requirePermission(ctx, s, "users.manage"); err != nil {
			return out, err
		}
	}
	if in.Employment != nil {
		if a.staff == nil {
			return out, failure(apperror.Forbidden, "module_disabled", "El módulo Asistencias no está activo para esta empresa.")
		}
		if err := a.requirePermission(ctx, s, "attendance.manage"); err != nil {
			return out, err
		}
	}

	tx, err := a.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return out, failure(apperror.Unavailable, "staff_unavailable", "No pudimos guardar el integrante.")
	}
	defer tx.Rollback(ctx)

	userID := ""
	employeeID := ""
	if id != "" {
		_, lockErr := a.repo.LockUser(tx.Context(), s.OrganizationID, id)
		switch {
		case lockErr == nil:
			if in.UserID != "" && in.UserID != id {
				return out, failure(apperror.Invalid, "invalid_staff", "El identificador del usuario no coincide.")
			}
			userID = id
			if (in.Employment != nil || in.Person != nil) && a.staff != nil {
				dir, err := a.staff.Directory(tx.Context(), s)
				if err != nil {
					return out, failure(apperror.Unavailable, "staff_unavailable", "No pudimos consultar la ficha laboral.")
				}
				for _, e := range dir.Employees {
					if e.UserID == id {
						employeeID = e.ID
						break
					}
				}
				if in.EmployeeID != "" && employeeID != "" && in.EmployeeID != employeeID {
					return out, failure(apperror.Invalid, "invalid_staff", "El identificador de la ficha laboral no coincide.")
				}
			}
		case errors.Is(lockErr, ErrNotFound):
			if a.staff == nil {
				return out, failure(apperror.NotFound, "staff_not_found", "El integrante no existe.")
			}
			dir, err := a.staff.Directory(tx.Context(), s)
			if err != nil {
				return out, failure(apperror.Unavailable, "staff_unavailable", "No pudimos consultar la ficha laboral.")
			}
			var found *attendance.EmploymentRecord
			for i := range dir.Employees {
				if dir.Employees[i].ID == id {
					found = &dir.Employees[i]
					break
				}
			}
			if found == nil {
				return out, failure(apperror.NotFound, "staff_not_found", "El integrante no existe.")
			}
			if in.EmployeeID != "" && in.EmployeeID != id {
				return out, failure(apperror.Invalid, "invalid_staff", "El identificador de la ficha laboral no coincide.")
			}
			employeeID = id
			if found.UserID != "" {
				if in.UserID != "" && in.UserID != found.UserID {
					return out, failure(apperror.Invalid, "invalid_staff", "El identificador del usuario no coincide.")
				}
				userID = found.UserID
			}
		default:
			return out, failure(apperror.Unavailable, "staff_unavailable", "No pudimos validar al integrante.")
		}
	}

	savedUserID := userID
	savedEmployeeID := employeeID
	if in.Access != nil {
		savedUserID, err = a.saveUserInTx(tx.Context(), s, userID, domain.UserInput{
			FullName:            in.FullName,
			Email:               in.Access.Email,
			Password:            in.Access.Password,
			SendActivationEmail: in.Access.SendActivationEmail,
			Assignments:         in.Access.Assignments,
		})
		if err != nil {
			return out, err
		}
	}

	if in.Employment != nil {
		rec := attendance.EmploymentRecord{
			ID:       employeeID,
			Document: in.Employment.Document,
			Name:     in.FullName,
			Contact:  in.Employment.Contact,
			UserID:   savedUserID,
			Terms: []attendance.EmploymentTerms{{
				EffectiveFrom: in.Employment.EffectiveFrom,
				JobTitle:      in.Employment.JobTitle,
				LocationID:    in.Employment.LocationID,
				Active:        in.Employment.Active,
				Mode:          in.Employment.Mode,
				Rate:          in.Employment.Rate,
				WeekdayRates:  in.Employment.WeekdayRates,
			}},
		}
		savedEmployeeID, err = a.staff.SaveEmployeeInTx(tx.Context(), s, employeeID, rec)
		if err != nil {
			return out, err
		}
	}

	if in.Person != nil && in.Employment == nil {
		directory, ok := a.staff.(attendance.BasicDirectory)
		if !ok {
			return out, failure(apperror.Unavailable, "staff_unavailable", "No pudimos guardar el integrante.")
		}
		savedEmployeeID, err = directory.SavePersonInTx(tx.Context(), s, employeeID, attendance.BasicPerson{Name: in.FullName, Document: in.Person.Document, Contact: in.Person.Contact, UserID: savedUserID, Active: in.Person.Active})
		if err != nil {
			return out, err
		}
	}
	if err = tx.Commit(ctx); err != nil {
		return out, failure(apperror.Unavailable, "staff_unavailable", "No pudimos guardar el integrante.")
	}
	primaryID := savedUserID
	if primaryID == "" {
		primaryID = savedEmployeeID
	}
	return domain.StaffSaveResult{
		ID:         primaryID,
		UserID:     savedUserID,
		EmployeeID: savedEmployeeID,
	}, nil
}

// SetStaffActive activa o desactiva a un integrante: si tiene cuenta de acceso
// actualiza el usuario; si es solo colaborador laboral actualiza su ficha.
func (a *Administration) SetStaffActive(ctx context.Context, s requestscope.Scope, id string, active bool) error {
	id = strings.TrimSpace(id)
	if id == s.UserID {
		return failure(apperror.Conflict, "self_deactivation", "No puedes desactivar tu propia cuenta.")
	}
	tx, err := a.work.Begin(ctx, unitofwork.Options{})
	if err != nil {
		return failure(apperror.Unavailable, "staff_unavailable", "No pudimos actualizar al integrante.")
	}
	defer tx.Rollback(ctx)

	target, lockErr := a.repo.LockUser(tx.Context(), s.OrganizationID, id)
	switch {
	case lockErr == nil:
		if err = a.requirePermission(ctx, s, "users.manage"); err != nil {
			return err
		}
		if err = a.setUserActiveInTx(tx.Context(), s, id, active, target); err != nil {
			return err
		}
		if err = tx.Commit(ctx); err != nil {
			return failure(apperror.Unavailable, "staff_unavailable", "No pudimos actualizar al integrante.")
		}
		_ = a.audit.Record(ctx, s, "user.status_updated", "user", id)
		return nil
	case errors.Is(lockErr, ErrNotFound):
		if a.staff == nil {
			return failure(apperror.NotFound, "staff_not_found", "El integrante no existe.")
		}
		if err = a.requirePermission(ctx, s, "attendance.manage"); err != nil {
			if uErr := a.requirePermission(ctx, s, "users.manage"); uErr != nil {
				return err
			}
		}
		if err = a.staff.SetEmployeeActiveInTx(tx.Context(), s, id, active); err != nil {
			return err
		}
		if err = tx.Commit(ctx); err != nil {
			return failure(apperror.Unavailable, "staff_unavailable", "No pudimos actualizar al integrante.")
		}
		return nil
	default:
		return failure(apperror.Unavailable, "staff_unavailable", "No pudimos validar al integrante.")
	}
}
