import {DataTable} from "@/design-system";
import {cashReportFormat} from "../domain/report-format";
import type {CashShiftReport} from "../domain/types";

export function CashBenefitReport({report}:{report:CashShiftReport}){
 const b=report.benefits,f=cashReportFormat(report);
 if(!b)return <p className="cash-report-empty">Este cierre histórico no incluye el desglose de beneficios.</p>;
 return <details className="cash-report-section" open>
  <summary>Descuentos y cortesías <span>{b.entries.length} registros</span></summary>
  <dl className="cash-report-amounts">
   <div><dt>Descuentos otorgados</dt><dd>{f.money(b.discounts)}</dd></div>
   <div><dt>Valor comercial de cortesías</dt><dd>{f.money(b.courtesies)}</dd></div>
   <div><dt>Gasto por cortesías · costo conocido</dt><dd>{f.money(b.knownCourtesyCost)}</dd></div>
  </dl>
  <p>El gasto corresponde al costo histórico de preparación. No es un cobro ni un egreso de efectivo y no se suma al arqueo.{b.unknownCostLines>0&&` Hay ${b.unknownCostLines} líneas sin costo histórico; el gasto mostrado es parcial.`}</p>
  {b.entries.length?<DataTable label="Beneficios del turno" containerClassName="cash-report-table">
   <thead><tr><th>Fecha / pedido</th><th>Beneficio / beneficiario</th><th>Productos</th><th>Registrado / autorizado por</th><th>Costo de cortesía</th><th>Importe concedido</th></tr></thead>
   <tbody>{b.entries.map(item=><tr key={item.id}>
    <td>{f.date(item.createdAt)}<small>{item.orderCode}</small></td>
    <td><b>{item.kind==="courtesy"?"Cortesía":`${item.groupName} · ${item.percentage} %`}</b><small>{item.beneficiaryName||item.reason}</small>{item.notes&&<small>{item.notes}</small>}{item.voided&&<small>Anulado · {item.voidReason}</small>}</td>
    <td>{item.lines.map(line=><small key={line.orderItemId}>{f.quantity(line.qty)} × {line.name}</small>)}</td>
    <td>{item.createdBy}{item.authorizedBy&&item.authorizedBy!==item.createdBy&&<small>Autorizó: {item.authorizedBy}</small>}</td>
    <td>{item.kind==="courtesy"?`${f.money(item.knownCost)}${item.unknownCostLines>0?" · Parcial":""}`:"—"}</td><td>{f.money(item.amount)}</td>
   </tr>)}</tbody>
  </DataTable>:<p>No se registraron beneficios en este turno.</p>}
 </details>;
}
