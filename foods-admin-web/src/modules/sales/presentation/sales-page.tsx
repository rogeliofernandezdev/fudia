"use client";
import "./sales.css";
import {useState} from "react";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import dynamic from "next/dynamic";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,DataTable,EmptyState,ErrorState,FormField,Input,PageHeader,Pagination,RowActionButton,SearchField,Select,Skeleton,StatCard,Tabs,Tag,type TabItem} from "@/design-system";
import {deliveredDocument,ticketNoticeFor} from "@/modules/einvoicing";
import {useFeedback,useMoney,useSession} from "@/providers";
import {getPOSCollectionAccess,refundPayment,type Payment,type RefundDraft} from "@/modules/operations/pos";
import {OrderChannel} from "@/modules/operations/orders";
import {formatRegionalCalendarDate,formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {getSaleDetail,listSales} from "../infrastructure/sales-api";
import type {Sale,SaleChannelOption,SaleDetail} from "../domain/types";
import {localToday,periodRange,salesPeriods,type DateRange,type SalesPeriod} from "../domain/sales-periods";
import {SaleDetailDialog} from "./sale-detail-dialog";
const PaymentTicketDialog=dynamic(()=>import("./payment-ticket-dialog").then(module=>module.PaymentTicketDialog),{ssr:false});
const RefundDialog=dynamic(()=>import("@/modules/operations/pos").then(module=>module.RefundDialog),{ssr:false});
const FiscalPrintDialog=dynamic(()=>import("@/modules/einvoicing").then(module=>module.FiscalPrintDialog),{ssr:false});

/** Inicial del cuadrito de la fila: el número de la mesa («Mesa 5» → 5) o la primera letra del cliente. */
const saleInitial=(name:string)=>name.match(/(\d+)\s*$/)?.[1]??name.trim().charAt(0).toLocaleUpperCase("es");
const periodTabs:TabItem<SalesPeriod>[]=salesPeriods.map(option=>({value:option.value,label:option.label,icon:"calendar"}));

export function SalesPage(){
  const{can,location,organization,user}=useSession();
  const qc=useQueryClient();
  const{notify}=useFeedback();
  // Las devoluciones de pedidos pagados se hacen aquí: Cobros solo lista lo que falta cobrar.
  const canRefund=can("cash.manage");
  const[q,setQ]=useState("");
  const debouncedQ=useDebouncedValue(q);
  const[page,setPage]=useState(1);
  const[size,setSize]=useState(10);
  const[detailId,setDetailId]=useState<string|null>(null);
  const[from,setFrom]=useState("");
  const[to,setTo]=useState("");
  const[ticket,setTicket]=useState<{orderId:string;paymentId?:string;notice?:string}|null>(null);
  const[period,setPeriod]=useState<SalesPeriod>("today");
  const[fiscal,setFiscal]=useState<{documentId:string;orderId:string;paymentId?:string}|null>(null);
  const[refundTarget,setRefundTarget]=useState<Payment|null>(null);
  const[channel,setChannel]=useState("");
  const[channelCatalog,setChannelCatalog]=useState<{scope:string;options:SaleChannelOption[]}>();
  const scope=`${organization?.id}:${location?.id}`;
  // Los periodos rápidos se recalculan con la fecha del local en cada render: al pasar la medianoche local, «Hoy» avanza solo.
  const range:DateRange=period==="custom"?{from,to}:periodRange(period,localToday(location?.timezone));
  const invalidRange=Boolean(range.from&&range.to&&range.from>range.to);
  const hasFilters=Boolean(q||channel||period!=="today");
  const sales=useQuery({queryKey:["sales",organization?.id,location?.id,debouncedQ,channel,range.from,range.to,page,size],queryFn:async context=>{
    const result=await listSales({q:debouncedQ,channel,page,pageSize:size,from:range.from,to:range.to},context?.signal);
    setChannelCatalog({scope,options:result.channelOptions??[]});
    return result;
  },enabled:!invalidRange,meta:{live:["payments"],poll:30000}});
  const channelOptions=sales.data?.channelOptions??(channelCatalog?.scope===scope?channelCatalog.options:[])??[];
  // Editar una fecha a mano parte del rango visible y pasa a «Personalizado».
  const custom=(next:Partial<DateRange>)=>{setFrom(next.from??range.from);setTo(next.to??range.to);setPeriod("custom");setPage(1)};
  const detail=useQuery({queryKey:["sale-detail",detailId],queryFn:()=>getSaleDetail(detailId!),enabled:Boolean(detailId),staleTime:0,meta:{live:["payments","orders"],poll:query=>(query.state.data as SaleDetail|undefined)?.order.completedAt?false:30000}});
  const money=useMoney();
  const cashAccess=useQuery({queryKey:["pos-cash-access",organization?.id,location?.id,user?.id],queryFn:getPOSCollectionAccess,enabled:canRefund&&Boolean(detailId),meta:{live:["cash"],poll:30000}});
  const refundShift=cashAccess.data?.canChooseShift?cashAccess.data.assignedShift:cashAccess.data?.shift;
  const refund=useMutation({
    mutationFn:({paymentId,draft,key}:{paymentId:string;draft:RefundDraft;key:string})=>refundPayment(paymentId,draft,key),
    onSuccess:()=>{
      setRefundTarget(null);
      void refreshQueriesAfterWrite(qc,["sales","sale-detail","pos-orders","pos-order","orders","order","cash-registers","cash-shift","cash-report","pos-cash-access","dashboard"].map(key=>[key]));
      notify({tone:"success",title:"Devolución registrada",message:"El saldo devuelto quedó pendiente en Cobros y el turno de caja quedó actualizado."});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo registrar la devolución",message:error.message}),
  });
  const date=(value:string)=>formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},{dateStyle:"medium",timeStyle:"short"});
  return <><PageHeader title="Ventas" description="Consulta los pedidos cobrados y sus pagos en tu local."/>
    <SalesStats period={period} range={range} loading={sales.isLoading} unavailable={invalidRange||sales.isError} count={sales.data?.total??0} amount={sales.data?.amountTotal} money={money} day={value=>formatRegionalCalendarDate(value,location?.country,{day:"numeric",month:"short"})}/>
    <section className="panel standardized-management sales-panel" aria-label="Ventas del local">
      {/* Como el historial de Dinely (2026-12-05): periodos en pestañas y buscador encabezan la tarjeta. */}
      <div className="sales-card-head">
        <div className="sales-periods"><Tabs items={periodTabs} value={period} label="Periodo de ventas" onChange={value=>{if(value==="custom"){custom({})}else{setPeriod(value);setPage(1)}}}/></div>
        <div className="sales-query-controls">
          <SearchField className="sales-search" value={q} onChange={event=>{setQ(event.target.value);setPage(1)}} placeholder="Buscar pedido, cliente o mesa…" label="Buscar ventas por pedido, cliente o mesa"/>
          <div className="sales-attention-filter">
            {sales.isLoading&&!channelOptions.length?<Skeleton height="var(--size-44)"/>:<Select aria-label="Canal" value={channel} disabled={!channelOptions.length} onChange={event=>{setChannel(event.target.value);setPage(1)}}><option value="">Todos los canales</option>{channelOptions.map(option=><option key={option.value} value={option.value}>{option.label}</option>)}</Select>}
          </div>
        </div>
      </div>
      {period==="custom"&&<SalesDateFilters from={range.from} to={range.to} invalidRange={invalidRange} start={value=>custom({from:value})} end={value=>custom({to:value})} clear={()=>custom({from:"",to:""})}/>}
      {invalidRange?null:sales.isLoading?<SalesTableSkeleton/>
      :sales.isError?<ErrorState title="No pudimos cargar las ventas" text={sales.error.message} onRetry={()=>void sales.refetch()} retrying={sales.isFetching}/>
      :!sales.data?.items.length?(hasFilters?<EmptyState icon="search" title="Sin coincidencias" text="No hay ventas para estos filtros. Prueba otra búsqueda o cambia el periodo."/>:<EmptyState icon="receipt" title="Aún no hay ventas cobradas" text="Las ventas aparecerán aquí cuando un pedido quede totalmente pagado."/>)
      :<SalesResults items={sales.data.items} money={money} date={date} view={setDetailId}/>}
      {!invalidRange&&!sales.isLoading&&!sales.isError&&<Pagination page={page} size={size} total={sales.data?.total??0} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/>}
    </section>
    {detailId&&<SaleDetailDialog loading={detail.isLoading} error={detail.error?.message} data={detail.data} preview={sales.data?.items.find(sale=>sale.id===detailId)} money={money} date={date} close={()=>setDetailId(null)} retry={()=>void detail.refetch()} refund={canRefund?payment=>setRefundTarget({...payment,methodName:payment.methodName||payment.method}):undefined} refundDisabled={!refundShift} paymentTicket={payment=>{
      const document=deliveredDocument(payment.fiscalDocument);setDetailId(null);
      if(document)setFiscal({documentId:document.id,orderId:detailId,paymentId:payment.id});else setTicket({orderId:detailId,paymentId:payment.id,notice:ticketNoticeFor(payment.fiscalDocument)});
    }} ticket={()=>{
      // Reprint what was delivered: the electronic document, or the payment ticket.
      const document=deliveredDocument(detail.data?.fiscalDocument);setDetailId(null);
      if(document)setFiscal({documentId:document.id,orderId:detailId});else setTicket({orderId:detailId,notice:ticketNoticeFor(detail.data?.fiscalDocument)});
    }}/>}
    {refundTarget&&refundShift&&canRefund&&<RefundDialog payment={refundTarget} busy={refund.isPending} formatMoney={money} close={()=>{if(!refund.isPending)setRefundTarget(null)}} save={(draft,key)=>refund.mutate({paymentId:refundTarget.id,draft,key})}/>}
    {ticket&&<PaymentTicketDialog orderId={ticket.orderId} paymentId={ticket.paymentId} notice={ticket.notice} close={()=>setTicket(null)}/>}
    {fiscal&&<FiscalPrintDialog documentId={fiscal.documentId} close={()=>setFiscal(null)} onShowTicket={()=>{setFiscal(null);setTicket({orderId:fiscal.orderId,paymentId:fiscal.paymentId});}}/>}
  </>;
}

