"use client";
import {useEffect,useRef,useState} from "react";
import {Button,EmptyState,ErrorState,Icon,IconButton,Input,Skeleton,Status,Tabs,Tag} from "@/design-system";
import {formatRegionalCalendarDate,formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {reservationStatus} from "@/shared/reservation-status";
import {canCreateReservationSlot,moveReservationCalendar,nextReservationCalendarTime,reservationCalendarDay,reservationCalendarHour,reservationCalendarHours,reservationCalendarRange,reservationsByCalendarDay,shiftCalendarDay,type ReservationCalendarMode} from "../domain/reservation-calendar";
import {parseReservationDate} from "../domain/reservation-schema";
import type {Reservation} from "../domain/types";
import {canEditReservation} from "../domain/reservation-rules";
import {reservationLocalParts} from "../domain/reservation-time";
import {reservationToleranceLabel} from "../domain/reservation-clock";
import {useReservationClock} from "./use-reservation-clock";
import type {ServerClock} from "@/shared/time/server-clock";
import "./reservation-calendar.css";

export type ReservationCalendarSlot={date:string;time?:string};
type Props={clock?:ServerClock;items:Reservation[];mode:ReservationCalendarMode;anchor:string;timeZone:string;country?:string;loading:boolean;error?:string;fetching:boolean;filtered:boolean;onRetry:()=>void;onMode:(mode:ReservationCalendarMode)=>void;onAnchor:(day:string)=>void;onOpen:(item:Reservation)=>void;onCreate?:(slot:ReservationCalendarSlot)=>void};
/** Vista del período: una sola fuente de datos, detalle y estados compartidos con la lista. */
export function ReservationCalendar({clock,items,mode,anchor,timeZone,country,loading,error,fetching,filtered,onRetry,onMode,onAnchor,onOpen,onCreate}:Props){
 const calendarRef=useRef<HTMLElement>(null);
 const now=useReservationClock(items,clock);
 const [selection,setSelection]=useState({anchor,day:anchor});
 const {days,from,to}=reservationCalendarRange(mode,anchor);
 const grouped=reservationsByCalendarDay(items,days,timeZone);
 const today=reservationCalendarDay(new Date(now),timeZone);
 const hour=Number(reservationLocalParts(new Date(now),timeZone).time.slice(0,2));
 const selectedDay=selection.anchor===anchor&&days.includes(selection.day)?selection.day:days.includes(anchor)?anchor:from;
 useEffect(()=>{
  if(loading||error)return;
  calendarRef.current?.querySelectorAll<HTMLElement>(".reservation-calendar-timeline").forEach(timeline=>{
   const row=timeline.querySelector<HTMLElement>(`[data-hour="${hour}"]`);
   if(row)timeline.scrollTop=row.offsetTop-(timeline.querySelector<HTMLElement>(".reservation-calendar-time-heading")?.offsetHeight??0);
  });
 },[mode,anchor,selectedDay,loading,error,hour]);
 const calendarDate=(day:string,options:Intl.DateTimeFormatOptions)=>formatRegionalCalendarDate(day,country,options);
 const dateTime=(value:string)=>formatRegionalDateTime(value,{country,timeZone},{hour:"2-digit",minute:"2-digit",hour12:false});
 const rangeLabel=mode==="month"?calendarDate(anchor,{month:"long",year:"numeric"}):mode==="day"?calendarDate(anchor,{weekday:"long",day:"numeric",month:"long",year:"numeric"}):`${calendarDate(from,{day:"numeric",month:"short"})} – ${calendarDate(shiftCalendarDay(to,-1),{day:"numeric",month:"short",year:"numeric"})}`;
 const openDay=(day:string)=>{onAnchor(day);onMode("day")};
 const canCreate=(day:string,hour?:number)=>Boolean(onCreate&&day>=today&&!loading&&!error&&(hour===undefined||canCreateReservationSlot(day,hour,timeZone,now)));
 const createSlot=(day:string,hour:number)=>{const time=nextReservationCalendarTime(day,hour,timeZone,now);if(canCreate(day,hour)&&time)onCreate?.({date:day,time})};
 const selectDay=(day:string)=>setSelection({anchor,day});
 function emptyDay(day:string,hour:number){
  const time=nextReservationCalendarTime(day,hour,timeZone,now);
  return <button type="button" className="reservation-calendar-create" disabled={!canCreate(day,hour)} aria-label={time?`Registrar reserva el ${calendarDate(day,{dateStyle:"full"})} a las ${time}`:`${onCreate?"No disponible":"Sin reservas"}, ${calendarDate(day,{dateStyle:"full"})} a las ${String(hour).padStart(2,"0")}:00`} onClick={()=>createSlot(day,hour)}/>;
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
   {reservationToleranceLabel(item,now)&&<span className="reservation-calendar-event-context">{reservationToleranceLabel(item,now)}</span>}
   <span className="reservation-calendar-event-footer"><Status tone={meta.tone}>{meta.label}</Status>{(!onCreate||!canEditReservation(item,now))&&<span role="img" aria-label="Datos de solo lectura"><Icon name="lock" size={14}/></span>}</span>
  </button>;
 }
 function timeline(timelineDays:string[],weekly=false){
  return <div className={`reservation-calendar-timeline${weekly?" reservation-calendar-week":""}`} role="table" aria-label={weekly?"Reservas de la semana por hora":"Reservas del día por hora"}>
   {weekly&&<div role="row" className="reservation-calendar-week-row reservation-calendar-time-heading"><div role="columnheader" className="reservation-calendar-hour">Hora</div>{timelineDays.map(day=><div role="columnheader" key={day} className="reservation-calendar-column-head"><button type="button" aria-label={`Ver ${calendarDate(day,{dateStyle:"full"})}`} aria-current={day===today?"date":undefined} onClick={()=>openDay(day)}><span>{calendarDate(day,{weekday:"short"})}</span><strong>{Number(day.slice(-2))}</strong></button></div>)}</div>}
   {reservationCalendarHours.map(hour=><div role="row" data-hour={hour} className={weekly?"reservation-calendar-week-row":"reservation-calendar-day-row"} key={hour}>
    <div role="rowheader" className="reservation-calendar-hour">{`${String(hour).padStart(2,"0")}:00`}</div>
    {timelineDays.map(day=>{const slotItems=(grouped.get(day)??[]).filter(item=>reservationCalendarHour(item,day,timeZone)===hour);return <div role="cell" key={day} className="reservation-calendar-week-cell" data-disabled={!canCreate(day,hour)}>{slotItems.map(item=>event(item,day))}{(!slotItems.length||canCreate(day,hour))&&emptyDay(day,hour)}</div>})}
   </div>)}
  </div>;
 }
 function agenda(day:string,showHeading=true){
  return <section className="reservation-calendar-agenda-day" aria-label={calendarDate(day,{dateStyle:"full"})}>
   {showHeading&&<header><h3>{calendarDate(day,{weekday:"long",day:"numeric",month:"long"})}</h3><Tag>{(grouped.get(day)??[]).length} {(grouped.get(day)??[]).length===1?"reserva":"reservas"}</Tag></header>}
   {timeline([day])}
  </section>;
 }
 return <section ref={calendarRef} className="reservation-calendar" aria-label="Calendario de reservas">
  <div className="reservation-calendar-toolbar">
   <div className="reservation-calendar-period"><IconButton icon="chevronLeft" label="Período anterior" onClick={()=>onAnchor(moveReservationCalendar(mode,anchor,-1))}/><h2 aria-live="polite">{rangeLabel}</h2><IconButton icon="chevron" label="Período siguiente" onClick={()=>onAnchor(moveReservationCalendar(mode,anchor,1))}/></div>
   <div className="reservation-calendar-controls"><Button kind="secondary" onClick={()=>onAnchor(today)}>Hoy</Button><Input type="date" aria-label="Ir a una fecha" value={anchor} onChange={event=>{if(/^\d{4}-\d{2}-\d{2}$/.test(event.target.value))onAnchor(event.target.value)}}/><Tabs label="Período del calendario" value={mode} onChange={next=>{if(mode==="month"&&next==="day")onAnchor(selectedDay);onMode(next)}} items={[{value:"day",label:"Día",icon:"calendar"},{value:"week",label:"Semana",icon:"calendarEvent"},{value:"month",label:"Mes",icon:"grid"}]}/></div>
  </div>
  <div className="reservation-calendar-caption"><span>{loading?"Cargando reservas…":error?"Calendario no disponible":`${items.length} ${items.length===1?"reserva":"reservas"} en el período${filtered?" · Con filtros":""}`}</span><span>Hora del local</span></div>
  {onCreate&&!loading&&!error&&<p className="reservation-calendar-hint">Selecciona un espacio blanco para registrar una reserva.</p>}
  {loading?<div className="reservation-calendar-skeleton" role="status" aria-label="Cargando calendario de reservas">{Array.from({length:7},(_,index)=><Skeleton key={index} height="var(--size-96)"/>)}</div>:error?<ErrorState title="No pudimos cargar el calendario" text={error} onRetry={onRetry} retrying={fetching}/>:<>
   {mode==="month"?<><div className="reservation-calendar-month" aria-label="Vista mensual">
    {days.slice(0,7).map(day=><div key={day} className="reservation-calendar-weekday">{calendarDate(day,{weekday:"short"})}</div>)}
    {days.map(day=>{const dayItems=grouped.get(day)??[];return <div key={day} className="reservation-calendar-month-day" data-outside={day.slice(0,7)!==anchor.slice(0,7)} data-selected={day===selectedDay}>
     <button type="button" className={`reservation-calendar-date${!dayItems.length?" is-empty":""}`} aria-label={`${calendarDate(day,{dateStyle:"full"})}, ${dayItems.length} reservas, ver horarios`} aria-pressed={day===selectedDay} aria-current={day===today?"date":undefined} onClick={()=>selectDay(day)}><span>{Number(day.slice(-2))}</span>{!dayItems.length&&canCreate(day)?<span className="reservation-calendar-add-mark"><Icon name="plus" size={16}/><span>Horarios</span></span>:<span className="reservation-calendar-mobile-count">{dayItems.length||""}</span>}</button>
     <div className="reservation-calendar-month-events">{dayItems.slice(0,2).map(item=>event(item,day,true))}{dayItems.length>2&&<button type="button" className="reservation-calendar-more" onClick={()=>openDay(day)}>+{dayItems.length-2} más</button>}</div>
    </div>})}
   </div><div className="reservation-calendar-month-agenda">{!items.length&&filtered?<EmptyState icon="search" title="Sin coincidencias" text="Prueba con otro cliente, mesa o estado."/>:agenda(selectedDay)}</div></>:mode==="week"?<>
    {timeline(days,true)}
    <div className="reservation-calendar-mobile-agenda">
     <div className="reservation-calendar-day-picker" role="group" aria-label="Día de la semana">{days.map(day=><div className="reservation-calendar-column-head" key={day}><button type="button" aria-label={`Ver ${calendarDate(day,{dateStyle:"full"})}`} aria-pressed={day===selectedDay} aria-current={day===today?"date":undefined} onClick={()=>selectDay(day)}><span>{calendarDate(day,{weekday:"short"})}</span><strong>{Number(day.slice(-2))}</strong></button></div>)}</div>
     {agenda(selectedDay)}
    </div>
   </>:!items.length&&filtered?<EmptyState icon="search" title="Sin coincidencias" text="Prueba con otro cliente, mesa o estado."/>:agenda(anchor,false)}
  </>}
 </section>;
}
