"use client";
import {useEffect,useState} from "react";
import {useQueryClient,type QueryClient} from "@tanstack/react-query";
import {openEventStream} from "@/shared/live/event-stream";

/** Consulta de respaldo con el canal conectado: el aviso llega en menos de un segundo. */
export const CHAT_LIVE_POLL={pending:5_000,idle:30_000} as const;

/** Consultas del chat de este QR que siguen al aviso: la conversación y el seguimiento del pedido. */
const CHAT_LIVE_KEYS=new Set(["web-chat","web-chat-tracking"]);

function refreshChat(client:QueryClient,qr:string){
  // Un solo recorrido de la caché. El seguimiento solo se relee si su panel está
  // abierto (consulta activa); cerrado, queda marcado y se lee al abrirlo.
  // cancelRefetch:false reutiliza una lectura en curso (p. ej., la del envío).
  void client.invalidateQueries({predicate:query=>query.queryKey[1]===qr&&CHAT_LIVE_KEYS.has(String(query.queryKey[0]))},{cancelRefetch:false});
}

/**
 * Canal en vivo del chat público: una sola conexión por QR mientras la sesión
 * del chat es válida. Cada aviso `change` vuelve a leer `['web-chat', qr]` y, con
 * su panel abierto, `['web-chat-tracking', qr]` (listo, enviado y en camino
 * escriben en el chat, así que avisan). El aviso no trae mensajes, así que no hay duplicados ni orden que reconstruir.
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
