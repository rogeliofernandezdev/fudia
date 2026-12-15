import type {ChatTracking} from "./types";

export type TrackingStep={label:string;state:"done"|"current"|"pending"};

const DELIVERY_STEPS=["Recibido","Preparando","En camino","Entregado"];
const PICKUP_STEPS=["Recibido","Preparando","Listo","Entregado"];
const PICKUP_DIRECT_STEPS=["Recibido","Listo","Entregado"];

const isDelivery=(tracking:ChatTracking)=>tracking.channel==="delivery";
const needsPreparation=(tracking:ChatTracking)=>isDelivery(tracking)||tracking.requiresPreparation!==false;

/** Posición del pedido en sus pasos; «listo» de un delivery sigue esperando al repartidor. */
function stepIndex(tracking:ChatTracking){
  if(!needsPreparation(tracking)){
    switch(tracking.status){
      case "nuevo":return 0;
      case "confirmado":case "preparando":case "listo":return 1;
      case "entregado":return 3;
      default:return 0;
    }
  }
  switch(tracking.status){
    case "nuevo":return 0;
    case "confirmado":case "preparando":return 1;
    case "listo":return isDelivery(tracking)?1:2;
    case "en_camino":return 2;
    case "entregado":return 4;
    default:return 0;
  }
}

/** Pasos del pedido para el comensal; un pedido cancelado no muestra avance. */
export function trackingSteps(tracking:ChatTracking):TrackingStep[]{
  if(tracking.status==="cancelado")return [];
  const index=stepIndex(tracking);
  const steps=isDelivery(tracking)?DELIVERY_STEPS:needsPreparation(tracking)?PICKUP_STEPS:PICKUP_DIRECT_STEPS;
  return steps.map((label,position)=>({label,state:position<index?"done":position===index?"current":"pending"}));
}

/** Una frase que dice qué pasa ahora con el pedido. */
export function trackingHeadline(tracking:ChatTracking){
  const assigned=tracking.delivery?.dispatchStatus==="accepted";
  switch(tracking.status){
    case "nuevo":return "El local está revisando tu pedido.";
    case "confirmado":case "preparando":return assigned?"Tu pedido se está preparando y ya tiene repartidor.":"Tu pedido se está preparando.";
    case "listo":return !isDelivery(tracking)?(tracking.requiresPreparation===false?"Tu pedido está listo. Acércate a caja para pagarlo y recogerlo.":"Tu pedido está listo para recoger en el local."):assigned?"Tu pedido está listo. El repartidor va a recogerlo.":"Tu pedido está listo y saldrá pronto.";
    case "en_camino":return "Tu pedido va en camino.";
    case "entregado":return "Tu pedido fue entregado. ¡Buen provecho!";
    case "cancelado":return "El local canceló este pedido.";
    default:return "Estamos consultando tu pedido.";
  }
}

/** Posición del repartidor: se consulta seguido solo mientras va al local o a la entrega. */
export const TRACKING_COURIER_POLL_MS=5_000;
/** Respaldo con el canal del chat conectado: los cambios de estado llegan como aviso. */
export const TRACKING_LIVE_POLL_MS=30_000;
/** Sin canal: el estado solo se conoce consultando. */
export const TRACKING_POLL_MS=5_000;

const FINISHED=new Set(["entregado","cancelado"]);
/** A terminal/unavailable history can stay visible without an active follow-up. */
export function trackingFinished(tracking:ChatTracking|undefined){return tracking!==undefined&&(!tracking.available||FINISHED.has(tracking.status))}
const COURIER_MOVING=new Set(["accepted","picked_up"]);

/**
 * Cada cuánto vuelve a consultar el panel «Seguir pedido» (regla de peticiones
 * mínimas): nunca con el pedido terminado; cada 5 s solo con un repartidor en
 * ruta, porque su posición no llega por aviso; si no, el canal del chat avisa y la
 * consulta queda de respaldo.
 */
export function trackingPollMs(tracking:ChatTracking|undefined,live:boolean):number|false{
  if(tracking?.available&&FINISHED.has(tracking.status))return false;
  const delivery=tracking?.available?tracking.delivery:null;
  if(delivery&&(tracking?.status==="en_camino"||COURIER_MOVING.has(delivery.dispatchStatus)))return TRACKING_COURIER_POLL_MS;
  return live?TRACKING_LIVE_POLL_MS:TRACKING_POLL_MS;
}

/** El mapa acompaña al reparto en curso; entregado o cancelado ya no lo necesita. */
export function showsMap(tracking:ChatTracking){
  const delivery=tracking.delivery;
  return Boolean(delivery&&(delivery.origin||delivery.destination)&&tracking.status!=="entregado"&&tracking.status!=="cancelado");
}

function elapsed(since:string,now:number){
  const seconds=Math.max(0,Math.round((now-new Date(since).getTime())/1000));
  if(seconds<45)return "hace unos segundos";
  const minutes=Math.round(seconds/60);
  return minutes<=1?"hace 1 minuto":`hace ${minutes} minutos`;
}

/** Qué se sabe del repartidor; vacío si el pedido no tiene reparto que mostrar. */
export function courierNote(tracking:ChatTracking,now:number){
  const delivery=tracking.delivery;
  if(!delivery||!showsMap(tracking))return "";
  if(delivery.courier)return `Ubicación del repartidor actualizada ${delivery.courierLocatedAt?elapsed(delivery.courierLocatedAt,now):"hace poco"}.`;
  if(delivery.dispatchStatus==="searching")return "Estamos buscando un repartidor para tu pedido.";
  if(delivery.dispatchStatus==="accepted"||delivery.dispatchStatus==="picked_up")return "El repartidor aún no comparte su ubicación.";
  return "";
}
