"use client";
import {useState} from "react";
import {Button,DetailContact,DetailTimeline,EmptyState,ErrorState,Icon,IconTile,Skeleton,Status,Tabs,ModalHeader,ModalFooter,ModalWorkspace,ModalItemList,ModalItemNote,ModalItemComponents,type IconName} from "@/design-system";
import {Dialog} from "@/design-system/dialog";
import {FiscalStatus} from "@/modules/einvoicing";
import {lineServiceState} from "@/modules/operations/orders";
import type {SaleDetail,SalePayment} from "../domain/types";
import "./sales.css";

/** Datos que ya trae la fila del listado: bastan para la cabecera mientras carga el detalle. */
export type SaleDetailPreview={tableName?:string;customerName?:string;channel:string};
/** `refund` solo llega con permiso de caja; `refundDisabled` lo bloquea mientras no haya turno para registrar la salida. */
type Props={loading:boolean;error?:string;data?:SaleDetail;preview?:SaleDetailPreview;money:(value:string|number)=>string;date:(value:string)=>string;close:()=>void;retry:()=>void;ticket?:()=>void;paymentTicket?:(payment:SalePayment)=>void;refund?:(payment:SalePayment)=>void;refundDisabled?:boolean};
const channels:Record<string,string>={salon:"Salón",mostrador:"Recojo en local",recojo:"Recojo en local",delivery:"Delivery",whatsapp:"WhatsApp"};
const channelIcons:Record<string,IconName>={salon:"utensils",mostrador:"box",recojo:"box",delivery:"motorbike",whatsapp:"share"};
const paymentStates={paid:{label:"Pagada",tone:"green" as const},partial:{label:"Pago parcial",tone:"orange" as const},pending:{label:"Sin pagos",tone:"gray" as const}};
const titleId="sales-detail-title";

/**
 * Detalle de venta con el patrón de Detalle de pedido: cabecera con la mesa o el cliente,
 * identidad (estado y fecha), tarjeta de cliente, pestañas y resumen fijo al pie.
 */
