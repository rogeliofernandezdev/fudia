"use client";
import {useEffect} from "react";
import {useQueryClient,type Query,type QueryClient} from "@tanstack/react-query";
import {useSession} from "@/providers/session-context";
import {liveThrottleWait,matchesLiveTopics,needsLiveResync,setLiveConnected,usesFirestore} from "./live-state";
import {openEventStream} from "./live-channel";

const EVENTS_URL="/api/admin/events";

type Deferred=Map<string,ReturnType<typeof setTimeout>>;

/** Pestaña oculta (otra pestaña, ventana minimizada o pantalla bloqueada). */
const isHidden=()=>typeof document!=="undefined"&&document.hidden;

/**
 * Con la pestaña oculta nadie mira la pantalla: el aviso solo marca la consulta
 * como desactualizada (`refetchType:"none"`) y se relee una vez al volver. Las
 * alertas con sonido (`meta.liveWhileHidden`) se releen siempre.
 */
const refetchType=()=>isHidden()?"none" as const:"active" as const;

/**
 * Relee las consultas en vivo afectadas. `resync` (al conectar) omite las recién
 * cargadas. Una consulta con `liveThrottle` y dato reciente no se relee al momento:
 * queda una sola relectura pendiente para cuando se cumpla el plazo, por muchos
 * avisos que lleguen mientras tanto. Con la pestaña oculta solo se releen las
 * alertas con sonido; el resto queda marcado para cuando se vuelva.
 */
function refreshLive(client:QueryClient,deferred:Deferred,topics?:ReadonlySet<string>,resync=false){
  const now=Date.now();
  const hidden=isHidden();
  const later:Query[]=[];
  const affected=(query:Query)=>matchesLiveTopics(query,topics)&&(!resync||needsLiveResync(query,now));
  // cancelRefetch:false reutiliza una lectura en curso (por ejemplo, la que lanzó
  // la propia mutación) en vez de cancelarla y repetirla.
  if(hidden){
    void client.invalidateQueries({predicate:query=>affected(query)&&!query.meta?.liveWhileHidden,refetchType:"none"},{cancelRefetch:false});
    void client.invalidateQueries({predicate:query=>affected(query)&&Boolean(query.meta?.liveWhileHidden)},{cancelRefetch:false});
    return;
  }
  void client.invalidateQueries({predicate:query=>{
    if(!affected(query))return false;
    if(liveThrottleWait(query,now)>0){later.push(query);return false}
    return true;
  }},{cancelRefetch:false});
  for(const query of later){
    if(deferred.has(query.queryHash))continue;
    deferred.set(query.queryHash,setTimeout(()=>{
      deferred.delete(query.queryHash);
      void client.invalidateQueries({queryKey:query.queryKey,exact:true,refetchType:refetchType()},{cancelRefetch:false});
    },liveThrottleWait(query,now)));
  }
}

/** Al volver a la pestaña: una sola relectura de lo que quedó desactualizado mientras estuvo oculta. */
function resumeLive(client:QueryClient){
  if(isHidden())return;
  void client.invalidateQueries({predicate:query=>query.state.isInvalidated&&matchesLiveTopics(query)},{cancelRefetch:false});
}

/**
 * Abre el canal en vivo del local de la sesión: una sola conexión por empresa y
 * local, que se cierra al cerrar sesión o cambiar de local. Cada evento `change`
 * refresca solo las consultas que declararon esos temas en `meta.live` (las
 * pesadas, agrupadas con `liveThrottle`). En Firestore, conectar o desconectar
 * solo cambia el estado del canal: sus DTO actualizan los datos. La relectura
 * por conexión y los intervalos solo pertenecen al modo SSE de compatibilidad.
 * Con la pestaña oculta los avisos solo marcan; al volver se relee una vez.
 * Reintentos, vigilancia del latido y reanudación: `openEventStream`.
 */
export function LiveUpdates(){
  const client=useQueryClient();
  const {organization,location}=useSession();
  const scope=organization&&location?`${organization.id}:${location.id}`:"";
  useEffect(()=>{
    if(!scope||(!usesFirestore()&&typeof EventSource==="undefined"))return;
    const deferred:Deferred=new Map();
    const close=openEventStream(EVENTS_URL,{
      events:{change:data=>{
        try{
          const topics=(JSON.parse(data) as {topics?:string[]}).topics??[];
          if(topics.length)refreshLive(client,deferred,topics.includes("*")?undefined:new Set(topics));
        }catch{/* Se conserva el último DTO válido ante un aviso ilegible. */}
      }},
      onConnected:connected=>{setLiveConnected(connected);if(!usesFirestore())refreshLive(client,deferred,undefined,connected)},
    });
    const onVisibility=()=>resumeLive(client);
    if(typeof document!=="undefined")document.addEventListener("visibilitychange",onVisibility);
    return ()=>{
      close();setLiveConnected(false);deferred.forEach(clearTimeout);deferred.clear();
      if(typeof document!=="undefined")document.removeEventListener("visibilitychange",onVisibility);
    };
  },[client,scope]);
  return null;
}
