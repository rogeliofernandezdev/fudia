"use client";

import {useState} from "react";
import {DataTable, EmptyState, InlineNotice, Pagination, StatCard, Tabs} from "@/design-system";
import {useClientPagination} from "@/shared/hooks/use-client-pagination";
import {createReportFormatters} from "../domain/report-export";
import type {ProfitabilityReport, ReportMeta} from "../domain/types";

export function ProfitabilityReportView({report, meta}: {report: ProfitabilityReport; meta: ReportMeta}) {
  const f = createReportFormatters(meta);
  const [tab, setTab] = useState<"products" | "categories">("products");
  const page = useClientPagination(tab === "products" ? report.products : report.categories, `${meta.locationName}-${meta.from}-${meta.to}-${tab}`, 10);
  const s = report.summary;
  const percent = (value: number | null) => value == null ? "—" : f.percent(value);

  if (!report.products.length && Number(s.wasteCost) === 0 && Number(s.staffCost) === 0) {
    return <section className="panel report-empty-panel"><EmptyState icon="sales" title="Sin ventas para analizar" text="No hay pedidos totalmente cobrados ni devoluciones de esos pedidos en el periodo. Prueba con otras fechas."/></section>;
  }

  return <div className="report-content-stack">
    <div className="report-kpi-grid">
      <StatCard icon="sales" tone="primary" label="Ventas de productos" value={f.money(s.salesNet)} meta="Después de devoluciones · sin delivery ni propinas"/>
      <StatCard icon="stock" tone="teal" label="Costo registrado" value={s.costedLines ? f.money(s.recordedCost) : "—"} meta="Costo guardado al registrar cada producto"/>
      <StatCard icon="sales" tone="brand" label="Margen con costo conocido" value={f.money(s.grossMargin)} meta={s.marginPercent == null ? "Sin base suficiente para calcular el porcentaje" : `${percent(s.marginPercent)} sobre las ventas con costo`}/>
      <StatCard icon="dish" tone="indigo" label="Ventas sin costo" value={f.money(s.uncostedSales)} meta={`${s.uncostedLines} ${s.uncostedLines === 1 ? "línea" : "líneas"} sin costo histórico completo`}/>
    </div>

    {s.uncostedLines > 0 && <InlineNotice tone="warning" title="El margen cubre solo las ventas con costo conocido">
      Las ventas sin costo histórico se muestran aparte. Actualizar una receta o el inventario no completa los costos de ventas anteriores.
    </InlineNotice>}

    {s.productCount > report.products.length && <InlineNotice title="Ranking de productos">Se muestran los {report.products.length} productos con mayor margen conocido. Los totales y categorías incluyen todos los productos.</InlineNotice>}
    <section className="panel report-table-panel">
      <div className="report-table-toolbar"><Tabs label="Vistas de rentabilidad" value={tab} onChange={setTab} items={[
        {value: "products", label: "Por producto", icon: "dish"},
        {value: "categories", label: "Por categoría", icon: "layers"},
      ]}/></div>
      {page.rows.length ? <>
        <DataTable label={tab === "products" ? "Rentabilidad por producto" : "Rentabilidad por categoría"} className="report-data-table">
          <thead><tr><th>{tab === "products" ? "Producto" : "Categoría"}</th><th className="num">Unidades</th><th className="num">Venta neta</th><th className="num">Costo registrado</th><th className="num">Margen conocido</th><th className="num">Margen %</th><th className="num">Sin costo</th></tr></thead>
          <tbody>{page.rows.map((row, index) => <tr key={`${row.name}-${row.categoryName}-${index}`}>
            <td><div className="report-stacked-cell report-profitability-product"><strong>{row.name}</strong>{tab === "products" && <span>{row.categoryName}</span>}{row.uncostedLines > 0 && <span>Costo incompleto · {row.uncostedLines} {row.uncostedLines === 1 ? "línea" : "líneas"}</span>}</div></td>
            <td className="num">{f.qty(row.quantity)}</td><td className="num">{f.money(row.salesNet)}</td>
            <td className="num">{row.grossMargin == null ? "—" : f.money(row.recordedCost)}</td>
            <td className="num report-amount-strong">{f.money(row.grossMargin)}</td><td className="num">{percent(row.marginPercent)}</td><td className="num">{f.money(row.uncostedSales)}</td>
          </tr>)}</tbody>
        </DataTable><Pagination {...page.pagination}/>
      </> : <div className="report-empty-panel"><EmptyState icon="dish" title="Sin ventas de productos" text="En este periodo solo se registraron pérdidas de preparaciones."/></div>}
    </section>

    <div className="report-split-grid">
      <StatCard icon="undo" tone="teal" label="Devoluciones de productos" value={f.money(s.refunds)} meta="Reducen las ventas en la fecha de devolución"/>
      <StatCard icon="stock" tone="indigo" label="Merma de preparaciones" value={f.money(s.wasteCost)} meta={`Consumo del personal: ${f.money(s.staffCost)} · lotes cerrados en el periodo`}/>
    </div>
    <InlineNotice title="Cómo leer este informe">
      La venta se cuenta al completar el cobro del pedido. Los importes conservan los impuestos del precio de venta; el margen descuenta el costo de productos y no representa utilidad neta. Las devoluciones de dinero no revierten ese costo. Mermas y consumo del personal se muestran aparte, sin descontarlos nuevamente del margen.
    </InlineNotice>
  </div>;
}
