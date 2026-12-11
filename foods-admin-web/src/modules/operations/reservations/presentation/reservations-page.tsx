"use client";
import {serverClockTime,type ServerClock} from "@/shared/time/server-clock";
import {liveReceivedAt} from "@/shared/live/live-responses";
import {Dialog} from "@/design-system/dialog";
import "./reservations.css";
import {useState} from "react";
import {Controller,useForm,useWatch} from "react-hook-form";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,ConfirmDialog,FormField,Icon,IconTile,InlineNotice,Input,MoneyInput,NumberStepper,PageHeader,Select,Skeleton,SummaryTiles,Tabs,Textarea,ModalHeader,ModalFooter,ModalForm,ModalBody} from "@/design-system";
import {useFeedback,useMoney,useSession} from "@/providers";
import {formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {reservationStatus} from "@/shared/reservation-status";
import {newOperationKey} from "@/shared/api/idempotency";
import {useIntentKeys} from "@/shared/hooks/use-intent-keys";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {listTables} from "../../tables/infrastructure/tables-api";
import {parseReservationDate,reservationResolver,reservationStart} from "../domain/reservation-schema";
import {reservationCalendarDay,reservationCalendarRange,type ReservationCalendarMode} from "../domain/reservation-calendar";
import type {Reservation,ReservationDepositDecision,ReservationDraft,ReservationStatus} from "../domain/types";
import {chargeReservationDeposit,listReservationCalendar,refundReservationDeposit,reservationAvailability,saveReservation,setReservationStatus} from "../infrastructure/reservations-api";
import {ReservationCalendar,type ReservationCalendarSlot} from "./reservation-calendar";
import {reservationLocalParts as localParts} from "../domain/reservation-time";
import {canEditReservation} from "../domain/reservation-rules";
import {ReservationDepositDialog} from "./reservation-deposit-dialog";
import {ReservationDetailDialog} from "./reservation-detail-dialog";
import {ReservationTimePicker} from "./reservation-time-picker";
import {useReservationFormClock} from "./use-reservation-form-clock";

/** Valores del local (Locales) para una reserva nueva: 15 min de tolerancia y sin garantía si la lista aún no los trae. */
const fallbackDefaults={toleranceMinutes:15,depositAmount:"0.00"};
/** «0», «0.00» o vacío significan sin garantía. */
function hasDeposit(amount:string){return Number(amount)>0}
/** Matriz de estados de Reservas (2026-11-27): Pendiente → Confirmada → En mesa → Asistió (al terminar su tiempo), o No asistió / Cancelada. */
const statusMeta=reservationStatus;
function blankDraft(defaults:{toleranceMinutes:number;depositAmount:string}):ReservationDraft{
  return {customerName:"",customerPhone:"",date:localParts(new Date()).date,time:"",guests:"2",durationMinutes:"90",toleranceMinutes:String(defaults.toleranceMinutes),depositEnabled:hasDeposit(defaults.depositAmount),depositAmount:hasDeposit(defaults.depositAmount)?defaults.depositAmount:"",tableId:"",notes:""};
}

export function ReservationsPage(){
  const qc=useQueryClient();const{notify}=useFeedback();const{can,organization,location}=useSession();
  const canManage=can("reservations.manage");
  const [calendarMode,setCalendarMode]=useState<ReservationCalendarMode>("week");
  const timeZone=location?.timezone||"America/Lima";
  const [calendarAnchor,setCalendarAnchor]=useState(()=>reservationCalendarDay(new Date(),timeZone));
  const calendarRange=reservationCalendarRange(calendarMode,calendarAnchor);
  const[q,setQ]=useState("");const[status,setStatus]=useState("");
  const search=useDebouncedValue(q.trim());
  const[draft,setDraft]=useState<ReservationDraft|null>(null);
  const[statusTarget,setStatusTarget]=useState<{item:Reservation;status:ReservationStatus}|null>(null);
  const[depositDecision,setDepositDecision]=useState<ReservationDepositDecision>("refund");
  const[seatTarget,setSeatTarget]=useState<Reservation|null>(null);const[seatTable,setSeatTable]=useState("");
  const[chargeTarget,setChargeTarget]=useState<Reservation|null>(null);
  const[refundTarget,setRefundTarget]=useState<Reservation|null>(null);
  const[detailTarget,setDetailTarget]=useState<Reservation|null>(null);
  const money=useMoney();
  const list=useQuery({queryKey:["reservations",organization?.id,location?.id,"calendar",search,status,calendarRange.from,calendarRange.to],queryFn:()=>listReservationCalendar({q:search,status,from:calendarRange.from,to:calendarRange.to}),enabled:Boolean(organization&&location&&can("reservations.read")),staleTime:10000,meta:{live:["reservations"],poll:30000,liveThrottle:1000}});
  const clock:ServerClock={observedAt:list.data?.observedAt,receivedAt:liveReceivedAt(list.data,list.dataUpdatedAt)};
  const tables=useQuery({queryKey:["reservation-tables",organization?.id,location?.id],queryFn:()=>listTables({q:"",status:"active",page:1,pageSize:100}),enabled:Boolean(seatTarget),staleTime:30000});
  const save=useMutation({mutationFn:({draft,key}:{draft:ReservationDraft;key:string})=>saveReservation(draft,key,timeZone),onSuccess:()=>{setDraft(null);void qc.invalidateQueries({queryKey:["reservations"]});notify({tone:"success",title:"Reserva guardada",message:"La reserva quedó disponible para el equipo del local."})},onError:e=>notify({tone:"danger",title:"No se pudo guardar",message:e.message})});
  const refreshCash=()=>{for(const key of ["reservations","salon-floor","cash-shift","cash-registers","pos-order","sales","dashboard"])void qc.invalidateQueries({queryKey:[key]})};
  const change=useMutation({mutationFn:({id,status,deposit,tableId}:{id:string;status:ReservationStatus;deposit?:ReservationDepositDecision;tableId?:string})=>setReservationStatus(id,status,{deposit,tableId}),onSuccess:(_,variables)=>{setStatusTarget(null);setSeatTarget(null);refreshCash();notify({tone:"success",title:"Reserva actualizada",message:variables.deposit==="refund"?"La garantía se devolvió desde tu turno de caja.":variables.deposit==="retain"?"La garantía quedó en el local con su comprobante.":"El estado se guardó correctamente."})},onError:e=>notify({tone:"danger",title:"No se pudo actualizar",message:e.message})});
  const intents=useIntentKeys();
  const charge=useMutation({mutationFn:({id,draft}:{id:string;draft:Parameters<typeof chargeReservationDeposit>[1]})=>chargeReservationDeposit(id,draft,intents.keyFor(`deposit:${id}`)),onSuccess:(receipt,{id})=>{intents.settle(`deposit:${id}`);setChargeTarget(null);refreshCash();notify({tone:"success",title:"Garantía cobrada",message:`Se registró ${money(Number(receipt.amount))} con ${receipt.methodName} en tu turno de caja.`})},onError:e=>notify({tone:"danger",title:"No se pudo cobrar la garantía",message:e.message})});
  const refund=useMutation({mutationFn:(id:string)=>refundReservationDeposit(id,intents.keyFor(`deposit-refund:${id}`)),onSuccess:(_,id)=>{intents.settle(`deposit-refund:${id}`);setRefundTarget(null);refreshCash();notify({tone:"success",title:"Garantía devuelta",message:"La devolución quedó registrada en tu turno de caja."})},onError:e=>notify({tone:"danger",title:"No se pudo devolver la garantía",message:e.message})});
  const depositHeld=statusTarget?.status==="cancelled"&&statusTarget.item.depositStatus==="paid";
  const date=(value:string)=>formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},{dateStyle:"medium",timeStyle:"short"});
  const time=(value:string)=>formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},{timeStyle:"short"});
  const waitUntil=(item:Reservation)=>{const start=parseReservationDate(item.startsAt).getTime();return Number.isNaN(start)?item.startsAt:new Date(start+item.toleranceMinutes*60000).toISOString()};
  const create=(slot?:ReservationCalendarSlot)=>{
    if(!canManage)return;
    const today=reservationCalendarDay(new Date(serverClockTime(clock)),timeZone);
    const date=slot?.date??(calendarAnchor<today?today:calendarAnchor);
    if(date<today)return;
    const candidate=slot?.time??"";
    if(candidate&&!(reservationStart(date,candidate,timeZone).getTime()>serverClockTime(clock)))return;
    const time=candidate;
    setDraft({...blankDraft(list.data?{toleranceMinutes:list.data.defaultToleranceMinutes,depositAmount:list.data.defaultDepositAmount}:fallbackDefaults),date,time});
  };
  const edit=(item:Reservation)=>{if(!canManage||!canEditReservation(item,serverClockTime(clock)))return;setDraft({id:item.id,customerName:item.customerName,customerPhone:item.customerPhone,...localParts(parseReservationDate(item.startsAt),timeZone),guests:String(item.guests),durationMinutes:String(item.durationMinutes),toleranceMinutes:String(item.toleranceMinutes),depositEnabled:hasDeposit(item.depositAmount),depositAmount:hasDeposit(item.depositAmount)?item.depositAmount:"",depositLocked:item.depositStatus!=="none"&&item.depositStatus!=="pending",tableId:item.tableId??"",notes:item.notes})};
  const items=list.data?.items??[];
  const activeDetail=detailTarget?(items.find(item=>item.id===detailTarget.id)??detailTarget):null;
  return <><PageHeader title="Reservas" description="Agenda clientes, asigna mesas y controla asistencia por local."/>

    <section className="panel management standardized-management">
      <div className="toolbar"><label><Icon name="search" size={18}/><Input value={q} onChange={e=>{setQ(e.target.value)}} placeholder="Buscar cliente, teléfono o mesa..."/></label><Select chip value={status} onChange={e=>{setStatus(e.target.value)}}><option value="">Todos los estados</option>{Object.entries(statusMeta).map(([value,meta])=><option value={value} key={value}>{meta.label}</option>)}</Select></div>
      <ReservationCalendar clock={clock} items={items} mode={calendarMode} anchor={calendarAnchor} timeZone={timeZone} country={location?.country} loading={list.isLoading} error={list.isError?list.error.message:undefined} fetching={list.isFetching} filtered={Boolean(q||status)} onRetry={()=>void list.refetch()} onMode={setCalendarMode} onAnchor={setCalendarAnchor} onOpen={setDetailTarget} onCreate={canManage?create:undefined}/>
    </section>
    {draft&&<ReservationDialog clock={clock} value={draft} busy={save.isPending} close={()=>setDraft(null)} save={(v,key)=>save.mutate({draft:v,key})}/>}
    <ConfirmDialog open={Boolean(statusTarget)} title={depositHeld?"Cancelar reserva":"Actualizar reserva"} description={statusTarget?(depositHeld?`${statusTarget.item.customerName} pagó una garantía de ${money(Number(statusTarget.item.depositAmount))} con ${statusTarget.item.depositMethodName}.`:`Cambiar ${statusTarget.item.customerName} a “${statusMeta[statusTarget.status].label}”.`):""} confirmLabel="Confirmar" pending={change.isPending} onCancel={()=>setStatusTarget(null)} onConfirm={()=>statusTarget&&change.mutate({id:statusTarget.item.id,status:statusTarget.status,...(depositHeld?{deposit:depositDecision}:{})})}>
      {depositHeld&&<div className="reservation-cancel-deposit">
        <Tabs label="Qué hacer con la garantía" value={depositDecision} onChange={setDepositDecision} items={[{value:"refund",label:"Devolver",icon:"undo"},{value:"retain",label:"Retener",icon:"wallet"}]}/>
        <p>{depositDecision==="refund"?"Sale de tu turno de caja con el mismo medio.":"Queda en el local como venta, con su boleta."}</p>
      </div>}
    </ConfirmDialog>
    <ConfirmDialog open={Boolean(seatTarget)} tone="success" title="Ubicar en mesa" description={seatTarget?`Elige la mesa donde se sentó ${seatTarget.customerName}.`:""} confirmLabel="Ubicar en mesa" pending={change.isPending} confirmDisabled={!seatTable} onCancel={()=>setSeatTarget(null)} onConfirm={()=>seatTarget&&seatTable&&change.mutate({id:seatTarget.id,status:"seated",tableId:seatTable})}>
      {seatTarget&&<FormField label="Mesa" help={tables.isLoading?"Cargando mesas…":tables.isError?"No pudimos cargar las mesas.":undefined}><Select value={seatTable} onChange={e=>setSeatTable(e.target.value)}>
        <option value="">Elige una mesa</option>
        {(tables.data?.items??[]).filter(table=>table.id===seatTarget.tableId||(table.active&&table.seats>=seatTarget.guests)).map(table=><option key={table.id} value={table.id}>{table.name} · {table.seats} personas</option>)}
      </Select></FormField>}
    </ConfirmDialog>
    {activeDetail&&<ReservationDetailDialog
      clock={clock}
      reservation={activeDetail}
      status={statusMeta[activeDetail.status]}
      waitUntil={waitUntil(activeDetail)}
      formatMoney={money}
      formatDate={date}
      formatTime={time}
      actions={canManage?{
        onConfirm:()=>{setDetailTarget(null);setStatusTarget({item:activeDetail,status:"confirmed"})},
        onSeat:()=>{setDetailTarget(null);setSeatTable(activeDetail.tableId??"");setSeatTarget(activeDetail)},
        onChargeDeposit:()=>{setDetailTarget(null);setChargeTarget(activeDetail)},
        onRefundDeposit:()=>{setDetailTarget(null);setRefundTarget(activeDetail)},
        onEdit:canEditReservation(activeDetail,serverClockTime(clock))?()=>{setDetailTarget(null);edit(activeDetail)}:undefined,
        onCancel:()=>{setDetailTarget(null);setDepositDecision("refund");setStatusTarget({item:activeDetail,status:"cancelled"})},
      }:undefined}
      editReadOnly={!canEditReservation(activeDetail,serverClockTime(clock))}
      close={()=>setDetailTarget(null)}
    />}
    {chargeTarget&&<ReservationDepositDialog reservation={chargeTarget} busy={charge.isPending} formatMoney={money} formatDate={date} close={()=>setChargeTarget(null)} save={draft=>charge.mutate({id:chargeTarget.id,draft})}/>}
    <ConfirmDialog open={Boolean(refundTarget)} title="Devolver garantía" description={refundTarget?`Se devuelven ${money(Number(refundTarget.depositAmount))} a ${refundTarget.customerName} desde tu turno de caja.`:""} confirmLabel="Devolver garantía" pending={refund.isPending} onCancel={()=>setRefundTarget(null)} onConfirm={()=>refundTarget&&refund.mutate(refundTarget.id)}/>
  </>;
}

