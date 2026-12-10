"use client";
import {useMemo,useState} from "react";
import {useFieldArray,useForm,useWatch} from "react-hook-form";
import {useQuery} from "@tanstack/react-query";
import {Button,DetailHero,DetailTimeline,ErrorState,FormField,FormSection,IconButton,IconTile,InlineNotice,Input,Modal,ModalBody,ModalCancel,ModalFooter,ModalForm,MoneyInput,RowActionButton,Select,Skeleton,Status,SummaryTiles,Tag,Textarea,type DetailStep,type SummaryTile} from "@/design-system";
import {useMoney,useSession,useSettings} from "@/providers";
import {newOperationKey} from "@/shared/api/idempotency";
import {reservationLocalParts,reservationWallTime} from "@/modules/operations/reservations/domain/reservation-time";
import {effectivePolicy,minuteLabel,termsAt,type AttendanceLocation,type Employee,type Journey,type Mark,type Option,type Policy,type PolicyVersion,type ScheduleDraft} from "../domain/types";
import {attendanceStates} from "../domain/status";
import {getAttendance,getHolidays,importHolidays,reviewJourney,savePolicy,saveSchedule} from "../infrastructure/api";

export type Task=(work:()=>Promise<unknown>)=>void;
function Footer({busy,label="Guardar",disabled=false}:{busy:boolean;label?:string;disabled?:boolean}){
  return <ModalFooter><ModalCancel/><Button type="submit" icon="check" loading={busy} disabled={busy||disabled}>{busy?"Guardando…":label}</Button></ModalFooter>;
}

function addDays(date:string,days:number){
  const d=new Date(date+"T12:00:00Z");
  d.setUTCDate(d.getUTCDate()+days);
  return d.toISOString().slice(0,10);
}
function endOfMonth(date:string){
  const year=Number(date.slice(0,4)),month=Number(date.slice(5,7));
  return new Date(Date.UTC(year,month,0,12)).toISOString().slice(0,10);
}
function parseMinutes(hhmm:string){
  const[h,m]=hhmm.split(":").map(Number);
  if(!Number.isFinite(h)||!Number.isFinite(m))return null;
  return h*60+m;
}
function durationMinutes(start:string,end:string){
  const a=parseMinutes(start),b=parseMinutes(end);
  if(a==null||b==null||a===b)return 0;
  return b>a?b-a:24*60-a+b;
}
function shortWeekday(label:string){
  return label.slice(0,3);
}

