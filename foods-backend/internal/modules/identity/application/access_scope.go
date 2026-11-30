package application

import (
	"context"
	"strings"

	"github.com/foods-platform/foods-backend/internal/modules/identity/domain"
	"github.com/foods-platform/foods-backend/internal/platform/apperror"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

// AccessScopeRepository reads what the actor holds per local. It is part of
// AdministrationRepository; kept apart to document the non-escalation rule.
type AccessScopeRepository interface {
	ActorAccess(context.Context, requestscope.Scope) (domain.ActorAccess, error)
	RoleGrants(context.Context, string) ([]domain.RoleGrant, error)
	UserAssignments(context.Context, string, string) ([]domain.TargetAssignment, error)
}

func scopeUnavailable() error {
	return failure(apperror.Unavailable, "access_scope_unavailable", "No pudimos validar los locales y permisos que administras.")
}

func roleIndex(items []domain.RoleGrant) map[string]domain.RoleGrant {
	out := make(map[string]domain.RoleGrant, len(items))
	for _, v := range items {
		out[v.ID] = v
	}
	return out
}

// AccessScope tells the panel which locals the actor administers and which
// roles the user form may offer in each one.
func (a *Administration) AccessScope(ctx context.Context, s requestscope.Scope) (domain.AccessScopeView, error) {
	access, err := a.repo.ActorAccess(ctx, s)
	if err != nil {
		return domain.AccessScopeView{}, scopeUnavailable()
	}
	roles, err := a.repo.RoleGrants(ctx, s.OrganizationID)
	if err != nil {
		return domain.AccessScopeView{}, scopeUnavailable()
	}
	return access.Scope(roles), nil
}

// checkUserScope applies the non-escalation rule to a user write: the target
// must be within the actor's scope and every requested assignment grantable.
// Company and platform administrators keep their previous behaviour.
func (a *Administration) checkUserScope(ctx context.Context, s requestscope.Scope, id string, requested []domain.UserAssignment) error {
	access, err := a.repo.ActorAccess(ctx, s)
	if err != nil {
		return scopeUnavailable()
	}
	if access.Unrestricted() {
		return nil
	}
	items, err := a.repo.RoleGrants(ctx, s.OrganizationID)
	if err != nil {
		return scopeUnavailable()
	}
	roles := roleIndex(items)
	if id != "" {
		current, e := a.repo.UserAssignments(ctx, s.OrganizationID, id)
		if e != nil {
			return scopeUnavailable()
		}
		if !access.CanManageUser(current, roles) {
			return failure(apperror.Forbidden, "user_outside_scope", "No puedes modificar a este usuario: tiene accesos en locales o con permisos que tú no administras.")
		}
	}
	for _, v := range requested {
		role, ok := roles[strings.TrimSpace(v.RoleID)]
		if !ok {
			// AssignmentValid reports the unknown role with its usual message.
			continue
		}
		switch access.CanGrant(strings.TrimSpace(v.LocationID), role) {
		case domain.GrantAdministrator:
			return failure(apperror.Forbidden, "assignment_outside_scope", "Solo un administrador de empresa puede asignar el rol Administrador de empresa.")
		case domain.GrantLocation:
			return failure(apperror.Forbidden, "assignment_outside_scope", "No administras usuarios en uno de los locales seleccionados.")
		case domain.GrantMorePermissions:
			return failure(apperror.Forbidden, "assignment_outside_scope", "No puedes asignar un rol con permisos que tú no tienes en ese local.")
		}
	}
	return nil
}

// checkRoleScope keeps role management from adding permissions the actor does
// not hold in the session local. Existing permissions of the role are kept.
func (a *Administration) checkRoleScope(ctx context.Context, s requestscope.Scope, id string, permissions []string) error {
	access, err := a.repo.ActorAccess(ctx, s)
	if err != nil {
		return scopeUnavailable()
	}
	if access.Unrestricted() {
		return nil
	}
	current := map[string]bool{}
	if id != "" {
		items, e := a.repo.RoleGrants(ctx, s.OrganizationID)
		if e != nil {
			return scopeUnavailable()
		}
		if role, ok := roleIndex(items)[id]; ok {
			for _, p := range role.Permissions {
				current[p] = true
			}
		}
	}
	for _, p := range permissions {
		if !current[p] && !access.Holds(s.LocationID, p) {
			label := domain.PermissionLabel(p)
			if label == "" {
				label = p
			}
			return failure(apperror.Forbidden, "role_outside_scope", "No puedes agregar a un rol el permiso «"+label+"» porque tu rol no lo incluye.")
		}
	}
	return nil
}

// checkRoleStatusScope only lets an actor activate or deactivate roles whose
// permissions they also hold in the session local.
func (a *Administration) checkRoleStatusScope(ctx context.Context, s requestscope.Scope, id string) error {
	access, err := a.repo.ActorAccess(ctx, s)
	if err != nil {
		return scopeUnavailable()
	}
	if access.Unrestricted() {
		return nil
	}
	items, err := a.repo.RoleGrants(ctx, s.OrganizationID)
	if err != nil {
		return scopeUnavailable()
	}
	role, ok := roleIndex(items)[id]
	if !ok {
		// SetRoleActive reports an unknown role with its usual message.
		return nil
	}
	if !access.HoldsAll(s.LocationID, role.Permissions) {
		return failure(apperror.Forbidden, "role_outside_scope", "Solo puedes activar o desactivar roles cuyos permisos también tienes.")
	}
	return nil
}

// markManageable sets UserView.Manageable for the user list.
func (a *Administration) markManageable(ctx context.Context, s requestscope.Scope, page *UserPage) error {
	access, err := a.repo.ActorAccess(ctx, s)
	if err != nil {
		return err
	}
	items, err := a.repo.RoleGrants(ctx, s.OrganizationID)
	if err != nil {
		return err
	}
	roles := roleIndex(items)
	for i := range page.Items {
		user := &page.Items[i]
		if user.PlatformAdmin && !access.PlatformAdmin {
			continue
		}
		current := make([]domain.TargetAssignment, 0, len(user.Assignments))
		for _, v := range user.Assignments {
			current = append(current, domain.TargetAssignment{RoleID: v.RoleID, LocationID: v.LocationID})
		}
		user.Manageable = access.CanManageUser(current, roles)
	}
	return nil
}
