import {apiFetch} from "@/shared/api/client";
import {idempotencyHeader} from "@/shared/api/idempotency";
import {reservationStart} from "../domain/reservation-schema";
import type {Reservation,ReservationDepositDecision,ReservationDraft,ReservationList,ReservationStatus} from "../domain/types";

export type ReservationTableAvailability={id:string;name:string;seats:number;available:boolean};
export function reservationAvailability(input:{startsAt:string;durationMinutes:number;guests:number;excludeId?:string}){
  const params=new URLSearchParams({startsAt:input.startsAt,durationMinutes:String(input.durationMinutes),guests:String(input.guests)});
  if(input.excludeId)params.set("excludeId",input.excludeId);
  return apiFetch<{items:ReservationTableAvailability[]}>(`reservations/availability?${params}`);
}

export function listReservations(input:{q:string;status:string;page:number;pageSize:number}){
  const params=new URLSearchParams({q:input.q,status:input.status,page:String(input.page),pageSize:String(input.pageSize)});
  return apiFetch<ReservationList>(`reservations?${params.toString()}`);
}
/** El servidor devuelve el período completo en la zona del local, sin paginar por día. */
export function listReservationCalendar(input:{q:string;status:string;from:string;to:string}){
 const params=new URLSearchParams({...input,view:"calendar"});
 return apiFetch<ReservationList>(`reservations?${params.toString()}`);
}
function payload(draft:ReservationDraft,timeZone?:string){
  return {
    customerName:draft.customerName.trim(),
    customerPhone:draft.customerPhone.trim(),
    startsAt:reservationStart(draft.date,draft.time,timeZone).toISOString(),
    guests:Number(draft.guests),
    durationMinutes:Number(draft.durationMinutes),
    toleranceMinutes:Number(draft.toleranceMinutes),
    depositAmount:draft.depositEnabled&&draft.depositAmount.trim()?draft.depositAmount.trim():"0",
    tableId:draft.tableId||null,
    notes:draft.notes.trim(),
  };
}
/** La clave de intento cubre el alta y la edición: un reintento incierto de la edición recupera el resultado confirmado. */
export function saveReservation(draft:ReservationDraft,operationKey:string,timeZone?:string){
  return apiFetch<Reservation>(draft.id?`reservations/${draft.id}`:"reservations",{method:draft.id?"PATCH":"POST",headers:idempotencyHeader(operationKey),body:JSON.stringify(payload(draft,timeZone))});
}
/** Cancelar con la garantía cobrada exige decidir si se devuelve o se retiene. */
/** `tableId` es la mesa donde se ubica al cliente al pasar a «En mesa»; `deposit`, qué hacer con la garantía al cancelar. */
export function setReservationStatus(id:string,status:ReservationStatus,options:{deposit?:ReservationDepositDecision;tableId?:string}={}){
  return apiFetch<void>(`reservations/${id}/status`,{method:"PATCH",body:JSON.stringify({status,...(options.deposit?{deposit:options.deposit}:{}),...(options.tableId?{tableId:options.tableId}:{})})});
}
export type DepositChargeDraft={method:string;reference:string;shiftId?:string};
/** Cobra la garantía en el turno de caja: entra al turno con su medio de pago. */
export function chargeReservationDeposit(id:string,draft:DepositChargeDraft,operationKey:string){
  return apiFetch<{paymentId:string;amount:string;methodName:string}>(`reservations/${id}/deposit`,{method:"POST",headers:idempotencyHeader(operationKey),body:JSON.stringify({method:draft.method,reference:draft.reference.trim(),...(draft.shiftId?{shiftId:draft.shiftId}:{})})});
}
/** Devuelve la garantía cobrada desde el turno de caja del usuario. */
export function refundReservationDeposit(id:string,operationKey:string){
  return apiFetch<void>(`reservations/${id}/deposit/refund`,{method:"POST",headers:idempotencyHeader(operationKey)});
}
