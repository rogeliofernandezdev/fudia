"use client";
import {useEffect,useState} from "react";
import {useQueryClient,type QueryClient} from "@tanstack/react-query";
import {openEventStream} from "@/shared/live/live-channel";
import {usesFirestore} from "@/shared/live/live-state";

/** Consulta de respaldo con el canal conectado: el aviso llega en menos de un segundo. */
export const CHAT_LIVE_POLL={pending:5_000,idle:30_000} as const;

/** Consultas del chat de este QR que siguen al aviso: la conversación y el seguimiento del pedido. */
const CHAT_LIVE_KEYS=new Set(["web-chat","web-chat-tracking"]);

function refreshChat(client:QueryClient,qr:string,resync=false){
  // Un solo recorrido de la caché. El seguimiento solo se relee si su panel está
  // abierto (consulta activa); cerrado, queda marcado y se lee al abrirlo.
  // cancelRefetch:false reutiliza una lectura en curso (p. ej., la del envío).
  void client.invalidateQueries({predicate:query=>query.queryKey[1]===qr&&CHAT_LIVE_KEYS.has(String(query.queryKey[0]))&&(!resync||query.state?.isInvalidated||!query.state?.dataUpdatedAt||Date.now()-query.state.dataUpdatedAt>=15_000),refetchType:typeof document!=="undefined"&&document.hidden?"none":"active"},{cancelRefetch:false});
}

/**
 * Canal en vivo del chat público: una sola conexión por QR mientras la sesión
 * del chat es válida. Cada aviso `change` vuelve a leer `['web-chat', qr]` y, con
 * su panel abierto, `['web-chat-tracking', qr]` (listo, enviado y en camino
 * escriben en el chat, así que avisan). El aviso no trae mensajes, así que no hay duplicados ni orden que reconstruir.
 * Al conectar omite datos recientes; al volver relee lo invalidado.
 * Si la sesión vence (`expired`) no se reintenta. Reintentos con espera creciente
 * y aleatoria, vigilancia del latido y reanudación: `openEventStream`. Enviar
 * sigue siendo HTTP.
 */
export function useChatEvents(qr:string,enabled:boolean):boolean{
  const client=useQueryClient();
  const [connected,setConnected]=useState(false);
  useEffect(()=>{
    if(!enabled||(!usesFirestore()&&typeof EventSource==="undefined"))return;
    const close=openEventStream(`/api/public/chat/${encodeURIComponent(qr)}/events`,{
      events:{change:()=>refreshChat(client,qr)},
      terminal:["expired"],
      onConnected:value=>{setConnected(value);if(!usesFirestore())refreshChat(client,qr,true)},
    });
    const resume=()=>{if(!document.hidden)refreshChat(client,qr,true)};
    if(typeof document!=="undefined")document.addEventListener("visibilitychange",resume);
    return ()=>{close();setConnected(false);if(typeof document!=="undefined")document.removeEventListener("visibilitychange",resume)};
  },[client,enabled,qr]);
  return enabled&&connected;
}
