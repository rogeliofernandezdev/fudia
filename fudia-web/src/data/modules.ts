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

export interface AiCapability {
  title: string;
  description: string;
  tag: string;
  icon: string;
}

export const aiCapabilities: AiCapability[] = [
  {
    title: "IA multiagente por WhatsApp y QR",
    description:
      "Responde en lenguaje natural con agentes de carta, pedido y servicio.",
    tag: "Carta · Pedido · Servicio",
    icon: "brain",
  },
  {
    title: "Precios y stock siempre reales",
    description:
      "Cada plato, modificador y total se valida contra tu servidor antes de confirmar.",
    tag: "Validación en servidor",
    icon: "shield-lock",
  },
  {
    title: "Directo a salón y cocina (KDS)",
    description:
      "Los pedidos confirmados entran a cocina y las reservas asignan mesa disponible.",
    tag: "Sin comisiones por pedido",
    icon: "bolt",
  },
];

export interface BrandProofItem {
  label: string;
  detail: string;
  icon: string;
  tone: "orange" | "green" | "violet" | "sky";
}

export const brandProofItems: BrandProofItem[] = [
  {
    label: "IA en atención y reservas",
    detail: "Concierge por QR y WhatsApp",
    icon: "sparkles",
    tone: "violet",
  },
  {
    label: "Multidispositivo",
    detail: "Celular, tablet o computadora",
    icon: "devices",
    tone: "orange",
  },
  {
    label: "Multiempresa y multilocal",
    detail: "Moneda y perfil fiscal por país",
    icon: "world",
    tone: "sky",
  },
  {
    label: "14 días de prueba",
    detail: "Inicia con tu carta cargada",
    icon: "clock",
    tone: "green",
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
  { id: "canales", label: "IA, Canales y Pagos" },
  { id: "salon", label: "Salón y Caja" },
  { id: "cocina", label: "Cocina e Inventario" },
  { id: "control", label: "Control y Fiscal" },
];

export const platformModules: ModuleItem[] = [
  {
    id: "fudia-concierge",
    name: "FudIA Concierge (IA)",
    category: "canales",
    categoryLabel: "IA, Canales y Pagos",
    summary: "Asistente de IA conectado a tu carta real para pedidos y reservas por QR o WhatsApp.",
    highlights: ["Fotos y modificadores reales", "Confirmación antes de cocina", "Traspaso a tu equipo"],
    planBadge: "IA en todos los planes",
    icon: "message-chatbot",
    tone: "violet",
  },
  {
    id: "salon-mesas",
    name: "Salón, mesas y reservas",
    category: "salon",
    categoryLabel: "Salón y Caja",
    summary: "Mapa visual de zonas, tiempos de atención, rondas y reservas sin cruces.",
    highlights: ["Mesas y zonas en vivo", "Pedidos por QR identificados", "Reservas con tolerancia"],
    planBadge: "Desde Emprende",
    icon: "armchair",
    tone: "orange",
  },
  {
    id: "cocina-kds",
    name: "Cocina y barra (KDS)",
    category: "cocina",
    categoryLabel: "Cocina e Inventario",
    summary: "Separa comandas por estación y controla tiempos sin papeles extraviados.",
    highlights: ["Tickets por ronda y canal", "Notas claras de cocción", "Aviso inmediato al salón"],
    planBadge: "Desde Emprende",
    icon: "chef-hat",
    tone: "amber",
  },
  {
    id: "pos-cobros",
    name: "POS y cuentas divididas",
    category: "salon",
    categoryLabel: "Salón y Caja",
    summary: "Cobra en mesa o mostrador con pagos parciales, propinas y tickets de 80 mm.",
    highlights: ["División de cuenta rápida", "Mostrador, salón y recojo", "Impresión térmica"],
    planBadge: "Desde Emprende",
    icon: "cash-register",
    tone: "orange",
  },
  {
    id: "fudia-pay",
    name: "FudIA Pay (Android)",
    category: "canales",
    categoryLabel: "IA, Canales y Pagos",
    summary: "Detecta pagos entrantes de billeteras digitales y los valida directo en Caja.",
    highlights: ["Sin revisar capturas", "Confirmación en vivo", "Billeteras locales"],
    planBadge: "App Android",
    icon: "device-mobile-check",
    tone: "pink",
  },
  {
    id: "caja-gastos",
    name: "Caja, turnos y gastos",
    category: "salon",
    categoryLabel: "Salón y Caja",
    summary: "Arqueo por turno, egresos por categoría y auditoría clara por usuario.",
    highlights: ["Resumen por medio de pago", "Control de egresos", "Historial de anulaciones"],
    planBadge: "Desde Emprende",
    icon: "wallet",
    tone: "green",
  },
  {
    id: "inventario-recetas",
    name: "Recetas, inventario y compras",
    category: "cocina",
    categoryLabel: "Cocina e Inventario",
    summary: "Proveedores, compras, recetas y kardex trazable por cada local.",
    highlights: ["Kardex por insumo", "Control de mermas", "Recepción de compras"],
    planBadge: "Desde Impulso",
    icon: "packages",
    tone: "sky",
  },
  {
    id: "fiscal-reportes",
    name: "Facturación y reportes",
    category: "control",
    categoryLabel: "Control y Fiscal",
    summary: "Emisión electrónica por país conectada a Caja y rentabilidad por sede.",
    highlights: ["Moneda e impuestos locales", "Emisión con reintentos", "Platos destacados en vivo"],
    planBadge: "Desde Impulso",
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
    title: "Configura tu carta e IA",
    description: "Carga platos con foto, mesas, roles e impuestos. Tus QR quedan activos en minutos.",
    icon: "adjustments-horizontal",
    tone: "orange",
  },
  {
    step: "2",
    title: "Opera salón, cocina y QR",
    description: "Mozos, caja y comensales atendidos por IA envían pedidos directo a cocina y barra.",
    icon: "bolt",
    tone: "violet",
  },
  {
    step: "3",
    title: "Cobra y decide con datos",
    description: "Valida pagos digitales, emite comprobantes y revisa ventas en tiempo real.",
    icon: "chart-bar",
    tone: "green",
  },
];