export function ScheduleEditor({location,employees,weekdays,today,kind,initial,defaultEmployeeId,busy,close,run}:{location:AttendanceLocation;employees:Option[];weekdays:Option[];today:string;kind:string;initial?:Journey;defaultEmployeeId?:string;busy:boolean;close:()=>void;run:Task}){
  const[key]=useState(newOperationKey);
  const settings=useSettings();
  const isEventual=kind==="eventual";
  const defaultFrom=initial?.date??addDays(today,1);
  const defaultTo=isEventual?defaultFrom:endOfMonth(defaultFrom);
  const[selectedDays,setSelectedDays]=useState<number[]>(()=>initial?[new Date(initial.date+"T12:00:00Z").getUTCDay()]:[1,2,3,4,5]);
  const[error,setError]=useState("");

  const{register,control,handleSubmit,formState:{isDirty}}=useForm({
    defaultValues:{
      employeeId:initial?.employeeId??defaultEmployeeId??"",
      from:defaultFrom,
      to:defaultTo,
      activity:initial?.activity??"",
      amount:initial?String(initial.agreedAmount/100):"",
      start:"09:00",
      end:"18:00",
      hasBreak:!isEventual,
      breakStart:"13:00",
      breakEnd:"14:00",
    },
  });

  const from=useWatch({control,name:"from"});
  const start=useWatch({control,name:"start"});
  const end=useWatch({control,name:"end"});
  const hasBreak=useWatch({control,name:"hasBreak"});
  const breakStart=useWatch({control,name:"breakStart"});
  const breakEnd=useWatch({control,name:"breakEnd"});

  function toggleDay(day:number){
    setError("");
    setSelectedDays(current=>current.includes(day)?current.filter(d=>d!==day):[...current,day]);
  }
  function applyPreset(days:number[]){
    setError("");
    setSelectedDays(days);
  }

  const preview=useMemo(()=>{
    if(!start||!end)return "";
    const total=hasBreak&&breakStart&&breakEnd
      ?durationMinutes(start,breakStart)+durationMinutes(breakEnd,end)
      :durationMinutes(start,end);
    const rangeText=hasBreak&&breakStart&&breakEnd
      ?`${start}–${breakStart} y ${breakEnd}–${end}`
      :`${start}–${end}`;
    if(isEventual)return `${rangeText}${total>0?` (${minuteLabel(total)})`:""}`;
    const ordered=weekdays.filter(o=>selectedDays.includes(Number(o.value))).map(o=>shortWeekday(o.label));
    if(!ordered.length)return "";
    return `${ordered.join(", ")} · ${rangeText}${total>0?` (${minuteLabel(total)} por día)`:""}`;
  },[start,end,hasBreak,breakStart,breakEnd,isEventual,weekdays,selectedDays]);

  const onSubmit=handleSubmit(v=>{
    setError("");
    if(!v.start||!v.end||v.start===v.end){
      setError("Indica una hora de entrada y salida válidas.");
      return;
    }
    const daySlots:{start:string;end:string}[]=[];
    if(v.hasBreak){
      if(!v.breakStart||!v.breakEnd||v.breakStart===v.breakEnd){
        setError("Indica el inicio y fin del refrigerio.");
        return;
      }
      if(durationMinutes(v.start,v.breakStart)<=0||durationMinutes(v.breakEnd,v.end)<=0||durationMinutes(v.start,v.breakStart)+durationMinutes(v.breakStart,v.breakEnd)>=durationMinutes(v.start,v.end)){
        setError("El refrigerio debe quedar dentro del horario de entrada y salida.");
        return;
      }
      daySlots.push({start:v.start,end:v.breakStart},{start:v.breakEnd,end:v.end});
    }else{
      daySlots.push({start:v.start,end:v.end});
    }
    const weekdays=isEventual?[new Date(v.from+"T12:00:00Z").getUTCDay()]:selectedDays;
    if(!weekdays.length){
      setError("Selecciona al menos un día de trabajo.");
      return;
    }
    const slots=weekdays.flatMap(weekday=>daySlots.map(s=>({weekday,start:s.start,end:s.end})));
    const draft:ScheduleDraft={
      id:initial?.scheduleId,
      employeeId:v.employeeId,
      locationId:location.id,
      from:v.from,
      to:isEventual?v.from:v.to,
      kind,
      activity:v.activity,
      amount:isEventual?Math.round(Number(v.amount)*100):0,
      slots,
    };
    run(()=>saveSchedule(draft,key));
  });

  return <Modal title={initial?"Cambiar horario":isEventual?"Programar jornal":"Horario semanal"} size="md" onClose={close} dirty={isDirty} busy={busy}>
    <ModalForm onSubmit={onSubmit}>
      <ModalBody className="attendance-modal-body">
        <div className="form-sections-flow attendance-form-flow">
        <FormSection title={isEventual?"Datos del jornal":"Colaborador y vigencia"} icon="calendar" tone="primary" appearance="vivid" bare>
          <div className="form-grid attendance-form-grid">
            <FormField className="span-2" label="Colaborador">
              <Select required {...register("employeeId")}>
                <option value="">Selecciona un colaborador</option>
                {employees.map(e=><option key={e.value} value={e.value}>{e.label}</option>)}
              </Select>
            </FormField>
            <FormField label={isEventual?"Fecha del trabajo":"Desde"}>
              <Input required type="date" min={today} {...register("from")}/>
            </FormField>
            {!isEventual&&<FormField label="Hasta">
              <Input required type="date" min={from||today} {...register("to")}/>
            </FormField>}
            {isEventual&&<>
              <FormField label="Monto pactado">
                <MoneyInput required symbol={settings.currencySymbol} {...register("amount")}/>
              </FormField>
              <FormField className="span-2" label="Actividad">
                <Input required maxLength={180} placeholder="Ej. Apoyo en cocina turno noche" {...register("activity")}/>
              </FormField>
            </>}
          </div>
        </FormSection>

        <FormSection title={isEventual?"Horario del jornal":"Días y horario de trabajo"} icon="clock" tone="brand" appearance="vivid" bare>
          {!isEventual&&<div className="attendance-days-block">
            <div className="attendance-presets">
              <Button type="button" kind="secondary" onClick={()=>applyPreset([1,2,3,4,5])}>Lun – Vie</Button>
              <Button type="button" kind="secondary" onClick={()=>applyPreset([1,2,3,4,5,6])}>Lun – Sáb</Button>
              <Button type="button" kind="secondary" onClick={()=>applyPreset([1,2,3,4,5,6,0])}>Todos</Button>
            </div>
            <div className="attendance-day-pills" role="group" aria-label="Días de trabajo">
              {weekdays.map(o=>{
                const day=Number(o.value);
                const on=selectedDays.includes(day);
                return <button type="button" key={o.value} className={`attendance-day-pill${on?" is-selected":""}`} aria-pressed={on} onClick={()=>toggleDay(day)}>{shortWeekday(o.label)}</button>;
              })}
            </div>
          </div>}

          <div className="form-grid attendance-form-grid">
            <FormField label="Hora de entrada">
              <Input required type="time" {...register("start")}/>
            </FormField>
            <FormField label="Hora de salida">
              <Input required type="time" {...register("end")}/>
            </FormField>
          </div>

          <label className="switch-row attendance-switch-row">
            <input type="checkbox" {...register("hasBreak")}/>
            <span/>
            <b>Horario de refrigerio<small>Se descuenta automáticamente del tiempo trabajado.</small></b>
          </label>

          {hasBreak&&<div className="form-grid attendance-form-grid">
            <FormField label="Inicio de refrigerio">
              <Input required type="time" {...register("breakStart")}/>
            </FormField>
            <FormField label="Fin de refrigerio">
              <Input required type="time" {...register("breakEnd")}/>
            </FormField>
          </div>}

          {preview&&<p className="attendance-schedule-preview">{preview}</p>}
          {error&&<InlineNotice tone="danger">{error}</InlineNotice>}
        </FormSection>
        </div>
      </ModalBody>
      <Footer busy={busy} label="Programar"/>
    </ModalForm>
  </Modal>;
}

