export interface PlanTier {
  id: string;
  name: string;
  tagline: string;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  maxLocations: number;
  maxUsers: number;
  conciergeConversations: string;
  highlighted?: boolean;
  badge?: string;
  features: string[];
}

/* Referencia comercial escalable para Latinoamérica (USD, facturable en moneda local · 14 días de prueba). */
export const planTiers: PlanTier[] = [
  {
    id: "emprende",
    name: "Emprende",
    tagline: "Ideal para vender y ordenar tu operación en un solo local.",
    monthlyPriceUsd: 25,
    annualPriceUsd: 250,
    maxLocations: 1,
    maxUsers: 6,
    conciergeConversations: "Hasta 500 conversaciones/mes",
    features: [
      "1 local y hasta 6 usuarios con roles",
      "Dashboard, POS, pedidos, mesas y cocina (KDS)",
      "Caja, turnos, carta, combos, clientes y reportes",
      "Chatbot FudIA Concierge (QR y chat web)",
      "14 días de prueba gratis",
    ],
  },
  {
    id: "impulso",
    name: "Impulso",
    tagline: "Suma facturación electrónica, recetas, compras, inventario y reservas.",
    monthlyPriceUsd: 45,
    annualPriceUsd: 450,
    maxLocations: 3,
    maxUsers: 20,
    conciergeConversations: "Hasta 1,500 conversaciones/mes",
    highlighted: true,
    badge: "Más elegido",
    features: [
      "Hasta 3 locales y 20 usuarios",
      "Todo lo incluido en Emprende",
      "Facturación electrónica integrada según tu país",
      "Recetas, inventario, kardex, compras y gastos",
      "Reservas con control de mesas y tolerancia",
    ],
  },
  {
    id: "escala",
    name: "Escala",
    tagline: "Control total para marcas y grupos con operación multilocal.",
    monthlyPriceUsd: 79,
    annualPriceUsd: 790,
    maxLocations: 10,
    maxUsers: 60,
    conciergeConversations: "Hasta 4,000 conversaciones/mes",
    features: [
      "Hasta 10 locales y 60 usuarios",
      "Todo lo incluido en Impulso",
      "Perfiles fiscales y reportes de rentabilidad por sede",
      "Mayor capacidad mensual de FudIA Concierge",
      "Acompañamiento para despliegue multilocal",
    ],
  },
];

export interface ComparisonRow {
  module: string;
  emprende: boolean;
  impulso: boolean;
  escala: boolean;
}

export const planComparisonMatrix: ComparisonRow[] = [
  { module: "Dashboard en vivo, cobros (POS) y cuentas divididas", emprende: true, impulso: true, escala: true },
  { module: "Mesas, zonas y pantalla de cocina (KDS)", emprende: true, impulso: true, escala: true },
  { module: "Caja, turnos y cierre auditable", emprende: true, impulso: true, escala: true },
  { module: "Carta, productos, modificadores y combos", emprende: true, impulso: true, escala: true },
  { module: "Clientes, impuestos por país, usuarios y reportes", emprende: true, impulso: true, escala: true },
  { module: "Chatbot FudIA Concierge (QR y chat web)", emprende: true, impulso: true, escala: true },
  { module: "Reservas con asignación de mesa", emprende: false, impulso: true, escala: true },
  { module: "Recetas, inventario y kardex por local", emprende: false, impulso: true, escala: true },
  { module: "Compras a proveedores y gestión de gastos", emprende: false, impulso: true, escala: true },
  { module: "Facturación electrónica por país", emprende: false, impulso: true, escala: true },
];
