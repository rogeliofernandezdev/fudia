"use client";
import "./order-detail.css";
import Link from "next/link";
import {useState} from "react";
import {Button,ConfirmDialog,DetailFacts,FormField,Icon,IconTile,Input,Status,Tabs} from "@/design-system";
import {ModalFooter,ModalHeader,ModalItemList,ModalWorkspace} from "@/design-system/modal";
import {useMoney,useSession} from "@/providers";
import {pageRoutes} from "@/shared/routing/page-routes";
import {awaitingDispatchPayment,canCancelOrder,nextOrderAction} from "../domain/order-actions";
import {canChargeAccount,canCollectOrder} from "../domain/service-flow";
import type {Order} from "../domain/types";
import {OrderAttribution} from "./order-attribution";
import {orderDetailTitleId} from "./order-detail-dialog";
import {OrderDetailLine} from "./order-detail-line";
import {OrderTimeline} from "./order-timeline";
import {orderStatus,registeredAt} from "./order-meta";

export type ExternalOrderDecision={id:string;decision:"accept"|"reject";reason:string};
/** Pedido de una plataforma de delivery externa (WariGoo u otra), antes o después de aceptarlo. */
export type ExternalOrder=Order&{externalOrderId:string};

/** Decide qué detalle se abre: los pedidos de plataformas externas usan siempre este modal. */
export function isExternalOrder(order?:Order|null):order is ExternalOrder{
  return Boolean(order?.externalOrderId);
}

/** El título identifica la plataforma: el cliente ya está en su tarjeta. */
export function externalOrderTitle(order:Pick<Order,"externalProviderName">){
  return order.externalProviderName?`Pedido de ${order.externalProviderName}`:"Pedido externo";
}

type Props={
  order:ExternalOrder;
  canManage:boolean;
  busy:boolean;
  close:()=>void;
  decide:(input:ExternalOrderDecision)=>Promise<void>;
  advance:(status:string)=>void;
  cancel:(order:Order)=>void;
};

/**
 * Detalle de un pedido de delivery externo durante todo su flujo, común a todas
 * las plataformas: el nombre llega en `externalProviderName`. Por aceptar solo
 * informa y permite aceptar o rechazar; aceptado sigue la cocina, el cobro en caja
 * y la entrega al repartidor, donde termina la parte del local. Comparte las piezas
 * y reglas del detalle normal (platos, seguimiento, cobro), no una copia de ellas.
 */