export function PolicyEditor({location,policies,absenceRules,today,busy,close,run}:{location:AttendanceLocation;policies:PolicyVersion[];absenceRules:Option[];today:string;busy:boolean;close:()=>void;run:Task}){
  const[key]=useState(newOperationKey);
  const settings=useSettings();
  const current=effectivePolicy(policies,location.id,today);
  const field=(value:number|null|undefined)=>value==null?"":String(value);

  const{register,handleSubmit,formState:{isDirty}}=useForm({
    defaultValues:{
      radiusMeters:field(current.radiusMeters),
      toleranceMinutes:field(current.toleranceMinutes),
      fixedBreakMinutes:current.breakMode==="fixed"?field(current.fixedBreakMinutes):"",
      extraHourlyRate:current.extraHourlyRate==null?"":String(current.extraHourlyRate/100),
      holidayHourlyRate:current.holidayHourlyRate==null?"":String(current.holidayHourlyRate/100),
      absenceRule:current.absenceRule||"none",
    },
  });

  const onSubmit=handleSubmit(v=>{
    const num=(raw:string)=>raw.trim()===""?null:Number(raw);
    const breakMinutes=num(v.fixedBreakMinutes);
    const hasFixedBreak=breakMinutes!=null&&breakMinutes>0;
    const policy:Policy={
      radiusMeters:num(v.radiusMeters),
      maxAccuracyMeters:current.maxAccuracyMeters??50,
      toleranceMinutes:num(v.toleranceMinutes)??0,
      breakMode:hasFixedBreak?"fixed":"none",
      fixedBreakMinutes:hasFixedBreak?breakMinutes:null,
      extraHourlyRate:v.extraHourlyRate.trim()===""?null:Math.round(Number(v.extraHourlyRate)*100),
      holidayHourlyRate:v.holidayHourlyRate.trim()===""?null:Math.round(Number(v.holidayHourlyRate)*100),
      monthlyRule:current.monthlyRule||"calendar_days",
      absenceRule:v.absenceRule||"none",
      paymentApproval:current.paymentApproval??false,
      worksHolidays:current.worksHolidays??true,
    };
    run(()=>savePolicy({locationId:location.id,effectiveFrom:today,policy},key));
  });

  return <Modal title={`Políticas · ${location.name}`} size="md" onClose={close} dirty={isDirty} busy={busy}>
    <ModalForm onSubmit={onSubmit}>
      <ModalBody className="attendance-modal-body">
        <div className="form-sections-flow attendance-form-flow">
          <FormSection title="Marcación y descanso" icon="mapPin" tone="primary" appearance="vivid" bare>
            <div className="attendance-policy-grid">
              <FormField label="Radio GPS (m)">
                <Input type="number" min="1" max="10000" step="1" placeholder="Ej. 100" {...register("radiusMeters")}/>
              </FormField>
              <FormField label="Tolerancia (min)">
                <Input type="number" min="0" max="240" step="1" placeholder="Ej. 10" {...register("toleranceMinutes")}/>
              </FormField>
              <FormField label="Descanso fijo (min)" optional>
                <Input type="number" min="0" max="480" step="1" placeholder="Ej. 60" {...register("fixedBreakMinutes")}/>
              </FormField>
            </div>
          </FormSection>

          <FormSection title="Extras, feriados y ausencias" icon="receipt" tone="brand" appearance="vivid" bare>
            <div className="form-grid attendance-form-grid">
              <FormField label="Adicional por hora extra" optional>
                <MoneyInput symbol={settings.currencySymbol} {...register("extraHourlyRate")}/>
              </FormField>
              <FormField label="Adicional por hora en feriado" optional>
                <MoneyInput symbol={settings.currencySymbol} {...register("holidayHourlyRate")}/>
              </FormField>
              <FormField className="span-2" label="Ausencias no remuneradas">
                <Select {...register("absenceRule")}>
                  {absenceRules.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
                </Select>
              </FormField>
            </div>
          </FormSection>
        </div>
      </ModalBody>
      <Footer busy={busy}/>
    </ModalForm>
  </Modal>;
}

const markLabels:Record<string,string>={entry:"Entrada",break_start:"Inicio de descanso",break_end:"Fin de descanso",exit:"Salida"};
function formatHoursCompact(minutes:number){
  const h=Math.floor(minutes/60),m=minutes%60;
  return m===0?`${h} h`:`${h} h ${m} min`;
}
function formatFullDate(isoDate:string){
  const raw=new Intl.DateTimeFormat("es",{weekday:"long",day:"numeric",month:"short",year:"numeric",timeZone:"UTC"}).format(new Date(isoDate+"T12:00:00Z")).replace(/\.$/,"");
  return raw.charAt(0).toUpperCase()+raw.slice(1);
}
function formatSegmentList(segments:{start:string;end:string}[],workDate:string,timezone:string){
  const hhmm=(iso:string)=>new Intl.DateTimeFormat("es",{timeZone:timezone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(iso));
  const ymd=(iso:string)=>new Intl.DateTimeFormat("en-CA",{timeZone:timezone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(iso));
  return segments.map(s=>`${hhmm(s.start)}–${hhmm(s.end)}${ymd(s.end)>workDate?" (+1 día)":""}`).join(" · ");
}

export function JourneyDetail({journey:j,timezone,busy,close,run,canCorrect,canValidate,canManage,changeSchedule}:{journey:Journey;timezone:string;busy:boolean;close:()=>void;run:Task;canCorrect:boolean;canValidate:boolean;canManage:boolean;changeSchedule:(j:Journey)=>void}){
  const[key]=useState(newOperationKey);
  const money=useMoney();
  const[mode,setMode]=useState("");
  const marks=j.revisions.at(-1)?.corrected??j.marks;
  const{register,control,handleSubmit,formState:{isDirty}}=useForm({
    defaultValues:{
      reason:"",
      justified:true,
      paidAbsence:false,
      marks:marks.map(m=>{const p=reservationLocalParts(new Date(m.at),timezone);return {kind:m.kind,wall:p.date+"T"+p.time}}),
    },
  });
  const fields=useFieldArray({control,name:"marks"});
  const formatTimeOnly=(value:string)=>new Intl.DateTimeFormat("es",{timeZone:timezone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value));
  const formatDateTime=(value:string)=>new Intl.DateTimeFormat("es",{timeZone:timezone,dateStyle:"medium",timeStyle:"short"}).format(new Date(value));
  const state=attendanceStates[j.calculation.status]??attendanceStates.pending;
  const canChangeSchedule=canManage&&Boolean(j.scheduleId)&&j.kind==="ordinary"&&!j.cancelled;
  const canAct=(canCorrect||canValidate||canManage)&&!j.cancelled;

  const summaryItems:SummaryTile[]=[
    {key:"planned",label:"Previsto",value:formatHoursCompact(j.calculation.plannedMinutes),icon:"clock",tone:"primary"},
    {key:"effective",label:"Efectivo",value:formatHoursCompact(j.calculation.effectiveMinutes),icon:"check",tone:"brand"},
    {
      key:"late",
      label:"Tardanza",
      value:j.calculation.beyondTolerance>0?<>{j.calculation.lateMinutes} min <small>(+{j.calculation.beyondTolerance})</small></>:`${j.calculation.lateMinutes} min`,
      icon:"clock",
      tone:j.calculation.beyondTolerance>0?"warning":"neutral",
    },
  ];
  if(j.calculation.breakMinutes>0)summaryItems.push({key:"break",label:"Descanso",value:`${j.calculation.breakMinutes} min`,icon:"calendar",tone:"neutral"});
  if(j.calculation.extraMinutes>0)summaryItems.push({key:"extra",label:"Adicional",value:`+${j.calculation.extraMinutes} min`,icon:"clock",tone:"brand"});
  if(j.calculation.earlyMinutes>0)summaryItems.push({key:"early",label:"Salida anticipada",value:`${j.calculation.earlyMinutes} min`,icon:"clock",tone:"warning"});

  const markSteps:DetailStep[]=j.marks.map((m,i)=>({
    key:`mark-${i}-${m.at}`,
    icon:m.kind==="exit"?"check":"clock",
    title:markLabels[m.kind]??m.kind,
    time:formatTimeOnly(m.at),
    description:m.accuracy!=null?`Precisión GPS ${Math.round(m.accuracy)} m`:undefined,
    state:"done",
  }));

  const revisionSteps:DetailStep[]=j.revisions.map((r,i)=>({
    key:`rev-${i}-${r.at}`,
    icon:"edit",
    title:r.actor,
    time:formatDateTime(r.at),
    description:`${r.reason} · Antes: ${r.original.map(m=>`${markLabels[m.kind]} ${formatTimeOnly(m.at)}`).join(", ")||"Sin marcaciones"} · Después: ${r.corrected.map(m=>`${markLabels[m.kind]} ${formatTimeOnly(m.at)}`).join(", ")||"Sin marcaciones"}`,
    state:"done",
  }));

  const shiftRange=j.segments.length?formatSegmentList(j.segments,j.date,timezone):"Sin turno programado";

  return <Modal title={j.employeeName} size="md" onClose={close} busy={busy} dirty={isDirty}>
    <ModalForm onSubmit={handleSubmit(v=>{
      let corrected:Mark[]|undefined;
      if(mode==="correct")corrected=v.marks.map(m=>{const[d,t]=m.wall.split("T");return {kind:m.kind,at:reservationWallTime(d,t,timezone).toISOString()}});
      run(()=>reviewJourney(j.id,{action:mode,reason:v.reason,marks:corrected,justified:v.justified,paidAbsence:v.paidAbsence},key));
    })}>
      <ModalBody className="attendance-modal-body">
        <div className="form-sections-flow attendance-form-flow">
          <div className="attendance-journey-hero">
            <DetailHero
              title={formatFullDate(j.date)}
              status={<div className="attendance-tags">
                <Status tone={state.tone}>{state.label}</Status>
                {j.validated&&<Status tone="green">Validado</Status>}
                {j.justified&&<Tag>Justificada · {j.paidAbsence?"Remunerada":"No remunerada"}</Tag>}
                {j.holiday&&<Tag>{j.holiday}</Tag>}
                {j.kind==="eventual"&&<Tag>Jornal · {money(j.agreedAmount/100)}</Tag>}
              </div>}
              meta={`${j.locationName} · ${shiftRange}`}
            />
            <SummaryTiles items={summaryItems} label="Resumen de la jornada" className={summaryItems.length>3?"attendance-summary-grid":""}/>
            {j.calculation.incidents.length>0&&<InlineNotice tone="warning">{j.calculation.incidents.join(" · ")}</InlineNotice>}
          </div>

          <FormSection title="Marcaciones registradas" icon="clock" tone="primary" appearance="vivid" bare>
            {markSteps.length?<DetailTimeline steps={markSteps} label="Marcaciones originales"/>:<p className="attendance-empty-note">Aún no hay marcaciones registradas para esta jornada.</p>}
          </FormSection>

          {revisionSteps.length>0&&<FormSection title="Historial de revisión" icon="edit" tone="neutral" appearance="vivid" bare>
            <DetailTimeline steps={revisionSteps} label="Historial de revisión"/>
          </FormSection>}

          {canAct&&<FormSection title="Acción administrativa" icon="userCheck" tone="brand" appearance="vivid" bare>
            <div className="form-grid attendance-form-grid">
              <FormField className="span-2" label="Acción">
                <Select value={mode} onChange={e=>setMode(e.target.value)}>
                  <option value="">Solo consultar</option>
                  {canCorrect&&<>
                    <option value="correct">Corregir marcaciones</option>
                    <option value="justify">Justificar ausencia</option>
                  </>}
                  {canValidate&&!j.validated&&<option value="validate">Validar jornada e importes aplicables</option>}
                  {canManage&&<option value="cancel">Cancelar turno futuro</option>}
                </Select>
              </FormField>
              {mode&&<FormField className="span-2" label="Motivo">
                <Textarea required minLength={4} maxLength={500} placeholder="Explica brevemente el motivo del cambio…" {...register("reason")}/>
              </FormField>}
              {mode==="justify"&&<>
                <label className="switch-row attendance-switch-row span-2">
                  <input type="checkbox" {...register("justified")}/>
                  <span/>
                  <b>Ausencia justificada</b>
                </label>
                <label className="switch-row attendance-switch-row span-2">
                  <input type="checkbox" {...register("paidAbsence")}/>
                  <span/>
                  <b>Ausencia remunerada<small>Respeta los derechos aplicables del régimen laboral.</small></b>
                </label>
              </>}
              {mode==="correct"&&<div className="span-2 attendance-marks-editor">
                {fields.fields.map((f,i)=><div key={f.id} className="attendance-mark-row">
                  <FormField label="Marcación">
                    <Select {...register(`marks.${i}.kind`)}>
                      {Object.entries(markLabels).map(([v,l])=><option key={v} value={v}>{l}</option>)}
                    </Select>
                  </FormField>
                  <FormField label="Fecha y hora">
                    <Input required type="datetime-local" {...register(`marks.${i}.wall`)}/>
                  </FormField>
                  <RowActionButton className="attendance-holiday-remove" action="remove" label="Quitar marcación" onClick={()=>fields.remove(i)}/>
                </div>)}
                <div>
                  <Button kind="secondary" type="button" icon="plus" onClick={()=>fields.append({kind:"exit",wall:j.date+"T"})}>Agregar marcación</Button>
                </div>
              </div>}
            </div>
          </FormSection>}
        </div>
      </ModalBody>
      {mode?<Footer busy={busy} label="Confirmar revisión"/>:<ModalFooter>
        {canChangeSchedule&&<Button type="button" kind="secondary" icon="calendar" onClick={()=>changeSchedule(j)}>Cambiar horario</Button>}
        <Button type="button" kind="secondary" onClick={close}>Cerrar</Button>
      </ModalFooter>}
    </ModalForm>
  </Modal>;
}

function formatHolidayDate(isoDate:string){
  const raw=new Intl.DateTimeFormat("es",{day:"numeric",month:"short",timeZone:"UTC"}).format(new Date(isoDate+"T12:00:00Z")).replace(/\.$/,"");
  return raw;
}

export function HolidayEditor({year,busy,close,run}:{year:number;busy:boolean;close:()=>void;run:Task}){
  const[key]=useState(newOperationKey);
  const{organization,location}=useSession();
  const[browseYear,setBrowseYear]=useState(year);
  const[error,setError]=useState("");
  const{register,control,handleSubmit,formState:{isDirty}}=useForm({
    defaultValues:{
      items:[{date:"",name:""}],
    },
  });
  const rows=useFieldArray({control,name:"items"});
  const calendar=useQuery({
    queryKey:["attendance-holidays",organization?.id,location?.id,browseYear],
    queryFn:()=>getHolidays(browseYear),
    meta:{live:["attendance"],liveThrottle:1500},
  });

  const onSubmit=handleSubmit(v=>{
    setError("");
    const cleaned=v.items
      .map(item=>({date:item.date.trim(),name:item.name.trim()}))
      .filter(item=>item.date&&item.name);
    if(!cleaned.length){
      setError("Agrega al menos una fecha y su nombre.");
      return;
    }
    const byYear=new Map<number,{date:string;name:string}[]>();
    for(const item of cleaned){
      const yr=Number(item.date.slice(0,4));
      if(!Number.isInteger(yr)||yr<2000||yr>2200){
        setError("Indica fechas válidas entre los años 2000 y 2200.");
        return;
      }
      const list=byYear.get(yr)??[];
      list.push(item);
      byYear.set(yr,list);
    }
    const groups=[...byYear.entries()];
    run(async()=>{
      for(const[yr,items]of groups){
        await importHolidays({year:yr,source:"",items},groups.length===1?key:`${key}-${yr}`);
      }
    });
  });

  const yearNav=<div className="attendance-detail-week-nav attendance-year-nav">
    <IconButton icon="chevronLeft" label="Año anterior" className="attendance-week-btn" disabled={browseYear<=2000} onClick={()=>setBrowseYear(y=>Math.max(2000,y-1))}/>
    <span className="attendance-year-value">{browseYear}</span>
    <IconButton icon="chevron" label="Año siguiente" className="attendance-week-btn" disabled={browseYear>=2200} onClick={()=>setBrowseYear(y=>Math.min(2200,y+1))}/>
  </div>;

  return <Modal title="Feriados" size="md" onClose={close} busy={busy} dirty={isDirty}>
    <ModalForm onSubmit={onSubmit}>
      <ModalBody className="attendance-modal-body">
        <div className="form-sections-flow attendance-form-flow">
          <FormSection title="Agregar feriados" icon="calendar" tone="primary" appearance="vivid" bare>
            <div className="attendance-holiday-rows">
              {rows.fields.map((field,i)=><div key={field.id} className={`attendance-holiday-row${rows.fields.length>1?" is-removable":""}`}>
                <FormField label="Fecha">
                  <Input required type="date" min="2000-01-01" max="2200-12-31" {...register(`items.${i}.date`)}/>
                </FormField>
                <FormField label="Nombre del feriado">
                  <Input required minLength={2} maxLength={180} placeholder="Ej. Fiestas Patrias" {...register(`items.${i}.name`)}/>
                </FormField>
                {rows.fields.length>1&&<RowActionButton className="attendance-holiday-remove" action="remove" label="Quitar feriado" onClick={()=>rows.remove(i)}/>}
              </div>)}
            </div>
            <div>
              <Button type="button" kind="secondary" icon="plus" onClick={()=>rows.append({date:"",name:""})}>Agregar otra fecha</Button>
            </div>
            {error&&<InlineNotice tone="danger">{error}</InlineNotice>}
          </FormSection>

          <FormSection title="Feriados registrados" icon="clock" tone="brand" appearance="vivid" aside={yearNav} bare>
            {calendar.isLoading?<Skeleton height="var(--size-96)"/>:calendar.isError?<ErrorState title="No pudimos cargar los feriados" text={calendar.error.message} onRetry={()=>void calendar.refetch()} retrying={calendar.isFetching}/>:!calendar.data?.items.length?<div className="attendance-holiday-empty">
              <IconTile name="calendar" tone="primary" size="sm"/>
              <div>
                <b>Sin feriados registrados en {browseYear}</b>
                <small>Agrega arriba las fechas festivas que aplican este año.</small>
              </div>
            </div>:<ul className="attendance-holiday-list">
              {calendar.data.items.map(h=><li key={h.date}>
                <span className="attendance-holiday-date">{formatHolidayDate(h.date)}</span>
                <b>{h.name}</b>
              </li>)}
            </ul>}
          </FormSection>
        </div>
      </ModalBody>
      <Footer busy={busy} label="Guardar feriados"/>
    </ModalForm>
  </Modal>;
}

function formatWeekRange(startIso:string,endIso:string){
  const s=new Date(startIso+"T12:00:00Z");
  const e=new Date(endIso+"T12:00:00Z");
  const sameYear=s.getUTCFullYear()===e.getUTCFullYear();
  const sameMonth=sameYear&&s.getUTCMonth()===e.getUTCMonth();
  const monthFmt=new Intl.DateTimeFormat("es",{month:"short",timeZone:"UTC"});
  const sm=monthFmt.format(s).replace(/\.$/,"");
  const em=monthFmt.format(e).replace(/\.$/,"");
  if(sameMonth)return `${s.getUTCDate()} – ${e.getUTCDate()} ${em} ${e.getUTCFullYear()}`;
  if(sameYear)return `${s.getUTCDate()} ${sm} – ${e.getUTCDate()} ${em} ${e.getUTCFullYear()}`;
  return `${s.getUTCDate()} ${sm} ${s.getUTCFullYear()} – ${e.getUTCDate()} ${em} ${e.getUTCFullYear()}`;
}
function weekStartOf(date:string){
  const d=new Date(date+"T12:00:00Z");
  return addDays(date,-((d.getUTCDay()+6)%7));
}

export function EmployeeScheduleDetail({employee,location,initialWeek,today,close,onSelectJourney}:{employee:Employee;location:AttendanceLocation;initialWeek:string;today:string;close:()=>void;onSelectJourney:(j:Journey)=>void}){
  const{organization,user}=useSession();
  const money=useMoney();
  const currentWeek=weekStartOf(today);
  const[week,setWeek]=useState(initialWeek);
  const days=Array.from({length:7},(_,i)=>addDays(week,i));
  const calendar=useQuery({
    queryKey:["attendance-calendar",organization?.id,location.id,user?.id,employee.id,days[0],days[6]],
    queryFn:()=>getAttendance(days[0],days[6],{view:"calendar",employeeId:employee.id}),
    meta:{live:["attendance"],liveThrottle:1500},
  });
  const terms=termsAt(employee,today);
  const rows=(calendar.data?.rows??[]).filter(j=>j.employeeId===employee.id&&!j.cancelled&&j.date>=days[0]&&j.date<=days[6]);
  const totalMinutes=rows.reduce((sum,j)=>sum+j.calculation.plannedMinutes,0);
  const formatTime=(value:string)=>new Intl.DateTimeFormat("es",{timeZone:location.timezone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value));
  return <Modal title={employee.name} size="md" onClose={close}>
    <ModalBody className="attendance-modal-body">
      <div className="attendance-calendar-flow">
        <div className="attendance-detail-summary">
          <div className="attendance-detail-meta">
            <IconTile name="calendar" tone="brand" appearance="vivid" size="sm"/>
            <div>
              <b>{terms?.jobTitle||"Colaborador"}</b>
              <small>{calendar.isLoading?"Cargando semana…":rows.length?`${rows.length} ${rows.length===1?"turno":"turnos"} · ${formatHoursCompact(totalMinutes)}`:"Sin turnos esta semana"}</small>
            </div>
          </div>
          <div className="attendance-detail-controls">
            {week!==currentWeek&&<Button kind="secondary" className="attendance-today-btn" onClick={()=>setWeek(currentWeek)}>Hoy</Button>}
            <div className="attendance-detail-week-nav">
              <IconButton icon="chevronLeft" label="Semana anterior" className="attendance-week-btn" onClick={()=>setWeek(addDays(week,-7))}/>
              <span className="attendance-week-range">{formatWeekRange(days[0],days[6])}</span>
              <IconButton icon="chevron" label="Semana siguiente" className="attendance-week-btn" onClick={()=>setWeek(addDays(week,7))}/>
            </div>
          </div>
        </div>

        {calendar.isLoading?<Skeleton height="var(--size-240)"/>:calendar.isError?<ErrorState title="No pudimos cargar esa semana" text={calendar.error.message} onRetry={()=>void calendar.refetch()} retrying={calendar.isFetching}/>:<ul className="attendance-employee-calendar">
          {days.map(date=>{
            const dayRows=rows.filter(j=>j.date===date);
            const holiday=calendar.data?.holidays.find(h=>h.date===date);
            const dayLabel=new Intl.DateTimeFormat("es",{weekday:"long",day:"numeric",month:"short",timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"));
            const isRest=dayRows.length===0;
            const dayClass=[isRest?"is-rest":"",date===today?"is-today":""].filter(Boolean).join(" ")||undefined;
            return <li key={date} className={dayClass}>
              <div className="attendance-calendar-day-head">
                <b>{dayLabel}</b>
                <span className="attendance-calendar-day-tags">
                  {date===today&&<Tag>Hoy</Tag>}
                  {holiday&&<Tag>{holiday.name}</Tag>}
                  {isRest&&<span className="attendance-calendar-rest">Descanso</span>}
                </span>
              </div>
              {!isRest&&<div className="attendance-calendar-day-shifts">
                {dayRows.map(j=>{
                  const state=attendanceStates[j.calculation.shiftStatus]??attendanceStates.pending;
                  return <button type="button" className="attendance-calendar-shift" key={j.id} onClick={()=>onSelectJourney(j)}>
                    <span className="attendance-calendar-shift-hours">{j.segments.map(s=>`${formatTime(s.start)}–${formatTime(s.end)}`).join(" · ")}</span>
                    <span className="attendance-calendar-shift-meta">
                      {j.kind==="eventual"&&<Tag>Jornal · {money(j.agreedAmount/100)}</Tag>}
                      <Status tone={state.tone}>{state.label}</Status>
                    </span>
                  </button>;
                })}
              </div>}
            </li>;
          })}
        </ul>}
      </div>
    </ModalBody>
    <ModalFooter>
      <Button kind="secondary" onClick={close}>Cerrar</Button>
    </ModalFooter>
  </Modal>;
}
