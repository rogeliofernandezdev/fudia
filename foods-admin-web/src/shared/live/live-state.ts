import type {Query} from "@tanstack/react-query";

/**
 * Temas que el backend avisa por el canal en vivo (`GET /v1/admin/events`) cuando
 * se confirma una escritura del local. Coinciden con las migraciones 000138 y
 * 000159: `inventory` (Kardex y saldos), `purchases` (órdenes, recepciones,
 * devoluciones y proveedores) y `access` (roles, asignaciones y módulos de la
 * empresa, que cambian el contexto de sesión).
 */
export type LiveTopic="delivery-partner"|"whatsapp-link"|"attendance"|"orders"|"kitchen"|"payments"|"cash"|"notices"|"pay"|"availability"|"catalog"|"delivery"|"salon"|"reservations"|"inventory"|"purchases"|"customers"|"access";

/** Temas de la consulta: fijos o según su estado (p. ej. cuántas páginas cargó). */
export type LiveTopics=readonly LiveTopic[]|((query:Query)=>readonly LiveTopic[]);

/**
 * Una consulta en vivo declara `meta:{live:["kitchen","orders"]}`.
 * Firestore entrega DTO completos; no se admiten intervalos HTTP.
 *
 * `liveThrottle` (ms) agrupa los avisos de una consulta pesada: si su dato tiene
 * menos de esa edad, el aviso no relee al momento sino una sola vez al cumplirse
 * el plazo, aunque lleguen varios avisos (regla de peticiones mínimas).
 *
 * `liveWhileHidden` mantiene la relectura por aviso con la pestaña oculta: solo
 * para las consultas que alertan con sonido (campana y pagos detectados), que
 * deben sonar aunque nadie esté mirando el panel.
 */
export type LiveQueryMeta={live?:LiveTopics;liveThrottle?:number;liveWhileHidden?:boolean};

declare module "@tanstack/react-query" {
  interface Register {queryMeta:LiveQueryMeta&Record<string,unknown>}
}

let connected=false;
const connectionListeners=new Set<()=>void>();
const accessErrors=new Map<string,"expired"|"forbidden">();
export const liveAccessError=(channel:string)=>accessErrors.get(channel);
export function setLiveAccessError(channel:string,error?:"expired"|"forbidden"){
 if(accessErrors.get(channel)===error)return;
 if(error)accessErrors.set(channel,error);else accessErrors.delete(channel);
 connectionListeners.forEach(listener=>listener());
}

export function isLiveConnected(){return connected}
export function subscribeLiveConnection(listener:()=>void){connectionListeners.add(listener);return()=>{connectionListeners.delete(listener)}}
export function setLiveConnected(value:boolean){if(connected===value)return;connected=value;connectionListeners.forEach(listener=>listener())}

function topicsOf(query:Query):readonly LiveTopic[]{
  const live=query.meta?.live;
  return (typeof live==="function"?live(query):live)??[];
}

/** Nunca programa lecturas HTTP, tampoco sin configuración o durante una desconexión. */
export function liveRefetchInterval():false{return false}

/** Milisegundos que faltan para que un aviso pueda releer la consulta (0: ya puede). */
export function liveThrottleWait(query:Query,now=Date.now()){
  const throttle=query.meta?.liveThrottle;
  const updated=query.state.dataUpdatedAt;
  if(!throttle||!updated)return 0;
  return Math.max(0,updated+throttle-now);
}

/** ¿La consulta es en vivo y depende de alguno de los temas avisados? Sin temas: cualquiera en vivo. */
export function matchesLiveTopics(query:Query,topics?:ReadonlySet<string>){
  const own=topicsOf(query);
  return topics?own.some(topic=>topics.has(topic)):own.length>0;
}
