"use client";
import "./order-detail.css";
import Link from "next/link";
import {useState} from "react";
import {useMutation,useQueryClient} from "@tanstack/react-query";
import {Button,ConfirmDialog,DetailFacts,ErrorState,FormField,Icon,IconTile,Input,Skeleton,Status,Tabs} from "@/design-system";
import {ModalHeader,ModalFooter,ModalWorkspace,ModalItemList,ModalItemNote,ModalItemComponents} from "@/design-system/modal";
import {useFeedback,useMoney,useSession} from "@/providers";
import {OrderDispatchBlock} from "@/modules/delivery";
import {useIntentKeys} from "@/shared/hooks/use-intent-keys";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {pageRoutes} from "@/shared/routing/page-routes";
import {awaitingDispatchPayment,canCancelOrder,canCancelOrderItem,canManageOrderService,nextOrderAction} from "../domain/order-actions";
import {canChargeAccount,canCollectOrder,canTransferOrderTable} from "../domain/service-flow";
import {deliveryPoint} from "../domain/delivery-point";
import {formatRegionalNumber} from "@/shared/i18n/regional-format";
import {cacheConfirmedOrder} from "../infrastructure/order-cache";
import {cancelOrderItem} from "../infrastructure/service-api";
import type {Order,OrderItem,OrderItemSelection} from "../domain/types";
import type {ServiceItem} from "../domain/service-flow";
import {OrderAttribution} from "./order-attribution";
import {OrderTimeline} from "./order-timeline";
import {isEditableOrder,lineServiceStatus,openedAgo,orderStatus,registeredAt,serviceStateLook,tableTitle} from "./order-meta";
import {OrderAccountActions,OrderItemService,accountLabel,accountTone} from "./order-service-controls";

/**
 * Detalle compartido de Pedidos y Salón. `table` presenta la mesa (título «Mesa 04»,
 * tiempo de apertura y edición de comanda); `order` presenta el pedido con su fecha
 * de registro. Cabecera, cuenta y acciones son idénticas en ambos contextos.
 */
export type OrderDetailVariant="table"|"order";
export const orderDetailTitleId="order-detail-title";
/** Datos que ya trae la fila o la mesa: bastan para la cabecera mientras carga el detalle. */
export type OrderDetailPreview=Pick<Order,"tableName"|"customerName"|"channel">;

/** Título de la cabecera; lo comparten el detalle y su skeleton para no esperar al API. */
function orderDetailHeading(variant:OrderDetailVariant,order?:OrderDetailPreview):{title:string}{
  const table=variant==="table";
  return {
    title:table||order?.channel==="salon"?tableTitle(order?.tableName):order?(order.tableName||order.customerName||"Pedido"):"Pedido",
  };
}

type ContentProps<T extends Order>={
  variant:OrderDetailVariant;
  order?:T;
  error?:string;
  retrying?:boolean;
  canManage:boolean;
  busy:boolean;
  close:()=>void;
  retry:()=>void;
  advance:(status:string)=>void;
  add:(order:T)=>void;
  cancel:(order:T)=>void;
  edit?:(order:T)=>void;
  transfer?:(order:T)=>void;
  decideExternal?:(input:{id:string;decision:"accept"|"reject";reason:string})=>Promise<void>;
};

