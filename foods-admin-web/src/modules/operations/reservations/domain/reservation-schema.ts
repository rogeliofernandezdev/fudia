import {z} from "zod";
import {serverClockTime,type ServerClock} from "@/shared/time/server-clock";
import type {FieldError,FieldErrors,Resolver} from "react-hook-form";
import type {ReservationDraft} from "./types";
import {reservationLocalParts,reservationWallTime} from "./reservation-time";

/** Fecha (YYYY-MM-DD) y hora (HH:MM) locales del formulario como instante. */
export function reservationStart(date:string,time:string,timeZone?:string){
  return reservationWallTime(date,time,timeZone);
}

/** Lee startsAt del API: PostgreSQL (formato OF) puede mandar el desfase sin minutos («+00»), que Date no acepta. */
export function parseReservationDate(value:string){
  return new Date(value.trim().replace(/(T\d{2}:\d{2}:\d{2}(?:\.\d+)?)([+-]\d{2})$/,"$1$2:00"));
}

function makeReservationSchema(timeZone?:string,currentTime=()=>Date.now()){return z.object({
  id:z.string().optional(),
  customerName:z.string().trim().min(1,"Ingresa el nombre del cliente.").max(180,"El nombre no puede superar 180 caracteres."),
  customerPhone:z.string().trim().max(40,"El teléfono no puede superar 40 caracteres."),
  date:z.string().min(1,"Selecciona la fecha."),
  time:z.string().min(1,"Selecciona la hora."),
  guests:z.string().min(1,"Indica el número de personas."),
  durationMinutes:z.string().min(1,"Indica la duración de la reserva."),
  toleranceMinutes:z.string().min(1,"Indica cuántos minutos se espera al cliente."),
  depositEnabled:z.boolean(),
  depositAmount:z.string(),
  tableId:z.string(),
  notes:z.string().trim().max(500,"Las notas no pueden superar 500 caracteres."),
}).superRefine((value,ctx)=>{
  if(value.date&&value.time){
    const now=currentTime();
    const startsAt=reservationStart(value.date,value.time,timeZone);
    if(Number.isNaN(startsAt.getTime())){
      ctx.addIssue({code:"custom",path:["time"],message:"Selecciona una fecha y hora válidas."});
    }else if(value.date<reservationLocalParts(new Date(now),timeZone).date){
      ctx.addIssue({code:"custom",path:["date"],message:"Elige hoy o una fecha futura."});
    }else if(startsAt.getTime()<=now){
      ctx.addIssue({code:"custom",path:["time"],message:"Elige una hora futura para la reserva."});
    }
  }

  const guests=Number(value.guests);
  if(!Number.isInteger(guests)||guests<1||guests>100){
    ctx.addIssue({code:"custom",path:["guests"],message:"Ingresa entre 1 y 100 personas."});
  }

  const duration=Number(value.durationMinutes);
  if(!Number.isInteger(duration)||duration<15||duration>360||duration%15!==0){
    ctx.addIssue({code:"custom",path:["durationMinutes"],message:"Usa una duración entre 15 y 360 minutos, en bloques de 15."});
  }

  const tolerance=Number(value.toleranceMinutes);
  if(value.toleranceMinutes&&(!Number.isInteger(tolerance)||tolerance<0||tolerance>240)){
    ctx.addIssue({code:"custom",path:["toleranceMinutes"],message:"Usa una tolerancia entre 0 y 240 minutos."});
  }

  const deposit=value.depositAmount.trim();
  if(value.depositEnabled&&(!/^[0-9]{1,10}([.][0-9]{1,2})?$/.test(deposit)||Number(deposit)<=0)){
    ctx.addIssue({code:"custom",path:["depositAmount"],message:"Ingresa un importe mayor a cero, con hasta dos decimales."});
  }
})}
export const reservationSchema=makeReservationSchema();

export const reservationResolver:Resolver<ReservationDraft,{timeZone?:string;clock?:ServerClock}>=(values,context)=>{
  const result=makeReservationSchema(context?.timeZone,()=>serverClockTime(context?.clock)).safeParse(values);
  if(result.success)return {values:result.data,errors:{}};
  const errors:Record<string,FieldError>={};
  for(const issue of result.error.issues){
    const field=issue.path[0];
    if(typeof field==="string"&&!errors[field]){
      errors[field]={type:issue.code,message:issue.message};
    }
  }
  return {values:{},errors:errors as FieldErrors<ReservationDraft>};
};
