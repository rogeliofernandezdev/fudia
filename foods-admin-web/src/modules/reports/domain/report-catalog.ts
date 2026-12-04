import type {IconName} from "@/design-system/icons";
import type {IconTileTone} from "@/design-system/icon-tile";
import type {ReportChannelFilter, ReportKey} from "./types";

export interface ReportCatalogItem {
  key: ReportKey;
  title: string;
  shortTitle: string;
  description: string;
  icon: IconName;
  tone: IconTileTone;
  supportsChannel: boolean;
}

export const reportCatalog: readonly ReportCatalogItem[] = [
  {
    key: "sales",
    title: "Ventas y medios de pago",
    shortTitle: "Ventas y pagos",
    description: "Evolución diaria, canales de venta, cobros por medio y propinas.",
    icon: "sales",
    tone: "primary",
    supportsChannel: true,
  },
  {
    key: "profitability",
    title: "Rentabilidad",
    shortTitle: "Rentabilidad",
    description: "Ventas, costos históricos y margen por producto y categoría del local activo.",
    icon: "sales",
    tone: "brand",
    supportsChannel: false,
  },
  {
    key: "products",
    title: "Productos y categorías",
    shortTitle: "Productos",
    description: "Ranking de platos más vendidos, unidades y aporte por categoría.",
    icon: "dish",
    tone: "brand",
    supportsChannel: true,
  },
  {
    key: "waiters",
    title: "Mozos y atención",
    shortTitle: "Mozos",
    description: "Rendimiento por colaborador: ventas, ticket promedio y propinas.",
    icon: "userCheck",
    tone: "indigo",
    supportsChannel: true,
  },
  {
    key: "cash",
    title: "Caja, turnos y gastos",
    shortTitle: "Caja y gastos",
    description: "Cierres, arqueos por turno y egresos operativos por categoría.",
    icon: "cashShift",
    tone: "teal",
    supportsChannel: false,
  },
  {
    key: "cancellations",
    title: "Anulaciones y devoluciones",
    shortTitle: "Anulaciones",
    description: "Pedidos cancelados, reversos de cobros y gastos anulados.",
    icon: "undo",
    tone: "danger",
    supportsChannel: true,
  },
  {
    key: "inventory",
    title: "Inventario y compras",
    shortTitle: "Inventario",
    description: "Valorización de stock, mermas, ajustes y compras a proveedores.",
    icon: "stock",
    tone: "warning",
    supportsChannel: false,
  },
  {
    key: "customers_fiscal",
    title: "Clientes y comprobantes",
    shortTitle: "Clientes y comprobantes",
    description: "Clientes frecuentes del periodo y resumen de boletas y facturas.",
    icon: "receipt",
    tone: "digital",
    supportsChannel: false,
  },
] as const;

export interface ReportAccessSnapshot {
  platformAdmin: boolean;
  modules: Record<string, boolean>;
  can: (permission: string) => boolean;
}

/**
 * Replica exactamente la matriz de capacidades del backend (`domain.ReportCapabilities.CanOpen`)
 * para mostrar solo los informes autorizados en el selector; el backend vuelve a validar cada consulta.
 */
export function canAccessReport(key: ReportKey, access: ReportAccessSnapshot): boolean {
  if (access.platformAdmin) return true;
  const hasModule = (moduleKey: string) => Boolean(access.modules[moduleKey]);
  switch (key) {
    case "profitability":
      return hasModule("reportes") && hasModule("recetas") && hasModule("inventario") && access.can("orders.read") && access.can("inventory.read");
    case "sales":
      return hasModule("reportes");
    case "products":
      return access.can("orders.read") || access.can("menu.read");
    case "waiters":
    case "cancellations":
      return access.can("orders.read");
    case "cash":
      return access.can("cash.read");
    case "inventory":
      return (
        (access.can("inventory.read") && (hasModule("inventario") || hasModule("kardex"))) ||
        (access.can("purchases.read") && hasModule("compras"))
      );
    case "customers_fiscal":
      return (
        (access.can("customers.read") && hasModule("clientes")) ||
        (access.can("orders.read") && hasModule("facturacion"))
      );
  }
}

export function visibleReportCatalog(access: ReportAccessSnapshot): ReportCatalogItem[] {
  return reportCatalog.filter((item) => canAccessReport(item.key, access));
}

export function reportCatalogEntry(key: ReportKey): ReportCatalogItem {
  return reportCatalog.find((item) => item.key === key) ?? reportCatalog[0];
}

export type ReportPeriodPreset =
  | "today"
  | "yesterday"
  | "7d"
  | "month"
  | "previousMonth"
  | "30d"
  | "custom";

export interface ReportDateRange {
  from: string;
  to: string;
}

export const reportPeriodPresets: readonly {value: ReportPeriodPreset; label: string}[] = [
  {value: "today", label: "Hoy"},
  {value: "7d", label: "Últimos 7 días"},
  {value: "month", label: "Este mes"},
  {value: "previousMonth", label: "Mes anterior"},
  {value: "custom", label: "Personalizado"},
] as const;

export const reportChannelOptions: readonly {value: ReportChannelFilter; label: string}[] = [
  {value: "", label: "Todos los canales"},
  {value: "salon", label: "Salón"},
  {value: "recojo", label: "Para llevar"},
  {value: "delivery", label: "Delivery"},
  {value: "whatsapp", label: "WhatsApp"},
] as const;

export function reportLocalToday(timeZone?: string | null, now: Date = new Date()): string {
  try {
    return new Intl.DateTimeFormat("en-CA", {
      timeZone: timeZone || undefined,
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  } catch {
    return new Intl.DateTimeFormat("en-CA", {
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  }
}

function parseIsoDay(value: string): Date {
  const [year, month, day] = value.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day));
}

function formatIsoDay(value: Date): string {
  return value.toISOString().slice(0, 10);
}

function shiftIsoDay(value: string, days: number): string {
  const date = parseIsoDay(value);
  date.setUTCDate(date.getUTCDate() + days);
  return formatIsoDay(date);
}

export function reportPeriodRange(
  preset: Exclude<ReportPeriodPreset, "custom">,
  today: string,
): ReportDateRange {
  const date = parseIsoDay(today);
  switch (preset) {
    case "today":
      return {from: today, to: today};
    case "yesterday": {
      const y = shiftIsoDay(today, -1);
      return {from: y, to: y};
    }
    case "7d":
      return {from: shiftIsoDay(today, -6), to: today};
    case "30d":
      return {from: shiftIsoDay(today, -29), to: today};
    case "month":
      return {from: `${today.slice(0, 8)}01`, to: today};
    case "previousMonth": {
      const first = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() - 1, 1));
      const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth(), 0));
      return {from: formatIsoDay(first), to: formatIsoDay(last)};
    }
  }
}

export function rangeDaysCount(from: string, to: string): number {
  if (!from || !to || from > to) return 0;
  const start = parseIsoDay(from).getTime();
  const end = parseIsoDay(to).getTime();
  return Math.floor((end - start) / 86_400_000) + 1;
}

export function channelLabelFor(channel?: string): string {
  return reportChannelOptions.find((item) => item.value === (channel ?? ""))?.label ?? "Todos los canales";
}
