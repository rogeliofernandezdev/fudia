export interface PlanTier {
  id: string;
  name: string;
  tagline: string;
  monthlyPriceUsd: number;
  annualPriceUsd: number;
  maxLocations: number;
  maxUsers: number;
  conciergeConversations: number;
  highlighted?: boolean;
  badge?: string;
  features: string[];
}

/* Referencia comercial escalable para Latinoamérica (USD, facturable en moneda local · 14 días de prueba). */
export const planTiers: PlanTier[] = [
  {
    id: "emprende",
    name: "Emprende",
    tagline: "Para vender, operar en vivo y atender con IA desde tu primer local.",
    monthlyPriceUsd: 25,
    annualPriceUsd: 250,
    maxLocations: 1,
    maxUsers: 6,
    conciergeConversations: 500,
    features: [
      "Dashboard en vivo, POS, pedidos, mesas y cocina (KDS)",
      "Caja, turnos, carta con fotos, combos y reportes",
      "FudIA Concierge IA (QR, WhatsApp y chat web)",
      "Roles y permisos para tu equipo",
    ],
  },
  {
    id: "impulso",
    name: "Impulso",
    tagline: "Suma facturación electrónica, recetas, compras, inventario y reservas.",
    monthlyPriceUsd: 45,
    annualPriceUsd: 450,
    maxLocations: 2,
    maxUsers: 12,
    conciergeConversations: 1500,
    highlighted: true,
    badge: "Más elegido",
    features: [
      "Todo lo incluido en Emprende",
      "Facturación electrónica integrada según tu país",
      "Recetas, inventario, kardex, compras y gastos",
      "Reservas con asignación de mesa y confirmación IA",
    ],
  },
  {
    id: "escala",
    name: "Escala",
    tagline: "Control consolidado para marcas y grupos gastronómicos multilocal.",
    monthlyPriceUsd: 85,
    annualPriceUsd: 850,
    maxLocations: 3,
    maxUsers: 18,
    conciergeConversations: 4000,
    features: [
      "Todo lo incluido en Impulso",
      "Perfiles fiscales y rentabilidad consolidada por sede",
      "Mayor capacidad mensual de FudIA Concierge IA",
      "Acompañamiento dedicado para despliegue multilocal",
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
  { module: "Carta con fotos, modificadores y combos", emprende: true, impulso: true, escala: true },
  { module: "Clientes, impuestos por país, usuarios y reportes", emprende: true, impulso: true, escala: true },
  { module: "FudIA Concierge IA (pedidos por QR, WhatsApp y chat web)", emprende: true, impulso: true, escala: true },
  { module: "Reservas con asignación de mesa (salón e IA)", emprende: false, impulso: true, escala: true },
  { module: "Recetas, inventario y kardex por local", emprende: false, impulso: true, escala: true },
  { module: "Compras a proveedores y gestión de gastos", emprende: false, impulso: true, escala: true },
  { module: "Facturación electrónica por país", emprende: false, impulso: true, escala: true },
];
