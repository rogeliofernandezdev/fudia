import type { IconName } from "../components/ui/icons";

export type ModuleCategory = "todos" | "salon-ia" | "cocina-control" | "caja-pagos";

export interface BusinessType {
  id: string;
  name: string;
  detail: string;
  description: string;
  fudiaModule: string;
  fudiaModuleTone: "orange" | "violet" | "green" | "sky";
  ctaLabel: string;
  image: string;
  imageAlt: string;
  icon: IconName;
  tone: "orange" | "green" | "violet" | "sky" | "amber" | "pink";
}

export const businessTypes: BusinessType[] = [
  {
    id: "01",
    name: "Restaurantes",
    detail: "Salón, reservas y comandas al instante",
    description:
      "Mapa de mesas en vivo, comandas directas a cocina, reservas y cuenta dividida desde cualquier dispositivo.",
    fudiaModule: "Salón + Reservas",
    fudiaModuleTone: "orange",
    ctaLabel: "Probar en mi restaurante",
    image: "/images/businesses/restaurantes.webp",
    imageAlt: "Chef emplatando un plato contemporáneo en el pase de un restaurante",
    icon: "tools-kitchen-2",
    tone: "orange",
  },
  {
    id: "02",
    name: "Parrillas y brasas",
    detail: "Términos de cocción y tiempos claros",
    description:
      "Controla términos, guarniciones y tiempos por estación en cocina KDS para sacar cada corte en su punto.",
    fudiaModule: "Cocina KDS",
    fudiaModuleTone: "orange",
    ctaLabel: "Probar en mi parrilla",
    image: "/images/businesses/parrillas.webp",
    imageAlt: "Cortes a la parrilla cocinándose sobre brasas encendidas",
    icon: "flame",
    tone: "amber",
  },
  {
    id: "03",
    name: "Marisquerías",
    detail: "Alta rotación en hora punta sin demoras",
    description:
      "Agiliza pedidos por mesa y QR en horas pico con descuento automático de insumos y cobro inmediato.",
    fudiaModule: "Stock por receta",
    fudiaModuleTone: "green",
    ctaLabel: "Probar en mi marisquería",
    image: "/images/businesses/marisquerias.webp",
    imageAlt: "Plato de ceviche fresco servido sobre mesa de madera",
    icon: "fish",
    tone: "sky",
  },
  {
    id: "04",
    name: "Cafeterías",
    detail: "Cobro rápido en mostrador y combos",
    description:
      "Venta ágil en barra, combos, modificadores de leche o tamaño y control exacto de stock por receta.",
    fudiaModule: "Caja + FudIA Pay",
    fudiaModuleTone: "green",
    ctaLabel: "Probar en mi cafetería",
    image: "/images/businesses/cafeterias.webp",
    imageAlt: "Barista sirviendo arte latte en una taza cerámica",
    icon: "coffee",
    tone: "orange",
  },
  {
    id: "05",
    name: "Pizzerías",
    detail: "Modificadores, mitades y delivery propio",
    description:
      "Gestiona mitades, extras y bordes sin errores, más pedidos por QR y delivery directo sin comisiones.",
    fudiaModule: "Concierge IA · QR",
    fudiaModuleTone: "violet",
    ctaLabel: "Probar en mi pizzería",
    image: "/images/businesses/pizzerias.webp",
    imageAlt: "Pizza artesanal recién salida del horno de piedra",
    icon: "pizza",
    tone: "pink",
  },
  {
    id: "06",
    name: "Restobares",
    detail: "Barra separada, rondas y cuenta dividida",
    description:
      "Envía bebidas a barra y platos a cocina por separado, suma rondas a la mesa y divide la cuenta en segundos.",
    fudiaModule: "Barra + Rondas",
    fudiaModuleTone: "violet",
    ctaLabel: "Probar en mi restobar",
    image: "/images/businesses/restobares.webp",
    imageAlt: "Cóctel de autor y cerveza artesanal sobre barra de madera",
    icon: "glass-cocktail",
    tone: "violet",
  },
  {
    id: "07",
    name: "Hamburgueserías",
    detail: "Pedidos por QR y despacho ágil",
    description:
      "Combos, adicionales y pedidos desde el celular con FudIA Concierge directo a plancha y caja.",
    fudiaModule: "Concierge IA · QR",
    fudiaModuleTone: "violet",
    ctaLabel: "Probar en mi hamburguesería",
    image: "/images/businesses/hamburgueserias.webp",
    imageAlt: "Hamburguesa smash con queso fundido y papas crocantes",
    icon: "burger",
    tone: "amber",
  },
  {
    id: "08",
    name: "Dark Kitchens",
    detail: "Múltiples canales en una sola cocina",
    description:
      "Centraliza recojo, delivery y varias líneas de menú en una sola pantalla KDS con reportes por canal.",
    fudiaModule: "Multicanal KDS",
    fudiaModuleTone: "sky",
    ctaLabel: "Probar en mi dark kitchen",
    image: "/images/businesses/dark-kitchens.webp",
    imageAlt: "Chef salteando al fuego en una cocina de despacho para delivery",
    icon: "building-store",
    tone: "green",
  },
];

export interface OrderChannel {
  id: string;
  shortLabel: string;
  label: string;
  icon: IconName;
  bg: string;
  accent: string;
}

