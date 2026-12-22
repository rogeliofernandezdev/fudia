"use client";
import {Icon,IconTile} from "@/design-system";
import {ModalItemComponents,ModalItemNote} from "@/design-system/modal";
import {useMoney} from "@/providers";
import type {Order,OrderItem,OrderItemSelection} from "../domain/types";
import type {ServiceItem} from "../domain/service-flow";
import {lineServiceStatus,serviceStateLook} from "./order-meta";
import {OrderItemService} from "./order-service-controls";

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
export function OrderDetailLine({order,item,canCancel=false,busy=false,onCancel}:{order:Order;item:OrderItem;canCancel?:boolean;busy?:boolean;onCancel?:(item:OrderItem)=>void}){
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