/** Rango personalizado: solo aparece en «Personalizado»; con un periodo rápido la pestaña ya nombra el periodo. */
function SalesDateFilters({from,to,invalidRange,start,end,clear}:{from:string;to:string;invalidRange:boolean;start:(value:string)=>void;end:(value:string)=>void;clear:()=>void}){
  return <div className="sales-filters">
    <FormField label="Desde"><Input type="date" value={from} min="0001-01-01" max={to||"9999-12-31"} onChange={event=>start(event.target.value)}/></FormField>
    <FormField label="Hasta" help={to?undefined:"Vacío: hasta hoy"} error={invalidRange?"La fecha final no puede ser anterior a la inicial.":undefined}><Input type="date" value={to} min={from||"0001-01-01"} max="9999-12-31" onChange={event=>end(event.target.value)}/></FormField>
    {(from||to)&&<Button kind="ghost" icon="refresh" onClick={clear}>Limpiar fechas</Button>}
  </div>;
}

/** Indicadores del periodo filtrado (todo el filtro, no solo la página): importe, pedidos cobrados y promedio. */
function SalesStats({period,range,loading,unavailable,count,amount,money,day}:{period:SalesPeriod;range:DateRange;loading:boolean;unavailable:boolean;count:number;amount?:string;money:(value:string|number)=>string;day:(value:string)=>string}){
  const label=salesPeriods.find(option=>option.value===period)!.summary;
  const rangeText=period!=="custom"?undefined
   :range.from&&range.to?`Del ${day(range.from)} al ${day(range.to)}`
   :range.from?`Del ${day(range.from)} hasta hoy`
   :range.to?`Hasta el ${day(range.to)}`
   :"Todas las fechas";
  const value=(text:string)=>loading?<Skeleton width="var(--size-120)" height="var(--size-28)"/>:unavailable||amount===undefined?"—":text;
  const total=Number(amount??0);
  return <div className="stat-grid sales-stats" role="status" aria-live="polite" aria-busy={loading||undefined}>
    <StatCard icon="cash" tone="primary" label={label} value={value(money(total))} meta={rangeText}/>
    <StatCard icon="receipt" tone="brand" label="Pedidos cobrados" value={value(String(count))}/>
    <StatCard icon="trendingUp" tone="sky" label="Promedio por pedido" value={value(count>0?money(total/count):"—")}/>
  </div>;
}

