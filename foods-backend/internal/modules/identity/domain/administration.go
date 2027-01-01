package domain

import "strings"

type RoleView struct {
	ID          string   `json:"id"`
	Name        string   `json:"name"`
	SystemKey   *string  `json:"systemKey"`
	Description string   `json:"description"`
	MenuAccess  []string `json:"menuAccess"`
	Permissions []string `json:"permissions"`
	Active      bool     `json:"active"`
	UserCount   int      `json:"userCount"`
}
type RoleInput struct {
	Name        string   `json:"name"`
	Description string   `json:"description"`
	MenuAccess  []string `json:"menuAccess"`
	Permissions []string `json:"permissions"`
}
type UserAssignment struct {
	RoleID       string `json:"roleId"`
	RoleName     string `json:"roleName,omitempty"`
	LocationID   string `json:"locationId"`
	LocationName string `json:"locationName,omitempty"`
}
type UserView struct {
	ID            string           `json:"id"`
	FullName      string           `json:"fullName"`
	Email         string           `json:"email"`
	Active        bool             `json:"active"`
	PlatformAdmin bool             `json:"platformAdmin"`
	Assignments   []UserAssignment `json:"assignments"`
	// Manageable: the acting user may edit, reset or deactivate this user.
	Manageable bool `json:"manageable"`
}
type UserInput struct {
	SendActivationEmail bool             `json:"sendActivationEmail"`
	FullName            string           `json:"fullName"`
	Email               string           `json:"email"`
	Password            string           `json:"password"`
	Assignments         []UserAssignment `json:"assignments"`
}

var PermissionCatalog = []map[string]any{
	{"group": "Empresas externas", "items": []map[string]string{{"value": "third_parties.read", "label": "Consultar empresas externas"}, {"value": "third_parties.manage", "label": "Gestionar empresas externas"}, {"value": "third_parties.classify", "label": "Gestionar clasificaciones"}}},
	{"group": "Beneficios", "items": []map[string]string{{"value": "benefits.read", "label": "Consultar grupos de descuento"}, {"value": "benefits.manage", "label": "Administrar grupos de descuento"}, {"value": "benefits.associate", "label": "Asociar beneficiarios"}, {"value": "benefits.discount", "label": "Aplicar descuentos"}, {"value": "benefits.courtesy", "label": "Aplicar cortesías"}, {"value": "benefits.authorize", "label": "Autorizar cortesías y descuentos del 100 %"}, {"value": "benefits.void", "label": "Anular beneficios"}, {"value": "benefits.report", "label": "Consultar reportes de beneficios"}}},
	{"group": "Asistencias", "items": []map[string]string{{"value": "attendance.self", "label": "Consultar y marcar mi asistencia"}, {"value": "attendance.read", "label": "Consultar asistencias y reportes del local"}, {"value": "attendance.manage", "label": "Gestionar colaboradores, políticas y horarios"}, {"value": "attendance.correct", "label": "Corregir y justificar incidencias"}, {"value": "attendance.validate", "label": "Validar jornadas y remuneraciones"}, {"value": "personnel.pay", "label": "Pagar personal desde Caja"}, {"value": "personnel.approve", "label": "Aprobar solicitudes de pago de personal"}}},
	{"group": "Administración", "items": []map[string]string{{"value": "dashboard.read", "label": "Ver resumen operativo"}, {"value": "users.read", "label": "Ver personal y roles"}, {"value": "users.manage", "label": "Administrar personal y roles"}, {"value": "organizations.read", "label": "Ver empresa y locales"}, {"value": "organizations.manage", "label": "Administrar empresa y locales"}, {"value": "subscription.read", "label": "Ver plan y suscripción de la empresa"}}},
	{"group": "Carta y clientes", "items": []map[string]string{{"value": "menu.read", "label": "Ver carta y productos"}, {"value": "menu.manage", "label": "Administrar carta y productos"}, {"value": "recipes.manage", "label": "Administrar recetas"}, {"value": "customers.read", "label": "Ver clientes"}, {"value": "customers.manage", "label": "Administrar clientes"}}},
	{"group": "Operación", "items": []map[string]string{{"value": "orders.read", "label": "Ver pedidos y comandas"}, {"value": "orders.manage", "label": "Gestionar pedidos"}, {"value": "kitchen.manage", "label": "Preparar en Cocina"}, {"value": "bar.manage", "label": "Preparar en Barra"}, {"value": "tables.read", "label": "Ver mesas"}, {"value": "tables.manage", "label": "Administrar mesas"}, {"value": "reservations.read", "label": "Ver reservas"}, {"value": "reservations.manage", "label": "Gestionar reservas"}, {"value": "cash.read", "label": "Ver caja"}, {"value": "cash.registers.manage", "label": "Administrar cajas"}, {"value": "cash.manage", "label": "Operar turnos y cobros"}, {"value": "cash.expected.read", "label": "Ver saldo esperado en cierre ciego"}}},
	{"group": "Abastecimiento y análisis", "items": []map[string]string{{"value": "inventory.read", "label": "Ver inventario"}, {"value": "inventory.manage", "label": "Administrar inventario"}, {"value": "inventory.transfer", "label": "Transferir stock entre locales"}, {"value": "purchases.read", "label": "Ver compras"}, {"value": "purchases.manage", "label": "Crear y administrar compras"}, {"value": "purchases.approve", "label": "Aprobar órdenes de compra"}, {"value": "purchases.receive", "label": "Recibir compras"}, {"value": "expenses.read", "label": "Ver gastos"}, {"value": "expenses.manage", "label": "Registrar y administrar gastos"}, {"value": "expenses.void", "label": "Anular gastos"}}},
}

