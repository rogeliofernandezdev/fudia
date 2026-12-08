"use client";
import {useEffect,useState} from "react";
import {serverClockTime,type ServerClock} from "@/shared/time/server-clock";

/** Un reloj local por formulario; se actualiza por minuto y al volver a la pestaña. */
export function useReservationFormClock(clock?:ServerClock){
  const [now,setNow]=useState(()=>Date.now());
  const observedAt=clock?.observedAt,receivedAt=clock?.receivedAt;
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    function tick(){
      clearTimeout(timer);
      if(document.hidden)return;
      const next=Date.now();setNow(next);
      timer=setTimeout(tick,60_000-serverClockTime({observedAt,receivedAt},next)%60_000);
    }
    tick();
    document.addEventListener("visibilitychange",tick);
    return()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",tick)};
  },[observedAt,receivedAt]);
  return serverClockTime(clock,now);
}
