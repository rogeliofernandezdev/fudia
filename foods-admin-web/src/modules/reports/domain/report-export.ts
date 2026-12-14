import type {XlsxCellValue, XlsxSheet} from "@/shared/export/xlsx-export";
import {formatRegionalCalendarDate, formatRegionalDateTime, formatRegionalNumber} from "@/shared/i18n/regional-format";
import {channelLabelFor, reportCatalogEntry} from "./report-catalog";
import type {ReportEnvelope, ReportMeta} from "./types";

export interface ReportExportKpi {
  label: string;
  value: string;
}

export interface ReportExportSection {
  title: string;
  sheetName: string;
  headers: string[];
  pdfRows: string[][];
  xlsxRows: XlsxCellValue[][];
  emptyText: string;
  rightAlignedColumns?: number[];
}

export interface ReportExportSpec {
  title: string;
  filenameBase: string;
  periodLabel: string;
  channelLabel: string;
  kpis: ReportExportKpi[];
  sections: ReportExportSection[];
  notes: string[];
}

function asNumber(value: string | number | null | undefined): number {
  if (value === null || value === undefined || value === "") return 0;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : 0;
}

export function createReportFormatters(meta: ReportMeta) {
  return {
    money: (value: string | number | null | undefined): string => {
      if (value === null || value === undefined || value === "") return "—";
      const amount = Number(value);
      if (!Number.isFinite(amount)) return "—";
      const formatted = formatRegionalNumber(Math.abs(amount), meta.country, {
        minimumFractionDigits: meta.currencyDecimals,
        maximumFractionDigits: meta.currencyDecimals,
      });
      const sign = amount < 0 ? "-" : "";
      const pos = meta.currencyPosition === "before" || meta.currencyPosition === "prefix";
      return pos ? `${sign}${meta.currencySymbol} ${formatted}` : `${sign}${formatted} ${meta.currencySymbol}`;
    },
    qty: (value: string | number | null | undefined): string => {
      if (value === null || value === undefined || value === "") return "0";
      const parsed = Number(value);
      if (!Number.isFinite(parsed)) return "0";
      return formatRegionalNumber(parsed, meta.country, {maximumFractionDigits: 3});
    },
    percent: (value: number): string =>
      `${formatRegionalNumber(value, meta.country, {minimumFractionDigits: 1, maximumFractionDigits: 1})}%`,
    day: (value: string): string =>
      value ? formatRegionalCalendarDate(value, meta.country, {day: "2-digit", month: "short", year: "numeric"}) : "—",
    dateTime: (value: string): string =>
      value ? formatRegionalDateTime(value, {country: meta.country, timeZone: meta.timezone}, {dateStyle: "short", timeStyle: "short"}) : "—",
  };
}