export function ExternalOrderContent({order,canManage,busy,close,decide,advance,cancel}:Props){
  const{location,user,can,cashCollection}=useSession();
  const money=useMoney();
  const[tab,setTab]=useState<"products"|"tracking">("products");
  const[rejectOpen,setRejectOpen]=useState(false);
  const[rejectReason,setRejectReason]=useState("");
  const meta=orderStatus(order.status);
  const awaitingDecision=Boolean(order.externalPending);
  const paid=Number(order.paidAmount??0);
  const remaining=Number(order.remainingAmount??order.total);
  const hasPayments=paid>0.00001;
  const unpaid=remaining>0.00001;
  const canCharge=!awaitingDecision&&unpaid&&canCollectOrder(order,user,can("cash.manage"),cashCollection)&&canChargeAccount(order);
  const canCancel=canCancelOrder(order);
  const action=nextOrderAction(order);
  const prepaidLabel=order.externalPrepaid?`Pagado en ${order.externalProviderName||"la app"}`:"";
  const paymentReferences=(order.paymentReferences??[]).filter(payment=>payment.reference.trim());
  const items=order.items??[];
  const closeReject=()=>{setRejectOpen(false);setRejectReason("")};
  const accept=()=>void decide({id:order.externalOrderId,decision:"accept",reason:""});
  const reject=()=>{
    const reason=rejectReason.trim();
    if(reason)void decide({id:order.externalOrderId,decision:"reject",reason}).then(closeReject);
  };
  return <>
    <ModalHeader title={externalOrderTitle(order)} titleId={orderDetailTitleId} onClose={close} closeLabel="Cerrar detalle"/>
    <ModalWorkspace summary={
      <section className={`modal-summary order-detail-totals is-band${unpaid?"":" is-paid"}`} aria-labelledby="order-detail-account-title">
        <div className="modal-summary-heading"><h3 id="order-detail-account-title" className="modal-section-title">Resumen de cuenta</h3></div>
        {unpaid&&hasPayments&&<div className="modal-summary-lines">
          <div className="modal-summary-line"><span>Total</span><b>{money(order.total)}</b></div>
          <div className="modal-summary-line order-detail-paid has-payment"><span>Pagado neto</span><b>{money(paid)}</b></div>
        </div>}
        <div className="modal-summary-total"><span>{awaitingDecision?prepaidLabel||"Total del pedido":unpaid?prepaidLabel||"Saldo pendiente":"Total pagado"}</span><strong>{money(awaitingDecision||!unpaid?order.total:remaining)}</strong></div>
      </section>
    }>
      <div className="modal-body order-detail-body" tabIndex={0} aria-label="Productos y datos del pedido">
        <div className="order-detail-content">
          <section className="order-detail-hero" aria-label="Resumen del pedido">
            <div className="order-detail-identity">
              <div className="order-detail-identity-head"><div className="order-detail-status" aria-label="Estado del pedido"><Status tone={meta.tone}>{meta.label}</Status></div></div>
              <div className="order-detail-meta">
                <p><Icon name="clock" size={14}/><time dateTime={order.createdAt}>{registeredAt(order.createdAt,location?.country,location?.timezone)}</time></p>
                {order.externalProviderName&&<p><Icon name="motorbike" size={14}/>Delivery · vía {order.externalProviderName}</p>}
                <OrderAttribution channel={order.channel} collectedByNames={order.collectedByNames}/>
              </div>
            </div>
            {(order.customerName||order.customerPhone)&&<div className="order-detail-contact">
              <IconTile name="user" tone="teal"/>
              <div><b>{order.customerName||"Cliente sin nombre"}</b><small>{order.customerPhone||"Sin teléfono registrado"}</small></div>
              {order.customerPhone&&<a className="button secondary order-detail-call" href={`tel:${order.customerPhone.replace(/\s+/g,"")}`} aria-label={`Llamar a ${order.customerPhone}`}><Icon name="phone" size={16}/><span>Llamar</span></a>}
            </div>}
          </section>

          {paymentReferences.length>0&&<section className="order-detail-payment-references" aria-label="Números de operación de los pagos registrados">
            {paymentReferences.map((payment,index)=><DetailFacts key={index} items={[{label:"Número de operación",wide:true,value:<>{payment.reference}<small>{payment.methodName}</small></>}]}/>)}
          </section>}

          {/* Por aceptar no hay nada que seguir: Seguimiento aparece al enviarlo a cocina. */}
          <Tabs className="order-detail-tabs" label="Información del pedido" value={tab} onChange={setTab} items={[
            {value:"products" as const,label:"Productos",icon:"dish" as const,tone:"primary" as const,count:items.length},
            ...(awaitingDecision?[]:[{value:"tracking" as const,label:"Seguimiento",icon:"route" as const,tone:"indigo" as const}]),
          ]}/>

          <div className="order-detail-panel" role="tabpanel" aria-labelledby="order-detail-products-title" hidden={tab!=="products"}>
            <h3 id="order-detail-products-title" className="sr-only">Productos del pedido</h3>
            <section className="order-detail-consumption" aria-labelledby="order-detail-products-title">
              <ModalItemList className="order-detail-items">
                {items.map(item=><OrderDetailLine key={item.id} order={order} item={item}/>)}
                {!items.length&&<div className="order-detail-empty" role="listitem"><Icon name="receipt" size={20}/><span>Sin ítems cargados aún.</span></div>}
              </ModalItemList>
            </section>
            {order.notes&&<section className="modal-detail-notes order-detail-notes" aria-labelledby="order-detail-notes-title"><span><Icon name="edit" size={16}/></span><div><h3 id="order-detail-notes-title">Notas generales</h3><p>{order.notes}</p></div></section>}
          </div>

          {!awaitingDecision&&<div className="order-detail-panel" role="tabpanel" aria-label="Seguimiento" hidden={tab!=="tracking"}>
            <OrderTimeline order={order} country={location?.country} timeZone={location?.timezone}/>
          </div>}
        </div>
      </div>
    </ModalWorkspace>

    {(canManage||canCharge)&&<ModalFooter className="order-detail-actions">
      {!awaitingDecision&&<>
        {order.status==="entregado"&&!canCharge&&<p className="order-detail-notice is-success" role="status"><Icon name="circleCheck" size={18}/><span>Entregado al repartidor</span></p>}
        {awaitingDispatchPayment(order)&&<p className="order-detail-notice" role="note"><Icon name="cash" size={18}/><span>{order.externalPrepaid?"El cliente ya pagó en la app: registra el pago en caja y emite el comprobante antes de entregar.":"Falta cobrar en caja: sale cuando su saldo esté en cero."}</span></p>}
        {order.status==="confirmado"&&hasPayments&&<p className="order-detail-notice" role="note"><Icon name="info" size={18}/><span>Devuelve los pagos en POS antes de cancelar.</span></p>}
      </>}
      <div className="order-detail-buttons modal-action-layout" role="group" aria-label="Acciones del pedido">
        {awaitingDecision?<>
          <div className="order-detail-secondary-actions modal-action-subgroup">
            <Button action="cancel-record" className="order-detail-cancel" disabled={busy} onClick={()=>{setRejectReason("");setRejectOpen(true)}}>Rechazar</Button>
          </div>
          <Button icon="chefHat" className="order-detail-primary modal-action-main" disabled={busy} aria-busy={busy} onClick={accept}>Aceptar y enviar a cocina</Button>
        </>:<>
          {canManage&&canCancel&&<div className="order-detail-secondary-actions modal-action-subgroup">
            <Button action="cancel-record" className="order-detail-cancel" aria-label="Cancelar pedido" disabled={busy} onClick={()=>cancel(order)}>Cancelar</Button>
          </div>}
          {canCharge?<Link href={`${pageRoutes.pos}?orderId=${order.id}`} className="button primary order-detail-pay modal-action-main" aria-disabled={busy} aria-busy={busy} tabIndex={busy?-1:undefined} onClick={event=>{if(busy)event.preventDefault();}}><Icon name={order.externalPrepaid?"receipt":"payment"} size={18}/><span>{order.externalPrepaid?"Emitir comprobante":"Cobrar saldo"}</span></Link>
          :canManage&&action&&<Button icon="availability" className="order-detail-primary modal-action-main" disabled={busy} aria-busy={busy} onClick={()=>advance(action.status)}>{action.label}</Button>}
        </>}
      </div>
    </ModalFooter>}
    <ConfirmDialog
      open={rejectOpen}
      title="Rechazar pedido"
      subject={{label:"Cliente",name:order.customerName||"Cliente"}}
      description="El pedido externo será rechazado y no se enviará a cocina."
      tone="danger"
      confirmLabel="Confirmar rechazo"
      pending={busy}
      confirmDisabled={!rejectReason.trim()||busy}
      onCancel={()=>{if(!busy)closeReject()}}
      onConfirm={reject}
    >
      <FormField label="Motivo del rechazo">
        <Input value={rejectReason} maxLength={300} disabled={busy} placeholder="Ej. Producto agotado" onChange={event=>setRejectReason(event.target.value)}/>
      </FormField>
    </ConfirmDialog>
  </>;
}