export function OrderDetailContent<T extends Order>({variant,order,error,retrying=false,canManage:hasPermission,busy,close,retry,advance,add,cancel,edit,transfer,decideExternal}:ContentProps<T>){
  const{location,user,can,cashCollection}=useSession();
  const{notify}=useFeedback();
  const qc=useQueryClient();
  const intents=useIntentKeys();
  const money=useMoney();
  const[tab,setTab]=useState<"products"|"tracking">("products");
  const[cancelTarget,setCancelTarget]=useState<OrderItem|null>(null);
  const[cancelReason,setCancelReason]=useState("");
  const[rejectOpen,setRejectOpen]=useState(false);
  const[rejectReason,setRejectReason]=useState("");
  const cancelItem=useMutation({
    mutationFn:({orderId,item,reason}:{orderId:string;item:OrderItem;reason:string})=>
      cancelOrderItem(orderId,item.id,reason.trim(),intents.keyFor(`cancel-item:${orderId}:${item.id}`)),
    onSuccess:(updated,{orderId,item})=>{
      intents.settle(`cancel-item:${orderId}:${item.id}`);
      setCancelTarget(null);
      setCancelReason("");
      cacheConfirmedOrder(qc,updated);
      void refreshQueriesAfterWrite(
        qc,
        ["order","orders","salon-floor","pos-orders","pos-order","kitchen-tickets","product-availability","order-catalog","inventory","preparations","dashboard","sales","staff-notices"].map(key=>[key]),
        [["order",updated.id]],
      );
      notify({tone:"success",title:"Plato cancelado",message:`${item.name} se retiró del pedido y se devolvió su stock.`});
    },
    onError:err=>notify({tone:"danger",title:"No se pudo cancelar el plato",message:err.message}),
  });
  const effectiveBusy=busy||cancelItem.isPending;
  const table=variant==="table";
  const canManage=Boolean(hasPermission&&order&&canManageOrderService(order,user?.id));
  const meta=order?orderStatus(order.status):null;
  const action=order?nextOrderAction(order):null;
  const paid=Number(order?.paidAmount??0);
  const remaining=Number(order?.remainingAmount??order?.total??0);
  const hasPayments=paid>0.00001;
  const pending=remaining>0.00001;
  const hasDelivery=Number(order?.deliveryFee??0)>0;
  // El resumen no repite el importe principal: el desglose solo aparece cuando explica una diferencia
  // (delivery, o pagos registrados que dejan saldo); sin nada que explicar queda solo la franja.
  const breakdown=hasDelivery||(pending&&hasPayments);
  const externalPending=Boolean(order?.externalPending);
  const canCharge=Boolean(order&&!externalPending&&canCollectOrder(order,user,can("cash.manage"),cashCollection)&&canChargeAccount(order)&&remaining>0.00001);
  const canCancel=Boolean(order&&canCancelOrder(order));
  const canTransfer=Boolean(transfer&&order&&canTransferOrderTable(order));
  const editable=Boolean(edit&&order&&isEditableOrder(order)&&(!(order.serviceItems?.length)||order.status==="nuevo"));
  const actionIcon=action?.status==="entregado"?"availability":action?.status==="confirmado"?"chefHat":action?.icon;
  const items=order?.items??[];
  const paymentReferences=(order?.paymentReferences??[]).filter(payment=>payment.reference.trim());
  const point=order?deliveryPoint(order):null;
  const heading=orderDetailHeading(variant,order);
  const subtitle=order?(table?order.customerName:order.tableName&&order.customerName?order.customerName:""):"";
  const opened=order?(table?openedAgo(order.createdAt,location?.country,location?.timezone):registeredAt(order.createdAt,location?.country,location?.timezone)):"";
  return <>

    <ModalHeader title={heading.title} titleId={orderDetailTitleId} onClose={close} closeLabel="Cerrar detalle"/>

    {error?(
      <div className="modal-body order-detail-body"><ErrorState title="No pudimos cargar el pedido" text={error} onRetry={retry} retrying={retrying}/></div>
    ):order&&meta&&<>
      <ModalWorkspace summary={
        <section className={`modal-summary order-detail-totals is-band${pending?"":" is-paid"}`} aria-labelledby="order-detail-account-title">
          <div className="modal-summary-heading"><h3 id="order-detail-account-title" className="modal-section-title">Resumen de cuenta</h3>{order.channel==="salon"&&<Status tone={accountTone(order)} icon="receipt" emphasis>{accountLabel(order)}</Status>}</div>
          {breakdown&&<div className="modal-summary-lines">
            {hasDelivery&&<><div className="modal-summary-line"><span>Subtotal</span><b>{money(order.subtotal)}</b></div>
            <div className="modal-summary-line"><span>Delivery</span><b>{money(order.deliveryFee)}</b></div></>}
            {pending&&hasPayments&&<><div className="modal-summary-line"><span>Total</span><b>{money(order.total)}</b></div>
            <div className="modal-summary-line order-detail-paid has-payment"><span>Pagado neto</span><b>{money(paid)}</b></div></>}
          </div>}
          <div className="modal-summary-total"><span>{externalPending?"Total del pedido":pending?"Saldo pendiente":"Total pagado"}</span><strong>{money(externalPending?order.total:pending?remaining:order.total)}</strong></div>
        </section>
      }>
      <div className="modal-body order-detail-body" tabIndex={0} aria-label="Productos y datos del pedido">
        <div className="order-detail-content">
          <section className="order-detail-hero" aria-label="Resumen del pedido">
            <div className="order-detail-identity">
              <div className="order-detail-identity-head"><div className="order-detail-status" aria-label="Estado del pedido"><Status tone={meta.tone}>{meta.label}</Status></div></div>
              {/* Fecha y responsables comparten una línea; bajan a la siguiente solo si no caben. */}
              <div className="order-detail-meta">
                <p><Icon name="clock" size={14}/><time dateTime={order.createdAt}>{opened}</time></p>
                {order.externalProviderName&&<p><Icon name="motorbike" size={14}/>Delivery · vía {order.externalProviderName}</p>}
                <OrderAttribution channel={order.channel} waiterName={order.waiterName} collectedByNames={order.collectedByNames}/>
              </div>
            </div>
            {(subtitle||order.customerName||order.customerPhone)&&<div className="order-detail-contact">
              <IconTile name="user" tone="teal"/>
              <div><b>{subtitle||order.customerName||"Cliente sin nombre"}</b><small>{order.customerPhone||"Sin teléfono registrado"}</small></div>
              {order.customerPhone&&<a className="button secondary order-detail-call" href={`tel:${order.customerPhone.replace(/\s+/g,"")}`} aria-label={`Llamar a ${order.customerPhone}`}><Icon name="phone" size={16}/><span>Llamar</span></a>}
            </div>}
            {/* Sin pestaña «Detalles»: mesa, cliente, teléfono y fecha ya están arriba; la entrega es el único dato propio. */}
            {(order.address||order.reference||point)&&<section className="order-detail-context" aria-label="Entrega">
              <div><span><Icon name="mapPin" size={16}/></span><p><small>Entrega</small><b>{order.address||"Dirección no registrada"}</b>{order.reference&&<em>{order.reference}</em>}
                {point&&<span className="order-detail-map">
                  <a className="order-detail-map-link" href={point.mapUrl} target="_blank" rel="noopener noreferrer" aria-label="Ver ubicación de entrega en Google Maps (se abre en otra pestaña)">Ver ubicación</a>
                  {point.distanceKm!==null&&<span className="order-detail-map-distance">{formatRegionalNumber(point.distanceKm,location?.country,{maximumFractionDigits:1})} km</span>}
                </span>}
              </p></div>
            </section>}
            {order.channel==="delivery"&&!order.externalOrderId&&<OrderDispatchBlock key={order.id} order={order} money={money}/>}
          </section>

          {paymentReferences.length>0&&<section className="order-detail-payment-references" aria-label="Números de operación de los pagos registrados">
            {paymentReferences.map((payment,index)=><DetailFacts key={index} items={[{label:"Número de operación",wide:true,value:<>{payment.reference}<small>{payment.methodName}</small></>}]}/>)}
          </section>}

          {!externalPending&&<Tabs className="order-detail-tabs" label="Información del pedido" value={tab} onChange={setTab} items={[
            {value:"products",label:"Productos",icon:"dish",tone:"primary",count:items.length},
            {value:"tracking",label:"Seguimiento",icon:"route",tone:"indigo"},
          ]}/>}

          <div className="order-detail-panel" role="tabpanel" aria-labelledby="order-detail-products-title" hidden={!externalPending&&tab!=="products"}>
            <h3 id="order-detail-products-title" className="sr-only">Productos del pedido</h3>
            <section className="order-detail-consumption" aria-labelledby="order-detail-products-title">
              <ModalItemList className="order-detail-items">
                {items.map(item=><OrderDetailLine key={item.id} order={order} item={item} canCancel={canManage&&canCancelOrderItem(order,item)} busy={effectiveBusy} onCancel={target=>{setCancelReason("");setCancelTarget(target)}}/>)}
                {!items.length&&<div className="order-detail-empty" role="listitem"><Icon name="receipt" size={20}/><span>Sin ítems cargados aún.</span></div>}
              </ModalItemList>
            </section>
            {order.notes&&<section className="modal-detail-notes order-detail-notes" aria-labelledby="order-detail-notes-title"><span><Icon name="edit" size={16}/></span><div><h3 id="order-detail-notes-title">Notas generales</h3><p>{order.notes}</p></div></section>}
          </div>

          {!externalPending&&<div className="order-detail-panel" role="tabpanel" aria-label="Seguimiento" hidden={tab!=="tracking"}>
            <OrderTimeline order={order} country={location?.country} timeZone={location?.timezone}/>
          </div>}
        </div>
      </div>
      </ModalWorkspace>

      {(canManage||canCharge)&&<ModalFooter className="order-detail-actions">
        {externalPending&&canManage&&decideExternal&&order.externalOrderId?<div className="order-detail-buttons modal-action-layout" role="group" aria-label="Acciones del pedido">
          <div className="order-detail-secondary-actions modal-action-subgroup">
            <Button action="cancel-record" className="order-detail-cancel" disabled={effectiveBusy} onClick={()=>{setRejectReason("");setRejectOpen(true)}}>Rechazar</Button>
          </div>
          <Button icon="chefHat" className="order-detail-primary modal-action-main" disabled={effectiveBusy} aria-busy={effectiveBusy} onClick={()=>void decideExternal({id:order.externalOrderId!,decision:"accept",reason:""})}>Aceptar y enviar a cocina</Button>
        </div>:<>
        {order.status==="entregado"&&!canCharge&&<p className="order-detail-notice is-success" role="status"><Icon name="circleCheck" size={18}/><span>{order.completedAt?(order.channel==="salon"?"Mesa liberada":"Pedido completado"):"Pedido entregado"}</span></p>}
        {awaitingDispatchPayment(order)&&<p className="order-detail-notice" role="note"><Icon name="cash" size={18}/><span>Falta cobrar en caja: sale cuando su saldo esté en cero.</span></p>}
        {(order.status==="nuevo"||order.status==="confirmado")&&hasPayments&&<p className="order-detail-notice" role="note"><Icon name="info" size={18}/><span>Devuelve los pagos en POS antes de cancelar.</span></p>}
        <div className="order-detail-buttons modal-action-layout" role="group" aria-label={table?"Acciones de la mesa":"Acciones del pedido"}>
          <OrderAccountActions order={order} onAdd={()=>add(order)} busy={busy}/>
          {canManage&&(editable||canTransfer||canCancel||(action&&canCharge))&&<div className="order-detail-secondary-actions modal-action-subgroup">
            {action&&canCharge&&<Button icon={actionIcon} kind="secondary" className="order-detail-outline" disabled={busy} aria-busy={busy} onClick={()=>advance(action.status)}>{action.label}</Button>}
            {editable&&edit&&<Button icon="edit" kind="secondary" className="order-detail-outline" disabled={busy} onClick={()=>edit(order)}>Editar comanda</Button>}
            {canTransfer&&transfer&&<Button icon="transfer" kind="secondary" className="order-detail-outline" disabled={busy} onClick={()=>transfer(order)}>Cambiar mesa</Button>}
            {canCancel&&<Button action="cancel-record" className="order-detail-cancel" aria-label="Cancelar pedido" disabled={busy} onClick={()=>cancel(order)}>Cancelar</Button>}
          </div>}
          {canCharge?<Link href={`${pageRoutes.pos}?orderId=${order.id}`} className="button primary order-detail-pay modal-action-main" aria-disabled={busy} aria-busy={busy} tabIndex={busy?-1:undefined} onClick={event=>{if(busy)event.preventDefault();}}><Icon name="payment" size={18}/><span>Cobrar saldo</span></Link>
          :canManage&&action&&<Button icon={actionIcon} className="order-detail-primary modal-action-main" disabled={busy} aria-busy={busy} onClick={()=>advance(action.status)}>{action.label}</Button>}
        </div>
        </>}
      </ModalFooter>}
      <ConfirmDialog
        open={rejectOpen}
        title="Rechazar pedido"
        subject={order?{label:"Cliente",name:order.customerName||"Cliente"}:undefined}
        description="El pedido externo será rechazado y no se enviará a cocina."
        tone="danger"
        confirmLabel="Confirmar rechazo"
        pending={effectiveBusy}
        confirmDisabled={!rejectReason.trim()||effectiveBusy}
        onCancel={()=>{if(!effectiveBusy){setRejectOpen(false);setRejectReason("")}}}
        onConfirm={()=>{if(order?.externalOrderId&&decideExternal&&rejectReason.trim()){void decideExternal({id:order.externalOrderId,decision:"reject",reason:rejectReason.trim()}).then(()=>{setRejectOpen(false);setRejectReason("")})}}}
      >
        <FormField label="Motivo del rechazo">
          <Input value={rejectReason} maxLength={300} disabled={effectiveBusy} placeholder="Ej. Producto agotado" onChange={event=>setRejectReason(event.target.value)}/>
        </FormField>
      </ConfirmDialog>
      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancelar plato"
        subject={cancelTarget?{label:"Producto",name:`${Number(cancelTarget.qty)}× ${cancelTarget.name}`}:undefined}
        description="Se retirará de la comanda, se devolverá su stock y se recalculará el total del pedido."
        tone="danger"
        confirmLabel="Cancelar plato"
        pending={cancelItem.isPending}
        onCancel={()=>{if(!cancelItem.isPending){setCancelTarget(null);setCancelReason("")}}}
        onConfirm={()=>order&&cancelTarget&&cancelItem.mutate({orderId:order.id,item:cancelTarget,reason:cancelReason})}
      >
        <FormField label="Motivo" optional>
          <Input value={cancelReason} maxLength={240} disabled={cancelItem.isPending} placeholder="Ej. Cliente cambió de opinión" onChange={event=>setCancelReason(event.target.value)}/>
        </FormField>
      </ConfirmDialog>
    </>}
  </>;
}