export function SaleDetailDialog({loading,error,data,preview,money,date,close,retry,ticket,paymentTicket,refund,refundDisabled=false}:Props){
  const status=data?paymentStates[data.paymentStatus]:null;
  // La cabecera no espera al API: con la fila del listado ya se conocen mesa, cliente y canal.
  const head=data?.order??preview;
  const tableName=head?.tableName?.trim();
  const title=tableName?(/^mesa\b/i.test(tableName)?tableName:`Mesa ${tableName}`):head?.customerName||(head?"Venta directa":"Detalle de venta");
  const paid=Number(data?.paidAmount??0);
  const remaining=Number(data?.remainingAmount??0);
  const[tab,setTab]=useState<"products"|"payments">("products");
  const pending=remaining>0.00001;
  const hasDelivery=Number(data?.order.deliveryFee??0)>0;
  const hasPayments=paid>0.00001;
  // El resumen no repite el importe principal: el desglose solo aparece cuando explica una diferencia
  // (delivery, o pagos registrados que dejan saldo); sin nada que explicar queda solo la franja.
  const breakdown=hasDelivery||(pending&&hasPayments);
  // Misma regla que el backend: un pedido finalizado, cancelado o entregado fuera de salón ya no admite devoluciones.
  const refundable=Boolean(refund&&data&&!data.order.completedAt&&data.order.status!=="cancelado"&&!(data.order.status==="entregado"&&data.order.channel!=="salon"));
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal sales-detail-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby={titleId} aria-busy={loading}>
    {loading?<SaleDetailSkeleton close={close} withFooter={Boolean(ticket)} heading={head?{title}:undefined} withContact={!head||Boolean(head.customerName)}/>:<>
    <ModalHeader title={title} titleId={titleId} onClose={close} closeLabel="Cerrar detalle"/>
    {error?<div className="modal-body sales-detail-body"><ErrorState title="No pudimos cargar la venta" text={error} onRetry={retry}/></div>
    :!data?<div className="modal-body sales-detail-body"><EmptyState icon="receipt" title="No hay detalle disponible"/></div>
    :<ModalWorkspace summary={<section className={`modal-summary sales-detail-totals is-band${pending?"":" is-paid"}`} aria-labelledby="sales-detail-summary-title">
      <div className="modal-summary-heading"><h3 id="sales-detail-summary-title" className="modal-section-title">Resumen de venta</h3></div>
      {breakdown&&<div className="modal-summary-lines">
        {hasDelivery&&<><div className="modal-summary-line"><span>Subtotal</span><b>{money(data.order.subtotal)}</b></div>
        <div className="modal-summary-line"><span>Delivery</span><b>{money(data.order.deliveryFee)}</b></div></>}
        {pending&&hasPayments&&<><div className="modal-summary-line"><span>Total</span><b>{money(data.order.total)}</b></div>
        <div className="modal-summary-line sales-detail-paid has-payment"><span>Pagado neto</span><b>{money(paid)}</b></div></>}
      </div>}
      <div className="modal-summary-total"><span>{pending?"Saldo pendiente":"Total pagado"}</span><strong>{money(pending?remaining:data.order.total)}</strong></div>
    </section>}>
    <div className="modal-body sales-detail-body" tabIndex={0} aria-label="Productos, pagos y datos de la venta">
      <div className="sales-detail-content">
        <section className="sales-detail-hero" aria-label="Resumen de la venta">
          <div className="sales-detail-identity">
            {status&&<div className="sales-detail-status" aria-label="Estado de pago"><Status tone={status.tone}>{status.label}</Status></div>}
            {/* Fecha y canal comparten una línea; bajan a la siguiente solo si no caben. */}
            <div className="sales-detail-meta">
              <p><Icon name="clock" size={14}/><time dateTime={data.order.createdAt}>{date(data.order.createdAt)}</time></p>
              <p><Icon name={channelIcons[data.order.channel]??"receipt"} size={14}/><span>{[channels[data.order.channel]??data.order.channel,data.order.channel==="salon"&&`Atendido por ${data.order.waiterName||"sin asignar"}`].filter(Boolean).join(" · ")}</span></p>
            </div>
            {data.fiscalDocument&&<p className="sales-detail-fiscal"><Icon name={data.fiscalDocument.documentType==="invoice"?"invoice":"receipt"} size={14}/><span>{data.fiscalDocument.label} {data.fiscalDocument.number}</span>{data.fiscalDocument.status!=="ACCEPTED"&&<FiscalStatus status={data.fiscalDocument.status}/>}</p>}
          </div>
          {data.order.customerName&&<DetailContact name={data.order.customerName}/>}
        </section>

        <Tabs className="sales-detail-tabs" label="Información de la venta" value={tab} onChange={setTab} items={[
          {value:"products",label:"Productos",icon:"dish",tone:"primary",count:data.order.items?.length??0},
          {value:"payments",label:"Pagos",icon:"payment",tone:"primary",count:data.payments.length},
        ]}/>

        <section className="detail-panel sales-detail-panel" role="tabpanel" aria-labelledby="sales-detail-products" hidden={tab!=="products"}><h3 id="sales-detail-products" className="sr-only">Productos del pedido</h3>
          {data.order.items?.length?<ModalItemList className="sales-detail-lines">{data.order.items.map(item=>{const line=lineServiceState(data.order.serviceItems??[],item.id,data.order.status);return <div className="modal-item-row has-state" role="listitem" key={item.id}>
            {/* Estado real de preparación de la línea, igual que en el detalle de pedido. */}
            <IconTile className="modal-item-state" name={line.look.icon} tone={line.look.tone} appearance="vivid" size="sm"/><div className="modal-item-info"><span className="modal-item-name"><b className="modal-item-quantity">{Number(item.qty)}×</b>{item.name}</span>
            {item.note&&<ModalItemNote>{item.note}</ModalItemNote>}
            <span className="modal-item-meta">{Number(item.qty)>1&&<span>{money(item.unitPrice)} c/u</span>}{line.destination&&<span>{line.destination}</span>}{line.label&&<span className="modal-item-status">{line.label}</span>}</span>
            <ModalItemComponents label={`Detalle de ${item.name}`} items={[
              ...(item.selections??[]).map((selection,index)=>({key:`selection-${index}`,group:selection.groupName,name:selection.name,extra:Number(selection.surcharge)>0&&<small>+{money(selection.surcharge??0)}</small>})),
              ...(item.modifiers??[]).map((modifier,index)=>({key:`modifier-${index}`,group:modifier.groupName,name:modifier.name})),
            ]}/></div><strong className="modal-item-total">{money(Number(item.qty)*Number(item.unitPrice))}</strong>
          </div>})}</ModalItemList>:<p className="sales-detail-empty">No hay productos registrados.</p>}
          {data.order.notes&&<section className="modal-detail-notes sales-detail-notes" aria-labelledby="sales-detail-notes-title"><span><Icon name="edit" size={16}/></span><div><h3 id="sales-detail-notes-title">Notas generales</h3><p>{data.order.notes}</p></div></section>}
        </section>

        <section className="detail-panel sales-detail-panel" role="tabpanel" aria-labelledby="sales-detail-payments" hidden={tab!=="payments"}><h3 id="sales-detail-payments" className="sr-only">Pagos registrados</h3>
          {data.payments.length?<DetailTimeline label="Pagos de la venta" steps={data.payments.map(payment=>({
            key:payment.id,
            icon:"payment",
            title:payment.methodName||payment.method,
            time:date(payment.createdAt),
            description:[payment.cashRegisterName,`Cobrado por: ${payment.createdByName||"Sin información"}`,payment.reference?.trim()&&`Número de operación: ${payment.reference}`].filter(Boolean).join(" · "),
            aside:<span className="sales-payment-values">{money(payment.netAmount)}{Number(payment.refundedAmount)>0&&<small>Cobrado {money(payment.amount)} · Devuelto {money(payment.refundedAmount)}</small>}{Number(payment.netAmount)>0&&Boolean(payment.items?.length)&&paymentTicket&&<Button kind="secondary" icon="eye" onClick={()=>paymentTicket(payment)}>Previsualizar</Button>}{refundable&&Number(payment.netAmount)>0&&<Button kind="ghost" className="sales-refund-action" icon="undo" disabled={refundDisabled} onClick={()=>refund!(payment)}>Devolver</Button>}</span>,
          }))}/>:<p className="sales-detail-empty">No hay pagos registrados.</p>}
        </section>      </div>
    </div></ModalWorkspace>}
    {!error&&data&&paid>0&&ticket&&<ModalFooter><Button kind="secondary" icon="eye" onClick={ticket}>Previsualizar</Button></ModalFooter>}
    </>}
  </Dialog></div>;
}

