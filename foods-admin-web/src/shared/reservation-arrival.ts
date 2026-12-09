export type ReservationArrival={remainingMs:number;fraction:number;label:string;warning:boolean;expired:boolean;deadlineMs:number};
export type ReservationPreNotice={remainingMs:number;minutes:number;label:string;started:boolean};
export const RESERVATION_WARNING_MS=3*60_000;
const pad=(value:number)=>String(value).padStart(2,"0");

/** PostgreSQL may return its UTC offset as +00 rather than +00:00. */
export function reservationStartMs(startsAt:string){
  return Date.parse(startsAt.trim().replace(/(T\d{2}:\d{2}:\d{2}(?:\.\d+)?)([+-]\d{2})$/,"$1$2:00"));
}

export function reservationArrival(startsAt:string,toleranceMinutes:number,nowMs:number):ReservationArrival{
  const startMs=reservationStartMs(startsAt);
  const toleranceMs=Math.max(0,Math.floor(Number(toleranceMinutes)||0))*60_000;
  const deadlineMs=Number.isFinite(startMs)?startMs+toleranceMs:Number.NaN;
  const remainingMs=Number.isFinite(deadlineMs)?Math.max(0,Math.min(toleranceMs,deadlineMs-nowMs)):0;
  const seconds=Math.ceil(remainingMs/1000),hours=Math.floor(seconds/3600),minutes=Math.floor((seconds%3600)/60),rest=seconds%60;
  return {remainingMs,fraction:toleranceMs>0?remainingMs/toleranceMs:0,label:hours>0?`${hours}:${pad(minutes)}:${pad(rest)}`:`${minutes}:${pad(rest)}`,warning:remainingMs>0&&remainingMs<=RESERVATION_WARNING_MS,expired:remainingMs<=0,deadlineMs};
}

export function reservationPreNotice(startsAt:string,nowMs:number):ReservationPreNotice{
  const startMs=reservationStartMs(startsAt);
  const remainingMs=Number.isFinite(startMs)?Math.max(0,startMs-nowMs):0;
  const minutes=Math.ceil(remainingMs/60_000);
  const label=minutes<=0?"Por comenzar":minutes<60?`En ${minutes} min`:minutes%60===0?`En ${minutes/60} h`:`En ${Math.floor(minutes/60)} h ${minutes%60} min`;
  return {remainingMs,minutes,label,started:remainingMs<=0};
}