// PermissionLabel devuelve la etiqueta de una acción en el catálogo de roles, o ""
// si no está en el catálogo.
func PermissionLabel(permission string) string {
	for _, group := range PermissionCatalog {
		items, _ := group["items"].([]map[string]string)
		for _, item := range items {
			if item["value"] == permission {
				return item["label"]
			}
		}
	}
	return ""
}

// MenuAccessCatalog refleja el menú lateral: una opción por pantalla, con su
// nombre, su sección y su orden. Así el rol › Menú dice lo mismo que el menú.
var MenuAccessCatalog = []map[string]any{
	{"group": "Control", "items": []map[string]string{{"value": "dashboard", "label": "Dashboard"}, {"value": "ventas", "label": "Ventas"}, {"value": "informes", "label": "Informes"}, {"value": "comprobantes", "label": "Comprobantes"}}},
	{"group": "Operación", "items": []map[string]string{{"value": "pos", "label": "Cobros"}, {"value": "pedidos", "label": "Pedidos"}, {"value": "salon", "label": "Salón"}, {"value": "cocina", "label": "Cocina"}, {"value": "mesas", "label": "Mesas y zonas"}, {"value": "caja", "label": "Caja y turnos"}, {"value": "reservas", "label": "Reservas"}, {"value": "call_center", "label": "Call center"}, {"value": "carta_qr", "label": "Carta digital QR"}, {"value": "kiosco", "label": "Kiosco de autoservicio"}}},
	{"group": "Carta y producción", "items": []map[string]string{{"value": "productos", "label": "Carta y productos"}, {"value": "disponibilidad", "label": "Disponibilidad"}, {"value": "combos", "label": "Menús y combos"}, {"value": "recetas", "label": "Recetas"}, {"value": "preparaciones", "label": "Preparaciones"}}},
	{"group": "Abastecimiento", "items": []map[string]string{{"value": "inventario", "label": "Inventario"}, {"value": "kardex", "label": "Kardex"}, {"value": "compras", "label": "Compras"}, {"value": "logistica", "label": "Logística"}}},
	{"group": "Negocio", "items": []map[string]string{{"value": "clientes", "label": "Clientes"}, {"value": "crm", "label": "CRM y fidelización"}, {"value": "puntos", "label": "Plaza puntos"}, {"value": "ofertas", "label": "Ofertas y descuentos"}, {"value": "personal", "label": "Asistencias"}, {"value": "locales", "label": "Locales"}}},
	{"group": "Inteligencia", "items": []map[string]string{{"value": "bi", "label": "Restaurant BI"}, {"value": "app_manager", "label": "App manager"}}},
	{"group": "Configuración", "items": []map[string]string{{"value": "mi_restaurante", "label": "Mi restaurante"}, {"value": "fiscal", "label": "Impuestos"}, {"value": "medios_pago", "label": "Medios de pago"}, {"value": "beneficios", "label": "Beneficios"}, {"value": "empresas_externas", "label": "Empresas externas"}, {"value": "usuarios", "label": "Personal y roles"}, {"value": "facturacion", "label": "Facturación"}, {"value": "integraciones", "label": "Integraciones"}}},
}

