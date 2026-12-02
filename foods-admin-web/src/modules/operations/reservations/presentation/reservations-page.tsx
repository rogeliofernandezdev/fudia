"use client";
import {DataTable} from "@/design-system/data-table";
import {Dialog} from "@/design-system/dialog";
import "./reservations.css";
import {useState} from "react";
import {Controller,useForm,useWatch} from "react-hook-form";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,ConfirmDialog,EmptyState,ErrorState,FormField,Icon,IconButton,IconTile,InlineNotice,Input,MoneyInput,NumberStepper,PageHeader,Pagination,RowActionButton,Select,Status,TableSkeleton,Tabs,Textarea,ModalHeader,ModalFooter,ModalForm,ModalBody} from "@/design-system";
import {useFeedback,useMoney,useSession} from "@/providers";
import {formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {newOperationKey} from "@/shared/api/idempotency";
import {useIntentKeys} from "@/shared/hooks/use-intent-keys";
import {listTables} from "../../tables/infrastructure/tables-api";
import {parseReservationDate,reservationResolver} from "../domain/reservation-schema";
import type {Reservation,ReservationDepositDecision,ReservationDraft,ReservationStatus} from "../domain/types";
import {chargeReservationDeposit,listReservations,refundReservationDeposit,saveReservation,setReservationStatus} from "../infrastructure/reservations-api";
import {ReservationDepositDialog} from "./reservation-deposit-dialog";
import {ReservationDetailDialog} from "./reservation-detail-dialog";

const columns=["Cliente","Fecha y hora","Personas","Duración","Mesa","Estado","Acciones"];
/** Valores del local (Locales) para una reserva nueva: 15 min de tolerancia y sin garantía si la lista aún no los trae. */
const fallbackDefaults={toleranceMinutes:15,depositAmount:"0.00"};
/** «0», «0.00» o vacío significan sin garantía. */
function hasDeposit(amount:string){return Number(amount)>0}
/** Matriz de estados de Reservas (2026-11-27): Pendiente → Confirmada → En mesa → Asistió (al terminar su tiempo), o No asistió / Cancelada. */
const statusMeta:Record<ReservationStatus,{label:string;tone:"green"|"blue"|"sky"|"orange"|"red"|"gray"}>={
  pending:{label:"Pendiente",tone:"orange"},confirmed:{label:"Confirmada",tone:"blue"},seated:{label:"En mesa",tone:"sky"},attended:{label:"Asistió",tone:"green"},
  cancelled:{label:"Cancelada",tone:"red"},no_show:{label:"No asistió",tone:"gray"},
};
/** Fecha y hora locales del navegador para los campos «Fecha» y «Hora». */
function localParts(value:Date){
  if(Number.isNaN(value.getTime()))return {date:"",time:""};
  const pad=(n:number)=>String(n).padStart(2,"0");
  return {date:`${value.getFullYear()}-${pad(value.getMonth()+1)}-${pad(value.getDate())}`,time:`${pad(value.getHours())}:${pad(value.getMinutes())}`};
}
/** «Garantía S/ 50.00 · pagada con Yape»: el estado del cobro bajo el cliente; sin garantía, el teléfono. */
function depositText(item:Reservation,money:(value:number)=>string){
  const amount=`Garantía ${money(Number(item.depositAmount))}`;
  switch(item.depositStatus){
    case "pending":return `${amount} · por cobrar`;
    case "paid":return `${amount} · pagada con ${item.depositMethodName}`;
    case "applied":return `${amount} · descontada`;
    case "retained":return [amount,"retenida",item.depositDocument].filter(Boolean).join(" · ");
    case "refunded":return `${amount} · devuelta`;
    default:return "";
  }
}
function blankDraft(defaults:{toleranceMinutes:number;depositAmount:string}):ReservationDraft{
  return {customerName:"",customerPhone:"",date:localParts(new Date()).date,time:"",guests:"2",durationMinutes:"90",toleranceMinutes:String(defaults.toleranceMinutes),depositEnabled:hasDeposit(defaults.depositAmount),depositAmount:hasDeposit(defaults.depositAmount)?defaults.depositAmount:"",tableId:"",notes:""};
}

export function ReservationsPage(){
  const qc=useQueryClient();const{notify}=useFeedback();const{can,location}=useSession();
  const canManage=can("reservations.manage");
  const[q,setQ]=useState("");const[status,setStatus]=useState("");const[page,setPage]=useState(1);const[size,setSize]=useState(10);
  const[draft,setDraft]=useState<ReservationDraft|null>(null);
  const[statusTarget,setStatusTarget]=useState<{item:Reservation;status:ReservationStatus}|null>(null);
  const[depositDecision,setDepositDecision]=useState<ReservationDepositDecision>("refund");
  const[seatTarget,setSeatTarget]=useState<Reservation|null>(null);const[seatTable,setSeatTable]=useState("");
  const[chargeTarget,setChargeTarget]=useState<Reservation|null>(null);
  const[refundTarget,setRefundTarget]=useState<Reservation|null>(null);
  const[detailTarget,setDetailTarget]=useState<Reservation|null>(null);
  const money=useMoney();
  const list=useQuery({queryKey:["reservations",q,status,page,size],queryFn:()=>listReservations({q,status,page,pageSize:size}),meta:{live:["reservations"],poll:30000}});
  const tables=useQuery({queryKey:["reservation-tables"],queryFn:()=>listTables({q:"",status:"active",page:1,pageSize:100})});
  const save=useMutation({mutationFn:({draft,key}:{draft:ReservationDraft;key:string})=>saveReservation(draft,key),onSuccess:()=>{setDraft(null);void qc.invalidateQueries({queryKey:["reservations"]});notify({tone:"success",title:"Reserva guardada",message:"La reserva quedó disponible para el equipo del local."})},onError:e=>notify({tone:"danger",title:"No se pudo guardar",message:e.message})});
  const refreshCash=()=>{for(const key of ["reservations","salon-floor","cash-shift","cash-registers","pos-order","sales","dashboard"])void qc.invalidateQueries({queryKey:[key]})};
  const change=useMutation({mutationFn:({id,status,deposit,tableId}:{id:string;status:ReservationStatus;deposit?:ReservationDepositDecision;tableId?:string})=>setReservationStatus(id,status,{deposit,tableId}),onSuccess:(_,variables)=>{setStatusTarget(null);setSeatTarget(null);refreshCash();notify({tone:"success",title:"Reserva actualizada",message:variables.deposit==="refund"?"La garantía se devolvió desde tu turno de caja.":variables.deposit==="retain"?"La garantía quedó en el local con su comprobante.":"El estado se guardó correctamente."})},onError:e=>notify({tone:"danger",title:"No se pudo actualizar",message:e.message})});
  const intents=useIntentKeys();
  const charge=useMutation({mutationFn:({id,draft}:{id:string;draft:Parameters<typeof chargeReservationDeposit>[1]})=>chargeReservationDeposit(id,draft,intents.keyFor(`deposit:${id}`)),onSuccess:(receipt,{id})=>{intents.settle(`deposit:${id}`);setChargeTarget(null);refreshCash();notify({tone:"success",title:"Garantía cobrada",message:`Se registró ${money(Number(receipt.amount))} con ${receipt.methodName} en tu turno de caja.`})},onError:e=>notify({tone:"danger",title:"No se pudo cobrar la garantía",message:e.message})});
  const refund=useMutation({mutationFn:(id:string)=>refundReservationDeposit(id,intents.keyFor(`deposit-refund:${id}`)),onSuccess:(_,id)=>{intents.settle(`deposit-refund:${id}`);setRefundTarget(null);refreshCash();notify({tone:"success",title:"Garantía devuelta",message:"La devolución quedó registrada en tu turno de caja."})},onError:e=>notify({tone:"danger",title:"No se pudo devolver la garantía",message:e.message})});
  const depositHeld=statusTarget?.status==="cancelled"&&statusTarget.item.depositStatus==="paid";
  const date=(value:string)=>formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},{dateStyle:"medium",timeStyle:"short"});
  const time=(value:string)=>formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},{timeStyle:"short"});
  const waitUntil=(item:Reservation)=>{const start=parseReservationDate(item.startsAt).getTime();return Number.isNaN(start)?item.startsAt:new Date(start+item.toleranceMinutes*60000).toISOString()};
  const create=()=>setDraft(blankDraft(list.data?{toleranceMinutes:list.data.defaultToleranceMinutes,depositAmount:list.data.defaultDepositAmount}:fallbackDefaults));
  const edit=(item:Reservation)=>setDraft({id:item.id,customerName:item.customerName,customerPhone:item.customerPhone,...localParts(parseReservationDate(item.startsAt)),guests:String(item.guests),durationMinutes:String(item.durationMinutes),toleranceMinutes:String(item.toleranceMinutes),depositEnabled:hasDeposit(item.depositAmount),depositAmount:hasDeposit(item.depositAmount)?item.depositAmount:"",depositLocked:item.depositStatus!=="none"&&item.depositStatus!=="pending",tableId:item.tableId??"",notes:item.notes});
  const items=list.data?.items??[];
  const activeDetail=detailTarget?(items.find(item=>item.id===detailTarget.id)??detailTarget):null;
  return <><PageHeader title="Reservas" description="Agenda clientes, asigna mesas y controla asistencia por local." action={canManage?<Button icon="plus" onClick={create}>Nueva reserva</Button>:undefined}/>
    <section className="panel management standardized-management">
      <div className="toolbar"><label><Icon name="search" size={18}/><Input value={q} onChange={e=>{setQ(e.target.value);setPage(1)}} placeholder="Buscar cliente, teléfono o mesa..."/></label><Select chip value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="">Todos los estados</option>{Object.entries(statusMeta).map(([value,meta])=><option value={value} key={value}>{meta.label}</option>)}</Select></div>
      {list.isLoading?<TableSkeleton columns={columns} label="Cargando reservas"/>:list.isError?<ErrorState title="No pudimos cargar las reservas" text={list.error.message} onRetry={()=>void list.refetch()} retrying={list.isFetching}/>:!items.length?(q||status?<EmptyState icon="search" title="Sin coincidencias" text="No hay reservas que coincidan con la búsqueda o el estado."/>:<EmptyState icon="clock" title="Aún no hay reservas" text="Registra la primera reserva del local para comenzar." action={canManage?<Button icon="plus" onClick={create}>Nueva reserva</Button>:undefined}/>):<DataTable label="Listado de reservas" containerClassName="hover-scroll" className="reservations-table"><thead><tr>{columns.map(column=><th key={column}>{column}</th>)}</tr></thead><tbody>{items.map((item,i)=>{const meta=statusMeta[item.status];return <tr className={i%2?"alternate":""} key={item.id}><td><span className="row-icon"><Icon name="users"/></span><b>{item.customerName}</b><small>{depositText(item,money)||item.customerPhone||item.notes||"Sin teléfono"}</small></td><td>{date(item.startsAt)}{item.status==="pending"||item.status==="confirmed"?<small>Espera hasta {time(waitUntil(item))}</small>:item.expired?<small>Cancelada automáticamente</small>:null}</td><td>{item.guests}</td><td>{item.durationMinutes} min</td><td>{item.tableName||"Por asignar"}</td><td><Status tone={meta.tone}>{meta.label}</Status></td><td><div className="table-actions"><RowActionButton action="view" onClick={()=>setDetailTarget(item)}/>{canManage&&<>
        {item.status==="pending"&&<IconButton icon="check" label="Confirmar reserva" className="reservation-action-confirm" onClick={()=>setStatusTarget({item,status:"confirmed"})}/>}
        {item.status==="confirmed"&&<IconButton icon="tables" label="Ubicar en mesa" className="reservation-action-seat" onClick={()=>{setSeatTable(item.tableId??"");setSeatTarget(item)}}/>}
        {item.depositStatus==="pending"&&["pending","confirmed"].includes(item.status)&&<IconButton icon="wallet" label="Cobrar garantía" className="reservation-action-deposit" onClick={()=>setChargeTarget(item)}/>}
        {(item.status==="seated"||item.status==="attended")&&item.depositStatus==="paid"&&<IconButton icon="undo" label="Devolver garantía" className="reservation-action-deposit" onClick={()=>setRefundTarget(item)}/>}
        {["pending","confirmed"].includes(item.status)&&<RowActionButton action="edit" onClick={()=>edit(item)}/>}
        {["pending","confirmed"].includes(item.status)&&<RowActionButton action="cancel" label="Cancelar reserva" onClick={()=>{setDepositDecision("refund");setStatusTarget({item,status:"cancelled"})}}/>}
      </>}</div></td></tr>})}</tbody></DataTable>}
      {!list.isLoading&&!list.isError&&<Pagination page={page} size={size} total={list.data?.total??0} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/>}
    </section>
    {draft&&<ReservationDialog value={draft} tables={tables.data?.items??[]} tablesLoading={tables.isLoading} tablesError={tables.isError?tables.error.message:""} busy={save.isPending} close={()=>setDraft(null)} save={(v,key)=>save.mutate({draft:v,key})}/>}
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
        onEdit:()=>{setDetailTarget(null);edit(activeDetail)},
        onCancel:()=>{setDetailTarget(null);setDepositDecision("refund");setStatusTarget({item:activeDetail,status:"cancelled"})},
      }:undefined}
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
function formatShortDate(isoDate:string){
  const match=/^(\d{4})-(\d{2})-(\d{2})$/.exec(isoDate.trim());
  if(!match)return "";
  const today=localParts(new Date()).date;
  if(isoDate===today)return "Hoy";
  return `${match[3]}/${match[2]}/${match[1]}`;
}

