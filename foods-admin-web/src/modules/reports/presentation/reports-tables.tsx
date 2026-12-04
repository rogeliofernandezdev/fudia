"use client";

import {ProfitabilityReportView} from "./profitability-report";
import {useState} from "react";
import {
  DataTable,
  EmptyState,
  IconTile,
  InlineNotice,
  Pagination,
  StatCard,
  Status,
  Tabs,
  Tag,
  type IconName,
  type IconTileTone,
  type TabItem,
} from "@/design-system";
import {useClientPagination} from "@/shared/hooks/use-client-pagination";
import {
  adjustmentMovementLabel,
  createReportFormatters,
  customerSegmentLabel,
  fiscalStatusLabel,
  purchaseStatusLabel,
  shiftStatusLabel,
  stockStatusLabel,
} from "../domain/report-export";
import type {
  CancellationsReport,
  CashReport,
  CustomersFiscalReport,
  InventoryReport,
  ProductsReport,
  ReportEnvelope,
  ReportMeta,
  SalesReport,
  WaitersReport,
} from "../domain/types";

interface BreakdownItem {
  key: string;
  label: string;
  meta: string;
  amount: string;
  sharePercent: number;
  tone?: "primary" | "brand" | "digital" | "teal";
}

function BreakdownCard({
  title,
  icon,
  tone,
  items,
  emptyTitle,
  emptyText,
}: {
  title: string;
  icon: IconName;
  tone: IconTileTone;
  items: BreakdownItem[];
  emptyTitle: string;
  emptyText: string;
}) {
  return (
    <section className="panel report-breakdown-card" aria-label={title}>
      <header className="report-card-head">
        <IconTile name={icon} tone={tone} appearance="vivid" size="sm"/>
        <h2>{title}</h2>
      </header>
      {items.length === 0 ? (
        <div className="report-breakdown-empty">
          <strong>{emptyTitle}</strong>
          <p>{emptyText}</p>
        </div>
      ) : (
        <ul className="report-breakdown-list">
          {items.map((item) => {
            const widthPct = Math.max(0, Math.min(100, item.sharePercent));
            return (
              <li key={item.key} className="report-breakdown-item">
                <div className="report-breakdown-row">
                  <div className="report-breakdown-label">
                    <strong>{item.label}</strong>
                    <span>{item.meta}</span>
                  </div>
                  <div className="report-breakdown-value">
                    <strong>{item.amount}</strong>
                    <span>{widthPct.toFixed(1)}%</span>
                  </div>
                </div>
                <div className="report-bar-track" aria-hidden="true">
                  <div
                    className={`report-bar-fill tone-${item.tone ?? "primary"}`}
                    style={{width: `${widthPct}%`}}
                  />
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}

export function ReportBody({envelope}: {envelope: ReportEnvelope}) {
  const {meta} = envelope;
  switch (meta.reportKey) {
    case "profitability":
      return envelope.profitability ? <ProfitabilityReportView report={envelope.profitability} meta={meta}/> : null;
    case "sales":
      return envelope.sales ? <SalesReportView report={envelope.sales} meta={meta}/> : null;
    case "products":
      return envelope.products ? <ProductsReportView report={envelope.products} meta={meta}/> : null;
    case "waiters":
      return envelope.waiters ? <WaitersReportView report={envelope.waiters} meta={meta}/> : null;
    case "cash":
      return envelope.cash ? <CashReportView report={envelope.cash} meta={meta}/> : null;
    case "cancellations":
      return envelope.cancellations ? <CancellationsReportView report={envelope.cancellations} meta={meta}/> : null;
    case "inventory":
      return envelope.inventory ? <InventoryReportView report={envelope.inventory} meta={meta}/> : null;
    case "customers_fiscal":
      return envelope.customersFiscal ? (
        <CustomersFiscalReportView report={envelope.customersFiscal} meta={meta}/>
      ) : null;
  }
}

/* 1. VENTAS Y MEDIOS DE PAGO */
function SalesReportView({report, meta}: {report: SalesReport; meta: ReportMeta}) {
  const f = createReportFormatters(meta);
  const [tab, setTab] = useState<"byDay" | "byMethod" | "byChannel">("byDay");
  const resetKey = `${meta.from}-${meta.to}-${meta.channel ?? ""}-${tab}`;
  const daysPage = useClientPagination(report.byDay, resetKey, 10);
  const methodsPage = useClientPagination(report.byPaymentMethod, resetKey, 10);
  const channelsPage = useClientPagination(report.byChannel, resetKey, 10);

  const tabs: TabItem<"byDay" | "byMethod" | "byChannel">[] = [
    {value: "byDay", label: "Evolución diaria", shortLabel: "Por día", icon: "calendar", count: report.byDay.length},
    {value: "byMethod", label: "Medios de pago", shortLabel: "Pagos", icon: "payment", count: report.byPaymentMethod.length},
    {value: "byChannel", label: "Tipos de atención", shortLabel: "Atención", icon: "store", count: report.byChannel.length},
  ];

  const hasData =
    report.summary.paidOrders > 0 ||
    report.byDay.length > 0 ||
    report.byPaymentMethod.length > 0;

  if (!hasData) {
    return (
      <section className="panel report-empty-panel">
        <EmptyState
          icon="sales"
          title="Sin ventas en el periodo"
          text="No se registraron cobros ni pedidos pagados en el rango seleccionado. Prueba ampliando las fechas o cambiando el tipo de atención."
        />
      </section>
    );
  }

  return (
    <div className="report-content-stack">
      <div className="report-kpi-grid">
        <StatCard
          icon="sales"
          tone="primary"
          label="Venta neta"
          value={f.money(report.summary.salesNet)}
          meta={`Cobro bruto: ${f.money(report.summary.grossCollected)}`}
        />
        <StatCard
          icon="orders"
          tone="brand"
          label="Pedidos pagados"
          value={report.summary.paidOrders}
          meta={`Ticket promedio: ${f.money(report.summary.averageTicket)}`}
        />
        <StatCard
          icon="cash"
          tone="teal"
          label="Propinas"
          value={f.money(report.summary.tipsTotal)}
          meta={`Envíos cobrados: ${f.money(report.summary.deliveryFees)}`}
        />
        <StatCard
          icon="undo"
          tone={Number(report.summary.refundsTotal) > 0 ? "danger" : "neutral"}
          label="Devoluciones"
          value={f.money(report.summary.refundsTotal)}
          meta="Reversos aplicados en el periodo"
        />
      </div>

      <div className="report-split-grid">
        <BreakdownCard
          title="Distribución por tipo de atención"
          icon="store"
          tone="primary"
          emptyTitle="Sin ventas por tipo de atención"
          emptyText="Aún no hay pedidos pagados agrupados por tipo de atención."
          items={report.byChannel.map((row) => ({
            key: row.value,
            label: row.label,
            meta: `${row.orders} pedidos · Ticket ${f.money(row.averageTicket)}`,
            amount: f.money(row.salesNet),
            sharePercent: row.sharePercent,
            tone: row.value === "salon" ? "primary" : "brand",
          }))}
        />
        <BreakdownCard
          title="Distribución por medio de pago"
          icon="payment"
          tone="brand"
          emptyTitle="Sin cobros por medio"
          emptyText="Aún no se registraron cobros en este rango."
          items={report.byPaymentMethod.map((row) => ({
            key: `${row.code}-${row.name}`,
            label: row.name,
            meta: `${row.transactions} operaciones · ${row.affectsCash ? "Efectivo" : "Digital / banco"}`,
            amount: f.money(row.netAmount),
            sharePercent: row.sharePercent,
            tone: row.affectsCash ? "brand" : "teal",
          }))}
        />
      </div>

      <section className="panel report-table-panel">
        <div className="report-table-toolbar">
          <Tabs items={tabs} value={tab} onChange={setTab} label="Vistas del informe de ventas"/>
        </div>

        {tab === "byDay" && (
          <>
            <DataTable label="Ventas por día" className="report-data-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th className="num">Pedidos</th>
                  <th className="num">Cobro bruto</th>
                  <th className="num">Devoluciones</th>
                  <th className="num">Venta neta</th>
                  <th className="num">Propinas</th>
                  <th className="num">Ticket promedio</th>
                </tr>
              </thead>
              <tbody>
                {daysPage.rows.map((row) => (
                  <tr key={row.date}>
                    <td className="report-primary-cell">{f.day(row.date)}</td>
                    <td className="num">{row.orders}</td>
                    <td className="num">{f.money(row.grossCollected)}</td>
                    <td className="num">{f.money(row.refunds)}</td>
                    <td className="num report-amount-strong">{f.money(row.salesNet)}</td>
                    <td className="num">{f.money(row.tips)}</td>
                    <td className="num">{f.money(row.averageTicket)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <Pagination {...daysPage.pagination}/>
          </>
        )}

        {tab === "byMethod" && (
          <>
            <DataTable label="Cobros por medio de pago" className="report-data-table">
              <thead>
                <tr>
                  <th>Medio de pago</th>
                  <th>Tipo</th>
                  <th className="num">Operaciones</th>
                  <th className="num">Cobrado</th>
                  <th className="num">Devoluciones</th>
                  <th className="num">Neto</th>
                  <th className="num">Propinas</th>
                  <th className="num">Participación</th>
                </tr>
              </thead>
              <tbody>
                {methodsPage.rows.map((row) => (
                  <tr key={`${row.code}-${row.name}`}>
                    <td className="report-primary-cell">{row.name}</td>
                    <td>
                      <Tag icon={row.affectsCash ? "cash" : "payment"}>
                        {row.affectsCash ? "Efectivo" : "Digital / banco"}
                      </Tag>
                    </td>
                    <td className="num">{row.transactions}</td>
                    <td className="num">{f.money(row.grossCollected)}</td>
                    <td className="num">{f.money(row.refunds)}</td>
                    <td className="num report-amount-strong">{f.money(row.netAmount)}</td>
                    <td className="num">{f.money(row.tips)}</td>
                    <td className="num">{f.percent(row.sharePercent)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <Pagination {...methodsPage.pagination}/>
          </>
        )}

        {tab === "byChannel" && (
          <>
            <DataTable label="Ventas por tipo de atención" className="report-data-table">
              <thead>
                <tr>
                  <th>Tipo de atención</th>
                  <th className="num">Pedidos</th>
                  <th className="num">Venta neta</th>
                  <th className="num">Ticket promedio</th>
                  <th className="num">Participación</th>
                </tr>
              </thead>
              <tbody>
                {channelsPage.rows.map((row) => (
                  <tr key={row.value}>
                    <td className="report-primary-cell">{row.label}</td>
                    <td className="num">{row.orders}</td>
                    <td className="num report-amount-strong">{f.money(row.salesNet)}</td>
                    <td className="num">{f.money(row.averageTicket)}</td>
                    <td className="num">{f.percent(row.sharePercent)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <Pagination {...channelsPage.pagination}/>
          </>
        )}
      </section>
    </div>
  );
}

/* 2. PRODUCTOS Y CATEGORÍAS */
function ProductsReportView({report, meta}: {report: ProductsReport; meta: ReportMeta}) {
  const f = createReportFormatters(meta);
  const [tab, setTab] = useState<"products" | "categories">("products");
  const resetKey = `${meta.from}-${meta.to}-${meta.channel ?? ""}-${tab}`;
  const productsPage = useClientPagination(report.products, resetKey, 10);
  const categoriesPage = useClientPagination(report.categories, resetKey, 10);

  if (report.products.length === 0) {
    return (
      <section className="panel report-empty-panel">
        <EmptyState
          icon="dish"
          title="Sin productos vendidos en el periodo"
          text="No hay pedidos cobrados con productos en este rango de fechas."
        />
      </section>
    );
  }

  const tabs: TabItem<"products" | "categories">[] = [
    {value: "products", label: "Ranking de productos", shortLabel: "Productos", icon: "dish", count: report.products.length},
    {value: "categories", label: "Por categoría", shortLabel: "Categorías", icon: "layers", count: report.categories.length},
  ];

  return (
    <div className="report-content-stack">
      <div className="report-kpi-grid">
        <StatCard
          icon="sales"
          tone="primary"
          label="Ingresos por productos"
          value={f.money(report.summary.totalRevenue)}
          meta="Pedidos pagados en el periodo"
        />
        <StatCard
          icon="dish"
          tone="brand"
          label="Unidades vendidas"
          value={f.qty(report.summary.totalUnits)}
          meta="Total de ítems despachados"
        />
        <StatCard
          icon="combo"
          tone="indigo"
          label="Productos vendidos"
          value={report.summary.distinctProducts}
          meta="Platos, bebidas y combos con rotación"
        />
        <StatCard
          icon="layers"
          tone="teal"
          label="Categorías activas"
          value={report.summary.distinctCategories}
          meta="Familias con participación"
        />
      </div>

      <div className="report-split-grid">
        <BreakdownCard
          title="Top 6 productos por ingreso"
          icon="dish"
          tone="brand"
          emptyTitle="Sin productos"
          emptyText="No hay datos para graficar."
          items={report.products.slice(0, 6).map((row) => ({
            key: `${row.productId}-${row.name}`,
            label: row.name,
            meta: `${row.categoryName} · ${f.qty(row.quantity)} u.`,
            amount: f.money(row.revenue),
            sharePercent: row.sharePercent,
            tone: "brand",
          }))}
        />
        <BreakdownCard
          title="Participación por categoría"
          icon="layers"
          tone="primary"
          emptyTitle="Sin categorías"
          emptyText="No hay datos para graficar."
          items={report.categories.slice(0, 6).map((row) => ({
            key: row.categoryName,
            label: row.categoryName,
            meta: `${row.productsCount} productos · ${f.qty(row.quantity)} u.`,
            amount: f.money(row.revenue),
            sharePercent: row.sharePercent,
            tone: "primary",
          }))}
        />
      </div>

      <section className="panel report-table-panel">
        <div className="report-table-toolbar">
          <Tabs items={tabs} value={tab} onChange={setTab} label="Vistas del informe de productos"/>
        </div>

        {tab === "products" ? (
          <>
            <DataTable label="Ranking de productos vendidos" className="report-data-table">
              <thead>
                <tr>
                  <th>Producto</th>
                  <th>Categoría</th>
                  <th className="num">Unidades</th>
                  <th className="num">Pedidos</th>
                  <th className="num">Precio prom.</th>
                  <th className="num">Importe</th>
                  <th className="num">Participación</th>
                </tr>
              </thead>
              <tbody>
                {productsPage.rows.map((row) => (
                  <tr key={`${row.productId}-${row.name}`}>
                    <td className="report-primary-cell">{row.name}</td>
                    <td>
                      <Tag>{row.categoryName}</Tag>
                    </td>
                    <td className="num">{f.qty(row.quantity)}</td>
                    <td className="num">{row.orders}</td>
                    <td className="num">{f.money(row.averagePrice)}</td>
                    <td className="num report-amount-strong">{f.money(row.revenue)}</td>
                    <td className="num">{f.percent(row.sharePercent)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <Pagination {...productsPage.pagination}/>
          </>
        ) : (
          <>
            <DataTable label="Ventas por categoría" className="report-data-table">
              <thead>
                <tr>
                  <th>Categoría</th>
                  <th className="num">Productos</th>
                  <th className="num">Unidades</th>
                  <th className="num">Importe</th>
                  <th className="num">Participación</th>
                </tr>
              </thead>
              <tbody>
                {categoriesPage.rows.map((row) => (
                  <tr key={row.categoryName}>
                    <td className="report-primary-cell">{row.categoryName}</td>
                    <td className="num">{row.productsCount}</td>
                    <td className="num">{f.qty(row.quantity)}</td>
                    <td className="num report-amount-strong">{f.money(row.revenue)}</td>
                    <td className="num">{f.percent(row.sharePercent)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <Pagination {...categoriesPage.pagination}/>
          </>
        )}
      </section>
    </div>
  );
}

/* 3. MOZOS Y ATENCIÓN */
function WaitersReportView({report, meta}: {report: WaitersReport; meta: ReportMeta}) {
  const f = createReportFormatters(meta);
  const page = useClientPagination(report.items, `${meta.from}-${meta.to}-${meta.channel ?? ""}`, 10);

  if (report.items.length === 0) {
    return (
      <section className="panel report-empty-panel">
        <EmptyState
          icon="userCheck"
          title="Sin actividad de atención en el periodo"
          text="No se encontraron pedidos cobrados ni anulados asociados a colaboradores en este rango."
        />
      </section>
    );
  }

  return (
    <div className="report-content-stack">
      <div className="report-kpi-grid">
        <StatCard
          icon="sales"
          tone="primary"
          label="Ventas atendidas"
          value={f.money(report.summary.totalSales)}
          meta={`${report.summary.totalOrders} pedidos cobrados`}
        />
        <StatCard
          icon="receipt"
          tone="brand"
          label="Ticket promedio"
          value={f.money(report.summary.averageTicket)}
          meta="Promedio por pedido atendido"
        />
        <StatCard
          icon="cash"
          tone="teal"
          label="Propinas registradas"
          value={f.money(report.summary.totalTips)}
          meta="Separadas del consumo"
        />
        <StatCard
          icon="users"
          tone="indigo"
          label="Personal con ventas"
          value={report.summary.activeStaff}
          meta="Mozos y operadores activos"
        />
      </div>

      <BreakdownCard
        title="Participación en ventas por colaborador"
        icon="userCheck"
        tone="indigo"
        emptyTitle="Sin datos"
        emptyText="No hay ventas atribuidas en el periodo."
        items={report.items.slice(0, 8).map((row) => ({
          key: `${row.userId}-${row.name}`,
          label: row.name,
          meta: `${row.orders} pedidos · Ticket ${f.money(row.averageTicket)}`,
          amount: f.money(row.salesNet),
          sharePercent: row.sharePercent,
          tone: "primary",
        }))}
      />

      <section className="panel report-table-panel">
        <DataTable label="Rendimiento por mozo o colaborador" className="report-data-table">
          <thead>
            <tr>
              <th>Colaborador</th>
              <th className="num">Pedidos</th>
              <th className="num">Venta neta</th>
              <th className="num">Ticket promedio</th>
              <th className="num">Propinas</th>
              <th className="num">Anulados</th>
              <th className="num">Participación</th>
            </tr>
          </thead>
          <tbody>
            {page.rows.map((row) => (
              <tr key={`${row.userId}-${row.name}`}>
                <td className="report-primary-cell">{row.name}</td>
                <td className="num">{row.orders}</td>
                <td className="num report-amount-strong">{f.money(row.salesNet)}</td>
                <td className="num">{f.money(row.averageTicket)}</td>
                <td className="num">{f.money(row.tips)}</td>
                <td className="num">
                  {row.cancelledOrders > 0 ? (
                    <Status tone="red">{row.cancelledOrders}</Status>
                  ) : (
                    "0"
                  )}
                </td>
                <td className="num">{f.percent(row.sharePercent)}</td>
              </tr>
            ))}
          </tbody>
        </DataTable>
        <Pagination {...page.pagination}/>
      </section>
    </div>
  );
}

/* 4. CAJA, TURNOS Y GASTOS */
function CashReportView({report, meta}: {report: CashReport; meta: ReportMeta}) {
  const f = createReportFormatters(meta);
  const [tab, setTab] = useState<"shifts" | "expenses">("shifts");
  const resetKey = `${meta.from}-${meta.to}-${tab}`;
  const shiftsPage = useClientPagination(report.shifts, resetKey, 10);
  const expensesPage = useClientPagination(report.expenses, resetKey, 10);
  const showExpected = report.summary.cashExpectedVisible;

  const hasData = report.shifts.length > 0 || report.expenses.length > 0;
  if (!hasData) {
    return (
      <section className="panel report-empty-panel">
        <EmptyState
          icon="cashShift"
          title="Sin turnos ni gastos en el periodo"
          text="No se registraron turnos de caja ni egresos operativos en el rango de fechas elegido."
        />
      </section>
    );
  }

  const tabs: TabItem<"shifts" | "expenses">[] = [
    {value: "shifts", label: "Turnos de caja", shortLabel: "Turnos", icon: "cashShift", count: report.shifts.length},
    ...(report.summary.expensesAvailable
      ? [{value: "expenses" as const, label: "Gastos operativos", shortLabel: "Gastos", icon: "wallet" as const, count: report.expenses.length}]
      : []),
  ];

  const varianceNum = report.summary.varianceTotal !== null ? Number(report.summary.varianceTotal) : 0;

  return (
    <div className="report-content-stack">
      {!showExpected && (
        <InlineNotice tone="info">
          Tu rol opera con cierre ciego: el saldo esperado y las diferencias de arqueo se ocultan en este informe.
        </InlineNotice>
      )}

      <div className="report-kpi-grid">
        <StatCard
          icon="cashShift"
          tone="teal"
          label="Turnos en periodo"
          value={report.summary.shiftsCount}
          meta={`${report.summary.closedShifts} cerrados · ${report.summary.openShifts} abiertos`}
        />
        <StatCard
          icon="cash"
          tone="primary"
          label="Contado total"
          value={f.money(report.summary.countedTotal)}
          meta={`Fondo inicial: ${f.money(report.summary.openingTotal)}`}
        />
        {showExpected && (
          <StatCard
            icon="checklist"
            tone={varianceNum < 0 ? "danger" : varianceNum > 0 ? "warning" : "brand"}
            label="Diferencia acumulada"
            value={f.money(report.summary.varianceTotal)}
            meta={`Esperado: ${f.money(report.summary.expectedTotal)}`}
          />
        )}
        {report.summary.expensesAvailable && (
          <StatCard
            icon="wallet"
            tone="warning"
            label="Gastos operativos"
            value={f.money(report.summary.expensesTotal)}
            meta={`${report.summary.expensesCount} registros activos`}
          />
        )}
      </div>

      {report.summary.expensesAvailable && report.expensesByCategory.length > 0 && (
        <BreakdownCard
          title="Gastos por categoría"
          icon="wallet"
          tone="warning"
          emptyTitle="Sin gastos registrados"
          emptyText="No se encontraron gastos en este periodo."
          items={report.expensesByCategory.map((row) => ({
            key: row.categoryName,
            label: row.categoryName,
            meta: `${row.count} registros`,
            amount: f.money(row.total),
            sharePercent: row.sharePercent,
            tone: "teal",
          }))}
        />
      )}

      <section className="panel report-table-panel">
        <div className="report-table-toolbar">
          <Tabs items={tabs} value={tab} onChange={setTab} label="Secciones de caja y gastos"/>
        </div>

        {tab === "shifts" ? (
          report.shifts.length === 0 ? (
            <EmptyState icon="cashShift" title="Sin turnos en el rango" text="No se abrieron turnos de caja en estas fechas."/>
          ) : (
            <>
              <DataTable label="Turnos de caja del periodo" className="report-data-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Caja y encargado</th>
                    <th>Estado</th>
                    <th className="num">Apertura</th>
                    <th className="num">Ingresos</th>
                    <th className="num">Egresos</th>
                    {showExpected && <th className="num">Esperado</th>}
                    <th className="num">Contado</th>
                    {showExpected && <th className="num">Diferencia</th>}
                  </tr>
                </thead>
                <tbody>
                  {shiftsPage.rows.map((row) => {
                    const variance = row.varianceAmount !== null ? Number(row.varianceAmount) : 0;
                    return (
                      <tr key={row.id}>
                        <td className="report-primary-cell">{f.day(row.businessDate)}</td>
                        <td>
                          <div className="report-stacked-cell">
                            <strong>{row.registerName}</strong>
                            <span>{row.openedByName}</span>
                          </div>
                        </td>
                        <td>
                          <Status tone={row.status === "open" ? "blue" : "green"}>
                            {shiftStatusLabel(row.status)}
                          </Status>
                        </td>
                        <td className="num">{f.money(row.openingAmount)}</td>
                        <td className="num">{f.money(row.incomeAmount)}</td>
                        <td className="num">{f.money(row.expenseAmount)}</td>
                        {showExpected && <td className="num">{f.money(row.expectedAmount)}</td>}
                        <td className="num report-amount-strong">{f.money(row.countedAmount)}</td>
                        {showExpected && (
                          <td className="num">
                            {row.varianceAmount === null ? (
                              "—"
                            ) : (
                              <Status tone={variance === 0 ? "green" : variance < 0 ? "red" : "orange"}>
                                {f.money(row.varianceAmount)}
                              </Status>
                            )}
                          </td>
                        )}
                      </tr>
                    );
                  })}
                </tbody>
              </DataTable>
              <Pagination {...shiftsPage.pagination}/>
            </>
          )
        ) : report.expenses.length === 0 ? (
          <EmptyState icon="wallet" title="Sin gastos registrados" text="No hay egresos operativos activos en el rango seleccionado."/>
        ) : (
          <>
            <DataTable label="Detalle de gastos operativos" className="report-data-table">
              <thead>
                <tr>
                  <th>Fecha</th>
                  <th>Categoría</th>
                  <th>Descripción</th>
                  <th>Medio de pago</th>
                  <th>Registrado por</th>
                  <th className="num">Importe</th>
                </tr>
              </thead>
              <tbody>
                {expensesPage.rows.map((row) => (
                  <tr key={row.id}>
                    <td className="report-primary-cell">{f.day(row.businessDate)}</td>
                    <td>
                      <Tag>{row.categoryName}</Tag>
                    </td>
                    <td>{row.description}</td>
                    <td>{row.paymentMethodName}</td>
                    <td>{row.createdByName}</td>
                    <td className="num report-amount-strong">{f.money(row.amount)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
            <Pagination {...expensesPage.pagination}/>
          </>
        )}
      </section>
    </div>
  );
}

/* 5. ANULACIONES Y DEVOLUCIONES */
function CancellationsReportView({report, meta}: {report: CancellationsReport; meta: ReportMeta}) {
  const f = createReportFormatters(meta);
  const [tab, setTab] = useState<"orders" | "refunds" | "voided">("orders");
  const resetKey = `${meta.from}-${meta.to}-${meta.channel ?? ""}-${tab}`;
  const ordersPage = useClientPagination(report.cancelledOrders, resetKey, 10);
  const refundsPage = useClientPagination(report.refunds, resetKey, 10);
  const voidedPage = useClientPagination(report.voidedExpenses, resetKey, 10);

  const hasData =
    report.cancelledOrders.length > 0 ||
    report.refunds.length > 0 ||
    report.voidedExpenses.length > 0;

  if (!hasData) {
    return (
      <section className="panel report-empty-panel">
        <EmptyState
          icon="circleCheck"
          title="Sin anulaciones ni devoluciones"
          text="No se registraron pedidos cancelados, devoluciones de cobro ni gastos anulados en el periodo."
        />
      </section>
    );
  }

  const tabs: TabItem<"orders" | "refunds" | "voided">[] = [
    {value: "orders", label: "Pedidos anulados", shortLabel: "Pedidos", icon: "cancel", count: report.cancelledOrders.length},
    {value: "refunds", label: "Devoluciones de pago", shortLabel: "Devoluciones", icon: "undo", count: report.refunds.length},
    ...(report.summary.expensesAvailable
      ? [{value: "voided" as const, label: "Gastos anulados", shortLabel: "Gastos", icon: "wallet" as const, count: report.voidedExpenses.length}]
      : []),
  ];

  return (
    <div className="report-content-stack">
      <div className="report-kpi-grid">
        <StatCard
          icon="cancel"
          tone="danger"
          label="Pedidos anulados"
          value={report.summary.cancelledOrdersCount}
          meta={`Importe anulado: ${f.money(report.summary.cancelledOrdersTotal)}`}
        />
        <StatCard
          icon="undo"
          tone="warning"
          label="Devoluciones de cobro"
          value={report.summary.refundsCount}
          meta={`Importe devuelto: ${f.money(report.summary.refundsTotal)}`}
        />
        {report.summary.expensesAvailable && (
          <StatCard
            icon="wallet"
            tone="neutral"
            label="Gastos anulados"
            value={report.summary.voidedExpensesCount}
            meta={`Importe: ${f.money(report.summary.voidedExpensesTotal)}`}
          />
        )}
      </div>

      <section className="panel report-table-panel">
        <div className="report-table-toolbar">
          <Tabs items={tabs} value={tab} onChange={setTab} label="Detalle de anulaciones y devoluciones"/>
        </div>

        {tab === "orders" && (
          report.cancelledOrders.length === 0 ? (
            <EmptyState icon="circleCheck" title="Sin pedidos anulados" text="No hubo cancelaciones de pedidos en este periodo."/>
          ) : (
            <>
              <DataTable label="Pedidos anulados" className="report-data-table">
                <thead>
                  <tr>
                    <th>Pedido</th>
                    <th>Fecha</th>
                    <th>Tipo de atención</th>
                    <th>Cliente / mesa</th>
                    <th>Atendido por</th>
                    <th className="num">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {ordersPage.rows.map((row) => (
                    <tr key={row.id}>
                      <td className="report-primary-cell">{row.orderCode}</td>
                      <td>{f.dateTime(row.updatedAt)}</td>
                      <td>
                        <Tag>{row.channelLabel}</Tag>
                      </td>
                      <td>
                        {row.tableName ? `${row.customerName} · ${row.tableName}` : row.customerName}
                      </td>
                      <td>{row.waiterName || "Sin asignar"}</td>
                      <td className="num report-amount-strong">{f.money(row.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              <Pagination {...ordersPage.pagination}/>
            </>
          )
        )}

        {tab === "refunds" && (
          report.refunds.length === 0 ? (
            <EmptyState icon="circleCheck" title="Sin devoluciones" text="No se registraron reversos de pagos en este periodo."/>
          ) : (
            <>
              <DataTable label="Devoluciones de cobros" className="report-data-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Pedido</th>
                    <th>Medio de pago</th>
                    <th>Motivo</th>
                    <th>Registrado por</th>
                    <th className="num">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {refundsPage.rows.map((row) => (
                    <tr key={row.id}>
                      <td className="report-primary-cell">{f.dateTime(row.createdAt)}</td>
                      <td>{row.orderCode}</td>
                      <td>
                        <Tag icon="payment">{row.methodName}</Tag>
                      </td>
                      <td>{row.note ? `${row.reason} — ${row.note}` : row.reason}</td>
                      <td>{row.createdByName}</td>
                      <td className="num report-amount-strong">{f.money(row.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              <Pagination {...refundsPage.pagination}/>
            </>
          )
        )}

        {tab === "voided" && (
          report.voidedExpenses.length === 0 ? (
            <EmptyState icon="circleCheck" title="Sin gastos anulados" text="No hubo anulaciones de gastos en este periodo."/>
          ) : (
            <>
              <DataTable label="Gastos anulados" className="report-data-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Categoría</th>
                    <th>Descripción</th>
                    <th>Motivo de anulación</th>
                    <th>Anulado por</th>
                    <th className="num">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {voidedPage.rows.map((row) => (
                    <tr key={row.id}>
                      <td className="report-primary-cell">{f.day(row.businessDate)}</td>
                      <td>
                        <Tag>{row.categoryName}</Tag>
                      </td>
                      <td>{row.description}</td>
                      <td>{row.voidReason || "Sin motivo"}</td>
                      <td>{row.voidedByName}</td>
                      <td className="num report-amount-strong">{f.money(row.amount)}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              <Pagination {...voidedPage.pagination}/>
            </>
          )
        )}
      </section>
    </div>
  );
}

/* 6. INVENTARIO Y COMPRAS */
function InventoryReportView({report, meta}: {report: InventoryReport; meta: ReportMeta}) {
  const f = createReportFormatters(meta);
  const defaultTab = report.summary.inventoryAvailable ? "valuation" : "purchases";
  const [tab, setTab] = useState<"valuation" | "adjustments" | "kitchenLosses" | "purchases">(defaultTab);
  const effectiveTab =
    tab === "purchases" && !report.summary.purchasesAvailable
      ? "valuation"
      : tab !== "purchases" && !report.summary.inventoryAvailable
        ? "purchases"
        : tab;

  const kitchenLosses = report.kitchenLosses ?? [];
  const resetKey = `${meta.from}-${meta.to}-${effectiveTab}`;
  const valuationPage = useClientPagination(report.valuation, resetKey, 10);
  const adjustmentsPage = useClientPagination(report.adjustments, resetKey, 10);
  const kitchenLossesPage = useClientPagination(kitchenLosses, resetKey, 10);
  const purchasesPage = useClientPagination(report.purchases, resetKey, 10);

  const tabs: TabItem<"valuation" | "adjustments" | "kitchenLosses" | "purchases">[] = [
    ...(report.summary.inventoryAvailable
      ? [
          {value: "valuation" as const, label: "Valorización de stock", shortLabel: "Stock", icon: "stock" as const, count: report.valuation.length},
          {value: "adjustments" as const, label: "Ajustes y mermas", shortLabel: "Ajustes", icon: "transfer" as const, count: report.adjustments.length},
          {value: "kitchenLosses" as const, label: "Pérdidas de cocina", shortLabel: "Cocina", icon: "flame" as const, count: kitchenLosses.length},
        ]
      : []),
    ...(report.summary.purchasesAvailable
      ? [{value: "purchases" as const, label: "Órdenes de compra", shortLabel: "Compras", icon: "cart" as const, count: report.purchases.length}]
      : []),
  ];

  const stockTone = (status: string) => {
    const normalized = status.toLowerCase();
    return normalized === "out" || normalized === "out_of_stock"
      ? "red"
      : normalized === "low" || normalized === "low_stock"
        ? "orange"
        : "green";
  };

  const purchaseTone = (status: string) => {
    switch (status.toLowerCase()) {
      case "received":
        return "green";
      case "approved":
      case "partial":
      case "partially_received":
        return "blue";
      case "cancelled":
        return "red";
      default:
        return "orange";
    }
  };

  return (
    <div className="report-content-stack">
      <div className="report-kpi-grid">
        {report.summary.inventoryAvailable && (
          <>
            <StatCard
              icon="stock"
              tone="primary"
              label="Valorización actual"
              value={f.money(report.summary.stockValuation)}
              meta={`${report.summary.stockItemsCount} artículos activos`}
            />
            <StatCard
              icon="alert"
              tone={report.summary.outOfStockCount + report.summary.lowStockCount > 0 ? "warning" : "brand"}
              attention={report.summary.outOfStockCount > 0}
              label="Alertas de stock"
              value={report.summary.outOfStockCount + report.summary.lowStockCount}
              meta={`${report.summary.outOfStockCount} sin stock · ${report.summary.lowStockCount} stock bajo`}
            />
            <StatCard
              icon="transfer"
              tone="danger"
              label="Ajustes y mermas"
              value={report.summary.wasteCount}
              meta={`Impacto neto: ${f.money(report.summary.wasteValue)}`}
            />
            <StatCard
              icon="flame"
              tone="danger"
              label="Merma de cocina"
              value={f.money(report.summary.kitchenWasteValue ?? "0")}
              meta={`${report.summary.kitchenWastePortions ?? 0} porciones en lotes cerrados`}
            />
            <StatCard
              icon="users"
              tone="indigo"
              label="Consumo de personal"
              value={f.money(report.summary.kitchenStaffValue ?? "0")}
              meta={`${report.summary.kitchenStaffPortions ?? 0} porciones en lotes cerrados`}
            />
          </>
        )}
        {report.summary.purchasesAvailable && (
          <StatCard
            icon="cart"
            tone="brand"
            label="Compras del periodo"
            value={f.money(report.summary.purchasesTotal)}
            meta={`${report.summary.purchasesCount} órdenes registradas`}
          />
        )}
      </div>

      {report.summary.purchasesAvailable && report.purchasesBySupplier.length > 0 && (
        <BreakdownCard
          title="Compras por proveedor"
          icon="cart"
          tone="brand"
          emptyTitle="Sin compras en el periodo"
          emptyText="No se registraron órdenes de compra en estas fechas."
          items={report.purchasesBySupplier.map((row) => ({
            key: row.supplierName,
            label: row.supplierName,
            meta: `${row.ordersCount} órdenes · ${row.receivedCount} recibidas`,
            amount: f.money(row.totalAmount),
            sharePercent: row.sharePercent,
            tone: "brand",
          }))}
        />
      )}

      <section className="panel report-table-panel">
        <div className="report-table-toolbar">
          <Tabs items={tabs} value={effectiveTab} onChange={setTab} label="Vistas de inventario y compras"/>
        </div>

        {effectiveTab === "valuation" && (
          report.valuation.length === 0 ? (
            <EmptyState icon="stock" title="Sin artículos en inventario" text="No hay artículos activos configurados en el local."/>
          ) : (
            <>
              <DataTable label="Valorización de inventario actual" className="report-data-table">
                <thead>
                  <tr>
                    <th>Artículo</th>
                    <th>Unidad</th>
                    <th className="num">Stock actual</th>
                    <th className="num">Mínimo</th>
                    <th className="num">Costo promedio</th>
                    <th className="num">Valor total</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {valuationPage.rows.map((row) => (
                    <tr key={row.itemId}>
                      <td className="report-primary-cell">{row.name}</td>
                      <td>
                        <Tag>{row.unitName}</Tag>
                      </td>
                      <td className="num">{f.qty(row.quantity)}</td>
                      <td className="num">{f.qty(row.minimumStock)}</td>
                      <td className="num">{f.money(row.averageUnitCost)}</td>
                      <td className="num report-amount-strong">{f.money(row.totalValue)}</td>
                      <td>
                        <Status tone={stockTone(row.status)}>{stockStatusLabel(row.status)}</Status>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              <Pagination {...valuationPage.pagination}/>
            </>
          )
        )}

        {effectiveTab === "adjustments" && (
          report.adjustments.length === 0 ? (
            <EmptyState icon="circleCheck" title="Sin ajustes ni mermas" text="No se registraron ajustes manuales de inventario en este rango."/>
          ) : (
            <>
              <DataTable label="Ajustes y mermas del periodo" className="report-data-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Artículo</th>
                    <th>Tipo</th>
                    <th>Motivo</th>
                    <th className="num">Variación</th>
                    <th className="num">Impacto</th>
                    <th>Responsable</th>
                  </tr>
                </thead>
                <tbody>
                  {adjustmentsPage.rows.map((row) => (
                    <tr key={row.id}>
                      <td className="report-primary-cell">{f.dateTime(row.createdAt)}</td>
                      <td>{row.itemName}</td>
                      <td>
                        <Tag>{adjustmentMovementLabel(row.movementType)}</Tag>
                      </td>
                      <td>{row.observation ? `${row.reasonLabel} — ${row.observation}` : row.reasonLabel}</td>
                      <td className="num">
                        {f.qty(row.quantityDelta)} {row.unitName}
                      </td>
                      <td className="num report-amount-strong">{f.money(row.valueDelta)}</td>
                      <td>{row.createdByName}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              <Pagination {...adjustmentsPage.pagination}/>
            </>
          )
        )}

        {effectiveTab === "kitchenLosses" && (
          kitchenLosses.length === 0 ? (
            <EmptyState
              icon="circleCheck"
              title="Sin pérdidas de cocina en el periodo"
              text="No se registraron mermas ni consumo de personal en lotes cerrados durante este rango."
            />
          ) : (
            <>
              <DataTable label="Pérdidas de cocina por plato" className="report-data-table">
                <thead>
                  <tr>
                    <th>Plato</th>
                    <th className="num">Lotes</th>
                    <th className="num">Preparadas</th>
                    <th className="num">Vendidas</th>
                    <th className="num">Merma</th>
                    <th className="num">Valor merma</th>
                    <th className="num">Personal</th>
                    <th className="num">Valor personal</th>
                    <th className="num">Total</th>
                  </tr>
                </thead>
                <tbody>
                  {kitchenLossesPage.rows.map((row) => (
                    <tr key={row.productId}>
                      <td className="report-primary-cell">{row.productName}</td>
                      <td className="num">{row.batchesCount}</td>
                      <td className="num">{row.preparedPortions}</td>
                      <td className="num">{row.soldPortions}</td>
                      <td className="num">{row.wastePortions}</td>
                      <td className="num">{f.money(row.wasteValue)}</td>
                      <td className="num">{row.staffPortions}</td>
                      <td className="num">{f.money(row.staffValue)}</td>
                      <td className="num report-amount-strong">{f.money(row.totalLossValue)}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              <Pagination {...kitchenLossesPage.pagination}/>
            </>
          )
        )}

        {effectiveTab === "purchases" && (
          report.purchases.length === 0 ? (
            <EmptyState icon="cart" title="Sin compras en el periodo" text="No se registraron órdenes de compra en las fechas elegidas."/>
          ) : (
            <>
              <DataTable label="Órdenes de compra del periodo" className="report-data-table">
                <thead>
                  <tr>
                    <th>Fecha</th>
                    <th>Proveedor</th>
                    <th className="num">Ítems</th>
                    <th>Entrega estimada</th>
                    <th>Estado</th>
                    <th className="num">Importe</th>
                  </tr>
                </thead>
                <tbody>
                  {purchasesPage.rows.map((row) => (
                    <tr key={row.id}>
                      <td className="report-primary-cell">{f.dateTime(row.createdAt)}</td>
                      <td>{row.supplierName}</td>
                      <td className="num">{row.itemCount}</td>
                      <td>{row.expectedAt ? f.day(row.expectedAt) : "—"}</td>
                      <td>
                        <Status tone={purchaseTone(row.status)}>{purchaseStatusLabel(row.status)}</Status>
                      </td>
                      <td className="num report-amount-strong">{f.money(row.total)}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              <Pagination {...purchasesPage.pagination}/>
            </>
          )
        )}
      </section>
    </div>
  );
}

/* 7. CLIENTES Y COMPROBANTES FISCALES */
function CustomersFiscalReportView({report, meta}: {report: CustomersFiscalReport; meta: ReportMeta}) {
  const f = createReportFormatters(meta);
  const defaultTab = report.summary.customersAvailable ? "customers" : "fiscalDocs";
  const [tab, setTab] = useState<"customers" | "fiscalSummary" | "fiscalDocs">(defaultTab);
  const effectiveTab =
    tab === "customers" && !report.summary.customersAvailable
      ? "fiscalDocs"
      : tab !== "customers" && !report.summary.fiscalAvailable
        ? "customers"
        : tab;

  const resetKey = `${meta.from}-${meta.to}-${effectiveTab}`;
  const customersPage = useClientPagination(report.topCustomers, resetKey, 10);
  const fiscalPage = useClientPagination(report.fiscalDocuments, resetKey, 10);

  const tabs: TabItem<"customers" | "fiscalSummary" | "fiscalDocs">[] = [
    ...(report.summary.customersAvailable
      ? [{value: "customers" as const, label: "Principales clientes", shortLabel: "Clientes", icon: "user" as const, count: report.topCustomers.length}]
      : []),
    ...(report.summary.fiscalAvailable
      ? [
          {value: "fiscalSummary" as const, label: "Resumen de comprobantes", shortLabel: "Resumen", icon: "tax" as const, count: report.fiscalByType.length},
          {value: "fiscalDocs" as const, label: "Comprobantes emitidos", shortLabel: "Comprobantes", icon: "receipt" as const, count: report.fiscalDocuments.length},
        ]
      : []),
  ];

  const fiscalTone = (status: string) => {
    switch (status.toLowerCase()) {
      case "accepted":
        return "green";
      case "pending":
      case "sending":
      case "observed":
        return "orange";
      case "rejected":
      case "error":
      case "cancelled":
      case "voided":
        return "red";
      default:
        return "gray";
    }
  };

  return (
    <div className="report-content-stack">
      <div className="report-kpi-grid">
        {report.summary.customersAvailable && (
          <>
            <StatCard
              icon="user"
              tone="digital"
              label="Clientes activos"
              value={report.summary.activeCustomersInPeriod}
              meta={`${report.summary.repeatCustomersInPeriod} recurrentes en el periodo`}
            />
            <StatCard
              icon="sales"
              tone="primary"
              label="Consumo identificado"
              value={f.money(report.summary.identifiedSalesTotal)}
              meta="Pedidos con cliente registrado"
            />
          </>
        )}
        {report.summary.fiscalAvailable && (
          <>
            <StatCard
              icon="receipt"
              tone="brand"
              label="Comprobantes emitidos"
              value={report.summary.fiscalCount}
              meta={`${report.summary.receiptsCount} boletas · ${report.summary.invoicesCount} facturas`}
            />
            <StatCard
              icon="tax"
              tone="teal"
              label="Total facturado"
              value={f.money(report.summary.fiscalGrandTotal)}
              meta={`Base ${f.money(report.summary.fiscalNetTotal)} · IGV ${f.money(report.summary.fiscalTaxTotal)}`}
            />
          </>
        )}
      </div>

      <section className="panel report-table-panel">
        <div className="report-table-toolbar">
          <Tabs items={tabs} value={effectiveTab} onChange={setTab} label="Vistas de clientes y comprobantes"/>
        </div>

        {effectiveTab === "customers" && (
          report.topCustomers.length === 0 ? (
            <EmptyState icon="user" title="Sin compras de clientes registrados" text="Los clientes aparecerán aquí cuando sus pedidos cobrados estén asociados a su perfil."/>
          ) : (
            <>
              <DataTable label="Principales clientes del periodo" className="report-data-table">
                <thead>
                  <tr>
                    <th>Cliente</th>
                    <th>Documento</th>
                    <th>Segmento</th>
                    <th className="num">Pedidos</th>
                    <th className="num">Consumo</th>
                    <th className="num">Ticket prom.</th>
                    <th className="num">Visitas hist.</th>
                    <th>Última compra</th>
                  </tr>
                </thead>
                <tbody>
                  {customersPage.rows.map((row) => (
                    <tr key={row.customerId}>
                      <td className="report-primary-cell">{row.displayName}</td>
                      <td>{row.documentLabel || "—"}</td>
                      <td>
                        <Tag>{customerSegmentLabel(row.segment)}</Tag>
                      </td>
                      <td className="num">{row.ordersInRange}</td>
                      <td className="num report-amount-strong">{f.money(row.spentInRange)}</td>
                      <td className="num">{f.money(row.averageTicket)}</td>
                      <td className="num">{row.totalVisits}</td>
                      <td>{f.dateTime(row.lastOrderAt)}</td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              <Pagination {...customersPage.pagination}/>
            </>
          )
        )}

        {effectiveTab === "fiscalSummary" && (
          report.fiscalByType.length === 0 ? (
            <EmptyState icon="tax" title="Sin comprobantes emitidos" text="No hay documentos fiscales emitidos en este rango de fechas."/>
          ) : (
            <DataTable label="Resumen por tipo de comprobante" className="report-data-table">
              <thead>
                <tr>
                  <th>Tipo de comprobante</th>
                  <th className="num">Emitidos</th>
                  <th className="num">Aceptados</th>
                  <th className="num">Pend. / Error</th>
                  <th className="num">Base imponible</th>
                  <th className="num">Impuestos</th>
                  <th className="num">Total</th>
                </tr>
              </thead>
              <tbody>
                {report.fiscalByType.map((row) => (
                  <tr key={row.documentType}>
                    <td className="report-primary-cell">{row.label}</td>
                    <td className="num">{row.count}</td>
                    <td className="num">{row.acceptedCount}</td>
                    <td className="num">{row.pendingOrErrorCount}</td>
                    <td className="num">{f.money(row.netTotal)}</td>
                    <td className="num">{f.money(row.taxTotal)}</td>
                    <td className="num report-amount-strong">{f.money(row.total)}</td>
                  </tr>
                ))}
              </tbody>
            </DataTable>
          )
        )}

        {effectiveTab === "fiscalDocs" && (
          report.fiscalDocuments.length === 0 ? (
            <EmptyState icon="receipt" title="Sin comprobantes electrónicos" text="No se emitieron boletas ni facturas en el periodo seleccionado."/>
          ) : (
            <>
              <DataTable label="Comprobantes electrónicos emitidos" className="report-data-table">
                <thead>
                  <tr>
                    <th>Comprobante</th>
                    <th>Tipo</th>
                    <th>Fecha</th>
                    <th>Pedido</th>
                    <th>Cliente</th>
                    <th className="num">Base</th>
                    <th className="num">Impuesto</th>
                    <th className="num">Total</th>
                    <th>Estado</th>
                  </tr>
                </thead>
                <tbody>
                  {fiscalPage.rows.map((row) => (
                    <tr key={row.id}>
                      <td className="report-primary-cell">{row.fullNumber}</td>
                      <td>
                        <Tag>{row.documentLabel}</Tag>
                      </td>
                      <td>{f.day(row.issueDate)}</td>
                      <td>{row.orderCode || "—"}</td>
                      <td>
                        <div className="report-stacked-cell">
                          <strong>{row.customerName}</strong>
                          {row.customerDocument && <span>{row.customerDocument}</span>}
                        </div>
                      </td>
                      <td className="num">{f.money(row.netTotal)}</td>
                      <td className="num">{f.money(row.taxTotal)}</td>
                      <td className="num report-amount-strong">{f.money(row.total)}</td>
                      <td>
                        <Status tone={fiscalTone(row.status)}>{fiscalStatusLabel(row.status)}</Status>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </DataTable>
              <Pagination {...fiscalPage.pagination}/>
            </>
          )
        )}
      </section>
    </div>
  );
}