type MyProfilePlanView struct {
	ID     string `json:"id"`
	Code   string `json:"code"`
	Name   string `json:"name"`
	Status string `json:"status"`
}
type MyProfileView struct {
	FullName      string             `json:"fullName"`
	Email         string             `json:"email"`
	PlatformAdmin bool               `json:"platformAdmin"`
	RoleNames     []string           `json:"roleNames"`
	Permissions   []string           `json:"permissions"`
	CurrentPlan   *MyProfilePlanView `json:"currentPlan"`
}
type MyProfileInput struct {
	FullName        string `json:"fullName"`
	CurrentPassword string `json:"currentPassword"`
	NewPassword     string `json:"newPassword"`
}
type OrgSummary struct {
	ID            string `json:"id"`
	Name          string `json:"name"`
	Active        bool   `json:"active"`
	LocationCount int    `json:"locationCount"`
}
type LocationSummary struct {
	ID     string `json:"id"`
	Name   string `json:"name"`
	Code   string `json:"code"`
	Active bool   `json:"active"`
}
type SwitchContextInput struct {
	OrganizationID string `json:"organizationId"`
	LocationID     string `json:"locationId"`
}
type EffectiveRoleCatalog struct {
	Menus, Permissions []map[string]any
	Unrestricted       bool
}

var RolePermissionModules = map[string][]string{
	"third_parties": {"locales"},
	"benefits":      {"pos"},
	"dashboard":     {"reportes"}, "users": {"usuarios"},
	"organizations": {"locales", "fiscal", "whatsapp_bot"},
	"menu":          {"productos", "combos", "recetas"}, "recipes": {"recetas"}, "customers": {"clientes"},
	"orders": {"pedidos", "pos", "cocina", "reportes"}, "kitchen": {"cocina"}, "bar": {"cocina"},
	"tables": {"mesas"}, "reservations": {"reservas"}, "cash": {"caja", "pos"},
	"inventory": {"inventario"}, "purchases": {"compras"}, "expenses": {"costos"},
	"attendance": {"personal"}, "personnel": {"personal"},
}

type OrganizationRoleSeed struct {
	Name        string
	SystemKey   string
	Description string
	MenuAccess  []string
	Permissions []string
}

