export type ModuleCategory = "todos" | "salon" | "cocina" | "canales" | "control";

export interface BusinessType {
  name: string;
  icon: string;
  tone: "orange" | "green" | "violet" | "sky" | "amber" | "pink";
}

export const businessTypes: BusinessType[] = [
  { name: "Parrillas y brasas", icon: "flame", tone: "orange" },
  { name: "Marisquerías", icon: "fish", tone: "sky" },
  { name: "Cocina típica", icon: "soup", tone: "amber" },
  { name: "Cafeterías", icon: "coffee", tone: "orange" },
  { name: "Pizzerías", icon: "pizza", tone: "pink" },
  { name: "Cocina asiática", icon: "bowl-chopsticks", tone: "amber" },
  { name: "Restobares", icon: "glass-cocktail", tone: "violet" },
  { name: "Hamburgueserías", icon: "burger", tone: "orange" },
  { name: "Dark Kitchens", icon: "building-store", tone: "green" },
  { name: "Multilocales", icon: "map-pin", tone: "sky" },
];

export interface PillarBanner {
  badge: string;
  title: string;
  description: string;
  metric: string;
  ctaLabel: string;
  href: string;
  openScreen?: string;
  icon: string;
  variant: "orange" | "violet" | "emerald";
}

export const pillarBanners: PillarBanner[] = [
  {
    badge: "Operación en vivo",
    title: "Dashboard, Salón y Cocina conectados",
    description:
      "Toma pedidos desde el celular del mozo, envíalos al KDS por estación y monitorea ventas, mesas y cobros en tiempo real.",
    metric: "Mobile-first desde 390 px",
    ctaLabel: "Ver Dashboard",
    href: "#sistema",
    openScreen: "dashboard",
    icon: "device-tablet",
    variant: "orange",
  },
  {
    badge: "Chatbot FudIA Concierge",
    title: "Pedidos con chatbot web desde el QR",
    description:
      "Tus comensales escanean el QR de mesa o mostrador, conversan con el chatbot conectado a tu carta real y confirman pedidos directo a cocina.",
    metric: "Carta y stock validados en vivo",
    ctaLabel: "Ver Chatbot",
    href: "#sistema",
    openScreen: "concierge",
    icon: "qrcode",
    variant: "violet",
  },
  {
    badge: "Fiscal y pagos por país",
    title: "Facturación electrónica y pagos digitales",
    description:
      "Perfiles fiscales e impuestos por país, comprobantes electrónicos desde Caja y validación en vivo de billeteras móviles con FudIA Pay.",
    metric: "Adaptable a cada país de Latinoamérica",
    ctaLabel: "Ver Cobros",
    href: "#sistema",
    openScreen: "cobros",
    icon: "receipt-tax",
    variant: "emerald",
  },
];

export interface ModuleItem {
  id: string;
  name: string;
  category: Exclude<ModuleCategory, "todos">;
  categoryLabel: string;
  summary: string;
  highlights: string[];
  planBadge: string;
  icon: string;
  tone: "orange" | "green" | "violet" | "sky" | "amber" | "pink";
}

export const moduleFilters: { id: ModuleCategory; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "salon", label: "Salón y Caja" },
  { id: "cocina", label: "Cocina e Inventario" },
  { id: "canales", label: "Canales y Pagos" },
  { id: "control", label: "Control y Fiscal" },
];

