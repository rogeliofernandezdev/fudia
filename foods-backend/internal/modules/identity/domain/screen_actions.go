package domain

// ScreenAction es una acción del catálogo tal como se presenta dentro de una
// pantalla del menú: el mismo permiso puede habilitar cosas distintas según la
// pantalla (orders.read lista Comprobantes y también muestra el plano del Salón).
type ScreenAction struct {
	Value string `json:"value"`
	Label string `json:"label"`
}

// ScreenActions lista, por clave del Menú, solo las acciones que esa pantalla
// valida de verdad (rutas del API o controles de la interfaz), en el orden en que
// se usan: primero ver, luego operar. La etiqueta usa las palabras de la pantalla.
// Cada acción vive en la pantalla de su módulo: un efecto secundario en otra
// pantalla no se repite (el saldo esperado de Caja también se oculta en el
// dashboard, pero solo se muestra en Caja y turnos).
// Al proteger una pantalla con un permiso nuevo, se agrega aquí.
var ScreenActions = map[string][]ScreenAction{
	"empresas_externas": {{"third_parties.read", "Consultar empresas externas"}, {"third_parties.manage", "Gestionar empresas externas"}, {"third_parties.classify", "Gestionar clasificaciones"}},
	"beneficios":        {{"benefits.read", "Consultar grupos de descuento"}, {"benefits.manage", "Administrar grupos de descuento"}, {"benefits.associate", "Asociar beneficiarios"}, {"benefits.report", "Consultar reportes de beneficios"}},
	"personal":          {{"attendance.self", "Consultar y marcar mi asistencia"}, {"attendance.read", "Consultar asistencias y reportes del local"}, {"attendance.manage", "Gestionar colaboradores, políticas y horarios"}, {"attendance.correct", "Corregir y justificar incidencias"}, {"attendance.validate", "Validar jornadas y remuneraciones"}},
	"dashboard":         {{"dashboard.read", "Ver el dashboard"}},
	"ventas":            {{"orders.read", "Ver ventas y reimprimir comprobantes"}},
	"informes":          {{"dashboard.read", "Ver y exportar informes"}},
	"comprobantes":      {{"orders.read", "Ver y descargar comprobantes"}, {"orders.manage", "Reenviar comprobantes a SUNAT"}},
	"pos":               {{"orders.read", "Ver pedidos por cobrar"}, {"cash.manage", "Cobrar, devolver y cerrar pedidos"}, {"benefits.discount", "Aplicar descuentos"}, {"benefits.courtesy", "Aplicar cortesías"}, {"benefits.authorize", "Autorizar cortesías y descuentos del 100 %"}, {"benefits.void", "Anular beneficios"}},
	"pedidos":           {{"orders.read", "Ver pedidos y su detalle"}, {"menu.read", "Ver la carta al tomar pedidos"}, {"orders.manage", "Crear, editar, cancelar y avanzar pedidos"}, {"cash.manage", "Cobrar el saldo de un pedido"}},
	"salon":             {{"orders.read", "Ver el plano del salón"}, {"menu.read", "Ver la carta al tomar pedidos"}, {"orders.manage", "Abrir mesas, agregar productos y cerrar cuentas"}},
	"cocina":            {{"orders.read", "Ver las comandas"}, {"kitchen.manage", "Iniciar y marcar listo en Cocina"}, {"bar.manage", "Iniciar y marcar listo en Barra"}},
	"mesas":             {{"tables.read", "Ver mesas"}, {"menu.read", "Ver zonas"}, {"tables.manage", "Crear, editar e imprimir QR de mesas"}, {"menu.manage", "Crear y editar zonas"}},
	"caja":              {{"cash.read", "Ver cajas, turnos y reportes de cierre"}, {"cash.registers.manage", "Registrar y editar cajas"}, {"cash.manage", "Abrir y cerrar turnos, registrar ingresos y egresos, asociar pagos detectados"}, {"cash.expected.read", "Ver el saldo esperado en el cierre ciego"}, {"expenses.read", "Ver gastos"}, {"expenses.manage", "Registrar gastos y categorías"}, {"expenses.void", "Anular gastos"}, {"personnel.pay", "Pagar remuneraciones y jornales"}, {"personnel.approve", "Aprobar solicitudes de pago de personal"}},
	"reservas":          {{"reservations.read", "Ver reservas"}, {"tables.read", "Ver mesas para asignarlas"}, {"reservations.manage", "Crear, confirmar, sentar y cancelar reservas"}},
	"productos":         {{"menu.read", "Ver carta y productos"}, {"menu.manage", "Crear y editar productos y categorías"}},
	"disponibilidad":    {{"menu.read", "Ver la disponibilidad"}, {"menu.manage", "Agotar y reponer productos"}},
	"combos":            {{"menu.read", "Ver menús y combos"}, {"menu.manage", "Crear y editar menús y combos"}},
	"recetas":           {{"menu.read", "Ver recetas"}, {"inventory.read", "Ver insumos del inventario"}, {"recipes.manage", "Crear y editar recetas"}},
	"preparaciones":     {{"menu.read", "Ver lotes de preparación"}, {"inventory.read", "Ver stock para preparar lotes"}, {"recipes.manage", "Registrar, cerrar y anular lotes de preparación"}},
	"inventario":        {{"inventory.read", "Ver inventario"}, {"inventory.manage", "Registrar ajustes y editar artículos"}, {"inventory.transfer", "Transferir stock entre locales"}},
	"kardex":            {{"inventory.read", "Ver movimientos del kárdex"}},
	"compras":           {{"purchases.read", "Ver compras y proveedores"}, {"purchases.manage", "Crear órdenes y administrar proveedores"}, {"purchases.approve", "Aprobar órdenes de compra"}, {"purchases.receive", "Recibir compras"}},
	"clientes":          {{"customers.read", "Ver clientes"}, {"customers.manage", "Crear y editar clientes"}},
	"locales":           {{"organizations.read", "Ver locales"}, {"organizations.manage", "Crear, editar y desactivar locales"}, {"subscription.read", "Consultar el límite de locales del plan"}},
	"mi_restaurante":    {{"organizations.read", "Ver los datos del restaurante"}, {"organizations.manage", "Editar los datos del restaurante"}},
	"fiscal":            {{"organizations.read", "Ver perfiles fiscales y tasas"}, {"organizations.manage", "Crear y editar perfiles fiscales y tasas"}},
	"medios_pago":       {{"organizations.read", "Ver medios de pago"}, {"organizations.manage", "Crear y editar medios de pago"}},
	"usuarios":          {{"users.read", "Ver personal y roles"}, {"organizations.read", "Ver locales para asignarlos"}, {"users.manage", "Crear y editar personal y roles"}, {"subscription.read", "Consultar el límite de usuarios del plan"}},
	"facturacion":       {{"organizations.read", "Ver la configuración de facturación"}, {"organizations.manage", "Configurar series y credenciales SUNAT"}},
}

// ScreenActionsFor devuelve las acciones por pantalla limitadas a las pantallas y
// acciones del catálogo efectivo (plan de la empresa).
func (catalog EffectiveRoleCatalog) ScreenActionsFor() map[string][]ScreenAction {
	menus, permissions := map[string]bool{}, map[string]bool{}
	for _, value := range RoleCatalogValues(catalog.Menus) {
		menus[value] = true
	}
	for _, value := range RoleCatalogValues(catalog.Permissions) {
		permissions[value] = true
	}
	out := map[string][]ScreenAction{}
	for menu, actions := range ScreenActions {
		if !menus[menu] {
			continue
		}
		kept := []ScreenAction{}
		for _, action := range actions {
			if permissions[action.Value] {
				kept = append(kept, action)
			}
		}
		if len(kept) > 0 {
			out[menu] = kept
		}
	}
	return out
}
