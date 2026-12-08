"use client";
import {useEffect} from "react";
import type {FloorSnapshot} from "../domain/types";

/** One deadline per view: starts/expirations need no database write or SSE. */
export function useFloorSchedule(data:FloorSnapshot|undefined,updatedAt:number,refetch:(options:{cancelRefetch:boolean})=>unknown){
  const observedAt=data?.observedAt,nextChangeAt=data?.nextChangeAt;
  useEffect(()=>{
    if(!observedAt||!nextChangeAt||!updatedAt)return;
    // Measure from receipt of the snapshot to tolerate an incorrect device clock.
    const duration=Date.parse(nextChangeAt)-Date.parse(observedAt);
    if(!Number.isFinite(duration))return;
    const deadline=updatedAt+Math.max(0,duration);
    let timer:ReturnType<typeof setTimeout>|undefined;
    let fired=false;
    function schedule(){
      clearTimeout(timer);
      if(document.hidden||fired)return;
      const remaining=deadline-Date.now();
      if(remaining>0){timer=setTimeout(schedule,Math.min(remaining,2_147_483_647));return}
      fired=true;
      // Reuse a simultaneous SSE/focus read instead of cancelling and repeating it.
      void refetch({cancelRefetch:false});
    }
    schedule();
    document.addEventListener("visibilitychange",schedule);
    return()=>{clearTimeout(timer);document.removeEventListener("visibilitychange",schedule)};
  },[observedAt,nextChangeAt,updatedAt,refetch]);
}
