import type {Query} from "@tanstack/react-query";

/**
 * Temas que el backend avisa por el canal en vivo (`GET /v1/admin/events`) cuando
 * se confirma una escritura del local. Coinciden con las migraciones 000138 y
 * 000159: `inventory` (Kardex y saldos), `purchases` (órdenes, recepciones,
 * devoluciones y proveedores) y `access` (roles, asignaciones y módulos de la
 * empresa, que cambian el contexto de sesión).
 */
export type LiveTopic="attendance"|"orders"|"kitchen"|"payments"|"cash"|"notices"|"pay"|"availability"|"catalog"|"delivery"|"salon"|"reservations"|"inventory"|"purchases"|"customers"|"access";

/** Intervalo de consulta: fijo, apagado o calculado con el estado de la consulta. */
export type LivePoll=number|false|((query:Query)=>number|false|undefined);

/** Temas de la consulta: fijos o según su estado (p. ej. cuántas páginas cargó). */
export type LiveTopics=readonly LiveTopic[]|((query:Query)=>readonly LiveTopic[]);

/**
 * Una consulta en vivo declara en `meta` los temas que la afectan y su intervalo
 * heredado: `meta:{live:["kitchen","orders"],poll:10_000}`. Firestore no usa
 * intervalos de lectura, ni durante una desconexión: solo aplica sus DTO y
 * reconecta el canal. `poll` se conserva para el transporte SSE de compatibilidad.
 *
 * `liveThrottle` (ms) agrupa los avisos de una consulta pesada: si su dato tiene
 * menos de esa edad, el aviso no relee al momento sino una sola vez al cumplirse
 * el plazo, aunque lleguen varios avisos (regla de peticiones mínimas).
 *
 * `liveWhileHidden` mantiene la relectura por aviso con la pestaña oculta: solo
 * para las consultas que alertan con sonido (campana y pagos detectados), que
 * deben sonar aunque nadie esté mirando el panel.
 */
export type LiveQueryMeta={live?:LiveTopics;poll?:LivePoll;liveThrottle?:number;liveWhileHidden?:boolean};

declare module "@tanstack/react-query" {
  interface Register {queryMeta:LiveQueryMeta&Record<string,unknown>}
}

/** Respaldo con el canal conectado: el aviso llega en menos de un segundo. */
export const LIVE_FALLBACK_MS=60_000;

/**
 * Al conectar el canal solo se releen las consultas con datos de más de esta edad:
 * lo recién cargado al abrir la página no se pide dos veces.
 */
export const LIVE_RESYNC_GRACE_MS=15_000;

let connected=false;

export function isLiveConnected(){return connected}
export function setLiveConnected(value:boolean){connected=value}

/** Firestore owns reconnection; losing it must never enable API polling. */
export function usesFirestore(){return process.env.NEXT_PUBLIC_LIVE_TRANSPORT==="firestore"}

function topicsOf(query:Query):readonly LiveTopic[]{
  const live=query.meta?.live;
  return (typeof live==="function"?live(query):live)??[];
}

/** `refetchInterval` por defecto del QueryClient: aplica `meta.poll` según el canal. */
export function liveRefetchInterval(query:Query):number|false{
  if(usesFirestore())return false;
  const poll=query.meta?.poll;
  const value=typeof poll==="function"?poll(query):poll;
  if(!value)return false;
  return connected&&topicsOf(query).length?Math.max(value,LIVE_FALLBACK_MS):value;
}

/** Milisegundos que faltan para que un aviso pueda releer la consulta (0: ya puede). */
export function liveThrottleWait(query:Query,now=Date.now()){
  const throttle=query.meta?.liveThrottle;
  const updated=query.state.dataUpdatedAt;
  if(!throttle||!updated)return 0;
  return Math.max(0,updated+throttle-now);
}

/** ¿Hay que releerla al conectar? Solo si su dato es más viejo que `LIVE_RESYNC_GRACE_MS` (o aún no tiene). */
export function needsLiveResync(query:Query,now=Date.now()){
  const updated=query.state.dataUpdatedAt;
  return !updated||now-updated>=LIVE_RESYNC_GRACE_MS;
}

/** ¿La consulta es en vivo y depende de alguno de los temas avisados? Sin temas: cualquiera en vivo. */
export function matchesLiveTopics(query:Query,topics?:ReadonlySet<string>){
  const own=topicsOf(query);
  return topics?own.some(topic=>topics.has(topic)):own.length>0;
}
