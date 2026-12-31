package domain

import (
	"slices"
	"testing"
)

func defaultRole(t *testing.T, key string) OrganizationRoleSeed {
	t.Helper()
	for _, role := range DefaultOrganizationRoles {
		if role.SystemKey == key {
			return role
		}
	}
	t.Fatalf("missing default role %s", key)
	return OrganizationRoleSeed{}
}

// Los roles predeterminados se nombran por la persona que los usa (2026-11-23).
func TestDefaultRolesAreNamedAfterThePerson(t *testing.T) {
	if got := defaultRole(t, "accounting").Name; got != "Contador" {
		t.Fatalf("accounting role name: %q", got)
	}
	if got := defaultRole(t, "buyer").Name; got != "Comprador" {
		t.Fatalf("buyer role name: %q", got)
	}
}

func TestWarehouseRoleCanManageSupply(t *testing.T) {
	role := defaultRole(t, "warehouse")
	for _, menu := range []string{"inventario", "kardex", "compras"} {
		if !slices.Contains(role.MenuAccess, menu) {
			t.Errorf("warehouse must open %s: %v", menu, role.MenuAccess)
		}
	}
	for _, permission := range []string{"inventory.read", "inventory.manage", "inventory.transfer", "purchases.read", "purchases.manage", "purchases.receive"} {
		if !slices.Contains(role.Permissions, permission) {
			t.Errorf("warehouse must have %s: %v", permission, role.Permissions)
		}
	}
	if slices.Contains(role.Permissions, "purchases.approve") {
		t.Error("warehouse must require a separate grant to approve purchases")
	}
}

// Reservas (2026-11-26): las atiende el Cajero; el Mesero no las ve ni opera.
func TestCashierHandlesReservationsNotWaiter(t *testing.T) {
	cashier := defaultRole(t, "cashier")
	if !slices.Contains(cashier.MenuAccess, "reservas") {
		t.Errorf("cashier must open reservas: %v", cashier.MenuAccess)
	}
	for _, permission := range []string{"reservations.read", "reservations.manage", "tables.read"} {
		if !slices.Contains(cashier.Permissions, permission) {
			t.Errorf("cashier needs %s: %v", permission, cashier.Permissions)
		}
	}
	waiter := defaultRole(t, "waiter")
	if slices.Contains(waiter.MenuAccess, "reservas") {
		t.Errorf("waiter must not open reservas: %v", waiter.MenuAccess)
	}
	for _, permission := range []string{"reservations.read", "reservations.manage"} {
		if slices.Contains(waiter.Permissions, permission) {
			t.Errorf("waiter must not have %s", permission)
		}
	}
}

// El Contador consulta Ventas y Comprobantes en solo lectura: no toma pedidos,
// no cobra ni opera turnos.
func TestAccountantReadsSalesAndReceiptsOnly(t *testing.T) {
	role := defaultRole(t, "accounting")
	for _, menu := range []string{"dashboard", "ventas", "comprobantes", "caja", "fiscal", "medios_pago"} {
		if !slices.Contains(role.MenuAccess, menu) {
			t.Errorf("accountant must open %s: %v", menu, role.MenuAccess)
		}
	}
	for _, menu := range []string{"pos", "pedidos", "salon"} {
		if slices.Contains(role.MenuAccess, menu) {
			t.Errorf("accountant must not open %s", menu)
		}
	}
	if !slices.Contains(role.Permissions, "orders.read") {
		t.Fatalf("accountant needs orders.read for Ventas and Comprobantes: %v", role.Permissions)
	}
	for _, permission := range []string{"orders.manage", "cash.manage", "cash.registers.manage"} {
		if slices.Contains(role.Permissions, permission) {
			t.Errorf("accountant must not have %s", permission)
		}
	}
}

// Beneficios en Punto de venta (2026-12-18): el Cajero aplica descuentos y
// solicita cortesías (con autorización de Supervisor/Gerente/Admin).
func TestCashierAndSupervisorsHaveCheckoutBenefits(t *testing.T) {
	cashier := defaultRole(t, "cashier")
	for _, permission := range []string{"benefits.discount", "benefits.courtesy"} {
		if !slices.Contains(cashier.Permissions, permission) {
			t.Errorf("cashier must have %s: %v", permission, cashier.Permissions)
		}
	}
	for _, permission := range []string{"benefits.authorize", "benefits.manage", "benefits.void"} {
		if slices.Contains(cashier.Permissions, permission) {
			t.Errorf("cashier must not have %s by default", permission)
		}
	}
	supervisor := defaultRole(t, "shift_supervisor")
	for _, permission := range []string{"benefits.discount", "benefits.courtesy", "benefits.authorize", "benefits.void"} {
		if !slices.Contains(supervisor.Permissions, permission) {
			t.Errorf("shift_supervisor must have %s", permission)
		}
	}
	manager := defaultRole(t, "location_manager")
	if !slices.Contains(manager.MenuAccess, "beneficios") {
		t.Errorf("location_manager must open beneficios: %v", manager.MenuAccess)
	}
	for _, permission := range []string{"benefits.read", "benefits.manage", "benefits.associate", "benefits.discount", "benefits.courtesy", "benefits.authorize", "benefits.void", "benefits.report"} {
		if !slices.Contains(manager.Permissions, permission) {
			t.Errorf("location_manager must have %s", permission)
		}
	}
}
