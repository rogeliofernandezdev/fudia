"use client";
import {useSyncExternalStore} from "react";
import {Status} from "@/design-system";
import {isLiveConnected,liveAccessError,subscribeLiveConnection} from "./live-state";
import {connectionStatus} from "./connection-status";

const subscribeOnline=(listener:()=>void)=>{
 window.addEventListener("online",listener);window.addEventListener("offline",listener);
 return()=>{window.removeEventListener("online",listener);window.removeEventListener("offline",listener)};
};
const browserOnline=()=>navigator.onLine;
const serverOnline=()=>true;
const serverConnected=()=>false;

/** Existing visual tokens; no HTTP health checks, focus reads or retry loop. */
export function LiveConnectionStatus({connected,apiError=false,channel="/api/admin/events"}:{connected?:boolean;apiError?:boolean;channel?:string}){
 const global=useSyncExternalStore(subscribeLiveConnection,isLiveConnected,serverConnected);
 const online=useSyncExternalStore(subscribeOnline,browserOnline,serverOnline);
 const accessError=useSyncExternalStore(subscribeLiveConnection,()=>liveAccessError(channel),()=>undefined);
 const state=connectionStatus({online,connected:connected??global,apiError,accessError});
 return <span role="status" aria-label={`Actualizaciones: ${state.label}`} title={state.detail}><Status tone={state.tone}>{state.label}</Status></span>;
}