var CompanyAdministratorMenuAccess = []string{
	"dashboard", "ventas", "informes", "comprobantes", "pos", "pedidos", "salon", "mi_restaurante", "medios_pago", "cocina", "mesas", "caja", "reservas", "productos", "disponibilidad", "combos", "recetas", "preparaciones",
	"inventario", "kardex", "compras", "logistica", "clientes", "locales", "fiscal", "usuarios", "call_center", "carta_qr", "kiosco",
	"crm", "puntos", "ofertas", "personal", "bi", "app_manager", "facturacion",
	"integraciones", "beneficios", "empresas_externas",
}
var CompanyAdministratorPermissions = []string{
	"third_parties.read", "third_parties.manage", "third_parties.classify",
	"benefits.read", "benefits.manage", "benefits.associate", "benefits.discount", "benefits.courtesy", "benefits.authorize", "benefits.void", "benefits.report",
	"attendance.self", "attendance.read", "attendance.manage", "attendance.correct", "attendance.validate", "personnel.pay", "personnel.approve",
	"dashboard.read", "users.read", "users.manage", "organizations.read", "organizations.manage", "subscription.read",
	"menu.read", "menu.manage", "recipes.manage", "customers.read", "customers.manage",
	"orders.read", "orders.manage", "kitchen.manage", "bar.manage", "tables.read", "tables.manage", "reservations.read", "reservations.manage",
	"cash.read", "cash.registers.manage", "cash.manage", "cash.expected.read",
	"inventory.read", "inventory.manage", "inventory.transfer",
	"purchases.read", "purchases.manage", "purchases.approve", "purchases.receive", "expenses.read", "expenses.manage", "expenses.void",
}
var DefaultOrganizationRoles = []OrganizationRoleSeed{
	{Name: "Administrador de empresa", SystemKey: "administrator", Description: "Administra la empresa, sus locales, equipo y operación sin privilegios de plataforma", MenuAccess: CompanyAdministratorMenuAccess, Permissions: CompanyAdministratorPermissions},
	{Name: "Gerente de local", SystemKey: "location_manager", Description: "Gestiona la operación completa de los locales asignados", MenuAccess: []string{"dashboard", "ventas", "informes", "pos", "pedidos", "salon", "cocina", "mesas", "caja", "reservas", "productos", "disponibilidad", "combos", "recetas", "preparaciones", "inventario", "kardex", "compras", "clientes", "locales", "mi_restaurante", "fiscal", "medios_pago", "usuarios", "beneficios"}, Permissions: []string{"dashboard.read", "organizations.read", "organizations.manage", "users.read", "users.manage", "menu.read", "menu.manage", "recipes.manage", "customers.read", "customers.manage", "orders.read", "orders.manage", "kitchen.manage", "tables.read", "tables.manage", "cash.read", "cash.manage", "cash.expected.read", "reservations.read", "reservations.manage", "inventory.read", "inventory.manage", "inventory.transfer", "purchases.read", "purchases.manage", "purchases.approve", "purchases.receive", "expenses.read", "expenses.manage", "expenses.void", "benefits.read", "benefits.manage", "benefits.associate", "benefits.discount", "benefits.courtesy", "benefits.authorize", "benefits.void", "benefits.report"}},
	{Name: "Supervisor de turno", SystemKey: "shift_supervisor", Description: "Supervisa atención, comandas, mesas, caja y reservas", MenuAccess: []string{"dashboard", "ventas", "informes", "pos", "pedidos", "salon", "cocina", "mesas", "caja", "reservas", "productos", "disponibilidad", "combos", "clientes"}, Permissions: []string{"dashboard.read", "menu.read", "customers.read", "customers.manage", "orders.read", "orders.manage", "kitchen.manage", "tables.read", "tables.manage", "cash.read", "cash.manage", "cash.expected.read", "reservations.read", "reservations.manage", "benefits.discount", "benefits.courtesy", "benefits.authorize", "benefits.void"}},
	// Reservas (2026-11-26): las atiende el Cajero, no el Mesero.
	// Beneficios en caja (2026-12-18): el Cajero aplica descuentos y solicita cortesías (con autorización de supervisor).
	{Name: "Cajero", SystemKey: "cashier", Description: "Opera caja, cobros, arqueos y reservas", MenuAccess: []string{"pos", "pedidos", "salon", "mesas", "caja", "reservas", "clientes"}, Permissions: []string{"menu.read", "customers.read", "customers.manage", "orders.read", "orders.manage", "tables.read", "cash.read", "cash.manage", "reservations.read", "reservations.manage", "benefits.discount", "benefits.courtesy"}},
	{Name: "Mesero", SystemKey: "waiter", Description: "Gestiona mesas, clientes y pedidos", MenuAccess: []string{"pedidos", "salon", "mesas"}, Permissions: []string{"menu.read", "customers.read", "customers.manage", "orders.read", "orders.manage", "tables.read"}},
	{Name: "Encargado de barra", SystemKey: "bartender", Description: "Prepara las bebidas de Barra", MenuAccess: []string{"cocina"}, Permissions: []string{"menu.read", "orders.read", "bar.manage"}},
	{Name: "Cocinero", SystemKey: "cook", Description: "Consulta y actualiza comandas de cocina", MenuAccess: []string{"cocina", "disponibilidad"}, Permissions: []string{"menu.read", "orders.read", "kitchen.manage"}},
	{Name: "Jefe de cocina", SystemKey: "kitchen_manager", Description: "Gestiona comandas, disponibilidad, recetas y producción", MenuAccess: []string{"cocina", "productos", "disponibilidad", "recetas", "preparaciones", "inventario"}, Permissions: []string{"menu.read", "menu.manage", "orders.read", "kitchen.manage", "recipes.manage", "inventory.read"}},
	{Name: "Almacenero", SystemKey: "warehouse", Description: "Gestiona inventario, kardex y recepción", MenuAccess: []string{"inventario", "kardex", "compras"}, Permissions: []string{"inventory.read", "inventory.manage", "inventory.transfer", "purchases.read", "purchases.manage", "purchases.receive"}},
	{Name: "Comprador", SystemKey: "buyer", Description: "Gestiona proveedores y órdenes de compra", MenuAccess: []string{"inventario", "kardex", "compras"}, Permissions: []string{"inventory.read", "purchases.read", "purchases.manage", "purchases.approve", "purchases.receive"}},
	// Contador (2026-11-23, antes «Contabilidad»): Ventas y Comprobantes en solo
	// lectura (orders.read sin orders.manage); no toma pedidos ni opera turnos.
	{Name: "Contador", SystemKey: "accounting", Description: "Consulta ventas, comprobantes, cierres de caja, gastos e información fiscal", MenuAccess: []string{"dashboard", "ventas", "informes", "comprobantes", "caja", "fiscal", "medios_pago"}, Permissions: []string{"dashboard.read", "orders.read", "cash.read", "cash.expected.read", "expenses.read", "expenses.manage", "expenses.void", "organizations.read"}},
	{Name: "Auditor", SystemKey: "auditor", Description: "Acceso de solo lectura a operación e historial", MenuAccess: []string{"dashboard", "ventas", "informes", "productos", "clientes", "inventario", "kardex", "compras", "caja"}, Permissions: []string{"dashboard.read", "menu.read", "customers.read", "orders.read", "cash.read", "inventory.read", "purchases.read", "expenses.read"}},
}