/** Empareja cada selección del combo con su preparación (mismo producto) para presentarlas juntas en el bloque de componentes. */
function comboComponents(item:OrderItem,services:ServiceItem[]){
  const used=new Set<string>();
  return (item.selections??[]).map(selection=>{
    const service=services.find(candidate=>candidate.orderItemId===item.id&&candidate.productId===selection.productId&&!used.has(candidate.id));
    if(service)used.add(service.id);
    return {selection,service} as {selection:OrderItemSelection;service?:ServiceItem};
  });
}

/** Fila de producto: cantidad, nombre e importe; debajo el destino (y el precio c/u solo con cantidad mayor a uno: con una unidad repite el importe de la línea); en combos, el bloque neutro de componentes a modo de carta (grupo | plato, destino si difiere y estado). */
function OrderDetailLine({order,item,canCancel=false,busy=false,onCancel}:{order:Order;item:OrderItem;canCancel?:boolean;busy?:boolean;onCancel?:(item:OrderItem)=>void}){
  // El estado de cada línea siempre se ve: icono sólido de color y su etiqueta en texto a la derecha.
  const money=useMoney();
  const qty=Number(item.qty);
  const components=item.itemType==="combo"?comboComponents(item,order.serviceItems??[]):[];
  const shown=new Set(components.flatMap(component=>component.service?[component.service.id]:[]));
  const combo=components.length>0;
  // Si todos los componentes van al mismo destino, se indica una sola vez junto al precio en lugar de repetirlo por fila.
  const destinations=new Set(components.map(component=>component.service?.destinationLabel));
  const sharedDestination=combo&&destinations.size===1&&!destinations.has(undefined)?components[0].service?.destinationLabel:undefined;
  const state=lineServiceStatus((order.serviceItems??[]).filter(service=>service.orderItemId===item.id).map(service=>service.status),order.status);
  const look=serviceStateLook(state);
  const hasLead=qty>1||Boolean(sharedDestination);
  // Fila 1: estado sólido · «1× nombre» · importe. Fila 2: precio c/u (solo con cantidad > 1) · destino · estado en texto.
  return <div className="modal-item-row has-state order-detail-line" role="listitem">
    <IconTile className="modal-item-state" name={look.icon} tone={look.tone} appearance="vivid" size="sm"/>
    <div className="order-detail-line-info">
      <span><b className="modal-item-quantity order-detail-qty">{qty}×</b>{item.name}</span>
      {item.note&&<ModalItemNote>{item.note}</ModalItemNote>}
      <OrderItemService order={order} itemId={item.id} lead={hasLead?<>{qty>1&&<small>{money(item.unitPrice)} c/u</small>}{sharedDestination&&<small>{sharedDestination}</small>}</>:undefined} exclude={shown}/>
      <ModalItemComponents label={`Componentes de ${item.name}`} items={components.map(({selection,service})=>({
        key:selection.groupId+selection.productId,
        group:selection.groupName,
        name:selection.name,
        extra:Number(selection.surcharge)>0&&<small>+{money(selection.surcharge)}</small>,
        side:<>{service&&!sharedDestination&&<span>{service.destinationLabel}</span>}{service&&<span className="order-service-state">{service.statusLabel}</span>}</>,
      }))}/>
      {canCancel&&onCancel&&<div className="order-detail-line-actions"><button type="button" className="order-detail-item-cancel" disabled={busy} aria-label={`Cancelar ${item.name}`} onClick={()=>onCancel(item)}><Icon name="cancel" size={14}/><span>Cancelar plato</span></button></div>}
    </div>
    <strong className="order-detail-line-total">{money(Number(item.qty)*Number(item.unitPrice))}</strong>
  </div>;
}