export const orderChannels: OrderChannel[] = [
  {
    id: "concierge",
    shortLabel: "Chatbot IA",
    label: "Chatbot con IA (QR)",
    icon: "message-chatbot",
    bg: "linear-gradient(135deg, #7c3aed, #8b5cf6)",
    accent: "#8b5cf6",
  },
  {
    id: "salon",
    shortLabel: "Salón",
    label: "Salón POS",
    icon: "armchair",
    bg: "linear-gradient(135deg, #ff5b1f, #f97316)",
    accent: "#ff5b1f",
  },
  {
    id: "recojo",
    shortLabel: "Recojo",
    label: "Recojo en local",
    icon: "shopping-bag",
    bg: "linear-gradient(135deg, #0284c7, #0ea5e9)",
    accent: "#0ea5e9",
  },
  {
    id: "delivery",
    shortLabel: "Delivery",
    label: "Delivery",
    icon: "moped",
    bg: "linear-gradient(135deg, #d97706, #f59e0b)",
    accent: "#f59e0b",
  },
  {
    id: "reservas",
    shortLabel: "Reservas",
    label: "Reservas en mesa",
    icon: "clock",
    bg: "linear-gradient(135deg, #059669, #10b981)",
    accent: "#10b981",
  },
];

export interface AnimatedOrderDish {
  qty: number;
  name: string;
  note: string;
  station: "Cocina" | "Barra";
  price: number;
  image: string;
}

export interface AnimatedOrderCard {
  code: string;
  channelIndex: number;
  title: string;
  sourceTag: string;
  roundTag: string;
  statusLabel: string;
  statusTone: "indigo" | "amber" | "purple" | "green";
  timeLabel: string;
  total: number;
  dishes: AnimatedOrderDish[];
}

export const animatedOrders: AnimatedOrderCard[] = [
  {
    code: "PED-2048",
    channelIndex: 0,
    title: "Mesa 02 · Valeria Soto",
    sourceTag: "Chatbot con IA",
    roundTag: "Ronda 1",
    statusLabel: "Confirmado",
    statusTone: "indigo",
    timeLabel: "Hace 1 min",
    total: 42,
    dishes: [
      { qty: 1, name: "Ceviche clásico", note: "Poco picante", station: "Cocina", price: 18, image: "/images/dishes/ceviche.jpg" },
      { qty: 1, name: "Lomo saltado", note: "Término medio", station: "Cocina", price: 19, image: "/images/dishes/lomo-saltado.jpg" },
      { qty: 1, name: "Chicha morada", note: "Vaso frío", station: "Barra", price: 5, image: "/images/dishes/chicha.jpg" },
    ],
  },
  {
    code: "PED-2050",
    channelIndex: 1,
    title: "Mesa 04 · Grupo Morales",
    sourceTag: "Salón POS",
    roundTag: "Mozo: Mateo",
    statusLabel: "Confirmado",
    statusTone: "indigo",
    timeLabel: "Hace 2 min",
    total: 51,
    dishes: [
      { qty: 1, name: "Ceviche clásico", note: "Extra limón", station: "Cocina", price: 18, image: "/images/dishes/ceviche.jpg" },
      { qty: 1, name: "Lomo saltado", note: "Papas aparte", station: "Cocina", price: 19, image: "/images/dishes/lomo-saltado.jpg" },
      { qty: 1, name: "Causa con palta", note: "Al centro", station: "Cocina", price: 14, image: "/images/dishes/causa.jpg" },
    ],
  },
  {
    code: "PED-2051",
    channelIndex: 2,
    title: "Javier Castillo",
    sourceTag: "Recojo en local",
    roundTag: "Mostrador",
    statusLabel: "Por entregar",
    statusTone: "purple",
    timeLabel: "Hace 3 min",
    total: 37,
    dishes: [
      { qty: 1, name: "Ceviche clásico", note: "Con cancha extra", station: "Cocina", price: 18, image: "/images/dishes/ceviche.jpg" },
      { qty: 1, name: "Causa con palta", note: "Clásica", station: "Cocina", price: 14, image: "/images/dishes/causa.jpg" },
      { qty: 1, name: "Chicha morada", note: "Para llevar", station: "Barra", price: 5, image: "/images/dishes/chicha.jpg" },
    ],
  },
  {
    code: "PED-2049",
    channelIndex: 3,
    title: "Camila Herrera",
    sourceTag: "Delivery",
    roundTag: "Envío directo",
    statusLabel: "Preparando",
    statusTone: "amber",
    timeLabel: "Hace 4 min",
    total: 38,
    dishes: [
      { qty: 1, name: "Lomo saltado", note: "Sin cebolla", station: "Cocina", price: 19, image: "/images/dishes/lomo-saltado.jpg" },
      { qty: 1, name: "Causa con palta", note: "Extra crema", station: "Cocina", price: 14, image: "/images/dishes/causa.jpg" },
      { qty: 1, name: "Chicha morada", note: "Sin hielo", station: "Barra", price: 5, image: "/images/dishes/chicha.jpg" },
    ],
  },
  {
    code: "PED-2052",
    channelIndex: 4,
    title: "Mesa 06 · Diego Paredes",
    sourceTag: "Reservas",
    roundTag: "20:00 · 4 pers.",
    statusLabel: "Confirmado",
    statusTone: "green",
    timeLabel: "Recién llegado",
    total: 56,
    dishes: [
      { qty: 2, name: "Lomo saltado", note: "Término medio", station: "Cocina", price: 38, image: "/images/dishes/lomo-saltado.jpg" },
      { qty: 1, name: "Causa con palta", note: "Al centro", station: "Cocina", price: 14, image: "/images/dishes/causa.jpg" },
      { qty: 1, name: "Chicha morada", note: "Jarra fría", station: "Barra", price: 4, image: "/images/dishes/chicha.jpg" },
    ],
  },
];

export const moduleFilters: { id: ModuleCategory; label: string }[] = [
  { id: "todos", label: "Todos" },
  { id: "salon-ia", label: "Salón e IA" },
  { id: "cocina-control", label: "Cocina y Control" },
  { id: "caja-pagos", label: "Caja y FudIA Pay" },
];