/**
 * Skeleton con la geometría final: identidad, tarjeta, pestañas, productos, resumen en franja y acción.
 * Con `heading` (datos de la fila) la cabecera ya es la real; solo sin ellos (enlace directo) se dibuja su skeleton.
 */
function SaleDetailSkeleton({close,withFooter,heading,withContact}:{close:()=>void;withFooter:boolean;heading?:{title:string};withContact:boolean}){
  return <>
    {heading?<ModalHeader title={heading.title} titleId={titleId} onClose={close} closeLabel="Cerrar detalle"/>
    :<ModalHeader title={<><span className="sr-only">Cargando detalle de venta</span><Skeleton width="var(--size-138)" height="var(--size-16)"/></>} titleId={titleId} onClose={close} closeLabel="Cerrar detalle"/>}
    <ModalWorkspace summary={
      <section className="modal-summary is-band" aria-hidden="true">
        <div className="modal-summary-heading"><Skeleton width="var(--size-138)" height="var(--size-13)"/></div>
        <div className="modal-summary-total"><Skeleton width="var(--size-116)" height="var(--size-10)"/><Skeleton width="var(--size-108)" height="var(--size-24)"/></div>
      </section>
    }>
    <div className="modal-body sales-detail-body" role="status" aria-label="Cargando detalle de venta">
      <div className="sales-detail-content" aria-hidden="true">
        <div className="sales-detail-hero">
          <div className="sales-detail-identity"><Skeleton width="var(--size-72)" height="var(--size-24)" radius="var(--radius-pill)"/><Skeleton width="var(--size-150)" height="var(--size-9)"/></div>
          {withContact&&<Skeleton width="100%" height="var(--size-68)" radius="var(--radius-card)"/>}
        </div>
        <Skeleton className="sales-detail-tabs" width="min(var(--size-320),100%)" height="var(--size-44)" radius="var(--radius-pill)"/>
        <ModalItemList className="sales-detail-panel sales-detail-lines">
          {Array.from({length:3},(_,index)=><div className="modal-item-row" role="listitem" key={index}>
            <Skeleton width="var(--size-32)" height="var(--size-32)" radius="var(--radius-pill)"/>
            <span className="sales-detail-skeleton-copy"><Skeleton width="min(var(--size-220),72%)" height="var(--size-11)"/><Skeleton width="var(--size-92)" height="var(--size-9)"/></span>
            <Skeleton width="var(--size-66)" height="var(--size-10)"/>
          </div>)}
        </ModalItemList>
      </div>
    </div>
    </ModalWorkspace>
    {withFooter&&<ModalFooter className="sales-detail-skeleton-actions"><Skeleton className="sales-detail-skeleton-action"/></ModalFooter>}
  </>;
}