const durationPresets=[60,90,120];
function reservationTimeWindow(time:string,durationMinutes:number){
  const match=/^(\d{2}):(\d{2})$/.exec(time.trim());
  if(!match||!Number.isFinite(durationMinutes)||durationMinutes<=0)return "";
  const start=Number(match[1])*60+Number(match[2]);
  const end=(start+Math.round(durationMinutes))%1440;
  const pad=(n:number)=>String(n).padStart(2,"0");
  return `${match[1]}:${match[2]} – ${pad(Math.floor(end/60))}:${pad(end%60)}`;
}
function formatShortDate(isoDate:string,timeZone?:string,now=Date.now()){
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if(!match)return "";
  const today=localParts(new Date(now),timeZone).date;
  if(isoDate===today)return "Hoy";
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function ReservationDialog({value:initial,busy,close,save,clock}:{clock?:ServerClock;value:ReservationDraft;busy:boolean;close:()=>void;save:(v:ReservationDraft,operationKey:string)=>void}){
  // Clave del intento: cubre el alta y también la edición de una reserva existente.
  const{organization,location}=useSession();
  const timeZone=location?.timezone||"America/Lima";
  const[operationKey]=useState(()=>newOperationKey());
  const now=useReservationFormClock(clock);
  const today=localParts(new Date(now),timeZone).date;
  const[confirmDiscard,setConfirmDiscard]=useState(false);
  const{
    control,register,setValue,handleSubmit,
    formState:{errors,isDirty,isSubmitted},
  }=useForm<ReservationDraft>({
    defaultValues:initial,
    resolver:reservationResolver,
    context:{timeZone,clock},
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  const money=useMoney();
  const[customerName,dateValue,timeValue,guestsValue,durationValue,tableId]=useWatch({control,name:["customerName","date","time","guests","durationMinutes","tableId"]});
  const guests=Math.max(1,Number(guestsValue)||1);
  const durationNum=Number(durationValue)||0;
  const start=reservationStart(dateValue??"",timeValue??"",timeZone);
  const pastDate=Boolean(dateValue&&dateValue<today);
  const pastTime=Number.isFinite(start.getTime())&&start.getTime()<=now;
  const dateError=pastDate?"Elige hoy o una fecha futura.":errors.date?.message;
  const timeError=pastTime&&!pastDate?"Elige una hora futura para la reserva.":errors.time?.message;
  const validSchedule=start.getTime()>now&&Number.isInteger(durationNum)&&durationNum>=15&&durationNum<=360&&Number.isInteger(Number(guestsValue))&&Number(guestsValue)>=1&&Number(guestsValue)<=100;
  const schedule=validSchedule?JSON.stringify({startsAt:start.toISOString(),durationMinutes:durationNum,guests,excludeId:initial.id}):"";
  const debouncedSchedule=useDebouncedValue(schedule);
  const availability=useQuery({queryKey:["reservation-availability",organization?.id,location?.id,debouncedSchedule],queryFn:()=>reservationAvailability(JSON.parse(debouncedSchedule)),enabled:Boolean(debouncedSchedule&&debouncedSchedule===schedule),staleTime:10000,meta:{live:["reservations","salon","orders"],poll:30000,liveThrottle:1000}});
  const checking=validSchedule&&(schedule!==debouncedSchedule||availability.isPending||availability.isFetching);
  const tables=schedule===debouncedSchedule?availability.data?.items??[]:[];
  const eligibleTables=tables.filter(table=>table.seats>=guests||table.id===tableId);
  const selectedTable=tables.find(table=>table.id===tableId);
  const tableConflict=Boolean(tableId&&selectedTable&&!selectedTable.available);
  const tableUnchecked=Boolean(tableId&&(!validSchedule||checking||availability.isError||!selectedTable));
  const tablesHelp=!validSchedule?"Completa fecha, hora, duración y personas para consultar las mesas.":checking?"Comprobando disponibilidad…":availability.isError?"No pudimos comprobar las mesas. Reintenta o asigna después.":!tables.length?"No hay mesas activas en este local.":!eligibleTables.some(table=>table.available)?"No hay mesas disponibles para este horario y cantidad de personas.":"Se bloquea la mesa durante toda la duración; al terminar puede comenzar otra reserva.";
  const depositLabel=initial.depositEnabled?money(Number(initial.depositAmount)):"Sin garantía";
  const timeWindow=reservationTimeWindow(timeValue??"",durationNum);
  const shortDate=formatShortDate(dateValue??"",timeZone,now);
  const summaryTitle=[customerName?.trim()||(initial.id?"Reserva":"Nueva reserva"),`${guests} ${guests===1?"persona":"personas"}`].join(" · ");
  const hasErrors=Object.keys(errors).length>0;
  function requestClose(){
    if(busy)return;
    if(isDirty){setConfirmDiscard(true);return}
    close();
  }

  return <><div className="modal-backdrop modal-overlay-in" role="presentation">
    <Dialog onResponseClose={close} className="crud-modal reservation-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="reservation-title" aria-busy={busy||undefined}>
      <ModalHeader title={initial.id?"Editar reserva":"Nueva reserva"} titleId="reservation-title" onClose={requestClose} busy={busy} closeLabel="Cerrar"/>
      <ModalForm onSubmit={handleSubmit(v=>{if(!tableConflict&&!tableUnchecked)save(v,operationKey)})} noValidate inert={busy}>
        {/* Formulario corto sin FormSection ni tarjetas por sección (patrón Reajuste/Traslado): cuerpo blanco,
            grupos por cercanía, controles táctiles (stepper y duraciones rápidas), ficha de política del local y resumen vivo. */}
        <ModalBody><div className="form-sections-flow reservation-form-flow">
          <section className="form-section"><div className="form-section-grid">
            <FormField label="Nombre" error={errors.customerName?.message}><Input icon="user" autoComplete="name" maxLength={180} {...register("customerName")} placeholder="Ej. Ana Pérez"/></FormField>
            <FormField label="Teléfono" error={errors.customerPhone?.message}><Input type="tel" inputMode="tel" autoComplete="tel" maxLength={40} {...register("customerPhone")} placeholder="Ej. 999 999 999"/></FormField>
          </div></section>
          <section className="form-section reservation-schedule"><div className="form-section-grid">
            <FormField className="reservation-date" label="Fecha" icon={false} error={dateError}><Input type="date" min={today} {...register("date")}/></FormField>
            <Controller control={control} name="time" render={({field})=><ReservationTimePicker date={dateValue??""} value={field.value} onChange={field.onChange} onBlur={field.onBlur} inputRef={field.ref} now={now} timeZone={timeZone} error={timeError} disabled={busy}/>}/>
            <FormField as="div" className="reservation-stepper" label="Personas" error={errors.guests?.message}>
              <Controller control={control} name="guests" render={({field})=><NumberStepper label="Personas" min={1} max={100} value={Math.max(1,Number(field.value)||1)} disabled={busy} onChange={next=>field.onChange(String(next))}/>}/>
            </FormField>
            <FormField as="div" label="Duración de la mesa" error={errors.durationMinutes?.message}>
              <div className="reservation-duration-row">
                <MoneyInput symbol="min" position="after" aria-label="Duración de la mesa en minutos" aria-invalid={Boolean(errors.durationMinutes)} disabled={busy} {...register("durationMinutes")}/>
                <div className="reservation-duration-presets" role="group" aria-label="Duraciones frecuentes">
                  {durationPresets.map(minutes=><button key={minutes} type="button" className={`reservation-preset${durationNum===minutes?" is-active":""}`} disabled={busy} onClick={()=>setValue("durationMinutes",String(minutes),{shouldDirty:true,shouldValidate:isSubmitted})}>{minutes}</button>)}
                </div>
              </div>
            </FormField>
            <div className="span-2"><FormField label="Mesa" help={tablesHelp} error={tableConflict?"La mesa no está disponible en ese horario. Elige otra mesa o cambia la hora.":undefined}><Select {...register("tableId")} value={tableId??""}>
              <option value="">Asignar después</option>
              {tableId&&!selectedTable&&<option value={tableId} disabled>Mesa seleccionada · Pendiente de verificar</option>}
              {eligibleTables.map(table=><option key={table.id} value={table.id} disabled={!table.available}>{table.name} · {table.seats} personas{!table.available?" · No disponible":""}</option>)}
            </Select></FormField>{checking&&<Skeleton height="var(--size-16)"/>}{availability.isError&&<Button kind="secondary" onClick={()=>void availability.refetch()}>Reintentar</Button>}</div>
          </div></section>
          <section className="form-section">
            <div className="reservation-policy-summary">
              {/* Tarjetas con color como el resumen de lotes (2026-12-05); sin garantía queda en gris. */}
              <SummaryTiles label="Política de reservas del local" items={[
                {key:"tolerance",label:"Tolerancia de llegada",value:<>{initial.toleranceMinutes} <small>min</small></>,icon:"clock",tone:"sky"},
                {key:"deposit",label:"Garantía",value:depositLabel,icon:"wallet",tone:initial.depositEnabled?"warning":"neutral"},
              ]}/>
              <small className="reservation-policy-caption">Política del local</small>
            </div>
            <FormField label="Notas" optional error={errors.notes?.message}><Textarea className="reservation-notes" maxLength={500} rows={2} {...register("notes")} placeholder="Preferencias, ocasión o indicaciones para el equipo"/></FormField>
          </section>
          {isSubmitted&&hasErrors&&<InlineNotice tone="danger">Revisa los campos marcados antes de guardar.</InlineNotice>}
        </div></ModalBody>
        <div className="reservation-live-summary" role="status">
          <div className="reservation-live-summary-left">
            <IconTile name="calendar" tone={timeWindow?"primary":"neutral"} appearance={timeWindow?"vivid":"soft"} size="sm"/>
            <div className="reservation-live-summary-meta">
              <b>{summaryTitle}</b>
              <div className="reservation-live-summary-tags">
                <span>{shortDate||"Sin fecha"}</span>
                <span className={`reservation-live-pill${selectedTable?" is-brand":""}`}>{selectedTable?`${selectedTable.name} (${selectedTable.seats} pers.)`:"Mesa por asignar"}</span>
                {initial.depositEnabled&&<span className="reservation-live-pill is-warning">Garantía {depositLabel}</span>}
              </div>
            </div>
          </div>
          <div className={`reservation-live-summary-card${timeWindow?" is-ready":""}`}>
            <span>{timeWindow?"Horario":"Sin hora"}</span>
            <strong>{timeWindow||"--:--"}</strong>
          </div>
        </div>
        <ModalFooter>
          <Button action="cancel" onClick={requestClose} disabled={busy}>Cancelar</Button>
          <Button type="submit" icon="check" disabled={busy||pastDate||pastTime||tableConflict||tableUnchecked} loading={busy}>{busy?"Guardando…":"Guardar"}</Button>
        </ModalFooter>
      </ModalForm>
    </Dialog>
  </div>
  <ConfirmDialog open={confirmDiscard} title="¿Descartar los cambios?" description="Los datos que ingresaste no se guardarán." confirmLabel="Descartar" onCancel={()=>setConfirmDiscard(false)} onConfirm={()=>{setConfirmDiscard(false);close()}}/></>;
}
