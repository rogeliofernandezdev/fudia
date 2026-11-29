"use client";
import {useEffect,useState} from "react";
import {useQueryClient,type QueryClient} from "@tanstack/react-query";

const RETRY_MIN_MS=5_000;
const RETRY_MAX_MS=60_000;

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
 * Si el canal cae, el chat sigue con su consulta periódica normal y se reintenta
 * con espera creciente y variación aleatoria. Enviar sigue siendo HTTP.
 */
export function useChatEvents(qr:string,enabled:boolean):boolean{
  const client=useQueryClient();
  const [connected,setConnected]=useState(false);
  useEffect(()=>{
    if(!enabled||typeof EventSource==="undefined")return;
    let source:EventSource|null=null;
    let retry:ReturnType<typeof setTimeout>|undefined;
    let wait=RETRY_MIN_MS;
    let disposed=false;
    let isConnected=false;
    const mark=(value:boolean)=>{
      const changed=value!==isConnected;
      isConnected=value;
      setConnected(value);
      // Conectar o perder el canal cambia el intervalo de respaldo y puede haber
      // cambios no avisados: se relee una vez.
      if(changed)refreshChat(client,qr);
    };
    const close=()=>{
      if(source){source.close();source=null}
      if(retry)clearTimeout(retry);
      retry=undefined;
    };
    const connect=()=>{
      if(disposed)return;
      source=new EventSource(`/api/public/chat/${encodeURIComponent(qr)}/events`);
      source.addEventListener("ready",()=>{wait=RETRY_MIN_MS;mark(true)});
      source.addEventListener("change",()=>refreshChat(client,qr));
      // La sesión venció: no se reintenta; la lectura del estado muestra cómo volver.
      source.addEventListener("expired",()=>{close();mark(false)});
      source.onerror=()=>{
        // Un corte (o el cierre periódico del servidor) deja EventSource
        // reconectando solo; un error del BFF (403, 410, 503) lo deja cerrado.
        if(source?.readyState===EventSource.CONNECTING){mark(false);return}
        close();
        mark(false);
        if(disposed)return;
        retry=setTimeout(connect,Math.round(wait*(0.75+Math.random()*0.5)));
        wait=Math.min(wait*2,RETRY_MAX_MS);
      };
    };
    connect();
    return ()=>{disposed=true;close();setConnected(false)};
  },[client,enabled,qr]);
  return enabled&&connected;
}
