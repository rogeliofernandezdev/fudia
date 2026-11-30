package domain

import "testing"

func grants(values ...string) map[string]bool {
	out := map[string]bool{}
	for _, v := range values {
		out[v] = true
	}
	return out
}

func TestNonEscalationRule(t *testing.T) {
	manager := ActorAccess{Locations: []LocationGrant{
		{ID: "a", Name: "A", Active: true, Permissions: grants("users.manage", "users.read", "orders.read", "orders.manage", "organizations.manage")},
		{ID: "b", Name: "B", Active: true, Permissions: grants("orders.read")},
	}}
	admin := RoleGrant{ID: "admin", SystemKey: AdministratorSystemKey, Active: true, Permissions: []string{"orders.read"}}
	waiter := RoleGrant{ID: "waiter", Active: true, Permissions: []string{"orders.read", "orders.manage"}}
	cashier := RoleGrant{ID: "cashier", Active: true, Permissions: []string{"orders.read", "cash.manage"}}
	if got := manager.CanGrant("a", admin); got != GrantAdministrator {
		t.Fatalf("administrator role granted: %q", got)
	}
	if got := manager.CanGrant("a", waiter); got != GrantAllowed {
		t.Fatalf("subset role refused: %q", got)
	}
	if got := manager.CanGrant("a", cashier); got != GrantMorePermissions {
		t.Fatalf("broader role granted: %q", got)
	}
	if got := manager.CanGrant("b", waiter); got != GrantLocation {
		t.Fatalf("local without users.manage: %q", got)
	}
	if got := manager.CanGrant("other", waiter); got != GrantLocation {
		t.Fatalf("unknown local: %q", got)
	}
	roles := map[string]RoleGrant{"admin": admin, "waiter": waiter, "cashier": cashier}
	if !manager.CanManageUser([]TargetAssignment{{RoleID: "waiter", LocationID: "a"}}, roles) {
		t.Fatal("subordinate not manageable")
	}
	if manager.CanManageUser([]TargetAssignment{{RoleID: "waiter", LocationID: "a"}, {RoleID: "waiter", LocationID: "b"}}, roles) {
		t.Fatal("user with access in another local manageable")
	}
	if manager.CanManageUser([]TargetAssignment{{RoleID: "admin", LocationID: "a"}}, roles) {
		t.Fatal("company administrator manageable by a location manager")
	}
	if manager.CanManageUser([]TargetAssignment{{RoleID: "missing", LocationID: "a"}}, roles) {
		t.Fatal("unknown role treated as manageable")
	}
	company := ActorAccess{CompanyAdmin: true, Locations: manager.Locations}
	if company.CanGrant("b", admin) != GrantAllowed || !company.CanManageUser([]TargetAssignment{{RoleID: "admin", LocationID: "b"}}, roles) {
		t.Fatal("company administrator lost its scope")
	}
	view := manager.Scope([]RoleGrant{admin, waiter, cashier, {ID: "off", Active: false}})
	if view.CompanyAdministrator || len(view.Locations) != 2 {
		t.Fatalf("scope view: %+v", view)
	}
	if a := view.Locations[0]; !a.ManageUsers || !a.ManageLocation || len(a.AssignableRoleIDs) != 1 || a.AssignableRoleIDs[0] != "waiter" {
		t.Fatalf("local A: %+v", a)
	}
	if b := view.Locations[1]; b.ManageUsers || b.ManageLocation || len(b.AssignableRoleIDs) != 0 {
		t.Fatalf("local B: %+v", b)
	}
}
