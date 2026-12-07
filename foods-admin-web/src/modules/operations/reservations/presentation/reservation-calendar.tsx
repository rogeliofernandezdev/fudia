"use client";
import {Fragment,useState} from "react";
import {Button,EmptyState,ErrorState,Icon,IconButton,Input,Skeleton,Status,Tabs,Tag} from "@/design-system";
import {formatRegionalCalendarDate,formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {reservationStatus} from "@/shared/reservation-status";
import {moveReservationCalendar,reservationCalendarDay,reservationCalendarHour,reservationCalendarRange,reservationsByCalendarDay,shiftCalendarDay,type ReservationCalendarMode} from "../domain/reservation-calendar";
import {parseReservationDate} from "../domain/reservation-schema";
import type {Reservation} from "../domain/types";
import {canEditReservation} from "../domain/reservation-rules";
import "./reservation-calendar.css";

export type ReservationCalendarSlot={date:string;time?:string};
type Props={items:Reservation[];mode:ReservationCalendarMode;anchor:string;timeZone:string;country?:string;loading:boolean;error?:string;fetching:boolean;filtered:boolean;onRetry:()=>void;onMode:(mode:ReservationCalendarMode)=>void;onAnchor:(day:string)=>void;onOpen:(item:Reservation)=>void;onCreate?:(slot:ReservationCalendarSlot)=>void};
/** Vista del período: una sola fuente de datos, detalle y estados compartidos con la lista. */
export function ReservationCalendar({items,mode,anchor,timeZone,country,loading,error,fetching,filtered,onRetry,onMode,onAnchor,onOpen,onCreate}:Props){
 const [selection,setSelection]=useState({anchor,day:anchor});
 const {days,from,to}=reservationCalendarRange(mode,anchor);
 const grouped=reservationsByCalendarDay(items,days,timeZone);
 const today=reservationCalendarDay(new Date(),timeZone);
 const selectedDay=selection.anchor===anchor&&days.includes(selection.day)?selection.day:days.includes(anchor)?anchor:from;
 const calendarDate=(day:string,options:Intl.DateTimeFormatOptions)=>formatRegionalCalendarDate(day,country,options);
 const dateTime=(value:string)=>formatRegionalDateTime(value,{country,timeZone},{hour:"2-digit",minute:"2-digit",hour12:false});
 const rangeLabel=mode==="month"?calendarDate(anchor,{month:"long",year:"numeric"}):mode==="day"?calendarDate(anchor,{weekday:"long",day:"numeric",month:"long",year:"numeric"}):`${calendarDate(from,{day:"numeric",month:"short"})} – ${calendarDate(shiftCalendarDay(to,-1),{day:"numeric",month:"short",year:"numeric"})}`;
 const openDay=(day:string)=>{onAnchor(day);onMode("day")};
 const canCreate=(day:string)=>Boolean(onCreate&&day>=today&&!loading&&!error);
 const createSlot=(day:string,hour?:number)=>{if(canCreate(day))onCreate?.({date:day,...(hour!==undefined?{time:`${String(hour).padStart(2,"0")}:00`}:{})})};
 const selectDay=(day:string)=>{setSelection({anchor,day});if(!(grouped.get(day)??[]).length)createSlot(day)};
 function emptyDay(day:string,hour?:number){
  return canCreate(day)?<button type="button" className="reservation-calendar-create" aria-label={`Registrar reserva el ${calendarDate(day,{dateStyle:"full"})}${hour!==undefined?` a las ${hour}:00`:""}`} onClick={()=>createSlot(day,hour)}><Icon name="plus" size={18}/><span>Nueva reserva</span></button>:<span className="reservation-calendar-empty-label">Sin reservas</span>;
 }
 function event(item:Reservation,day:string,compact=false){
  const meta=reservationStatus[item.status];
  const start=parseReservationDate(item.startsAt);
  const end=new Date(start.getTime()+item.durationMinutes*60000).toISOString();
  const continued=reservationCalendarDay(start,timeZone)<day;
  return <button key={item.id} type="button" className={`reservation-calendar-event${compact?" is-compact":""}`} onClick={()=>onOpen(item)} aria-label={`${item.customerName}, ${dateTime(item.startsAt)}, ${item.guests} personas, ${item.tableName||"mesa por asignar"}, ${meta.label}`}>
   <span className="reservation-calendar-event-time"><Icon name="clock" size={14}/>{continued?"Continúa":dateTime(item.startsAt)}{!compact&&` – ${dateTime(end)}`}</span>
   <strong>{item.customerName}</strong>
   {!compact&&<span className="reservation-calendar-event-context">{item.guests} {item.guests===1?"persona":"personas"} · {item.tableName||"Mesa por asignar"}</span>}
   <span className="reservation-calendar-event-footer"><Status tone={meta.tone}>{meta.label}</Status>{(!onCreate||!canEditReservation(item))&&<span role="img" aria-label="Datos de solo lectura"><Icon name="lock" size={14}/></span>}</span>
  </button>;
 }
 function agenda(agendaDays:string[],showHeading=true){
  return <div className="reservation-calendar-agenda">{agendaDays.map(day=><section key={day} className="reservation-calendar-agenda-day" aria-label={calendarDate(day,{dateStyle:"full"})}>
   {showHeading&&<header><h3>{calendarDate(day,{weekday:"long",day:"numeric",month:"long"})}</h3><Tag>{(grouped.get(day)??[]).length} {(grouped.get(day)??[]).length===1?"reserva":"reservas"}</Tag></header>}
   {(grouped.get(day)??[]).length?<div className="reservation-calendar-agenda-events">{grouped.get(day)!.map(item=>event(item,day))}</div>:emptyDay(day)}
  </section>)}</div>;
 }
 const hours:Array<number|null>=[...new Set(days.flatMap(day=>(grouped.get(day)??[]).map(item=>reservationCalendarHour(item,day,timeZone))))].sort((a,b)=>a-b);
 if(!hours.length)hours.push(null);
 return <section className="reservation-calendar" aria-label="Calendario de reservas">
  <div className="reservation-calendar-toolbar">
   <div className="reservation-calendar-period"><IconButton icon="chevronLeft" label="Período anterior" onClick={()=>onAnchor(moveReservationCalendar(mode,anchor,-1))}/><h2 aria-live="polite">{rangeLabel}</h2><IconButton icon="chevron" label="Período siguiente" onClick={()=>onAnchor(moveReservationCalendar(mode,anchor,1))}/></div>
   <div className="reservation-calendar-controls"><Button kind="secondary" onClick={()=>onAnchor(today)}>Hoy</Button><Input type="date" aria-label="Ir a una fecha" value={anchor} onChange={event=>{if(/^\d{4}-\d{2}-\d{2}$/.test(event.target.value))onAnchor(event.target.value)}}/><Tabs label="Período del calendario" value={mode} onChange={next=>{if(mode==="month"&&next==="day")onAnchor(selectedDay);onMode(next)}} items={[{value:"day",label:"Día",icon:"calendar"},{value:"week",label:"Semana",icon:"calendarEvent"},{value:"month",label:"Mes",icon:"grid"}]}/></div>
  </div>
  <div className="reservation-calendar-caption"><span>{loading?"Cargando reservas…":error?"Calendario no disponible":`${items.length} ${items.length===1?"reserva":"reservas"} en el período${filtered?" · Con filtros":""}`}</span><span>Hora del local</span></div>
  {onCreate&&!loading&&!error&&<p className="reservation-calendar-hint"><Icon name="plus" size={16}/>Selecciona una fecha vacía para registrar una reserva.</p>}
  {loading?<div className="reservation-calendar-skeleton" role="status" aria-label="Cargando calendario de reservas">{Array.from({length:7},(_,index)=><Skeleton key={index} height="var(--size-96)"/>)}</div>:error?<ErrorState title="No pudimos cargar el calendario" text={error} onRetry={onRetry} retrying={fetching}/>:<>
   {mode==="month"?<><div className="reservation-calendar-month" aria-label="Vista mensual">
    {days.slice(0,7).map(day=><div key={day} className="reservation-calendar-weekday">{calendarDate(day,{weekday:"short"})}</div>)}
    {days.map(day=>{const dayItems=grouped.get(day)??[];return <div key={day} className="reservation-calendar-month-day" data-outside={day.slice(0,7)!==anchor.slice(0,7)} data-selected={day===selectedDay}>
     <button type="button" className={`reservation-calendar-date${!dayItems.length?" is-empty":""}`} aria-label={`${calendarDate(day,{dateStyle:"full"})}, ${dayItems.length} reservas${!dayItems.length&&canCreate(day)?", registrar reserva":""}`} aria-pressed={day===selectedDay} aria-current={day===today?"date":undefined} onClick={()=>selectDay(day)}><span>{Number(day.slice(-2))}</span>{!dayItems.length&&canCreate(day)?<span className="reservation-calendar-add-mark"><Icon name="plus" size={16}/><span>Reservar</span></span>:<span className="reservation-calendar-mobile-count">{dayItems.length||""}</span>}</button>
     <div className="reservation-calendar-month-events">{dayItems.slice(0,2).map(item=>event(item,day,true))}{dayItems.length>2&&<button type="button" className="reservation-calendar-more" onClick={()=>openDay(day)}>+{dayItems.length-2} más</button>}</div>
    </div>})}
   </div><div className="reservation-calendar-month-agenda">{!items.length&&filtered?<EmptyState icon="search" title="Sin coincidencias" text="Prueba con otro cliente, mesa o estado."/>:agenda([selectedDay])}</div></>:mode==="week"?<>
    <div className="reservation-calendar-week" role="table" aria-label="Reservas de la semana por hora"><div role="row" className="reservation-calendar-week-row"><div role="columnheader" className="reservation-calendar-hour">Hora</div>{days.map(day=><div role="columnheader" key={day} className="reservation-calendar-column-head"><button type="button" aria-label={`Ver ${calendarDate(day,{dateStyle:"full"})}`} aria-current={day===today?"date":undefined} onClick={()=>{if(!(grouped.get(day)??[]).length&&canCreate(day))createSlot(day);else openDay(day)}}><span>{calendarDate(day,{weekday:"short"})}</span><strong>{Number(day.slice(-2))}</strong></button></div>)}</div>
     {hours.map(hour=><div role="row" className="reservation-calendar-week-row" key={hour??"empty"}><div role="rowheader" className="reservation-calendar-hour">{hour===null?"—":`${String(hour).padStart(2,"0")}:00`}</div>{days.map(day=>{const slotItems=(grouped.get(day)??[]).filter(item=>hour!==null&&reservationCalendarHour(item,day,timeZone)===hour);return <div role="cell" key={day} className="reservation-calendar-week-cell">{slotItems.length?slotItems.map(item=><Fragment key={item.id}>{event(item,day)}</Fragment>):emptyDay(day,hour??undefined)}</div>})}</div>)}
    </div><div className="reservation-calendar-mobile-agenda">{agenda(days)}</div>
   </>:!items.length&&filtered?<EmptyState icon="search" title="Sin coincidencias" text="Prueba con otro cliente, mesa o estado."/>:agenda(days,false)}
  </>}
 </section>;
}
