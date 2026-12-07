"use client";
import {useMemo,type Ref} from "react";
import {FormField,Select} from "@/design-system";
import {reservationStart} from "../domain/reservation-schema";

const hours=Array.from({length:24},(_,index)=>String(index).padStart(2,"0"));
const minutes=Array.from({length:12},(_,index)=>String(index*5).padStart(2,"0"));

/** Reloj de 24 horas: conserva minutos existentes y deshabilita instantes pasados. */
export function ReservationTimePicker({date,value,onChange,onBlur,inputRef,now,timeZone,error,disabled=false}:{
  date:string;value:string;onChange:(value:string)=>void;onBlur:()=>void;inputRef:Ref<HTMLSelectElement>;
  now:number;timeZone:string;error?:string;disabled?:boolean;
}){
  const [hour="",minute=""]=value.split(":");
  const choices=useMemo(()=>{
    const values=Array.from(new Set([...minutes,...(/^\d{2}$/.test(minute)?[minute]:[])])).sort();
    return hours.map(hour=>({hour,minutes:values.map(minute=>({minute,disabled:!(reservationStart(date,`${hour}:${minute}`,timeZone).getTime()>now)}))}));
  },[date,minute,now,timeZone]);
  const selected=choices.find(choice=>choice.hour===hour);
  return <FormField as="div" className="reservation-time" label="Hora" help="Formato de 24 horas." error={error}>
    <div className="reservation-time-input" role="group" aria-label="Hora de la reserva">
      <Select ref={inputRef} aria-label="Horas" aria-invalid={Boolean(error)} value={hour} disabled={disabled||!date} onBlur={onBlur} onChange={event=>{
        const next=choices.find(choice=>choice.hour===event.target.value);
        const available=next?.minutes.filter(choice=>!choice.disabled)??[];
        const nextMinute=available.find(choice=>choice.minute===minute)??available[0];
        if(next&&nextMinute)onChange(`${next.hour}:${nextMinute.minute}`);
      }}>
        <option value="" disabled>HH</option>
        {choices.map(choice=><option key={choice.hour} value={choice.hour} disabled={choice.minutes.every(minute=>minute.disabled)}>{choice.hour}</option>)}
      </Select>
      <span aria-hidden="true">:</span>
      <Select aria-label="Minutos" aria-invalid={Boolean(error)} value={minute} disabled={disabled||!date||!hour} onBlur={onBlur} onChange={event=>onChange(`${hour}:${event.target.value}`)}>
        <option value="" disabled>MM</option>
        {(selected?.minutes??minutes.map(minute=>({minute,disabled:false}))).map(choice=><option key={choice.minute} value={choice.minute} disabled={choice.disabled}>{choice.minute}</option>)}
      </Select>
    </div>
  </FormField>;
}
