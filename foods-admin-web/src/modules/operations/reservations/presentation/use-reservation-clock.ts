"use client";
import {useEffect,useState} from "react";
import {serverClockTime,type ServerClock} from "@/shared/time/server-clock";
import {reservationClockDelay,type ClockReservation} from "../domain/reservation-clock";

/** One local clock per view; no requests, and paused while the tab is hidden. */
export function useReservationClock(items:ClockReservation[],clock?:ServerClock){
  const [now,setNow]=useState(()=>Date.now());
  const observedAt=clock?.observedAt,receivedAt=clock?.receivedAt;
  const schedule=JSON.stringify(items.map(({startsAt,toleranceMinutes,status})=>({startsAt,toleranceMinutes,status})));
  useEffect(()=>{
    const reservations:ClockReservation[]=JSON.parse(schedule);
    let timer:ReturnType<typeof setTimeout>|undefined;
    function tick(){
      clearTimeout(timer);
      if(document.hidden)return;
      const time=Date.now();setNow(time);
      const delay=reservationClockDelay(reservations,serverClockTime({observedAt,receivedAt},time));
      if(delay!==null)timer=setTimeout(tick,delay);
    }
    timer=setTimeout(tick,0);
    document.addEventListener("visibilitychange",tick);
    return()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",tick)};
  },[schedule,observedAt,receivedAt]);
  return serverClockTime(clock,now);
}
