import {apiFetch} from "@/shared/api/client";
import {idempotencyHeader} from "@/shared/api/idempotency";
import type {Draft,FloorSnapshot,Order} from "../domain/types";

function linesPayload(draft:Draft){
 return draft.lines.map(line=>({
  id:line.sourceItemId,
  productId:line.productId,
  name:line.name,
  qty:line.qty,
  unitPrice:line.unitPrice,
  note:line.note,
  reprice:Boolean(line.repriceCombo),
  selections:line.selections.map(selection=>({groupId:selection.groupId,productId:selection.productId})),
  modifiers:(line.modifiers??[]).map(modifier=>({groupId:modifier.groupId,optionId:modifier.optionId})),
 }));
}
export function getSalonFloor(){return apiFetch<FloorSnapshot>("orders/floor")}
export function getSalonOrder(id:string){return apiFetch<Order>(`orders/${id}`)}
/** «Enviar comanda» de la mesa: pasa a Cocina lo guardado sin enviar (también las rondas del bot). */
export function sendSalonOrder(id:string,operationKey:string){return apiFetch<Order>(`orders/${id}/send`,{method:"POST",headers:idempotencyHeader(operationKey)})}
export function updateSalonOrderStatus(id:string,status:string,operationKey:string){
 return apiFetch<Order>(`orders/${id}/status`,{method:"PATCH",headers:idempotencyHeader(operationKey),body:JSON.stringify({status})});
}
export function createSalonOrder(draft:Draft,sendToKitchen:boolean,operationKey:string){
 return apiFetch<Order>("orders",{method:"POST",headers:idempotencyHeader(operationKey),body:JSON.stringify({
  channel:draft.channel,customerName:draft.customerName,customerPhone:draft.customerPhone,address:draft.address,
  reference:draft.reference,tableId:draft.tableId,notes:draft.notes,deliveryFee:Number(draft.deliveryFee)||0,items:linesPayload(draft),
  sendToKitchen,
 })});
}
export function updateSalonOrder(id:string,draft:Draft,operationKey:string){
 return apiFetch<Order>(`orders/${id}`,{method:"PATCH",headers:idempotencyHeader(operationKey),body:JSON.stringify({
  expectedVersion:draft.expectedVersion,
  customerName:draft.customerName,customerPhone:draft.customerPhone,address:draft.address,reference:draft.reference,
  notes:draft.notes,deliveryFee:Number(draft.deliveryFee)||0,items:linesPayload(draft),
 })});
}
