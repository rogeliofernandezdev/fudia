import {reservationArrival,reservationStartMs} from "@/shared/reservation-arrival";
import type {Reservation} from "./types";

export type ClockReservation=Pick<Reservation,"startsAt"|"toleranceMinutes"|"status">;
const waiting=(item:ClockReservation)=>item.status==="pending"||item.status==="confirmed";

export function reservationToleranceLabel(item:ClockReservation,now:number){
  if(!waiting(item)||!(reservationStartMs(item.startsAt)<=now))return "";
  const arrival=reservationArrival(item.startsAt,item.toleranceMinutes,now);
  return arrival.expired?"Tolerancia vencida":`Tolerancia: ${arrival.label}`;
}

/** No ticking for terminal records or expired waits; sleep until a future start. */
export function reservationClockDelay(items:ClockReservation[],now:number){
  let delay=Infinity;
  for(const item of items){
    if(!waiting(item))continue;
    const start=reservationStartMs(item.startsAt),end=start+item.toleranceMinutes*60_000;
    if(start>now)delay=Math.min(delay,start-now);
    else if(end>now)delay=Math.min(delay,1000,end-now);
  }
  return Number.isFinite(delay)?Math.min(delay,2_147_483_647):null;
}
