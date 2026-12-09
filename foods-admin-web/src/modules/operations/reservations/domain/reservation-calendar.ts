import {parseReservationDate} from "./reservation-schema";
import {reservationWallTime} from "./reservation-time";
import type {Reservation} from "./types";

export type ReservationCalendarMode="day"|"week"|"month";
/** Franjas del reloj civil; no representan disponibilidad de mesas ni horario comercial. */
export const reservationCalendarHours=Array.from({length:24},(_,hour)=>hour);
/** Primera hora reservable dentro de la franja, en los mismos bloques de 5 min del formulario. */
export function nextReservationCalendarTime(day:string,hour:number,timeZone:string,now=Date.now()){
 for(let minute=0;minute<60;minute+=5){
  const time=`${String(hour).padStart(2,"0")}:${String(minute).padStart(2,"0")}`;
  if(reservationWallTime(day,time,timeZone).getTime()>now)return time;
 }
 return "";
}
export function canCreateReservationSlot(day:string,hour:number,timeZone:string,now=Date.now()){
 return Boolean(nextReservationCalendarTime(day,hour,timeZone,now));
}
const dateFormats=new Map<string,Intl.DateTimeFormat>();
function formatter(timeZone:string,withHour=false){
 const key=`${timeZone}:${withHour}`;
 let format=dateFormats.get(key);
 if(!format){format=new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit",...(withHour?{hour:"2-digit",hourCycle:"h23" as const}:{})});dateFormats.set(key,format)}
 return format;
}
/** El día pertenece al local, aunque el navegador tenga otra zona horaria. */
export function reservationCalendarDay(value:Date|string,timeZone:string){
 const date=typeof value==="string"?parseReservationDate(value):value;
 if(Number.isNaN(date.getTime()))return "";
 const parts=Object.fromEntries(formatter(timeZone).formatToParts(date).map(part=>[part.type,part.value]));
 return `${parts.year}-${parts.month}-${parts.day}`;
}
export function shiftCalendarDay(day:string,amount:number){
 const date=new Date(`${day}T12:00:00Z`);date.setUTCDate(date.getUTCDate()+amount);return date.toISOString().slice(0,10);
}
export function reservationCalendarRange(mode:ReservationCalendarMode,anchor:string){
 let from=anchor;
 if(mode==="month")from=`${anchor.slice(0,7)}-01`;
 if(mode!=="day"){const weekday=new Date(`${from}T12:00:00Z`).getUTCDay();from=shiftCalendarDay(from,-((weekday+6)%7))}
 const length=mode==="day"?1:mode==="week"?7:42;
 return {from,to:shiftCalendarDay(from,length),days:Array.from({length},(_,index)=>shiftCalendarDay(from,index))};
}
export function moveReservationCalendar(mode:ReservationCalendarMode,anchor:string,direction:number){
 if(mode!=="month")return shiftCalendarDay(anchor,direction*(mode==="week"?7:1));
 const date=new Date(`${anchor.slice(0,7)}-01T12:00:00Z`);date.setUTCMonth(date.getUTCMonth()+direction);return date.toISOString().slice(0,10);
}
/** Indexa en memoria cada día que toca la reserva, también al cruzar medianoche. */
export function reservationsByCalendarDay(items:readonly Reservation[],days:readonly string[],timeZone:string){
 const grouped=new Map(days.map(day=>[day,[] as Reservation[]]));
 const sorted=[...items].sort((a,b)=>parseReservationDate(a.startsAt).getTime()-parseReservationDate(b.startsAt).getTime()||a.customerName.localeCompare(b.customerName));
 for(const item of sorted){
  const start=parseReservationDate(item.startsAt);
  if(Number.isNaN(start.getTime()))continue;
  const first=reservationCalendarDay(start,timeZone);
  const last=reservationCalendarDay(new Date(start.getTime()+Math.max(1,item.durationMinutes)*60000-1),timeZone);
  for(const day of days)if(day>=first&&day<=last)grouped.get(day)!.push(item);
 }
 return grouped;
}
export function reservationCalendarHour(item:Reservation,day:string,timeZone:string){
 if(reservationCalendarDay(item.startsAt,timeZone)<day)return 0;
 const parts=formatter(timeZone,true).formatToParts(parseReservationDate(item.startsAt));
 return Number(parts.find(part=>part.type==="hour")?.value??0);
}