function ReservationDialog({value:initial,tables,tablesLoading,tablesError,busy,close,save}:{value:ReservationDraft;tables:Array<{id:string;name:string;seats:number;active:boolean}>;tablesLoading:boolean;tablesError:string;busy:boolean;close:()=>void;save:(v:ReservationDraft,operationKey:string)=>void}){
  // Clave del intento: cubre el alta y también la edición de una reserva existente.
  const[operationKey]=useState(()=>newOperationKey());
  const[confirmDiscard,setConfirmDiscard]=useState(false);
  const{
    control,register,setValue,handleSubmit,
    formState:{errors,isDirty,isSubmitted},
  }=useForm<ReservationDraft>({
    defaultValues:initial,
    resolver:reservationResolver,
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  const money=useMoney();
  const[customerName,dateValue,timeValue,guestsValue,durationValue,tableId]=useWatch({control,name:["customerName","date","time","guests","durationMinutes","tableId"]});
  const guests=Math.max(1,Number(guestsValue)||1);
  const durationNum=Number(durationValue)||0;
  const eligibleTables=tables.filter(table=>table.id===initial.tableId||(table.active&&table.seats>=guests));
  const selectedTable=tables.find(table=>table.id===tableId);
  const tablesHelp=tablesLoading?"Cargando mesas disponibles…":tablesError?"No pudimos cargar las mesas. Puedes guardar sin asignar.":!eligibleTables.length?"No hay mesas activas con capacidad suficiente.":undefined;
  const depositLabel=initial.depositEnabled?money(Number(initial.depositAmount)):"Sin garantía";
  const timeWindow=reservationTimeWindow(timeValue??"",durationNum);
  const shortDate=formatShortDate(dateValue??"");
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
      <ModalForm onSubmit={handleSubmit(v=>save(v,operationKey))} noValidate inert={busy}>
        {/* Formulario corto sin FormSection ni tarjetas por sección (patrón Reajuste/Traslado): cuerpo blanco,
            grupos por cercanía, controles táctiles (stepper y duraciones rápidas), ficha de política del local y resumen vivo. */}
        <ModalBody><div className="form-sections-flow reservation-form-flow">
          <section className="form-section"><div className="form-section-grid">
            <FormField label="Nombre" error={errors.customerName?.message}><Input icon="user" autoComplete="name" maxLength={180} {...register("customerName")} placeholder="Ej. Ana Pérez"/></FormField>
            <FormField label="Teléfono" error={errors.customerPhone?.message}><Input type="tel" inputMode="tel" autoComplete="tel" maxLength={40} {...register("customerPhone")} placeholder="Ej. 999 999 999"/></FormField>
          </div></section>
          <section className="form-section reservation-schedule"><div className="form-section-grid">
            <FormField className="reservation-date" label="Fecha" icon={false} error={errors.date?.message}><Input type="date" {...register("date")}/></FormField>
            <FormField className="reservation-time" label="Hora" icon={false} error={errors.time?.message}><Input type="time" step="300" {...register("time")}/></FormField>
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
            <FormField className="span-2" label="Mesa" help={tablesHelp}><Select {...register("tableId")}>
              <option value="">Asignar después</option>
              {eligibleTables.map(table=><option key={table.id} value={table.id}>{table.name} · {table.seats} personas</option>)}
            </Select></FormField>
          </div></section>
          <section className="form-section">
            <div className="reservation-policy-summary" aria-label="Política de reservas del local">
              <dl className="reservation-policy-snapshot">
                <div>
                  <dt><IconTile name="clock" tone="sky" size="sm"/><span>Tolerancia de llegada</span></dt>
                  <dd>{initial.toleranceMinutes} <small>min</small></dd>
                </div>
                <div className={initial.depositEnabled?"is-deposit":"is-no-deposit"}>
                  <dt><IconTile name="wallet" tone={initial.depositEnabled?"warning":"neutral"} size="sm"/><span>Garantía</span></dt>
                  <dd>{depositLabel}</dd>
                </div>
              </dl>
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
          <Button type="submit" icon="check" disabled={busy} loading={busy}>{busy?"Guardando…":"Guardar"}</Button>
        </ModalFooter>
      </ModalForm>
    </Dialog>
  </div>
  <ConfirmDialog open={confirmDiscard} title="¿Descartar los cambios?" description="Los datos que ingresaste no se guardarán." confirmLabel="Descartar" onCancel={()=>setConfirmDiscard(false)} onConfirm={()=>{setConfirmDiscard(false);close()}}/></>;
}
