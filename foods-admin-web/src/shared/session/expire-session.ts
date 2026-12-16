"use client";
import {broadcastSessionChange} from "./session-events";
import {clearLiveResponses} from "@/shared/live/live-responses";

let signOutInProgress=false;
let expirationInProgress=false;
const listeners=new Set<()=>void>();
const notify=()=>listeners.forEach(listener=>listener());

/**
 * Cierre manual en curso: el 401 que llega después es esperado y no debe abrir
 * la salida por «sesión vencida» (segunda llamada y recarga completa).
 */
export function beginSignOut():void{
  signOutInProgress=true;
  expirationInProgress=false;
  clearLiveResponses();
  notify();
}

/** Restablece el guard al llegar al login o iniciar una sesión válida tras una navegación SPA. */
export function resetSessionExpiration():void{
  if(!signOutInProgress&&!expirationInProgress)return;
  signOutInProgress=false;
  expirationInProgress=false;
  notify();
}

export function isSessionExpiring():boolean{
  return expirationInProgress;
}

export function subscribeSessionExpiration(listener:()=>void):()=>void{
  listeners.add(listener);
  return()=>{listeners.delete(listener)};
}

export function expireBrowserSession():void{
  if(typeof window==="undefined"||signOutInProgress||expirationInProgress)return;
  expirationInProgress=true;
  clearLiveResponses();
  notify();
  // Solo borra la cookie en el BFF: la sesión ya venció en el backend.
  // El tope evita quedar atrapado en pantalla de error si la red tarda o falla.
  const signal=typeof AbortSignal!=="undefined"&&"timeout" in AbortSignal?AbortSignal.timeout(2000):undefined;
  void fetch("/api/session?scope=local",{method:"DELETE",...(signal?{signal}:{})})
    .catch(()=>{})
    .finally(()=>{
      broadcastSessionChange("signed-out");
      window.location.replace("/login");
    });
}
