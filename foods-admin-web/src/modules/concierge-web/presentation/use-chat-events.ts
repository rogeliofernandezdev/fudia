"use client";
import {useEffect,useState} from "react";
import {useQueryClient,type QueryClient} from "@tanstack/react-query";
import {openEventStream} from "@/shared/live/event-stream";

/** Consulta de respaldo con el canal conectado: el aviso llega en menos de un segundo. */
export const CHAT_LIVE_POLL={pending:5_000,idle:30_000} as const;

function refreshChat(client:QueryClient,qr:string){
  // cancelRefetch:false reutiliza una lectura en curso (p. ej., la del envío).
  void client.invalidateQueries({queryKey:["web-chat",qr]},{cancelRefetch:false});
}

/**
 * Canal en vivo del chat público: una sola conexión por QR mientras la sesión
 * del chat es válida. Cada aviso `change` vuelve a leer `['web-chat', qr]`; el
 * aviso no trae mensajes, así que no hay duplicados ni orden que reconstruir.
 * Al conectar (y reconectar) también se relee: recupera lo que cambió sin canal.
 * Si la sesión vence (`expired`) no se reintenta. Reintentos con espera creciente
 * y aleatoria, vigilancia del latido y reanudación: `openEventStream`. Enviar
 * sigue siendo HTTP.
 */
export function useChatEvents(qr:string,enabled:boolean):boolean{
  const client=useQueryClient();
  const [connected,setConnected]=useState(false);
  useEffect(()=>{
    if(!enabled||typeof EventSource==="undefined")return;
    const close=openEventStream(`/api/public/chat/${encodeURIComponent(qr)}/events`,{
      events:{change:()=>refreshChat(client,qr)},
      terminal:["expired"],
      onConnected:value=>{setConnected(value);refreshChat(client,qr)},
    });
    return ()=>{close();setConnected(false)};
  },[client,enabled,qr]);
  return enabled&&connected;
}
