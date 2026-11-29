"use client";
import "../../styles/salon-comanda.css";
import "./kitchen.css";
import {useEffect,useState} from "react";
import {keepPreviousData,useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import type {LiveTopic} from "@/shared/live/live-state";
import {Button,ErrorState,Icon,IconName,PageHeader,Skeleton,Tabs,type TabTone} from "@/design-system";
import {useFeedback,useSession} from "@/providers";
import {formatRegionalNumber} from "@/shared/i18n/regional-format";
import type {KitchenResponse,KitchenStatus,KitchenTicket} from "../domain/types";
import {applyPlateStatus,isTrackedPlate,nextPlateStatus,plateActionLabel,plateProgress,ticketNextStep,type PlateStatus} from "../domain/plates";
import {elapsedMinutes,parseIsoDate,plateEstimate,plateTimer,ticketPriority,ticketUrgency,type KitchenUrgency} from "../domain/timing";
import {listKitchenTickets,updateKitchenItemStatus,updateKitchenTicketStatus} from "../infrastructure/kitchen-api";

const lanes:Array<{status:KitchenStatus;label:string;shortLabel:string;description:string;icon:IconName;tone:TabTone}>= [
  {status:"confirmado",label:"POR PREPARAR",shortLabel:"Pendientes",description:"Pedidos nuevos",icon:"clock",tone:"indigo"},
  {status:"preparando",label:"EN PREPARACIÓN",shortLabel:"Preparando",description:"Trabajo activo",icon:"cookingPot",tone:"orange"},
  {status:"listo",label:"POR ENTREGAR",shortLabel:"Por entregar",description:"Esperando entrega",icon:"bell",tone:"purple"},
];

/** Icono por área de preparación; las áreas y sus nombres llegan del API. */
const destinationIcons:Record<string,IconName>={kitchen:"chefHat",bar:"drink"};
/** Icono por origen del pedido (canal), igual que en Pedidos y Salón. */
const channelIcons:Record<string,IconName>={salon:"utensils",mostrador:"box",recojo:"box",delivery:"motorbike",whatsapp:"share"};

function formatElapsed(minutes:number){
  if(minutes<1)return "Ahora";
  if(minutes<60)return `${minutes} min`;
  const hours=Math.floor(minutes/60);
  const remainingMinutes=minutes%60;
  if(hours<24)return remainingMinutes?`${hours} h ${remainingMinutes} min`:`${hours} h`;
  const days=Math.floor(hours/24);
  return days===1?"1 día":`${days} días`;
}

function urgencyCopy(tone:KitchenUrgency):{label:string|null;icon:IconName}{
  if(tone==="late")return {label:"Con demora",icon:"alert"};
  if(tone==="warning")return {label:"Por vencer",icon:"alert"};
  if(tone==="ready")return {label:"Por entregar",icon:"bell"};
  if(tone==="fresh")return {label:"A tiempo",icon:"clock"};
  return {label:null,icon:"clock"};
}

const KITCHEN_TOPICS:readonly LiveTopic[]=["kitchen","orders"];

export function KitchenBoard(){
  const qc=useQueryClient();
  const{notify}=useFeedback();
  const{can,location}=useSession();
  const[destination,setDestination]=useState(()=>can("kitchen.manage")?"kitchen":can("bar.manage")?"bar":"kitchen");
  const canManage=can(destination==="bar"?"bar.manage":"kitchen.manage");
  const[channel,setChannel]=useState("");
  const[mobileLane,setMobileLane]=useState<KitchenStatus>("confirmado");
  const[clock,setClock]=useState(()=>Date.now());

  useEffect(()=>{
    const timer=window.setInterval(()=>setClock(Date.now()),15000);
    return()=>window.clearInterval(timer);
  },[]);

  // Con platos guardándose, una lectura que llegue antes de la confirmación
  // devolvería el estado anterior y el plato marcado parpadearía. El aviso en vivo
  // y el respaldo esperan: el último plato confirmado vuelve a leer el tablero.
  const platesInFlight=()=>qc.isMutating({mutationKey:["kitchen-plate"]})>0;
  const tickets=useQuery({
    queryKey:["kitchen-tickets",channel,destination],
    queryFn:()=>listKitchenTickets(channel,destination),
    // Con el canal en vivo se refresca al cambiar una comanda; el intervalo queda de respaldo.
    meta:{live:()=>platesInFlight()?[]:KITCHEN_TOPICS,poll:()=>platesInFlight()?false:10000},
    // Una pantalla de cocina visible sigue refrescando; una pestaña oculta o minimizada
    // no (nadie la ve) y se actualiza al recuperar el foco.
    refetchIntervalInBackground:false,
    refetchOnWindowFocus:"always",
    placeholderData:keepPreviousData,
  });

  const advance=useMutation({
    mutationFn:({ticket,status}:{ticket:KitchenTicket;status:Extract<KitchenStatus,"preparando"|"listo">})=>updateKitchenTicketStatus(ticket.id,status),
    onSuccess:(_,variables)=>{
      void qc.invalidateQueries({queryKey:["kitchen-tickets"]});
      for(const key of ["orders","salon-floor","pos-orders","pos-order","dashboard","staff-notices"])void qc.invalidateQueries({queryKey:[key]});
      void qc.invalidateQueries({queryKey:["order",variables.ticket.orderId]});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo actualizar la comanda",message:error.message}),
  });

  // Marcado por plato: optimista en la cola visible; si el API lo rechaza, solo ese
  // plato vuelve a su estado anterior y se muestra el error.
  const[pendingPlates,setPendingPlates]=useState<ReadonlySet<string>>(()=>new Set());
  const togglePending=(key:string,on:boolean)=>setPendingPlates(current=>{const next=new Set(current);if(on)next.add(key);else next.delete(key);return next;});
  const patchPlate=(ticketId:string,itemId:string,status:KitchenStatus,startedAt?:string)=>qc.setQueriesData<KitchenResponse>({queryKey:["kitchen-tickets"]},data=>data&&applyPlateStatus(data,ticketId,itemId,status,startedAt));
  const markPlate=useMutation({
    mutationKey:["kitchen-plate"],
    mutationFn:({ticket,itemId,status}:{ticket:KitchenTicket;itemId:string;previous:KitchenStatus;status:PlateStatus})=>updateKitchenItemStatus(ticket.id,itemId,status),
    onMutate:async({ticket,itemId,status})=>{
      togglePending(ticket.id+"/"+itemId,true);
      await qc.cancelQueries({queryKey:["kitchen-tickets"]});
      patchPlate(ticket.id,itemId,status,new Date(now).toISOString());
    },
    onSuccess:(_,variables)=>{
      for(const key of ["orders","salon-floor","pos-orders","pos-order","dashboard","staff-notices"])void qc.invalidateQueries({queryKey:[key]});
      void qc.invalidateQueries({queryKey:["order",variables.ticket.orderId]});
    },
    onError:(error,{ticket,itemId,previous})=>{
      patchPlate(ticket.id,itemId,previous);
      notify({tone:"danger",title:"No se pudo actualizar el plato",message:error.message});
    },
    onSettled:(_,__,{ticket,itemId})=>{
      togglePending(ticket.id+"/"+itemId,false);
      // Con varios platos en vuelo, solo el último refresca: así un refresco temprano no pisa los otros optimistas.
      if(qc.isMutating({mutationKey:["kitchen-plate"]})===1)void qc.invalidateQueries({queryKey:["kitchen-tickets"]});
    },
  });

  const serverBase=tickets.data?parseIsoDate(tickets.data.serverTime)?.getTime():null;
  const now=serverBase&&tickets.dataUpdatedAt?serverBase+Math.max(0,clock-tickets.dataUpdatedAt):clock;
  const items=tickets.data?.items??[];
  const counts=tickets.data?.counts??{confirmado:0,preparando:0,listo:0};
  // El aviso separa lo vencido de lo que está por vencer: nunca rotula «con demora» a un ticket a tiempo.
  const late=items.filter(ticket=>ticketUrgency(ticket,now)==="late").length;
  const dueSoon=items.filter(ticket=>ticketUrgency(ticket,now)==="warning").length;
  const attentionLabel=[late>0&&`${late} con demora`,dueSoon>0&&`${dueSoon} por vencer`].filter(Boolean).join(" · ");

  const channelLabel=(value:string)=>tickets.data?.channelOptions.find(option=>option.value===value)?.label??value;
  const busyId=advance.isPending?advance.variables?.ticket.id:null;

  return <div className="kitchen-page">
    <PageHeader
      title={destination==="bar"?"Barra":"Cocina"}
      description="Prepara y libera pedidos del local con una cola clara por estado."
      action={<div className="kitchen-header-tools">
        {attentionLabel&&<span className={`kitchen-attention${late>0?"":" is-due-soon"}`}><Icon name="alert" size={14}/>{attentionLabel}</span>}
        {/* Estación: qué pantalla se opera (Cocina o Barra). No es un filtro de pedidos. */}
        {(tickets.data?.destinationOptions?.length??0)>1&&<div className="kitchen-station">
          <span className="kitchen-filter-label">Estación</span>
          <Tabs className="kitchen-area-tabs" label="Estación de preparación" value={destination} onChange={setDestination} items={(tickets.data?.destinationOptions??[]).map(option=>({value:option.value,label:option.label,icon:destinationIcons[option.value]??"kitchen"}))}/>
        </div>}
      </div>}
    />

    {/* Filtro por origen del pedido (canal), con icono por canal; afecta solo la cola de esta estación.
        Usa la `filter-pill` compartida con los periodos de Ventas: sin fondo y el elegido con anillo y check. */}
    <section className="kitchen-filters" aria-label="Filtrar por origen del pedido">
      <span className="kitchen-filter-label">Origen del pedido</span>
      {tickets.isPending?<Skeleton width="min(var(--size-320),100%)" height="var(--size-44)" radius="var(--radius-pill)"/>
      :<div className="cmd-chips" role="group" aria-label="Origen del pedido">
        {[{value:"",label:"Todos"},...(tickets.data?.channelOptions??[])].map(option=><button type="button" key={option.value} className="filter-pill" aria-pressed={channel===option.value} onClick={()=>setChannel(option.value)}>{channel===option.value?<span className="filter-pill-check" aria-hidden="true"><Icon name="check" size={14}/></span>:option.value&&<Icon name={channelIcons[option.value]??"receipt"} size={16}/>}{option.label}</button>)}
      </div>}
    </section>

    <Tabs className="kitchen-mobile-tabs" label="Estado de las comandas" value={mobileLane} onChange={setMobileLane} items={lanes.map(lane=>({value:lane.status,label:lane.shortLabel,icon:lane.icon,tone:lane.tone,count:counts[lane.status]}))}/>

    {tickets.isPending?<KitchenLoading/>:tickets.isError?<ErrorState className="kitchen-state" title="No pudimos cargar la cola de cocina" text={tickets.error.message} onRetry={()=>void tickets.refetch()}/>:<div className="kitchen-board">
      {lanes.map(lane=>{
        const laneItems=items
          .filter(ticket=>ticket.status===lane.status)
          .sort((left,right)=>ticketPriority(right,now)-ticketPriority(left,now));
        return <section className="kitchen-lane" data-status={lane.status} data-mobile-active={mobileLane===lane.status} key={lane.status}>
          <header><span className="kitchen-lane-icon"><Icon name={lane.icon} size={16}/></span><span className="kitchen-lane-copy"><h2>{lane.label}</h2><small>{lane.description}</small></span><b>{laneItems.length}</b></header>
          <div className="kitchen-lane-list">
            {laneItems.map(ticket=>{
              const tone=ticketUrgency(ticket,now);
              const elapsed=elapsedMinutes(ticket,now);
              const elapsedText=formatElapsed(elapsed);
              const urgencyMeta=urgencyCopy(tone);
              const subject=ticket.tableName?.toUpperCase()||ticket.customerName||channelLabel(ticket.channel)||"Pedido";
              // Cada plato avanza solo y paso a paso; la comanda ofrece iniciar lo que espera o, con todo empezado, marcarla lista.
              const next=ticketNextStep(ticket);
              const nextLabel=next==="listo"?"Marcar listo":ticket.status==="preparando"?"Iniciar el resto":"Iniciar";
              const progress=ticket.status==="preparando"?plateProgress(ticket):null;
              const platesOpen=ticket.status!=="listo";
              return <article className="kitchen-ticket" key={ticket.id}>
                <div className="kitchen-ticket-head">
                  <div className="kitchen-ticket-identity">
                    <b>{subject}</b>
                    <small>{ticket.code}{ticket.origin==="counter"?" · Mostrador":""}</small>
                  </div>
                  <span className={`kitchen-ticket-time ${tone}`}><Icon name={urgencyMeta.icon} size={14}/><strong>{elapsedText}</strong>{urgencyMeta.label&&<span>· {urgencyMeta.label}</span>}</span>
                </div>

                {progress&&<div className="kitchen-progress">
                  <span>{progress.ready} de {progress.total} listos</span>
                  <div className="kitchen-progress-track" role="progressbar" aria-label="Platos listos" aria-valuemin={0} aria-valuemax={progress.total} aria-valuenow={progress.ready} aria-valuetext={`${progress.ready} de ${progress.total} listos`}><i style={{width:`${progress.ready/progress.total*100}%`}}/></div>
                </div>}

                <div className="kitchen-ticket-items">
                  {ticket.items.map(item=>{
                    const ready=item.status==="listo";
                    // Cuenta regresiva del plato desde que su estación lo empezó, con el tiempo de preparación del producto.
                    const timer=plateTimer(item,now);
                    // Antes de empezar, cada plato muestra su propio tiempo; no hay un objetivo común de la comanda.
                    const estimate=timer?null:plateEstimate(item);
                    const content=<>
                      <b>{formatRegionalNumber(Number(item.qty),location?.country,{maximumFractionDigits:2})}×</b>
                      <div>
                        <span>{item.name}</span>
                        {timer&&<small className="kitchen-plate-timer" data-tone={timer.tone}><Icon name={timer.tone==="fresh"?"clock":"alert"} size={14}/>{timer.label}</small>}
                        {estimate&&<small className="kitchen-plate-timer" data-tone="neutral"><Icon name="clock" size={14}/>{estimate}</small>}
                        {(item.selections??[]).map(selection=><small key={selection.groupId+selection.productId}>{selection.groupName}: {selection.name}</small>)}
                        {(item.modifiers??[]).map(modifier=><small key={modifier.groupId+modifier.optionId}>{modifier.groupName}: {modifier.name}</small>)}
                        {item.note&&<em><Icon name="edit" size={14}/>{item.note}</em>}
                      </div>
                    </>;
                    const step=nextPlateStatus(item);
                    if(!platesOpen||!isTrackedPlate(item)||!step)return <div className="kitchen-ticket-item" key={item.id}>{content}</div>;
                    if(!canManage)return <div className="kitchen-ticket-item kitchen-plate" data-state={item.status} data-ready={ready} key={item.id}>{content}<i className="kitchen-plate-check" role="img" aria-label={ready?"Listo":item.status==="preparando"?"En preparación":"Por preparar"}><Icon name="check" size={14}/></i></div>;
                    const pending=pendingPlates.has(ticket.id+"/"+item.id);
                    const action=plateActionLabel(item);
                    return <button type="button" className="kitchen-ticket-item kitchen-plate" data-state={item.status} data-ready={ready} aria-pressed={ready} aria-label={`${action}: ${item.name}`} aria-busy={pending||undefined} disabled={pending||busyId===ticket.id} title={action} onClick={()=>markPlate.mutate({ticket,itemId:item.id,previous:item.status??"preparando",status:step})} key={item.id}>{content}<i className="kitchen-plate-check" aria-hidden="true"><Icon name="check" size={14}/></i></button>;
                  })}
                </div>

                {ticket.notes&&<p className="kitchen-ticket-note"><Icon name="edit" size={14}/><span><b>Nota del pedido:</b> {ticket.notes}</span></p>}

                {canManage&&next?<Button className="kitchen-ticket-action" kind="primary" icon={next==="listo"?"check":"cookingPot"} disabled={advance.isPending} onClick={()=>advance.mutate({ticket,status:next})} loading={busyId===ticket.id}>{busyId===ticket.id?"Actualizando…":nextLabel}</Button>:ticket.status==="listo"?<span className="kitchen-ready-label"><Icon name="bell" size={14}/>Listo para entregar</span>:null}
              </article>;
            })}
            {!laneItems.length&&<p className="kitchen-lane-empty">{lane.status==="confirmado"?"Sin pedidos por preparar.":lane.status==="preparando"?"Nada en preparación.":"Nada esperando entrega."}</p>}
          </div>
        </section>;
      })}
    </div>}
  </div>;
}

function KitchenLoading(){return <div className="kitchen-board kitchen-loading" aria-label="Cargando comandas" aria-busy="true">{lanes.map(lane=><section className="kitchen-lane" data-status={lane.status} key={lane.status}><header><span className="kitchen-lane-icon"><Icon name={lane.icon} size={16}/></span><span className="kitchen-lane-copy"><h2>{lane.label}</h2><small>{lane.description}</small></span><b>—</b></header><div className="kitchen-lane-list">{Array.from({length:2},(_,index)=><article className="kitchen-ticket kitchen-ticket-skeleton" key={index}><div className="kitchen-skeleton-head"><span><i/><small/></span><i/></div><div className="kitchen-skeleton-items"><i/><i/><i/></div><i className="kitchen-skeleton-action"/></article>)}</div></section>)}</div>}
