"use client";

import {useEffect,useRef,useState} from "react";
import {Icon} from "@/design-system";
import {reservationArrival} from "../domain/reservation-arrival";

/**
 * Mesa reservada a la espera del cliente: un anillo alrededor del plato se vacía
 * con la tolerancia; bajo él, quién reservó y la cuenta regresiva. Al llegar a
 * cero pide el plano de nuevo: el API ya no envía la reserva y la mesa vuelve a «Libre».
 */
export function ReservationWait({plate,plateClassName,customerName,startsAt,toleranceMinutes,onExpire}:{
  plate:string;
  plateClassName:string;
  customerName:string;
  startsAt:string;
  toleranceMinutes:number;
  onExpire:()=>void;
}){
  const[now,setNow]=useState(()=>Date.now());
  const arrival=reservationArrival(startsAt,toleranceMinutes,now);
  const expireRef=useRef(onExpire);
  useEffect(()=>{expireRef.current=onExpire},[onExpire]);
  useEffect(()=>{
    if(arrival.expired){expireRef.current();return}
    const timer=window.setInterval(()=>setNow(Date.now()),1000);
    return()=>window.clearInterval(timer);
  },[arrival.expired]);
  const tone=arrival.warning?" is-warning":"";
  return(
    <>
      <span className={`salon-table-ring${tone}`} aria-hidden="true">
        <svg viewBox="0 0 100 100" focusable="false">
          <circle className="salon-table-ring-track" cx="50" cy="50" r="47" pathLength={100}/>
          <circle className="salon-table-ring-left" cx="50" cy="50" r="47" pathLength={100} strokeDasharray="100" strokeDashoffset={100-arrival.fraction*100}/>
        </svg>
        <strong className={plateClassName}><span>{plate}</span></strong>
      </span>
      <span className="salon-table-wait">
        <span className="salon-table-guest"><Icon name="calendar" size={14}/><span title={customerName}>{customerName}</span></span>
        <small className="salon-table-caption">Tolerancia <b className={`salon-table-countdown${tone}`}>{arrival.label}</b></small>
      </span>
    </>
  );
}