function SalesResults({items,money,date,view}:{items:Sale[];money:(value:string|number)=>string;date:(value:string)=>string;view:(id:string)=>void}){
  const action=(sale:Sale)=><div className="standard-actions"><RowActionButton action="view" label={`Ver detalle de la venta ${sale.code}`} onClick={()=>view(sale.id)}/></div>;
  return <>
    <DataTable label="Historial de ventas" className="sales-table" containerClassName="hover-scroll sales-table-wrap"><thead><tr><th>Pedido</th><th>Cliente / mesa</th><th>Canal</th><th>Medio de pago</th><th>Total</th><th>Acciones</th></tr></thead><tbody>{items.map(sale=>{
      const name=sale.tableName||sale.customerName||"Venta directa";
      return <tr className="sales-row" key={sale.id} onClick={()=>view(sale.id)}>
        <td><span className="sales-order"><b>{sale.code}</b><time dateTime={sale.paidAt??sale.createdAt}>{date(sale.paidAt??sale.createdAt)}</time></span></td>
        <td><span className="sales-customer-cell"><span className={`sales-avatar${sale.tableName?" is-table":""}`} aria-hidden="true">{saleInitial(name)}</span><span><b className="sales-customer table-primary">{name}</b>{sale.customerName&&sale.tableName?<small className="sales-customer-name">{sale.customerName}</small>:null}</span></span></td>
        <td><OrderChannel channel={sale.channel}/></td>
        <td>{sale.paymentMethods?.length?<span className="sales-payment-methods">{sale.paymentMethods.map(method=><Tag key={method}>{method}</Tag>)}</span>:"—"}</td>
        <td><b className="sales-row-total tabular table-amount">{money(sale.total)}</b></td>
        <td onClick={event=>event.stopPropagation()}>{action(sale)}</td>
      </tr>;
    })}</tbody></DataTable>
  </>;
}

function SalesTableSkeleton(){
  return <div aria-label="Cargando ventas" aria-busy="true"><div className="table-wrap hover-scroll sales-table-wrap">
    <table className="sales-table">
      <thead><tr><th>Pedido</th><th>Cliente / mesa</th><th>Canal</th><th>Medio de pago</th><th>Total</th><th>Acciones</th></tr></thead>
      <tbody>{Array.from({length:6},(_,index)=><tr className={`sales-skeleton${index%2?" alternate":""}`} key={index}>
        <td><div className="sales-skeleton-order"><b/><i/></div></td>
        <td><div className="sales-skeleton-customer"><span/><div><b/><i/></div></div></td>
        <td><i/></td>
        <td><span className="sales-skeleton-tag"/></td>
        <td><i/></td>
        <td><span className="sales-skeleton-action"/></td>
      </tr>)}</tbody>
    </table>
  </div></div>;
}
