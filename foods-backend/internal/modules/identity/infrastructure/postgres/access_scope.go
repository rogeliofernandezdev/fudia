package postgres

import (
	"context"

	"github.com/foods-platform/foods-backend/internal/modules/identity/domain"
	"github.com/foods-platform/foods-backend/internal/platform/requestscope"
)

// ActorAccess reads, for every local of the company, the permissions the acting
// user holds there. The reserved administrator role covers every local, as in
// SessionAccess; inactive roles grant nothing.
func (r *AdministrationRepository) ActorAccess(ctx context.Context, s requestscope.Scope) (domain.ActorAccess, error) {
	var out domain.ActorAccess
	q := r.db(ctx)
	err := q.QueryRow(ctx, `
		SELECT u.platform_admin,
		       EXISTS(
		         SELECT 1 FROM user_roles ur
		         JOIN roles ro ON ro.id=ur.role_id
		         WHERE ur.user_id=u.id AND ro.organization_id=$2 AND ro.active AND ro.system_key='administrator'
		       ) AND u.organization_id=$2
		FROM users u
		WHERE u.id=$1 AND u.active
	`, s.UserID, s.OrganizationID).Scan(&out.PlatformAdmin, &out.CompanyAdmin)
	if err != nil {
		return out, administrationError(err)
	}
	rows, err := q.Query(ctx, `
		SELECT l.id::text,l.name,l.active,
		       COALESCE((
		         SELECT array_agg(DISTINCT p.permission)
		         FROM user_roles ur
		         JOIN roles ro ON ro.id=ur.role_id AND ro.organization_id=l.organization_id AND ro.active
		         JOIN users u ON u.id=ur.user_id AND u.organization_id=l.organization_id AND u.active
		         CROSS JOIN LATERAL unnest(ro.permissions) AS p(permission)
		         WHERE ur.user_id=$2 AND (ur.location_id=l.id OR ro.system_key='administrator')
		       ),'{}')
		FROM locations l
		WHERE l.organization_id=$1
		ORDER BY l.active DESC,l.name,l.id
	`, s.OrganizationID, s.UserID)
	if err != nil {
		return out, err
	}
	defer rows.Close()
	for rows.Next() {
		var l domain.LocationGrant
		var permissions []string
		if err = rows.Scan(&l.ID, &l.Name, &l.Active, &permissions); err != nil {
			return out, err
		}
		l.Permissions = make(map[string]bool, len(permissions))
		for _, p := range permissions {
			l.Permissions[p] = true
		}
		out.Locations = append(out.Locations, l)
	}
	return out, rows.Err()
}

// RoleGrants returns the stored definition of every role of the company.
func (r *AdministrationRepository) RoleGrants(ctx context.Context, org string) ([]domain.RoleGrant, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT id::text,COALESCE(system_key,''),active,permissions
		FROM roles WHERE organization_id=$1
		ORDER BY (system_key='administrator') DESC,name
	`, org)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []domain.RoleGrant{}
	for rows.Next() {
		var v domain.RoleGrant
		if err = rows.Scan(&v.ID, &v.SystemKey, &v.Active, &v.Permissions); err != nil {
			return nil, err
		}
		items = append(items, v)
	}
	return items, rows.Err()
}

// UserAssignments lists the stored role/local pairs of a user of the company.
func (r *AdministrationRepository) UserAssignments(ctx context.Context, org, id string) ([]domain.TargetAssignment, error) {
	rows, err := r.db(ctx).Query(ctx, `
		SELECT ur.role_id::text,ur.location_id::text
		FROM user_roles ur JOIN users u ON u.id=ur.user_id
		WHERE ur.user_id=$1 AND u.organization_id=$2
	`, id, org)
	if err != nil {
		return nil, err
	}
	defer rows.Close()
	items := []domain.TargetAssignment{}
	for rows.Next() {
		var v domain.TargetAssignment
		if err = rows.Scan(&v.RoleID, &v.LocationID); err != nil {
			return nil, err
		}
		items = append(items, v)
	}
	return items, rows.Err()
}
