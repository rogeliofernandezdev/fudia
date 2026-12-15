"use client";
import {useEffect,useState} from "react";
import {useQueryClient,type QueryClient} from "@tanstack/react-query";
import {openLiveChannel} from "@/shared/live/live-channel";
import {cacheConfirmedQuery} from "@/shared/live/confirmed-queries";
import type {ChatState} from "../domain/types";

/** Consultas del chat de este QR que siguen al aviso: la conversación y el seguimiento del pedido. */
const CHAT_LIVE_KEYS=new Set(["web-chat","web-chat-tracking"]);

function refreshChat(client:QueryClient,qr:string,invalidatedOnly=false){
  // Un solo recorrido de la caché. El seguimiento solo se relee si su panel está
  // abierto (consulta activa); cerrado, queda marcado y se lee al abrirlo.
  // cancelRefetch:false reutiliza una lectura en curso (p. ej., la del envío).
  void client.invalidateQueries({predicate:query=>query.queryKey[1]===qr&&CHAT_LIVE_KEYS.has(String(query.queryKey[0]))&&(!invalidatedOnly||query.state?.isInvalidated),refetchType:typeof document!=="undefined"&&document.hidden?"none":"active"},{cancelRefetch:false});
}

/**
 * Canal en vivo del chat público: una sola conexión por QR mientras la sesión
 * del chat es válida. Cada aviso `change` vuelve a leer `['web-chat', qr]` y, con
 * su panel abierto, `['web-chat-tracking', qr]` (listo, enviado y en camino
 * escriben en el chat, así que avisan). El contenido completo se aplica desde
 * la memoria del canal. Conectar y reconectar no releen el chat; al volver a
 * una pestaña solo se recupera lo invalidado.
 * Si la sesión vence (`expired`) no se reintenta. Firestore administra su propia
 * reconexión y `openLiveChannel` renueva las credenciales. Enviar
 * sigue siendo HTTP.
 */
export function useChatEvents(qr:string,enabled:boolean,onConnectionError?:(failed:boolean)=>void):boolean{
  const client=useQueryClient();
  const [connected,setConnected]=useState(false);
  useEffect(()=>{
    if(!enabled)return;
    const close=openLiveChannel(`/api/public/chat/${encodeURIComponent(qr)}/events`,{
      events:{change:()=>refreshChat(client,qr),unavailable:()=>onConnectionError?.(true),expired:()=>{
        const current=client.getQueryData<ChatState>(["web-chat",qr]);
        if(current)cacheConfirmedQuery(client,["web-chat",qr],`/api/public/chat/${qr}/state`,{...current,active:false,pending:false,expired:true});
      }},
      terminal:["expired"],
      onConnected:value=>{setConnected(value);if(value)onConnectionError?.(false)},
    });
    const resume=()=>{if(!document.hidden)refreshChat(client,qr,true)};
    if(typeof document!=="undefined")document.addEventListener("visibilitychange",resume);
    return ()=>{close();setConnected(false);if(typeof document!=="undefined")document.removeEventListener("visibilitychange",resume)};
  },[client,enabled,qr,onConnectionError]);
  return enabled&&connected;
}
