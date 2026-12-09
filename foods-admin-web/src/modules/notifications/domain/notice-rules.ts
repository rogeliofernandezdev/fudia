import {pageRoutes} from "@/shared/routing/page-routes";
import type {StaffNotice} from "./types";
import type {PayProvider} from "@/modules/payment-devices";

/** Solo los avisos de pago con el título canónico del backend identifican una billetera. */
export function noticePaymentProvider(notice:Pick<StaffNotice,"kind"|"title">):PayProvider|null{
 if(notice.kind!=="pay_detected")return null;
 const provider=/^Pago recibido por (Yape|Plin)$/i.exec(notice.title.trim())?.[1].toLowerCase();
 return provider==="yape"||provider==="plin"?provider:null;
}

/**
 * Lectura del aviso de pago como movimiento: quien pagó es el título, el monto
 * va aparte a la derecha y la billetera (`wallet`, tal como la escribe el título
 * del backend) acompaña la antigüedad. El detalle canónico del backend es
 * «monto · remitente»; sin remitente el título es «Pago recibido».
 */
export function noticePaymentSummary(notice:Pick<StaffNotice,"kind"|"title"|"detail">){
 const provider=noticePaymentProvider(notice);
 if(!provider)return null;
 const[amount="",...sender]=notice.detail.split(" · ");
 const wallet=/por (\S+)$/i.exec(notice.title.trim())?.[1]??"";
 return {provider,wallet,amount,title:sender.join(" · ")||"Pago recibido"};
}

/** Separa el sujeto del mensaje canónico de cocina para el aviso compacto.
 * Los textos desconocidos se conservan completos; el estado solo se extrae
 * del aviso order_ready. El código del pedido queda en el detalle completo. */
export function noticeToastSummary(notice:Pick<StaffNotice,"kind"|"title"|"detail">){
 const ready=notice.kind==="order_ready"?/^(.+?)(?: ·)? listo para entregar$/i.exec(notice.title.trim()):null;
 if(!ready)return {title:notice.title,detail:notice.detail,ready:false};
 return {title:ready[1],detail:notice.detail.replace(/(?:^| · )PED-[A-Z0-9-]+$/i,"").trim(),ready:true};
}

/** Pantallas donde se actúa sobre el aviso, en orden de preferencia; se usa la primera que el usuario puede abrir. */
export function noticeTargets(notice:Pick<StaffNotice,"kind"|"tableId">):string[]{
 switch(notice.kind){
  case "personnel_approval":return [pageRoutes.cash];
  case "pay_detected":return [pageRoutes.cash];
  case "table_order":case "assistance_requested":return [pageRoutes.diningRoom,pageRoutes.orders];
  case "bill_requested":return [pageRoutes.pos,pageRoutes.diningRoom];
  // Cuenta anterior sin cerrar: el mozo la revisa en Salón; caja la cobra en POS.
  case "stale_account":return [pageRoutes.diningRoom,pageRoutes.pos];
  // Ninguna central de Delivery Fudia aceptó: caja reintenta o usa su delivery propio desde el detalle.
  case "delivery_unassigned":return [pageRoutes.orders];
  // El repartidor de la central no llega a recoger (8 min con el pedido listo): caja lo revisa en el detalle.
  case "delivery_pickup_delayed":return [pageRoutes.orders];
  // Reserva vencida sin llegada: caja la revisa en Reservas (queda «No asistió»).
  case "reservation_no_show":return [pageRoutes.reservations];
  case "order_ready":return notice.tableId?[pageRoutes.diningRoom,pageRoutes.orders]:[pageRoutes.orders,pageRoutes.pos];
  // Mostrador, recojo y delivery del bot esperan «Enviar comanda» de caja: el detalle está en Pedidos.
  default:return [pageRoutes.orders,pageRoutes.pos];
 }
}

/**
 * Enlace final del aviso: Salón y Pedidos abren el detalle del pedido (`?orderId=`)
 * para atenderlo de inmediato (por ejemplo, «Confirmar entrega»). En POS solo la
 * cuenta pedida abre el cobro del pedido; los demás avisos llegan a la pantalla.
 */
