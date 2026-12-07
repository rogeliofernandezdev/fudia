"use client";
import {useEffect,useState} from "react";

/** Un reloj local por formulario; se actualiza por minuto y al volver a la pestaña. */
export function useReservationFormClock(){
  const [now,setNow]=useState(()=>Date.now());
  useEffect(()=>{
    let timer:ReturnType<typeof setTimeout>|undefined;
    function tick(){
      clearTimeout(timer);
      if(document.hidden)return;
      const next=Date.now();setNow(next);
      timer=setTimeout(tick,60_000-next%60_000);
    }
    tick();
    document.addEventListener("visibilitychange",tick);
    return()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",tick)};
  },[]);
  return now;
}
