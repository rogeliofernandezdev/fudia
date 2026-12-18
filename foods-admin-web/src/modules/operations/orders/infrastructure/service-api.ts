import {apiFetch} from "@/shared/api/client";
import {idempotencyHeader} from "@/shared/api/idempotency";
import type {Draft} from "../../salon/domain/types";
import type {Order} from "../domain/types";

export function closeOrderAccount(id:string,operationKey:string){return apiFetch<Order>(`orders/${id}/bill/close`,{method:"POST",headers:idempotencyHeader(operationKey)})}
export function transferOrderTable(id:string,tableId:string,operationKey:string){
 return apiFetch<Order>(`orders/${id}/table`,{method:"PATCH",headers:idempotencyHeader(operationKey),body:JSON.stringify({tableId})});
}
export function addOrderConsumption(id:string,draft:Draft,requestKey:string){
 return apiFetch<Order>(`orders/${id}/items`,{method:"POST",body:JSON.stringify({requestKey,items:draft.lines.map(line=>({productId:line.productId,qty:line.qty,note:line.note,selections:line.selections.map(selection=>({groupId:selection.groupId,productId:selection.productId})),modifiers:(line.modifiers??[]).map(modifier=>({groupId:modifier.groupId,optionId:modifier.optionId}))}))})});
}
export function cancelOrderItem(orderId:string,itemId:string,reason:string,operationKey:string){
 return apiFetch<Order>(`orders/${orderId}/items/${itemId}/cancel`,{method:"POST",headers:idempotencyHeader(operationKey),body:JSON.stringify({reason})});
}
