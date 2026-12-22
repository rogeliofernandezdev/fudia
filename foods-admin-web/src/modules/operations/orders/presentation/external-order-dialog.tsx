"use client";
import "./order-detail.css";
import {useState} from "react";
import {Button,ConfirmDialog,FormField,Icon,IconTile,Input,Status} from "@/design-system";
import {ModalFooter,ModalHeader,ModalItemList,ModalItemNote,ModalWorkspace} from "@/design-system/modal";
import {useMoney,useSession} from "@/providers";
import type {Order,OrderItem} from "../domain/types";
import {orderDetailTitleId} from "./order-detail-dialog";
import {orderStatus,registeredAt,serviceStateLook} from "./order-meta";

export type ExternalOrderDecision={id:string;decision:"accept"|"reject";reason:string};
/** Pedido de una plataforma externa (WariGoo u otra) que el local aún no acepta ni rechaza. */
export type PendingExternalOrder=Order&{externalPending:true;externalOrderId:string};

/** Decide qué detalle se abre: este modal solo existe mientras el pedido externo espera respuesta. */
export function isPendingExternalOrder(order?:Order|null):order is PendingExternalOrder{
  return Boolean(order?.externalPending&&order.externalOrderId);
}

type Props={
  order:PendingExternalOrder;
  canManage:boolean;
  busy:boolean;
  close:()=>void;
  decide:(input:ExternalOrderDecision)=>Promise<void>;
};

/**
 * Detalle de un pedido de delivery externo por aceptar, común a todas las
 * plataformas: el nombre llega en `externalProviderName`. Solo informa y permite
 * aceptar o rechazar. Al aceptarlo ya es un pedido de Fudia y su cocina, cobro y
 * entrega siguen en `OrderDetailContent`.
 */
export function ExternalOrderContent({order,canManage,busy,close,decide}:Props){
  const{location}=useSession();
  const money=useMoney();
  const[rejectOpen,setRejectOpen]=useState(false);
  const[rejectReason,setRejectReason]=useState("");
  const meta=orderStatus(order.status);
  const items=order.items??[];
  const closeReject=()=>{setRejectOpen(false);setRejectReason("")};
  const accept=()=>void decide({id:order.externalOrderId,decision:"accept",reason:""});
  const reject=()=>{
    const reason=rejectReason.trim();
    if(reason)void decide({id:order.externalOrderId,decision:"reject",reason}).then(closeReject);
  };
  return <>
    <ModalHeader title={order.customerName||"Pedido"} titleId={orderDetailTitleId} onClose={close} closeLabel="Cerrar detalle"/>
    <ModalWorkspace summary={
      <section className="modal-summary order-detail-totals is-band" aria-labelledby="order-detail-account-title">
        <div className="modal-summary-heading"><h3 id="order-detail-account-title" className="modal-section-title">Resumen de cuenta</h3></div>
        <div className="modal-summary-total"><span>Total del pedido</span><strong>{money(order.total)}</strong></div>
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
              </div>
            </div>
            {(order.customerName||order.customerPhone)&&<div className="order-detail-contact">
              <IconTile name="user" tone="teal"/>
              <div><b>{order.customerName||"Cliente sin nombre"}</b><small>{order.customerPhone||"Sin teléfono registrado"}</small></div>
              {order.customerPhone&&<a className="button secondary order-detail-call" href={`tel:${order.customerPhone.replace(/\s+/g,"")}`} aria-label={`Llamar a ${order.customerPhone}`}><Icon name="phone" size={16}/><span>Llamar</span></a>}
            </div>}
          </section>

          <div className="order-detail-panel">
            <h3 id="order-detail-products-title" className="sr-only">Productos del pedido</h3>
            <section className="order-detail-consumption" aria-labelledby="order-detail-products-title">
              <ModalItemList className="order-detail-items">
                {items.map(item=><ExternalOrderLine key={item.id} item={item} status={order.status}/>)}
                {!items.length&&<div className="order-detail-empty" role="listitem"><Icon name="receipt" size={20}/><span>Sin ítems cargados aún.</span></div>}
              </ModalItemList>
            </section>
            {order.notes&&<section className="modal-detail-notes order-detail-notes" aria-labelledby="order-detail-notes-title"><span><Icon name="edit" size={16}/></span><div><h3 id="order-detail-notes-title">Notas generales</h3><p>{order.notes}</p></div></section>}
          </div>
        </div>
      </div>
    </ModalWorkspace>

    {canManage&&<ModalFooter className="order-detail-actions">
      <div className="order-detail-buttons modal-action-layout" role="group" aria-label="Acciones del pedido">
        <div className="order-detail-secondary-actions modal-action-subgroup">
          <Button action="cancel-record" className="order-detail-cancel" disabled={busy} onClick={()=>{setRejectReason("");setRejectOpen(true)}}>Rechazar</Button>
        </div>
        <Button icon="chefHat" className="order-detail-primary modal-action-main" disabled={busy} aria-busy={busy} onClick={accept}>Aceptar y enviar a cocina</Button>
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

/** Plato del pedido externo: aún no tiene preparaciones, así que solo muestra cantidad, nota e importe. */
function ExternalOrderLine({item,status}:{item:OrderItem;status:string}){
  const money=useMoney();
  const qty=Number(item.qty);
  const look=serviceStateLook(status);
  return <div className="modal-item-row has-state order-detail-line" role="listitem">
    <IconTile className="modal-item-state" name={look.icon} tone={look.tone} appearance="vivid" size="sm"/>
    <div className="order-detail-line-info">
      <span><b className="modal-item-quantity order-detail-qty">{qty}×</b>{item.name}</span>
      {item.note&&<ModalItemNote>{item.note}</ModalItemNote>}
      {qty>1&&<div className="order-service-lines"><div className="order-service-line"><div><small>{money(item.unitPrice)} c/u</small></div></div></div>}
    </div>
    <strong className="order-detail-line-total">{money(qty*Number(item.unitPrice))}</strong>
  </div>;
}
