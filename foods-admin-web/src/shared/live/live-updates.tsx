"use client";
import {useEffect} from "react";
import {useQueryClient,type QueryClient} from "@tanstack/react-query";
import {useSession} from "@/providers/session-context";
import {matchesLiveTopics,setLiveConnected} from "./live-state";
import {openEventStream} from "./event-stream";

const EVENTS_URL="/api/admin/events";

function refreshLive(client:QueryClient,topics?:ReadonlySet<string>){
  // cancelRefetch:false reutiliza una lectura en curso (por ejemplo, la que lanzó
  // la propia mutación) en vez de cancelarla y repetirla.
  void client.invalidateQueries({predicate:query=>matchesLiveTopics(query,topics)},{cancelRefetch:false});
}

/**
 * Abre el canal en vivo del local de la sesión: una sola conexión por empresa y
 * local, que se cierra al cerrar sesión o cambiar de local. Cada evento `change`
 * refresca solo las consultas que declararon esos temas en `meta.live`. Al
 * conectar o perder el canal se refrescan todas las consultas en vivo: así cambian
 * de intervalo al momento y recuperan lo que pudo cambiar mientras no había canal.
 * Reintentos, vigilancia del latido y reanudación: `openEventStream`.
 */
export function LiveUpdates(){
  const client=useQueryClient();
  const {organization,location}=useSession();
  const scope=organization&&location?`${organization.id}:${location.id}`:"";
  useEffect(()=>{
    if(!scope||typeof EventSource==="undefined")return;
    const close=openEventStream(EVENTS_URL,{
      events:{change:data=>{
        try{
          const topics=(JSON.parse(data) as {topics?:string[]}).topics??[];
          if(topics.length)refreshLive(client,new Set(topics));
        }catch{/* Un evento ilegible se ignora: la consulta de respaldo lo cubre. */}
      }},
      onConnected:connected=>{setLiveConnected(connected);refreshLive(client)},
    });
    return ()=>{close();setLiveConnected(false)};
  },[client,scope]);
  return null;
}