export const platformModules: ModuleItem[] = [
  {
    id: "salon-mesas",
    name: "Salón, mesas y reservas",
    category: "salon",
    categoryLabel: "Salón y Caja",
    summary:
      "Controla zonas, mesas libres u ocupadas, tiempos de atención, múltiples rondas y reservas sin cruces de horario.",
    highlights: ["Mapa visual de mesas y zonas", "Confirmación de entrega del mozo", "Reservas con tolerancia de llegada"],
    planBadge: "Desde Emprende",
    icon: "armchair",
    tone: "orange",
  },
  {
    id: "pos-cobros",
    name: "POS rápido y cuentas divididas",
    category: "salon",
    categoryLabel: "Salón y Caja",
    summary:
      "Cobra en mostrador o mesa con medios de pago configurables, pagos divididos, propinas y tickets operativos de 80 mm.",
    highlights: ["División de cuenta sin fricción", "Venta por mostrador y recojo", "Impresión térmica de comandas y tickets"],
    planBadge: "Desde Emprende",
    icon: "cash-register",
    tone: "orange",
  },
  {
    id: "cocina-kds",
    name: "Pantalla de cocina y barra (KDS)",
    category: "cocina",
    categoryLabel: "Cocina e Inventario",
    summary:
      "Separa comandas por estación (cocina fría, caliente, bar), controla tiempos de preparación y avisa cuando el pedido está listo.",
    highlights: ["Tickets independientes por ronda", "Estados claros por estación", "Sin comandas perdidas en papel"],
    planBadge: "Desde Emprende",
    icon: "chef-hat",
    tone: "amber",
  },
  {
    id: "caja-gastos",
    name: "Caja, turnos y gastos",
    category: "salon",
    categoryLabel: "Salón y Caja",
    summary:
      "Abre y cierra turnos con arqueo auditable, egresos por categoría, devoluciones registradas y trazabilidad por usuario.",
    highlights: ["Cierre de caja y resumen por medio", "Registro de gastos operativos", "Auditoría de anulaciones y ajustes"],
    planBadge: "Desde Emprende",
    icon: "wallet",
    tone: "green",
  },
  {
    id: "fudia-concierge",
    name: "Chatbot FudIA Concierge (QR y web)",
    category: "canales",
    categoryLabel: "Canales y Pagos",
    summary:
      "Chatbot conversacional conectado a tu carta y precios reales para pedidos en mesa, mostrador, recojo, delivery y reservas web desde QR.",
    highlights: ["Menú real con fotos y modificadores", "Confirmación explícita antes de cocina", "Traspaso a tu equipo cuando haga falta"],
    planBadge: "Incluido en todos",
    icon: "message-chatbot",
    tone: "violet",
  },
  {
    id: "fudia-pay",
    name: "FudIA Pay (Billeteras digitales en Caja)",
    category: "canales",
    categoryLabel: "Canales y Pagos",
    summary:
      "App Android complementaria que detecta notificaciones entrantes de billeteras digitales locales y las envía a Caja para validar al instante.",
    highlights: ["Reduce errores y capturas falsas", "Confirmación directa desde Caja", "Compatible con billeteras móviles locales"],
    planBadge: "Complemento Android",
    icon: "device-mobile-check",
    tone: "pink",
  },
  {
    id: "inventario-recetas",
    name: "Recetas, inventario, kardex y compras",
    category: "cocina",
    categoryLabel: "Cocina e Inventario",
    summary:
      "Registra proveedores, órdenes de compra, ingresos, mermas y recetas para controlar el stock real de cada local.",
    highlights: ["Kardex trazable por insumo", "Control de lotes y mermas", "Compras y recepción ordenadas"],
    planBadge: "Desde Impulso",
    icon: "packages",
    tone: "sky",
  },
  {
    id: "fiscal-reportes",
    name: "Facturación electrónica y rentabilidad",
    category: "control",
    categoryLabel: "Control y Fiscal",
    summary:
      "Perfiles fiscales por país, emisión electrónica conectada al cobro sin demorar Caja y reportes de margen y ventas por local.",
    highlights: ["Perfiles e impuestos por país", "Comprobantes con trazabilidad y reintentos", "Rentabilidad histórica por producto y sede"],
    planBadge: "Fiscal desde Impulso",
    icon: "file-certificate",
    tone: "green",
  },
];

export interface WorkflowStep {
  step: string;
  title: string;
  description: string;
  icon: string;
  tone: "orange" | "violet" | "green";
}

export const workflowSteps: WorkflowStep[] = [
  {
    step: "1",
    title: "Configura tu local y carta",
    description:
      "Ordena tus categorías, platos, combos, modificadores, mesas, roles, moneda e impuestos de tu país en minutos.",
    icon: "adjustments-horizontal",
    tone: "orange",
  },
  {
    step: "2",
    title: "Atiende salón, mostrador y QR",
    description:
      "Mozos desde el celular, cajeros en PC y comensales desde el chatbot QR envían pedidos sincronizados directo a cocina y barra.",
    icon: "bolt",
    tone: "violet",
  },
  {
    step: "3",
    title: "Cobra, factura y controla tu margen",
    description:
      "Valida pagos digitales en caja, emite comprobantes electrónicos y revisa ventas, cierre y rentabilidad real en tu Dashboard.",
    icon: "chart-bar",
    tone: "green",
  },
];

export interface EcosystemCapability {
  title: string;
  description: string;
  icon: string;
  tone: "orange" | "violet" | "green" | "sky" | "amber" | "pink";
}

export const ecosystemCapabilities: EcosystemCapability[] = [
  {
    title: "Una sola app adaptable",
    description:
      "Funciona en celular (desde 390 px), tablet y PC para mozos, cocina, caja y administración sin duplicar sistemas.",
    icon: "devices",
    tone: "orange",
  },
  {
    title: "Multiempresa y multilocal",
    description:
      "Administra varios locales y países con perfiles fiscales propios, usuarios, permisos por rol y reportes separados por sede.",
    icon: "building-community",
    tone: "sky",
  },
  {
    title: "Permisos y auditoría real",
    description:
      "Controla quién puede anular, aplicar descuentos, reabrir cuentas o cerrar caja, con historial claro de cada acción.",
    icon: "shield-check",
    tone: "green",
  },
  {
    title: "Perfiles fiscales por país",
    description:
      "Moneda, impuestos, tasas especiales y facturación electrónica configurables según la normativa tributaria de cada país.",
    icon: "scale",
    tone: "amber",
  },
  {
    title: "Actualización en vivo",
    description:
      "Dashboard, mesas, pedidos, cocina y campana de avisos se actualizan en tiempo real para que el equipo no pierda el ritmo.",
    icon: "broadcast",
    tone: "violet",
  },
  {
    title: "Menú y combos flexibles",
    description:
      "Configura guarniciones, términos de cocción, combos del día y disponibilidad inmediata cuando un plato se agota.",
    icon: "tools-kitchen-2",
    tone: "pink",
  },
];