/**
 * Skeleton con la geometría final: identidad, pestañas, productos, cuenta en franja y acciones.
 * Con `preview` (fila del listado o mesa del Salón) la cabecera ya es la real; solo sin ella (enlace directo) se dibuja su skeleton.
 */
export function OrderDetailSkeleton({variant,close,preview}:{variant:OrderDetailVariant;close:()=>void;preview?:OrderDetailPreview}){
  const heading=preview?orderDetailHeading(variant,preview):null;
  return <>

    {heading?<ModalHeader title={heading.title} titleId={orderDetailTitleId} onClose={close} closeLabel="Cerrar detalle"/>
    :<ModalHeader title={<><span className="sr-only">{variant==="table"?"Cargando detalle de la mesa":"Cargando detalle del pedido"}</span><Skeleton width="var(--size-138)" height="var(--size-16)"/></>} titleId={orderDetailTitleId} onClose={close} closeLabel="Cerrar detalle"/>}
    <ModalWorkspace summary={
      <section className="modal-summary is-band" aria-hidden="true">
        <div className="modal-summary-heading"><Skeleton width="var(--size-138)" height="var(--size-13)"/><Skeleton width="var(--size-108)" height="var(--size-24)" radius="var(--radius-pill)"/></div>
        <div className="modal-summary-lines">
          {Array.from({length:2},(_,index)=><div className="modal-summary-line" key={index}><Skeleton width="var(--size-72)" height="var(--size-9)"/><Skeleton width="var(--size-68)" height="var(--size-16)"/></div>)}
        </div>
        <div className="modal-summary-total"><Skeleton width="var(--size-116)" height="var(--size-10)"/><Skeleton width="var(--size-108)" height="var(--size-24)"/></div>
      </section>
    }>
    <div className="modal-body order-detail-body" role="status" aria-label={variant==="table"?"Cargando detalle de la mesa":"Cargando detalle del pedido"}>
      <div className="order-detail-content" aria-hidden="true">
        <div className="order-detail-hero">
          <div className="order-detail-identity"><Skeleton width="var(--size-92)" height="var(--size-24)" radius="var(--radius-pill)"/><Skeleton width="var(--size-220)" height="var(--size-9)"/></div>
        </div>
        <Skeleton width="min(var(--size-320),100%)" height="var(--size-44)" radius="var(--radius-pill)"/>
        <section className="order-detail-panel">
          <ModalItemList className="order-detail-items">
            {Array.from({length:3},(_,index)=><div className="modal-item-row order-detail-line" role="listitem" key={index}>
              <Skeleton width="var(--size-32)" height="var(--size-32)" radius="var(--radius-pill)" className="order-detail-skeleton-qty"/>
              <span className="order-detail-skeleton-copy"><Skeleton width="min(var(--size-220),72%)" height="var(--size-11)"/><Skeleton width="var(--size-92)" height="var(--size-9)"/></span>
              <Skeleton width="var(--size-66)" height="var(--size-10)"/>
            </div>)}
          </ModalItemList>
        </section>
      </div>
    </div>
    </ModalWorkspace>
    <ModalFooter className="order-detail-actions order-detail-skeleton-actions">
      <div className="order-detail-buttons modal-action-layout" aria-hidden="true"><Skeleton className="secondary"/><Skeleton className="primary modal-action-main"/></div>
    </ModalFooter>
  </>;
}