func NormalizeRoleCatalogValues(values []string, catalog []map[string]any) ([]string, bool) {
	allowed := map[string]bool{}
	for _, group := range catalog {
		items, ok := group["items"].([]map[string]string)
		if !ok {
			continue
		}
		for _, item := range items {
			allowed[item["value"]] = true
		}
	}
	seen := map[string]bool{}
	out := make([]string, 0, len(values))
	for _, raw := range values {
		value := strings.TrimSpace(raw)
		if value == "" || value == "*" || !allowed[value] || seen[value] {
			if value == "" || value == "*" || !allowed[value] {
				return nil, false
			}
			continue
		}
		seen[value] = true
		out = append(out, value)
	}
	return out, len(out) > 0
}
func PermissionAvailableForModules(permission string, modules map[string]bool) bool {
	// Subscription is a company-level account capability, not an optional module.
	if permission == "subscription.read" {
		return true
	}
	if permission == "inventory.read" && modules["kardex"] {
		return true
	}
	prefix, _, _ := strings.Cut(permission, ".")
	for _, module := range RolePermissionModules[prefix] {
		if modules[module] && (module != "recetas" || modules["inventario"]) {
			return true
		}
	}
	return false
}
func FilterRoleCatalog(groups []map[string]any, allowed func(string) bool) []map[string]any {
	result := []map[string]any{}
	for _, group := range groups {
		items := []map[string]string{}
		for _, item := range group["items"].([]map[string]string) {
			if allowed(item["value"]) {
				items = append(items, item)
			}
		}
		if len(items) > 0 {
			result = append(result, map[string]any{"group": group["group"], "items": items})
		}
	}
	return result
}
func RoleCatalogForModules(modules map[string]bool) EffectiveRoleCatalog {
	menus := FilterRoleCatalog(MenuAccessCatalog, func(key string) bool {
		switch key {
		case "dashboard", "ventas", "informes":
			key = "reportes"
		case "disponibilidad":
			key = "productos"
		case "preparaciones":
			key = "recetas"
		case "comprobantes":
			key = "facturacion"
		case "salon":
			key = "pedidos"
		case "mi_restaurante":
			key = "locales"
		case "beneficios":
			return modules["pos"]
		case "empresas_externas":
			key = "locales"
		case "medios_pago":
			key = "fiscal"
		}
		return modules[key] && (key != "recetas" || modules["inventario"])
	})
	permissions := FilterRoleCatalog(PermissionCatalog, func(key string) bool {
		return PermissionAvailableForModules(key, modules)
	})
	return EffectiveRoleCatalog{Menus: menus, Permissions: permissions}
}
func RoleCatalogValues(groups []map[string]any) []string {
	values := []string{}
	for _, group := range groups {
		for _, item := range group["items"].([]map[string]string) {
			values = append(values, item["value"])
		}
	}
	return values
}
func EffectiveRoleValues(values []string, groups []map[string]any) []string {
	allowed := RoleCatalogValues(groups)
	selected := map[string]bool{}
	for _, value := range values {
		selected[value] = true
	}
	result := []string{}
	for _, value := range allowed {
		if selected["*"] || selected[value] {
			result = append(result, value)
		}
	}
	return result
}
func (catalog EffectiveRoleCatalog) Project(role RoleView) RoleView {
	if !catalog.Unrestricted {
		role.MenuAccess = EffectiveRoleValues(role.MenuAccess, catalog.Menus)
		role.Permissions = EffectiveRoleValues(role.Permissions, catalog.Permissions)
	}
	return role
}

type ContextRecord struct {
	OrganizationName, LocationName, Country, Timezone string
	PlatformAdmin                                     bool
	Permissions, MenuAccess                           []string
}
type WorkContext struct {
	User           map[string]any    `json:"user"`
	Organization   map[string]string `json:"organization"`
	Location       map[string]string `json:"location"`
	Modules        map[string]bool   `json:"modules"`
	MenuAccess     []string          `json:"menuAccess"`
	Permissions    []string          `json:"permissions"`
	SetupRequired  bool              `json:"setupRequired"`
	CashCollection bool              `json:"cashCollection"`
}
