package domain

// AdministratorSystemKey identifies the reserved company administrator role.
const AdministratorSystemKey = "administrator"

// LocationGrant is what the acting user holds in one local of the company.
type LocationGrant struct {
	ID          string
	Name        string
	Active      bool
	Permissions map[string]bool
}

// ActorAccess describes the acting user for the non-escalation rule: a user may
// only grant, edit or reach what they already hold in the same local.
type ActorAccess struct {
	PlatformAdmin bool
	CompanyAdmin  bool
	Locations     []LocationGrant
}

// RoleGrant is the stored definition of a role, without plan projection.
type RoleGrant struct {
	ID          string
	SystemKey   string
	Active      bool
	Permissions []string
}

// TargetAssignment is one role a user holds in one local.
type TargetAssignment struct{ RoleID, LocationID string }

// Unrestricted is true for platform and company administrators, who already
// cover every local of the company.
func (a ActorAccess) Unrestricted() bool { return a.PlatformAdmin || a.CompanyAdmin }

func (a ActorAccess) location(id string) (LocationGrant, bool) {
	for _, l := range a.Locations {
		if l.ID == id {
			return l, true
		}
	}
	return LocationGrant{}, false
}

// Holds reports whether the actor has the permission in that local.
func (a ActorAccess) Holds(location, permission string) bool {
	if a.Unrestricted() {
		return true
	}
	l, ok := a.location(location)
	return ok && l.Permissions[permission]
}

// GrantDenial explains why a role cannot be granted in a local; "" means allowed.
type GrantDenial string

const (
	GrantAllowed         GrantDenial = ""
	GrantAdministrator   GrantDenial = "administrator"
	GrantLocation        GrantDenial = "location"
	GrantMorePermissions GrantDenial = "permissions"
)

// CanGrant applies the non-escalation rule to one assignment: users.manage in
// the local, never the reserved administrator role, and a role whose
// permissions the actor also holds in that local.
func (a ActorAccess) CanGrant(location string, role RoleGrant) GrantDenial {
	if a.Unrestricted() {
		return GrantAllowed
	}
	if role.SystemKey == AdministratorSystemKey {
		return GrantAdministrator
	}
	if !a.Holds(location, "users.manage") {
		return GrantLocation
	}
	if !a.HoldsAll(location, role.Permissions) {
		return GrantMorePermissions
	}
	return GrantAllowed
}

// HoldsAll reports whether every permission is held in the local.
func (a ActorAccess) HoldsAll(location string, permissions []string) bool {
	for _, p := range permissions {
		if p == "*" || !a.Holds(location, p) {
			return false
		}
	}
	return true
}

// CanManageUser is true when every current assignment of the target is within
// the actor's scope; an unknown role counts as out of scope.
func (a ActorAccess) CanManageUser(current []TargetAssignment, roles map[string]RoleGrant) bool {
	if a.Unrestricted() {
		return true
	}
	for _, v := range current {
		role, ok := roles[v.RoleID]
		if !ok || a.CanGrant(v.LocationID, role) != GrantAllowed {
			return false
		}
	}
	return true
}

// AssignableLocation is what the user form may offer for one local.
type AssignableLocation struct {
	ID                string   `json:"id"`
	Name              string   `json:"name"`
	Active            bool     `json:"active"`
	ManageLocation    bool     `json:"manageLocation"`
	ManageUsers       bool     `json:"manageUsers"`
	AssignableRoleIDs []string `json:"assignableRoleIds"`
}

// AccessScopeView tells the panel which locals and roles the actor administers.
type AccessScopeView struct {
	CompanyAdministrator bool                 `json:"companyAdministrator"`
	Locations            []AssignableLocation `json:"locations"`
}

// Scope builds the view from the actor and the stored roles (in display order).
func (a ActorAccess) Scope(roles []RoleGrant) AccessScopeView {
	out := AccessScopeView{CompanyAdministrator: a.Unrestricted(), Locations: []AssignableLocation{}}
	for _, l := range a.Locations {
		item := AssignableLocation{ID: l.ID, Name: l.Name, Active: l.Active, AssignableRoleIDs: []string{}}
		item.ManageLocation = a.Holds(l.ID, "organizations.manage")
		item.ManageUsers = a.Holds(l.ID, "users.manage")
		if !a.Unrestricted() && len(l.Permissions) == 0 {
			continue
		}
		if l.Active && item.ManageUsers {
			for _, role := range roles {
				if role.Active && a.CanGrant(l.ID, role) == GrantAllowed {
					item.AssignableRoleIDs = append(item.AssignableRoleIDs, role.ID)
				}
			}
		}
		out.Locations = append(out.Locations, item)
	}
	return out
}