export function noticeHref(target:string,notice:Pick<StaffNotice,"kind"|"orderId">){
 if(notice.kind==="personnel_approval"&&target===pageRoutes.cash)return `${target}?tab=outflows`;
 if(notice.kind==="pay_detected"&&target===pageRoutes.cash)return `${target}?tab=payments`;
 const opensDetail=target===pageRoutes.diningRoom||target===pageRoutes.orders||(target===pageRoutes.pos&&(notice.kind==="bill_requested"||notice.kind==="stale_account"));
 return notice.orderId&&opensDetail?`${target}?orderId=${encodeURIComponent(notice.orderId)}`:target;
}

/**
 * Pago de Fudia Pay que abre el aviso en el lugar: con Caja permitida, la campana
 * muestra «Asociar pago a pedido» sin navegar. Sin id (backend anterior) el aviso
 * sigue llevando a Caja › Pagos detectados.
 */
export function noticePaymentId(target:string|undefined,notice:Pick<StaffNotice,"kind"|"payNotificationId">){
 return notice.kind==="pay_detected"&&target===pageRoutes.cash&&notice.payNotificationId?notice.payNotificationId:null;
}

/** Tono del círculo de cada aviso con la paleta suave de Dinely (2026-12-04): pedido nuevo = verde, listo = morado
 *  (Por entregar), cuenta pedida o sin cerrar = ámbar, llamado = celeste, delivery atrasado o sin repartidor y reserva
 *  cancelada = rojo, pago = violeta digital. El tono no cambia al leerlo, como en la referencia. */
export type NoticeTone="success"|"purple"|"warning"|"info"|"danger"|"violet";
export function noticeTone(kind:StaffNotice["kind"]):NoticeTone{
 if(kind==="order_ready")return "purple";
 if(kind==="bill_requested"||kind==="stale_account")return "warning";
 if(kind==="assistance_requested")return "info";
 if(kind==="delivery_unassigned"||kind==="delivery_pickup_delayed"||kind==="reservation_no_show")return "danger";
 if(kind==="pay_detected")return "violet";
 return "success";
}

/**
 * Lo que la campana ya conoce: los avisos vistos en esta sesión y el aviso más
 * antiguo de la última respuesta. El feed trae como máximo 30 pendientes y quita
 * los resueltos, así que un aviso viejo puede volver a entrar en la ventana: no es
 * nuevo y no debe sonar ni emerger otra vez.
 */
export type NoticeMemory={ids:ReadonlySet<string>;since:number};

/** Avisos recordados como máximo; basta con cubrir las 24 h del feed. */
const NOTICE_MEMORY_LIMIT=500;

const createdTime=(item:Pick<StaffNotice,"createdAt">)=>{const time=new Date(item.createdAt).getTime();return Number.isFinite(time)?time:Number.NEGATIVE_INFINITY};

export function rememberNotices(items:readonly Pick<StaffNotice,"id"|"createdAt">[],previous?:NoticeMemory|null):NoticeMemory{
 const ids=[...(previous?.ids??[]),...items.map(item=>item.id)];
 const since=items.length?Math.min(...items.map(createdTime)):previous?.since??Number.NEGATIVE_INFINITY;
 return {ids:new Set(ids.slice(-NOTICE_MEMORY_LIMIT)),since};
}

/**
 * Avisos que llegaron después de la última lectura del feed y siguen sin leer,
 * del más reciente al más antiguo. Un aviso ya visto, o anterior al más antiguo de
 * la respuesta previa (volvió a la ventana al resolverse otro), no es nuevo.
 */
export function freshNotices(items:readonly StaffNotice[],memory:NoticeMemory){
 return items.filter(item=>!item.read&&!memory.ids.has(item.id)&&createdTime(item)>=memory.since);
}

/** Antigüedad corta y legible: «Ahora», «Hace 5 min», «Hace 2 h». */
export function noticeAge(createdAt:string,now=Date.now()){
 const minutes=Math.floor((now-new Date(createdAt).getTime())/60000);
 if(!Number.isFinite(minutes)||minutes<1)return "Ahora";
 if(minutes<60)return `Hace ${minutes} min`;
 return `Hace ${Math.floor(minutes/60)} h`;
}

/** El contador no crece sin límite en la campana. */
export function unreadLabel(unread:number){return unread>99?"99+":String(unread)}
