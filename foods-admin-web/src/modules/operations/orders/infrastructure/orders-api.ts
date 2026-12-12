import {apiFetch} from "@/shared/api/client";
import {idempotencyHeader} from "@/shared/api/idempotency";
import type {DeliveryQuote,Order,OrdersResponse} from "../domain/types";
import {manualOrderPayload,type ManualOrderDraft} from "../domain/manual-order-schema";

export function createManualOrder(draft:ManualOrderDraft,operationKey:string){
  return apiFetch<Order>("orders",{method:"POST",headers:idempotencyHeader(operationKey),body:JSON.stringify(manualOrderPayload(draft))});
}

/** El punto viaja en el cuerpo, nunca en la URL. */
export function quoteDelivery(point:{latitude:number;longitude:number}){
  return apiFetch<DeliveryQuote>("delivery-quote",{method:"POST",body:JSON.stringify(point)});
}

export type OrdersQuery={
  q:string;
  channel:string;
  status:string;
  page:number;
  pageSize:number;
  attention?:boolean;
};

export function ordersPath(query:OrdersQuery){
  const params=new URLSearchParams({
    q:query.q,
    page:String(query.page),
    pageSize:String(query.pageSize),
  });
  if(query.channel)params.set("channel",query.channel);
  if(query.status)params.set("status",query.status);
  if(query.attention)params.set("attention","true");
  return `orders?${params.toString()}`;
}

export function listOrders(query:OrdersQuery,signal?:AbortSignal){
  return apiFetch<OrdersResponse>(ordersPath(query),{signal});
}

export function getOrder(id:string){
  return apiFetch<Order>(`orders/${id}`);
}

/** «Enviar comanda»: pasa a Cocina lo guardado sin enviar y deja a quien lo envía como responsable. */
export function sendOrder(id:string,operationKey:string){
  return apiFetch<Order>(`orders/${id}/send`,{method:"POST",headers:idempotencyHeader(operationKey)});
}

export function updateOrderStatus(id:string,status:string,operationKey:string){
  return apiFetch<Order>(`orders/${id}/status`,{
    method:"PATCH",
    headers:idempotencyHeader(operationKey),
    body:JSON.stringify({status}),
  });
}