function slug(raw: string): string {
  return raw
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/[^a-zA-Z0-9_-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .toLowerCase();
}

export function shiftStatusLabel(status: string): string {
  switch (status) {
    case "open":
      return "Abierto";
    case "closed":
      return "Cerrado";
    default:
      return status;
  }
}

export function stockStatusLabel(status: string): string {
  switch (status.toLowerCase()) {
    case "out":
    case "out_of_stock":
      return "Sin stock";
    case "low":
    case "low_stock":
      return "Stock bajo";
    default:
      return "Disponible";
  }
}

export function purchaseStatusLabel(status: string): string {
  switch (status.toLowerCase()) {
    case "draft":
      return "Borrador";
    case "pending":
    case "pending_approval":
      return "Pendiente";
    case "approved":
      return "Aprobada";
    case "partial":
    case "partially_received":
      return "Recibida parcial";
    case "received":
      return "Recibida";
    case "cancelled":
      return "Cancelada";
    default:
      return status;
  }
}

export function fiscalStatusLabel(status: string): string {
  switch (status.toLowerCase()) {
    case "accepted":
      return "Aceptado";
    case "pending":
      return "Pendiente";
    case "sending":
      return "Enviando";
    case "observed":
      return "Observado";
    case "rejected":
      return "Rechazado";
    case "error":
      return "Con error";
    case "cancelled":
    case "voided":
      return "Anulado";
    default:
      return status;
  }
}

export function customerSegmentLabel(segment: string): string {
  switch (segment.toLowerCase()) {
    case "vip":
      return "VIP";
    case "frequent":
    case "frecuente":
      return "Frecuente";
    case "recurrent":
    case "recurrente":
      return "Recurrente";
    case "new":
    case "nuevo":
      return "Nuevo";
    default:
      return segment || "General";
  }
}

export function adjustmentMovementLabel(movementType: string): string {
  switch (movementType) {
    case "entry":
    case "in":
      return "Ingreso";
    case "exit":
    case "out":
      return "Salida";
    case "waste":
      return "Merma";
    default:
      return "Ajuste";
  }
}

/**
 * Construye una especificación de exportación unificada para Excel (.xlsx) y PDF.
 * Respeta la regla de no exponer códigos internos generados por la base (solo PED- y serie fiscal).
 */
export function buildReportExportSpec(envelope: ReportEnvelope): ReportExportSpec {
  const {meta} = envelope;
  const f = createReportFormatters(meta);
  const catalog = reportCatalogEntry(meta.reportKey);
  const periodLabel = meta.from === meta.to ? f.day(meta.from) : `${f.day(meta.from)} al ${f.day(meta.to)}`;
  const channelLabel = meta.channel ? channelLabelFor(meta.channel, meta.channelOptions) : "Todos los tipos de atención";
  const filenameBase = `informe-${slug(catalog.shortTitle)}-${slug(meta.locationName)}-${meta.from}-${meta.to}`;
  const notes: string[] = [];

  if (meta.reportKey === "profitability" && envelope.profitability) {
    const r = envelope.profitability;
    notes.push("Ventas reconocidas al completar el cobro; devoluciones en su fecha. No incluye pedidos cancelados, delivery ni propinas.");
    notes.push("Los importes conservan los impuestos del precio. Margen sobre ventas con costo conocido; no es utilidad neta. Las devoluciones de dinero no revierten costos.");
    notes.push("Sin costo histórico completo no se calcula margen. Mermas y consumo del personal se muestran aparte, sin descontarlos nuevamente.");
    if (r.summary.productCount > r.products.length) notes.push(`Ranking limitado a ${r.products.length} productos; totales y categorías incluyen todos los productos.`);
    const percent = (value: number | null) => value == null ? "—" : f.percent(value);
    const sections: ReportExportSection[] = [
      {title: "Por producto", sheetName: "Productos", rows: r.products},
      {title: "Por categoría", sheetName: "Categorías", rows: r.categories},
    ].map(({title, sheetName, rows}) => ({
      title, sheetName,
      headers: ["Producto / categoría", "Categoría", "Unidades", "Venta neta", "Devoluciones", "Ventas con costo", "Costo registrado", "Margen conocido", "Margen %", "Ventas sin costo", "Líneas sin costo"],
      rightAlignedColumns: [2, 3, 4, 5, 6, 7, 8, 9, 10],
      emptyText: "Sin ventas de productos en el periodo.",
      pdfRows: rows.map(row => [row.name, row.categoryName, f.qty(row.quantity), f.money(row.salesNet), f.money(row.refunds), f.money(row.costedSales), row.grossMargin == null ? "—" : f.money(row.recordedCost), f.money(row.grossMargin), percent(row.marginPercent), f.money(row.uncostedSales), String(row.uncostedLines)]),
      xlsxRows: rows.map(row => [row.name, row.categoryName, asNumber(row.quantity), asNumber(row.salesNet), asNumber(row.refunds), asNumber(row.costedSales), row.grossMargin == null ? null : asNumber(row.recordedCost), row.grossMargin == null ? null : asNumber(row.grossMargin), row.marginPercent, asNumber(row.uncostedSales), row.uncostedLines]),
    }));
    return {title: catalog.title, filenameBase, periodLabel, channelLabel, notes, sections, kpis: [
      {label: "Ventas de productos", value: f.money(r.summary.salesNet)},
      {label: "Ventas con costo conocido", value: f.money(r.summary.costedSales)},
      {label: "Costo registrado", value: r.summary.costedLines ? f.money(r.summary.recordedCost) : "—"},
      {label: "Margen con costo conocido", value: f.money(r.summary.grossMargin)},
      {label: "Margen %", value: percent(r.summary.marginPercent)},
      {label: "Ventas sin costo", value: f.money(r.summary.uncostedSales)},
      {label: "Devoluciones de productos", value: f.money(r.summary.refunds)},
      {label: "Merma de preparaciones", value: f.money(r.summary.wasteCost)},
      {label: "Consumo del personal", value: f.money(r.summary.staffCost)},
      ...(r.summary.courtesyCost!==undefined?[{label: "Gasto por cortesías (incluido en costo registrado)", value: f.money(r.summary.courtesyCost)}]:[]),
    ]};
  }

  if (meta.reportKey === "sales" && envelope.sales) {
    const r = envelope.sales;
    return {
      title: catalog.title,
      filenameBase,
      periodLabel,
      channelLabel,
      notes,
      kpis: [
        {label: "Venta neta", value: f.money(r.summary.salesNet)},
        {label: "Pedidos pagados", value: String(r.summary.paidOrders)},
        {label: "Ticket promedio", value: f.money(r.summary.averageTicket)},
        {label: "Cobro bruto", value: f.money(r.summary.grossCollected)},
        {label: "Devoluciones", value: f.money(r.summary.refundsTotal)},
        {label: "Propinas", value: f.money(r.summary.tipsTotal)},
      ],
      sections: [
        {
          title: "Ventas por día",
          sheetName: "Ventas por día",
          headers: ["Fecha", "Pedidos", "Cobro bruto", "Devoluciones", "Venta neta", "Propinas", "Ticket promedio"],
          rightAlignedColumns: [1, 2, 3, 4, 5, 6],
          emptyText: "No hubo cobros en el periodo seleccionado.",
          pdfRows: r.byDay.map((row) => [
            f.day(row.date),
            String(row.orders),
            f.money(row.grossCollected),
            f.money(row.refunds),
            f.money(row.salesNet),
            f.money(row.tips),
            f.money(row.averageTicket),
          ]),
          xlsxRows: r.byDay.map((row) => [
            row.date,
            row.orders,
            asNumber(row.grossCollected),
            asNumber(row.refunds),
            asNumber(row.salesNet),
            asNumber(row.tips),
            asNumber(row.averageTicket),
          ]),
        },
        {
          title: "Ventas por tipo de atención",
          sheetName: "Por atención",
          headers: ["Tipo de atención", "Pedidos", "Venta neta", "Ticket promedio", "Participación"],
          rightAlignedColumns: [1, 2, 3, 4],
          emptyText: "No hay ventas agrupadas por tipo de atención.",
          pdfRows: r.byChannel.map((row) => [
            row.label,
            String(row.orders),
            f.money(row.salesNet),
            f.money(row.averageTicket),
            f.percent(row.sharePercent),
          ]),
          xlsxRows: r.byChannel.map((row) => [
            row.label,
            row.orders,
            asNumber(row.salesNet),
            asNumber(row.averageTicket),
            row.sharePercent,
          ]),
        },
        {
          title: "Cobros por medio de pago",
          sheetName: "Medios de pago",
          headers: ["Medio de pago", "Caja", "Operaciones", "Cobrado", "Devoluciones", "Neto", "Propinas", "Participación"],
          rightAlignedColumns: [2, 3, 4, 5, 6, 7],
          emptyText: "No hay cobros por medio de pago en el periodo.",
          pdfRows: r.byPaymentMethod.map((row) => [
            row.name,
            row.affectsCash ? "Efectivo" : "Digital / banco",
            String(row.transactions),
            f.money(row.grossCollected),
            f.money(row.refunds),
            f.money(row.netAmount),
            f.money(row.tips),
            f.percent(row.sharePercent),
          ]),
          xlsxRows: r.byPaymentMethod.map((row) => [
            row.name,
            row.affectsCash ? "Efectivo" : "Digital / banco",
            row.transactions,
            asNumber(row.grossCollected),
            asNumber(row.refunds),
            asNumber(row.netAmount),
            asNumber(row.tips),
            row.sharePercent,
          ]),
        },
      ],
    };
  }

  if (meta.reportKey === "products" && envelope.products) {
    const r = envelope.products;
    return {
      title: catalog.title,
      filenameBase,
      periodLabel,
      channelLabel,
      notes,
      kpis: [
        {label: "Ingresos por productos", value: f.money(r.summary.totalRevenue)},
        {label: "Unidades vendidas", value: f.qty(r.summary.totalUnits)},
        {label: "Productos vendidos", value: String(r.summary.distinctProducts)},
        {label: "Categorías activas", value: String(r.summary.distinctCategories)},
      ],
      sections: [
        {
          title: "Ranking de productos",
          sheetName: "Productos",
          headers: ["Producto", "Categoría", "Unidades", "Pedidos", "Precio prom.", "Importe", "Participación"],
          rightAlignedColumns: [2, 3, 4, 5, 6],
          emptyText: "No se vendieron productos en el periodo.",
          pdfRows: r.products.map((row) => [
            row.name,
            row.categoryName,
            f.qty(row.quantity),
            String(row.orders),
            f.money(row.averagePrice),
            f.money(row.revenue),
            f.percent(row.sharePercent),
          ]),
          xlsxRows: r.products.map((row) => [
            row.name,
            row.categoryName,
            asNumber(row.quantity),
            row.orders,
            asNumber(row.averagePrice),
            asNumber(row.revenue),
            row.sharePercent,
          ]),
        },
        {
          title: "Resumen por categoría",
          sheetName: "Categorías",
          headers: ["Categoría", "Productos", "Unidades", "Importe", "Participación"],
          rightAlignedColumns: [1, 2, 3, 4],
          emptyText: "No hay categorías con ventas en el periodo.",
          pdfRows: r.categories.map((row) => [
            row.categoryName,
            String(row.productsCount),
            f.qty(row.quantity),
            f.money(row.revenue),
            f.percent(row.sharePercent),
          ]),
          xlsxRows: r.categories.map((row) => [
            row.categoryName,
            row.productsCount,
            asNumber(row.quantity),
            asNumber(row.revenue),
            row.sharePercent,
          ]),
        },
      ],
    };
  }

  if (meta.reportKey === "waiters" && envelope.waiters) {
    const r = envelope.waiters;
    return {
      title: catalog.title,
      filenameBase,
      periodLabel,
      channelLabel,
      notes,
      kpis: [
        {label: "Ventas atendidas", value: f.money(r.summary.totalSales)},
        {label: "Pedidos cobrados", value: String(r.summary.totalOrders)},
        {label: "Ticket promedio", value: f.money(r.summary.averageTicket)},
        {label: "Propinas registradas", value: f.money(r.summary.totalTips)},
        {label: "Personal con ventas", value: String(r.summary.activeStaff)},
      ],
      sections: [
        {
          title: "Desempeño por colaborador",
          sheetName: "Mozos y atención",
          headers: ["Colaborador", "Pedidos", "Venta neta", "Ticket promedio", "Propinas", "Anulados", "Participación"],
          rightAlignedColumns: [1, 2, 3, 4, 5, 6],
          emptyText: "No hay pedidos atribuidos a personal en este periodo.",
          pdfRows: r.items.map((row) => [
            row.name,
            String(row.orders),
            f.money(row.salesNet),
            f.money(row.averageTicket),
            f.money(row.tips),
            String(row.cancelledOrders),
            f.percent(row.sharePercent),
          ]),
          xlsxRows: r.items.map((row) => [
            row.name,
            row.orders,
            asNumber(row.salesNet),
            asNumber(row.averageTicket),
            asNumber(row.tips),
            row.cancelledOrders,
            row.sharePercent,
          ]),
        },
      ],
    };
  }

  if (meta.reportKey === "cash" && envelope.cash) {
    const r = envelope.cash;
    const showExpected = r.summary.cashExpectedVisible;
    if (!showExpected) {
      notes.push("El saldo esperado y las diferencias se omiten porque tu rol opera con cierre ciego.");
    }
    const kpis: ReportExportKpi[] = [
      {label: "Turnos en periodo", value: `${r.summary.shiftsCount} (${r.summary.closedShifts} cerrados)`},
      {label: "Fondo inicial", value: f.money(r.summary.openingTotal)},
      {label: "Contado total", value: f.money(r.summary.countedTotal)},
    ];
    if (showExpected) {
      kpis.push({label: "Esperado total", value: f.money(r.summary.expectedTotal)});
      kpis.push({label: "Diferencia neta", value: f.money(r.summary.varianceTotal)});
    }
    if (r.summary.expensesAvailable) {
      kpis.push({label: "Gastos operativos", value: `${f.money(r.summary.expensesTotal)} (${r.summary.expensesCount})`});
    }

    const shiftHeaders = showExpected
      ? ["Fecha", "Caja", "Encargado", "Estado", "Apertura", "Ingresos", "Egresos", "Esperado", "Contado", "Diferencia"]
      : ["Fecha", "Caja", "Encargado", "Estado", "Apertura", "Ingresos", "Egresos", "Contado"];

    const sections: ReportExportSection[] = [
      {
        title: "Turnos de caja",
        sheetName: "Turnos de caja",
        headers: shiftHeaders,
        rightAlignedColumns: showExpected ? [4, 5, 6, 7, 8, 9] : [4, 5, 6, 7],
        emptyText: "No se registraron turnos de caja en este periodo.",
        pdfRows: r.shifts.map((row) =>
          showExpected
            ? [
                f.day(row.businessDate),
                row.registerName,
                row.openedByName,
                shiftStatusLabel(row.status),
                f.money(row.openingAmount),
                f.money(row.incomeAmount),
                f.money(row.expenseAmount),
                f.money(row.expectedAmount),
                f.money(row.countedAmount),
                f.money(row.varianceAmount),
              ]
            : [
                f.day(row.businessDate),
                row.registerName,
                row.openedByName,
                shiftStatusLabel(row.status),
                f.money(row.openingAmount),
                f.money(row.incomeAmount),
                f.money(row.expenseAmount),
                f.money(row.countedAmount),
              ],
        ),
        xlsxRows: r.shifts.map((row) =>
          showExpected
            ? [
                row.businessDate,
                row.registerName,
                row.openedByName,
                shiftStatusLabel(row.status),
                asNumber(row.openingAmount),
                asNumber(row.incomeAmount),
                asNumber(row.expenseAmount),
                row.expectedAmount !== null ? asNumber(row.expectedAmount) : "",
                row.countedAmount !== null ? asNumber(row.countedAmount) : "",
                row.varianceAmount !== null ? asNumber(row.varianceAmount) : "",
              ]
            : [
                row.businessDate,
                row.registerName,
                row.openedByName,
                shiftStatusLabel(row.status),
                asNumber(row.openingAmount),
                asNumber(row.incomeAmount),
                asNumber(row.expenseAmount),
                row.countedAmount !== null ? asNumber(row.countedAmount) : "",
              ],
        ),
      },
    ];

    if (r.summary.expensesAvailable) {
      sections.push(
        {
          title: "Gastos por categoría",
          sheetName: "Gastos por categoría",
          headers: ["Categoría", "Registros", "Importe", "Participación"],
          rightAlignedColumns: [1, 2, 3],
          emptyText: "No se registraron gastos activos en este periodo.",
          pdfRows: r.expensesByCategory.map((row) => [
            row.categoryName,
            String(row.count),
            f.money(row.total),
            f.percent(row.sharePercent),
          ]),
          xlsxRows: r.expensesByCategory.map((row) => [
            row.categoryName,
            row.count,
            asNumber(row.total),
            row.sharePercent,
          ]),
        },
        {
          title: "Detalle de gastos",
          sheetName: "Detalle gastos",
          headers: ["Fecha", "Categoría", "Descripción", "Medio de pago", "Registrado por", "Importe"],
          rightAlignedColumns: [5],
          emptyText: "No hay gastos registrados en este periodo.",
          pdfRows: r.expenses.map((row) => [
            f.day(row.businessDate),
            row.categoryName,
            row.description,
            row.paymentMethodName,
            row.createdByName,
            f.money(row.amount),
          ]),
          xlsxRows: r.expenses.map((row) => [
            row.businessDate,
            row.categoryName,
            row.description,
            row.paymentMethodName,
            row.createdByName,
            asNumber(row.amount),
          ]),
        },
      );
    }

    return {title: catalog.title, filenameBase, periodLabel, channelLabel, kpis, sections, notes};
  }

  if (meta.reportKey === "cancellations" && envelope.cancellations) {
    const r = envelope.cancellations;
    const kpis: ReportExportKpi[] = [
      {label: "Pedidos anulados", value: String(r.summary.cancelledOrdersCount)},
      {label: "Importe anulado", value: f.money(r.summary.cancelledOrdersTotal)},
      {label: "Devoluciones de pago", value: String(r.summary.refundsCount)},
      {label: "Importe devuelto", value: f.money(r.summary.refundsTotal)},
    ];
    if (r.summary.expensesAvailable) {
      kpis.push({label: "Gastos anulados", value: `${r.summary.voidedExpensesCount} (${f.money(r.summary.voidedExpensesTotal)})`});
    }
    const sections: ReportExportSection[] = [
      {
        title: "Pedidos anulados",
        sheetName: "Pedidos anulados",
        headers: ["Pedido", "Fecha", "Tipo de atención", "Cliente / mesa", "Atendido por", "Importe"],
        rightAlignedColumns: [5],
        emptyText: "No hubo pedidos anulados en este periodo.",
        pdfRows: r.cancelledOrders.map((row) => [
          row.orderCode,
          f.dateTime(row.updatedAt),
          row.channelLabel,
          row.tableName ? `${row.customerName} · ${row.tableName}` : row.customerName,
          row.waiterName || "Sin asignar",
          f.money(row.total),
        ]),
        xlsxRows: r.cancelledOrders.map((row) => [
          row.orderCode,
          f.dateTime(row.updatedAt),
          row.channelLabel,
          row.tableName ? `${row.customerName} · ${row.tableName}` : row.customerName,
          row.waiterName || "Sin asignar",
          asNumber(row.total),
        ]),
      },
      {
        title: "Devoluciones de cobros",
        sheetName: "Devoluciones",
        headers: ["Fecha", "Pedido", "Medio de pago", "Motivo", "Registrado por", "Importe"],
        rightAlignedColumns: [5],
        emptyText: "No hubo devoluciones de cobros en este periodo.",
        pdfRows: r.refunds.map((row) => [
          f.dateTime(row.createdAt),
          row.orderCode,
          row.methodName,
          row.note ? `${row.reason} — ${row.note}` : row.reason,
          row.createdByName,
          f.money(row.amount),
        ]),
        xlsxRows: r.refunds.map((row) => [
          f.dateTime(row.createdAt),
          row.orderCode,
          row.methodName,
          row.note ? `${row.reason} — ${row.note}` : row.reason,
          row.createdByName,
          asNumber(row.amount),
        ]),
      },
    ];
    if (r.summary.expensesAvailable) {
      sections.push({
        title: "Gastos anulados",
        sheetName: "Gastos anulados",
        headers: ["Fecha", "Categoría", "Descripción", "Motivo de anulación", "Anulado por", "Importe"],
        rightAlignedColumns: [5],
        emptyText: "No hubo gastos anulados en este periodo.",
        pdfRows: r.voidedExpenses.map((row) => [
          f.day(row.businessDate),
          row.categoryName,
          row.description,
          row.voidReason || "Sin motivo",
          row.voidedByName,
          f.money(row.amount),
        ]),
        xlsxRows: r.voidedExpenses.map((row) => [
          row.businessDate,
          row.categoryName,
          row.description,
          row.voidReason || "Sin motivo",
          row.voidedByName,
          asNumber(row.amount),
        ]),
      });
    }
    return {title: catalog.title, filenameBase, periodLabel, channelLabel, kpis, sections, notes};
  }

  if (meta.reportKey === "inventory" && envelope.inventory) {
    const r = envelope.inventory;
    const kpis: ReportExportKpi[] = [];
    if (r.summary.inventoryAvailable) {
      kpis.push(
        {label: "Valorización actual", value: f.money(r.summary.stockValuation)},
        {label: "Artículos en stock", value: String(r.summary.stockItemsCount)},
        {label: "Stock crítico", value: `${r.summary.outOfStockCount} sin stock · ${r.summary.lowStockCount} bajos`},
        {label: "Ajustes / mermas", value: `${r.summary.wasteCount} (${f.money(r.summary.wasteValue)})`},
        {label: "Merma de cocina", value: `${r.summary.kitchenWastePortions ?? 0} porc. (${f.money(r.summary.kitchenWasteValue ?? "0")})`},
        {label: "Consumo de personal", value: `${r.summary.kitchenStaffPortions ?? 0} porc. (${f.money(r.summary.kitchenStaffValue ?? "0")})`},
      );
    }
    if (r.summary.purchasesAvailable) {
      kpis.push(
        {label: "Compras del periodo", value: f.money(r.summary.purchasesTotal)},
        {label: "Órdenes de compra", value: String(r.summary.purchasesCount)},
      );
    }

    const sections: ReportExportSection[] = [];
    if (r.summary.inventoryAvailable) {
      sections.push(
        {
          title: "Valorización de inventario actual",
          sheetName: "Valorización",
          headers: ["Artículo", "Unidad", "Stock actual", "Mínimo", "Costo promedio", "Valor total", "Estado"],
          rightAlignedColumns: [2, 3, 4, 5],
          emptyText: "No hay artículos activos en inventario.",
          pdfRows: r.valuation.map((row) => [
            row.name,
            row.unitName,
            f.qty(row.quantity),
            f.qty(row.minimumStock),
            f.money(row.averageUnitCost),
            f.money(row.totalValue),
            stockStatusLabel(row.status),
          ]),
          xlsxRows: r.valuation.map((row) => [
            row.name,
            row.unitName,
            asNumber(row.quantity),
            asNumber(row.minimumStock),
            asNumber(row.averageUnitCost),
            asNumber(row.totalValue),
            stockStatusLabel(row.status),
          ]),
        },
        {
          title: "Ajustes y mermas del periodo",
          sheetName: "Ajustes y mermas",
          headers: ["Fecha", "Artículo", "Tipo", "Motivo", "Cantidad", "Impacto", "Responsable"],
          rightAlignedColumns: [4, 5],
          emptyText: "No se registraron ajustes manuales ni mermas en el periodo.",
          pdfRows: r.adjustments.map((row) => [
            f.dateTime(row.createdAt),
            row.itemName,
            adjustmentMovementLabel(row.movementType),
            row.observation ? `${row.reasonLabel} — ${row.observation}` : row.reasonLabel,
            `${f.qty(row.quantityDelta)} ${row.unitName}`,
            f.money(row.valueDelta),
            row.createdByName,
          ]),
          xlsxRows: r.adjustments.map((row) => [
            f.dateTime(row.createdAt),
            row.itemName,
            adjustmentMovementLabel(row.movementType),
            row.observation ? `${row.reasonLabel} — ${row.observation}` : row.reasonLabel,
            asNumber(row.quantityDelta),
            asNumber(row.valueDelta),
            row.createdByName,
          ]),
        },
        {
          title: "Pérdidas de cocina por plato",
          sheetName: "Pérdidas cocina",
          headers: ["Plato", "Lotes", "Preparadas", "Vendidas", "Merma porc.", "Merma valor", "Personal porc.", "Personal valor", "Total pérdida"],
          rightAlignedColumns: [1, 2, 3, 4, 5, 6, 7, 8],
          emptyText: "No se registraron mermas ni consumo de personal en lotes de cocina en este periodo.",
          pdfRows: (r.kitchenLosses ?? []).map((row) => [
            row.productName,
            String(row.batchesCount),
            String(row.preparedPortions),
            String(row.soldPortions),
            String(row.wastePortions),
            f.money(row.wasteValue),
            String(row.staffPortions),
            f.money(row.staffValue),
            f.money(row.totalLossValue),
          ]),
          xlsxRows: (r.kitchenLosses ?? []).map((row) => [
            row.productName,
            row.batchesCount,
            row.preparedPortions,
            row.soldPortions,
            row.wastePortions,
            asNumber(row.wasteValue),
            row.staffPortions,
            asNumber(row.staffValue),
            asNumber(row.totalLossValue),
          ]),
        },
      );
    }
    if (r.summary.purchasesAvailable) {
      sections.push(
        {
          title: "Compras por proveedor",
          sheetName: "Por proveedor",
          headers: ["Proveedor", "Órdenes", "Recibidas", "Importe", "Participación"],
          rightAlignedColumns: [1, 2, 3, 4],
          emptyText: "No hubo compras registradas en el periodo.",
          pdfRows: r.purchasesBySupplier.map((row) => [
            row.supplierName,
            String(row.ordersCount),
            String(row.receivedCount),
            f.money(row.totalAmount),
            f.percent(row.sharePercent),
          ]),
          xlsxRows: r.purchasesBySupplier.map((row) => [
            row.supplierName,
            row.ordersCount,
            row.receivedCount,
            asNumber(row.totalAmount),
            row.sharePercent,
          ]),
        },
        {
          title: "Órdenes de compra del periodo",
          sheetName: "Órdenes de compra",
          headers: ["Fecha", "Proveedor", "Ítems", "Fecha estimada", "Estado", "Importe"],
          rightAlignedColumns: [2, 5],
          emptyText: "No hay órdenes de compra en el periodo.",
          pdfRows: r.purchases.map((row) => [
            f.dateTime(row.createdAt),
            row.supplierName,
            String(row.itemCount),
            row.expectedAt ? f.day(row.expectedAt) : "—",
            purchaseStatusLabel(row.status),
            f.money(row.total),
          ]),
          xlsxRows: r.purchases.map((row) => [
            f.dateTime(row.createdAt),
            row.supplierName,
            row.itemCount,
            row.expectedAt || "",
            purchaseStatusLabel(row.status),
            asNumber(row.total),
          ]),
        },
      );
    }
    return {title: catalog.title, filenameBase, periodLabel, channelLabel, kpis, sections, notes};
  }

  if (meta.reportKey === "customers_fiscal" && envelope.customersFiscal) {
    const r = envelope.customersFiscal;
    const kpis: ReportExportKpi[] = [];
    if (r.summary.customersAvailable) {
      kpis.push(
        {label: "Clientes con compras", value: String(r.summary.activeCustomersInPeriod)},
        {label: "Clientes recurrentes", value: String(r.summary.repeatCustomersInPeriod)},
        {label: "Ventas identificadas", value: f.money(r.summary.identifiedSalesTotal)},
      );
    }
    if (r.summary.fiscalAvailable) {
      kpis.push(
        {label: "Comprobantes emitidos", value: `${r.summary.fiscalCount} (${r.summary.receiptsCount} bol. · ${r.summary.invoicesCount} fact.)`},
        {label: "Base imponible", value: f.money(r.summary.fiscalNetTotal)},
        {label: "Impuestos", value: f.money(r.summary.fiscalTaxTotal)},
        {label: "Total facturado", value: f.money(r.summary.fiscalGrandTotal)},
      );
    }

    const sections: ReportExportSection[] = [];
    if (r.summary.customersAvailable) {
      sections.push({
        title: "Principales clientes del periodo",
        sheetName: "Clientes",
        headers: ["Cliente", "Documento", "Segmento", "Pedidos", "Consumo", "Ticket prom.", "Visitas hist.", "Última compra"],
        rightAlignedColumns: [3, 4, 5, 6],
        emptyText: "No hubo compras asociadas a clientes registrados en el periodo.",
        pdfRows: r.topCustomers.map((row) => [
          row.displayName,
          row.documentLabel || "—",
          customerSegmentLabel(row.segment),
          String(row.ordersInRange),
          f.money(row.spentInRange),
          f.money(row.averageTicket),
          String(row.totalVisits),
          f.dateTime(row.lastOrderAt),
        ]),
        xlsxRows: r.topCustomers.map((row) => [
          row.displayName,
          row.documentLabel || "",
          customerSegmentLabel(row.segment),
          row.ordersInRange,
          asNumber(row.spentInRange),
          asNumber(row.averageTicket),
          row.totalVisits,
          f.dateTime(row.lastOrderAt),
        ]),
      });
    }
    if (r.summary.fiscalAvailable) {
      sections.push(
        {
          title: "Resumen por tipo de comprobante",
          sheetName: "Resumen fiscal",
          headers: ["Tipo", "Emitidos", "Aceptados", "Pend./Error", "Base imponible", "Impuestos", "Total"],
          rightAlignedColumns: [1, 2, 3, 4, 5, 6],
          emptyText: "No se emitieron comprobantes electrónicos en este periodo.",
          pdfRows: r.fiscalByType.map((row) => [
            row.label,
            String(row.count),
            String(row.acceptedCount),
            String(row.pendingOrErrorCount),
            f.money(row.netTotal),
            f.money(row.taxTotal),
            f.money(row.total),
          ]),
          xlsxRows: r.fiscalByType.map((row) => [
            row.label,
            row.count,
            row.acceptedCount,
            row.pendingOrErrorCount,
            asNumber(row.netTotal),
            asNumber(row.taxTotal),
            asNumber(row.total),
          ]),
        },
        {
          title: "Comprobantes electrónicos emitidos",
          sheetName: "Comprobantes",
          headers: ["Comprobante", "Tipo", "Fecha", "Pedido", "Cliente", "Documento", "Base", "Impuesto", "Total", "Estado"],
          rightAlignedColumns: [6, 7, 8],
          emptyText: "No hay comprobantes electrónicos registrados en el periodo.",
          pdfRows: r.fiscalDocuments.map((row) => [
            row.fullNumber,
            row.documentLabel,
            f.day(row.issueDate),
            row.orderCode || "—",
            row.customerName,
            row.customerDocument || "—",
            f.money(row.netTotal),
            f.money(row.taxTotal),
            f.money(row.total),
            fiscalStatusLabel(row.status),
          ]),
          xlsxRows: r.fiscalDocuments.map((row) => [
            row.fullNumber,
            row.documentLabel,
            row.issueDate,
            row.orderCode || "",
            row.customerName,
            row.customerDocument || "",
            asNumber(row.netTotal),
            asNumber(row.taxTotal),
            asNumber(row.total),
            fiscalStatusLabel(row.status),
          ]),
        },
      );
    }
    return {title: catalog.title, filenameBase, periodLabel, channelLabel, kpis, sections, notes};
  }

  return {title: catalog.title, filenameBase, periodLabel, channelLabel, kpis: [], sections: [], notes};
}

export function buildReportXlsxSheets(envelope: ReportEnvelope): XlsxSheet[] {
  const spec = buildReportExportSpec(envelope);
  const {meta} = envelope;
  const f = createReportFormatters(meta);
  const summarySheet: XlsxSheet = {
    name: "Resumen",
    headers: ["Indicador", "Valor"],
    rows: [
      ["Informe", spec.title],
      ["Empresa", meta.organizationName],
      ["Local", meta.locationName],
      ["Periodo", spec.periodLabel],
      ...(meta.channel ? [["Tipo de atención", spec.channelLabel]] : []),
      ["Moneda", `${meta.currency} (${meta.currencySymbol})`],
      ["Generado", f.dateTime(meta.generatedAt)],
      ...spec.kpis.map((item) => [item.label, item.value]),
      ...spec.notes.map((note) => ["Nota", note]),
    ],
  };

  return [
    summarySheet,
    ...spec.sections.map((section) => ({
      name: section.sheetName,
      headers: section.headers,
      rows: section.xlsxRows.length > 0 ? section.xlsxRows : [[section.emptyText]],
    })),
  ];
}
