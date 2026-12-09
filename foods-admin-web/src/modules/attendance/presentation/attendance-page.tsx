"use client";
import {useEffect,useState} from "react";
import {useRouter} from "next/navigation";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,DataTable,DocumentButton,EmptyState,ErrorState,Input,PageHeader,RowActionButton,SearchField,Select,Status,TableSkeleton,Tag,Tabs,TabsBar,type TabItem,Modal,ModalBody,ModalFooter,ModalCancel} from "@/design-system";
import {useFeedback,useMoney,useSession} from "@/providers";
import {isLiveConnected} from "@/shared/live/live-state";
import {newOperationKey} from "@/shared/api/idempotency";
import {pageRoutes} from "@/shared/routing/page-routes";
import {getAttendance,markAttendance,settleAttendance} from "../infrastructure/api";
import {localDate,minuteLabel,effectivePolicy,type Journey,type Workspace} from "../domain/types";
import {attendanceStates} from "../domain/status";
import {HolidayEditor,JourneyDetail,PolicyEditor,ScheduleEditor} from "./editors";
import "./attendance.css";

type Tab="marks"|"schedules"|"reports";
const tabs:TabItem<Tab>[]=[
  {value:"marks",label:"Marcaciones",icon:"clock"},
  {value:"schedules",label:"Horarios",icon:"calendar"},
  {value:"reports",label:"Reportes",icon:"sales"},
];
function plusDays(date:string,days:number){const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
function weekOf(date:string){const d=new Date(date+"T12:00:00Z");return plusDays(date,-((d.getUTCDay()+6)%7))}
function AttendanceStatus({value}:{value:string}){const s=attendanceStates[value]??attendanceStates.pending;return <Status tone={s.tone}>{s.label}</Status>}
export function AttendancePage(){
  const router=useRouter();
  const{organization,location,user,can}=useSession();
  const money=useMoney();
  const{notify}=useFeedback();
  const qc=useQueryClient();
  const today=localDate(new Date(),location?.timezone??"UTC");
  const[tab,setTab]=useState<Tab>("marks");
  const[week,setWeek]=useState(()=>weekOf(today));
  const[from,setFrom]=useState(today.slice(0,7)+"-01");
  const[to,setTo]=useState(()=>new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7)),0,12)).toISOString().slice(0,10));
  const[q,setQ]=useState("");
  const[employeeId,setEmployeeId]=useState("");
  const[status,setStatus]=useState("");
  const[editor,setEditor]=useState<"ordinary"|"eventual"|"policy"|"holidays"|null>(null);
  const[detail,setDetail]=useState<Journey>();
  const[editSchedule,setEditSchedule]=useState<Journey>();
  const[settle,setSettle]=useState<{id:string;name:string;amount:number}|null>(null);
  const range=tab==="schedules"?{from:week,to:plusDays(week,6)}:tab==="marks"?{from:plusDays(today,-1),to:today}:{from,to};
  const valid=range.from!==""&&range.to!==""&&range.from<=range.to&&new Date(range.to).getTime()-new Date(range.from).getTime()<=61*86400000;
  const query=useQuery({queryKey:["attendance",organization?.id,location?.id,user?.id,range.from,range.to],queryFn:()=>getAttendance(range.from,range.to),enabled:valid,meta:{live:["attendance"],liveThrottle:1500,poll:query=>tab==="marks"&&(query.state.data as Workspace|undefined)?.rows.some(j=>!j.cancelled&&j.calculation.shiftStatus!=="finished")?30000:false}});
  const data=query.data;
  // One wake-up for the next scheduled start, with the same server snapshot.
  const refetch=query.refetch;
  useEffect(()=>{if(tab!=="marks"||!data)return;const delay=Math.min(...data.rows.flatMap(j=>j.segments.map(s=>Date.parse(s.start)-Date.parse(data.observedAt))).filter(d=>d>0));if(!Number.isFinite(delay))return;const timer=window.setTimeout(()=>{if(!document.hidden)void refetch({cancelRefetch:false})},Math.min(delay+100,2147483647));return()=>window.clearTimeout(timer)},[tab,data,refetch]);
  function refresh(){if(isLiveConnected())return;void qc.invalidateQueries({queryKey:["attendance"]});void qc.invalidateQueries({queryKey:["personnel-payments"]})}
  const mutation=useMutation({mutationFn:(work:()=>Promise<unknown>)=>work(),onSuccess:()=>{setEditor(null);setDetail(undefined);setEditSchedule(undefined);setSettle(null);refresh();notify({tone:"success",title:"Asistencias actualizadas",message:"Los cambios se guardaron correctamente."})},onError:(error:Error)=>notify({tone:"danger",title:"No se pudo completar la acción",message:error.message})});
  const mark=useMutation({mutationFn:({id,kind,key}:{id:string;kind:string;key:string})=>markAttendance(id,kind,key),onSuccess:()=>{refresh();notify({tone:"success",title:"Marcación registrada",message:"Se utilizó la hora oficial del sistema."})},onError:(error:Error)=>notify({tone:"danger",title:"No se pudo registrar la marcación",message:error.message})});
  const[markKeys]=useState(()=>new Map<string,string>());
  function markNow(id:string,kind:string){const intent=id+":"+kind;let key=markKeys.get(intent);if(!key){key=newOperationKey();markKeys.set(intent,key)}mark.mutate({id,kind,key},{onSuccess:()=>markKeys.delete(intent)})}
  const filteredRows=(data?.rows??[]).filter(j=>(!employeeId||j.employeeId===employeeId)&&(!status||j.calculation.status===status)&&j.employeeName.toLocaleLowerCase().includes(q.toLocaleLowerCase()));
  const exportData=data?{...data,summaries:data.summaries.filter(s=>(!employeeId||s.employeeId===employeeId)&&s.name.toLowerCase().includes(q.toLowerCase())),balances:data.balances.filter(b=>(!employeeId||b.employeeId===employeeId)&&b.employeeName.toLowerCase().includes(q.toLowerCase())&&b.from>=from&&b.to<=to)}:undefined;
  const canManage=can("attendance.manage");
  const canOpenStaff=can("users.read")||canManage;
  const openStaff=()=>router.push(pageRoutes.usersSettings);
  const action=tab==="marks"&&canOpenStaff?<Button kind="secondary" icon="users" onClick={openStaff}>Gestionar personal</Button>:tab==="schedules"&&canManage?<><Button kind="secondary" icon="settings" onClick={()=>setEditor("policy")}>Políticas</Button><Button kind="secondary" icon="calendar" onClick={()=>setEditor("holidays")}>Feriados</Button><Button kind="secondary" onClick={()=>setEditor("eventual")}>Programar jornal</Button><Button icon="plus" onClick={()=>{setEditSchedule(undefined);setEditor("ordinary")}}>Horario semanal</Button></>:tab==="reports"&&exportData?<><DocumentButton format="excel" onClick={()=>void import("../infrastructure/export").then(m=>m.exportAttendanceExcel(exportData,filteredRows))}>Excel</DocumentButton><DocumentButton format="pdf" onClick={()=>void import("../infrastructure/export").then(m=>m.exportAttendancePdf(exportData,filteredRows))}>PDF</DocumentButton></>:undefined;
  function changeTab(next:Tab){setTab(next);setQ("");setEmployeeId("");setStatus("")}
  return <div className="attendance-page">
    <PageHeader title="Asistencias" description="Controla las marcaciones, horarios, incidencias y remuneraciones del local."/>
    <TabsBar action={action}><Tabs label="Asistencias" value={tab} items={tabs} onChange={changeTab}/></TabsBar>
    <section className="panel standardized-management attendance-panel">
      <div className="toolbar attendance-toolbar">
        <SearchField label="Buscar colaborador" placeholder="Buscar colaborador…" value={q} onChange={e=>setQ(e.target.value)}/>
        <Select chip aria-label="Colaborador" value={employeeId} onChange={e=>setEmployeeId(e.target.value)}>
          <option value="">Todos los colaboradores</option>
          {data?.employees.map(e=><option key={e.id} value={e.id}>{e.name}</option>)}
        </Select>
        <Select chip aria-label="Estado de asistencia" value={status} onChange={e=>setStatus(e.target.value)}>
          <option value="">Todos los estados</option>
          {data?.catalogs.statuses.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
        </Select>
        {tab==="reports"&&<>
          <label className="ds-input-shell"><span>Desde</span><Input aria-label="Desde" type="date" value={from} onChange={e=>setFrom(e.target.value)}/></label>
          <label className="ds-input-shell"><span>Hasta</span><Input aria-label="Hasta" type="date" value={to} onChange={e=>setTo(e.target.value)}/></label>
        </>}
      </div>
      {!valid?<EmptyState icon="calendar" title="Revisa el período" text="Selecciona un rango de hasta 62 días."/>:query.isLoading?<TableSkeleton columns={["Fecha","Colaborador","Turno","Asistencia","Acciones"]} label="Cargando asistencias"/>:query.isError?<ErrorState title="No pudimos cargar Asistencias" text={query.error.message} onRetry={()=>void query.refetch()} retrying={query.isFetching}/>:data&&<>
        {tab==="schedules"&&<>
          <div className="attendance-week-nav">
            <Button kind="ghost" icon="chevronLeft" aria-label="Semana anterior" onClick={()=>setWeek(plusDays(week,-7))}/>
            <h2>{week} — {plusDays(week,6)}</h2>
            <Button kind="ghost" icon="chevron" aria-label="Semana siguiente" onClick={()=>setWeek(plusDays(week,7))}/>
            <Button kind="secondary" onClick={()=>setWeek(weekOf(today))}>Esta semana</Button>
          </div>
          <div className="attendance-week">
            {Array.from({length:7},(_,i)=>plusDays(week,i)).map(date=><section key={date}>
              <h3>{new Intl.DateTimeFormat("es",{weekday:"long",day:"numeric",timeZone:"UTC"}).format(new Date(date+"T12:00:00Z"))}</h3>
              {data.holidays.filter(h=>h.date===date).map(h=><Tag key={h.date}>{h.name}</Tag>)}
              {filteredRows.filter(j=>j.date===date&&!j.cancelled).map(j=><button className="attendance-calendar-item" key={j.id} onClick={()=>setDetail(j)}><b>{j.employeeName}</b><span>{j.segments.map(s=>`${time(s.start,data.location.timezone)}–${time(s.end,data.location.timezone)}`).join(" · ")}</span><AttendanceStatus value={j.calculation.shiftStatus}/>{j.kind==="eventual"&&<Tag>Jornal · {money(j.agreedAmount/100)}</Tag>}</button>)}
              {!filteredRows.some(j=>j.date===date&&!j.cancelled)&&<p className="field-help">Sin turnos</p>}
            </section>)}
          </div>
          <PolicySummary data={data} today={today}/>
        </>}
        {tab==="marks"&&<>
          <p className="attendance-note">La ubicación se solicita únicamente al marcar. Solo puedes registrar tu propia asistencia.</p>
          <JourneyList data={data} rows={filteredRows} open={setDetail} mark={markNow} marking={mark.isPending} canMark={can("attendance.self")} openStaff={canOpenStaff?openStaff:undefined}/>
          {can("attendance.self")&&data.holidays.some(h=>h.date===today)&&<div className="attendance-note"><Button kind="secondary" disabled={mark.isPending} loading={mark.isPending} onClick={()=>markNow("","entry")}>Marcar trabajo en feriado no programado</Button><p className="field-help">Se conserva la evidencia y queda pendiente de validación administrativa.</p></div>}
        </>}
        {tab==="reports"&&<>
          <p className="attendance-note">Estimación operativa del local activo. Los conceptos sin una regla aplicable quedan pendientes de revisión.</p>
          <JourneyList data={data} rows={filteredRows} open={setDetail} openStaff={canOpenStaff?openStaff:undefined}/>
          <h2 className="attendance-section-title">Remuneraciones del período</h2>
          {data.summaries.filter(s=>(!employeeId||s.employeeId===employeeId)&&s.name.toLowerCase().includes(q.toLowerCase())).map(summary=>{
            const e=summary.estimate;
            const balances=data.balances.filter(b=>b.employeeId===summary.employeeId&&b.from>=from&&b.to<=to);
            const paid=balances.reduce((s,b)=>s+b.paid,0),validated=balances.reduce((s,b)=>s+b.amount,0);
            return <article className="attendance-remuneration" key={summary.employeeId}>
              <header><h3>{summary.name}</h3>{e.pending.length?<AttendanceStatus value="review"/>:<Status tone="blue">Estimación disponible</Status>}</header>
              <dl className="attendance-facts">{[["Remuneración habitual",e.habitual],["Ajustes",e.adjustments],["Horas adicionales y feriados",e.additional],["Trabajos eventuales",e.eventual],["Total estimado",e.total],["Total validado",validated],["Importe pagado",paid],["Saldo pendiente validado",validated-paid]].map(([label,value])=><div key={label}><dt>{label}</dt><dd>{money(Number(value)/100)}</dd></div>)}</dl>
              {e.pending.map(p=><p className="field-help" key={p}>{p}</p>)}
              {can("attendance.validate")&&!e.pending.length&&e.total-e.eventual>0&&<Button kind="secondary" onClick={()=>setSettle({id:summary.employeeId,name:summary.name,amount:e.total-e.eventual})}>Habilitar remuneración habitual para Caja</Button>}
              {balances.map(b=><details key={b.id}><summary>{b.kind==="eventual"?"Jornal":"Remuneración habitual"} · {b.from} — {b.to} · Pendiente {money(b.pending/100)}</summary>{b.payments.length?b.payments.map(p=><p key={p.id}>{p.at} · {p.method} · {money(p.amount/100)} · {p.actor}</p>):<p className="field-help">Sin desembolsos registrados.</p>}</details>)}
            </article>;
          })}
        </>}
      </>}
    </section>
    {data&&(editor==="ordinary"||editor==="eventual")&&<ScheduleEditor data={data} today={today} kind={editor} initial={editSchedule} busy={mutation.isPending} close={()=>{setEditor(null);setEditSchedule(undefined)}} run={work=>mutation.mutate(work)}/>}
    {data&&editor==="policy"&&<PolicyEditor data={data} today={today} busy={mutation.isPending} close={()=>setEditor(null)} run={work=>mutation.mutate(work)}/>}
    {editor==="holidays"&&<HolidayEditor year={Number(today.slice(0,4))} busy={mutation.isPending} close={()=>setEditor(null)} run={work=>mutation.mutate(work)}/>}
    {data&&detail&&<JourneyDetail journey={detail} data={data} busy={mutation.isPending} close={()=>setDetail(undefined)} run={work=>mutation.mutate(work)} canCorrect={can("attendance.correct")} canValidate={can("attendance.validate")} canManage={canManage} changeSchedule={j=>{setDetail(undefined);setEditSchedule(j);setEditor("ordinary")}}/>}
    {settle&&<SettlementConfirm name={settle.name} amount={money(settle.amount/100)} from={from} to={to} busy={mutation.isPending} close={()=>setSettle(null)} confirm={key=>mutation.mutate(()=>settleAttendance(settle.id,from,to,key))}/>}
  </div>;
}
function SettlementConfirm({name,amount,from,to,busy,close,confirm}:{name:string;amount:string;from:string;to:string;busy:boolean;close:()=>void;confirm:(key:string)=>void}){const[key]=useState(newOperationKey);return <Modal title="Habilitar remuneración para Caja" onClose={close} busy={busy}><ModalBody><p><b>{name}</b> · {from} — {to}</p><p>Se habilitarán {amount} como remuneración habitual pendiente. Los pagos se ejecutan desde Caja.</p></ModalBody><ModalFooter><ModalCancel/><Button loading={busy} onClick={()=>confirm(key)}>Habilitar pago</Button></ModalFooter></Modal>}
function time(value:string,zone:string){return new Intl.DateTimeFormat("es",{timeZone:zone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value))}
function JourneyList({data,rows,open,mark,marking,canMark,openStaff}:{data:Workspace;rows:Journey[];open:(j:Journey)=>void;mark?:(id:string,kind:string)=>void;marking?:boolean;canMark?:boolean;openStaff?:()=>void}){
  const{user}=useSession();
  if(!data.employees.length){
    return <EmptyState icon="users" title="Aún no hay personal con condiciones laborales" text="Registra a tu equipo en Personal y roles para programar horarios y controlar asistencias." action={openStaff?<Button icon="users" onClick={openStaff}>Ir a Personal y roles</Button>:undefined}/>;
  }
  if(!rows.length)return <EmptyState icon="calendar" title="Aún no hay jornadas para este período" text="Los turnos y jornales programados aparecerán aquí."/>;
  const actions=(j:Journey)=><div className="attendance-row-actions"><RowActionButton action="view" label={`Ver jornada de ${j.employeeName}`} onClick={()=>open(j)}/>{canMark&&data.employees.some(e=>e.id===j.employeeId&&e.userId===user?.id)&&j.calculation.nextActions.map((a,i)=><Button kind={i===0?"primary":"secondary"} key={a.value} disabled={marking} loading={marking} onClick={()=>mark?.(j.id,a.value)}>{a.label}</Button>)}</div>;
  return <>
    <DataTable label="Jornadas de asistencia" containerClassName="attendance-table attendance-journeys">
      <thead><tr>{["Fecha y colaborador","Turno / marcaciones","Horas previstas / efectivas","Tardanza / exceso","Adicional / anticipada","Asistencia","Acciones"].map(c=><th key={c}>{c}</th>)}</tr></thead>
      <tbody>{rows.map(j=><tr key={j.id}><td><b>{j.employeeName}</b><small>{j.date} · {j.locationName}</small>{j.holiday&&<Tag>Feriado</Tag>}{j.kind==="eventual"&&<Tag>Jornal</Tag>}</td><td>{j.segments.map(s=>`${time(s.start,data.location.timezone)}–${time(s.end,data.location.timezone)}`).join(" · ")}<small>{(j.revisions.at(-1)?.corrected??j.marks).map(m=>time(m.at,data.location.timezone)).join(" · ")||"Sin marcaciones"}</small></td><td>{minuteLabel(j.calculation.plannedMinutes)}<small>{minuteLabel(j.calculation.effectiveMinutes)}</small></td><td>{j.calculation.lateMinutes} / {j.calculation.beyondTolerance} min</td><td>{j.calculation.extraMinutes} / {j.calculation.earlyMinutes} min</td><td><AttendanceStatus value={j.calculation.status}/>{j.justified&&<Tag>{j.paidAbsence?"Remunerada":"No remunerada"}</Tag>}{j.calculation.incidents.length>0&&<small>{j.calculation.incidents.join(" · ")}</small>}</td><td>{actions(j)}</td></tr>)}</tbody>
    </DataTable>
    <div className="management-cards attendance-cards">{rows.map(j=><article key={j.id}><header><b>{j.employeeName}</b><AttendanceStatus value={j.calculation.status}/></header><p>{j.date} · {j.segments.map(s=>`${time(s.start,data.location.timezone)}–${time(s.end,data.location.timezone)}`).join(" · ")}</p><dl><div><dt>Horas efectivas</dt><dd>{minuteLabel(j.calculation.effectiveMinutes)}</dd></div><div><dt>Tardanza / exceso</dt><dd>{j.calculation.lateMinutes} / {j.calculation.beyondTolerance} min</dd></div></dl>{j.calculation.incidents.map(p=><p className="field-help" key={p}>{p}</p>)}<footer>{actions(j)}</footer></article>)}</div>
  </>;
}
function PolicySummary({data,today}:{data:Workspace;today:string}){const p=effectivePolicy(data.policies,data.location.id,today),local=data.policies.filter(v=>v.locationId===data.location.id&&v.effectiveFrom<=today).at(-1);return <div className="attendance-note"><h3>Política vigente · {local?"Con sobrescritura del local":"Heredada de empresa"}</h3><p>Radio GPS: {p.radiusMeters??"Sin configurar"} m · Precisión máxima: {p.maxAccuracyMeters??"Sin configurar"} m · Tolerancia: {p.toleranceMinutes??"Sin configurar"} min · Descanso: {data.catalogs.breakModes.find(o=>o.value===p.breakMode)?.label??"Sin configurar"}</p><p className="field-help">Los valores vacíos del local heredan la versión vigente de empresa. Feriados oficiales y apertura operativa se mantienen separados.</p></div>}
