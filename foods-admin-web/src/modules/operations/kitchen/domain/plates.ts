import type {KitchenResponse,KitchenStatus,KitchenTicket} from "./types";

/** Estados que un plato puede recibir desde Cocina: listo o de vuelta a preparación. */
export type PlateStatus=Extract<KitchenStatus,"preparando"|"listo">;

export type ActivePlateTotal={
  key:string;
  name:string;
  quantity:number;
  pending:number;
  cooking:number;
  ticketIds:string[];
};

/** Clave estable del plato por nombre normalizado para sumar porciones del mismo plato aunque cambie su productId. */
export function plateGroupKey(item:KitchenTicket["items"][number]){
  const normalized=item.name.trim().replace(/\s+/g," ").toLocaleLowerCase("es");
  if(normalized)return `name:${normalized}`;
  const kind=item.itemType??"product";
  return `${kind}:${item.productId}`;
}

/** Unidades aún en cocina, agrupadas por producto con desglose por estado activo. */
export function activePlateTotals(tickets:readonly KitchenTicket[]):ActivePlateTotal[]{
  const totals=new Map<string,{key:string;name:string;quantity:number;pending:number;cooking:number;tickets:Set<string>}>();
  for(const ticket of tickets){
    for(const item of ticket.items){
      const status=item.status??ticket.status;
      if(status==="listo")continue;
      const quantity=Number(item.qty);
      if(!Number.isFinite(quantity)||quantity<=0)continue;
      const key=plateGroupKey(item);
      let total=totals.get(key);
      if(!total){
        total={key,name:item.name.trim()||item.name,quantity:0,pending:0,cooking:0,tickets:new Set()};
        totals.set(key,total);
      }
      total.quantity+=quantity;
      if(status==="preparando")total.cooking+=quantity;
      else total.pending+=quantity;
      if(ticket.id)total.tickets.add(ticket.id);
    }
  }
  return [...totals.values()]
    .map(({tickets:ticketSet,...entry})=>({...entry,ticketIds:[...ticketSet]}))
    .sort((left,right)=>right.quantity-left.quantity||left.name.localeCompare(right.name,"es"));
}

/** Indica si una comanda contiene al menos una línea del plato seleccionado. */
export function ticketHasPlate(ticket:KitchenTicket,plateKey:string){
  return ticket.items.some(item=>plateGroupKey(item)===plateKey);
}

/** Plato con estado propio en su estación; las comandas históricas no lo traen. */
export function isTrackedPlate(item:KitchenTicket["items"][number]){
  return item.status==="confirmado"||item.status==="preparando"||item.status==="listo";
}

/**
 * Siguiente paso de un plato al tocarlo, sin saltar estados ni depender de los
 * demás: por preparar → en preparación → listo, y de listo vuelve a preparación.
 */
export function nextPlateStatus(item:KitchenTicket["items"][number]):PlateStatus|null{
  if(item.status==="confirmado"||item.status==="listo")return "preparando";
  if(item.status==="preparando")return "listo";
  return null;
}

/** Qué hace tocar el plato, para el título y el lector de pantalla. */
export function plateActionLabel(item:KitchenTicket["items"][number]){
  if(item.status==="confirmado")return "Empezar plato";
  if(item.status==="preparando")return "Marcar plato listo";
  return "Devolver a preparación";
}

/**
 * Acción de la comanda completa: «Iniciar» empieza los platos que esperan (aunque
 * otro ya esté en marcha) y «Marcar listo» solo aparece cuando todos empezaron.
 */
export function ticketNextStep(ticket:KitchenTicket):PlateStatus|null{
  const tracked=ticket.items.filter(isTrackedPlate);
  if(!tracked.length)return ticket.status==="confirmado"?"preparando":ticket.status==="preparando"?"listo":null;
  if(tracked.some(item=>item.status==="confirmado"))return "preparando";
  if(tracked.some(item=>item.status==="preparando"))return "listo";
  return null;
}

/** Progreso por línea de la comanda («2 de 4 listos»); null si la comanda no lleva platos con estado. */
export function plateProgress(ticket:KitchenTicket){
  const tracked=ticket.items.filter(isTrackedPlate);
  if(!tracked.length)return null;
  return {ready:tracked.filter(item=>item.status==="listo").length,total:tracked.length};
}

/** Misma derivación que el backend: algún plato preparando, si no alguno confirmado, si no listo. */
export function ticketStatusFromPlates(ticket:KitchenTicket):KitchenStatus{
  const tracked=ticket.items.filter(isTrackedPlate);
  if(!tracked.length)return ticket.status;
  if(tracked.some(item=>item.status==="preparando"))return "preparando";
  if(tracked.some(item=>item.status==="confirmado"))return "confirmado";
  return "listo";
}

/**
 * Aplica el cambio de un plato a la cola (actualización optimista o su reversión).
 * Al empezar un plato sin hora de inicio usa `startedAt`, así su cuenta regresiva
 * aparece al instante; el refresco trae la hora del servidor.
 */
export function applyPlateStatus(data:KitchenResponse,ticketId:string,itemId:string,status:KitchenStatus,startedAt?:string):KitchenResponse{
  const counts={...data.counts};
  const items=data.items.map(ticket=>{
    if(ticket.id!==ticketId)return ticket;
    const next={...ticket,items:ticket.items.map(item=>item.id!==itemId?item:{...item,status,...(status==="preparando"&&!item.preparingSince&&startedAt?{preparingSince:startedAt}:{})})};
    next.status=ticketStatusFromPlates(next);
    if(next.status!==ticket.status){
      counts[ticket.status]=Math.max(0,(counts[ticket.status]??0)-1);
      counts[next.status]=(counts[next.status]??0)+1;
    }
    return next;
  });
  return {...data,items,counts};
}
