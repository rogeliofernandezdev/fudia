"use client";
import {useEffect,useState,type ReactNode} from "react";
import {useRouter} from "next/navigation";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,DataTable,DocumentButton,EmptyState,ErrorState,FormField,IconTile,InlineNotice,Input,Modal,ModalBody,ModalCancel,ModalFooter,PageHeader,Pagination,RowActionButton,SearchField,Select,Skeleton,StatCard,Status,SummaryTiles,TableSkeleton,Tag,Tabs,TabsBar,type SummaryTile,type TabItem} from "@/design-system";
import {useFeedback,useMoney,useSession} from "@/providers";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {isLiveConnected} from "@/shared/live/live-state";
import {newOperationKey} from "@/shared/api/idempotency";
import {pageRoutes} from "@/shared/routing/page-routes";
import {getAttendance,getAttendanceSchedules,markAttendance,settleAttendance} from "../infrastructure/api";
import {localDate,minuteLabel,termsAt,type Employee,type Journey,type ScheduleEmployeeItem,type SchedulePage,type Workspace} from "../domain/types";
import {attendanceStates} from "../domain/status";
import {EmployeeScheduleDetail,HolidayEditor,JourneyDetail,PolicyEditor,ScheduleEditor} from "./editors";
import "./attendance.css";

type Tab="marks"|"schedules"|"reports";
const tabs:TabItem<Tab>[]=[
  {value:"marks",label:"Marcaciones",icon:"clock"},
  {value:"schedules",label:"Horarios",icon:"calendar"},
  {value:"reports",label:"Reportes",icon:"sales"},
];
function plusDays(date:string,days:number){const d=new Date(date+"T12:00:00Z");d.setUTCDate(d.getUTCDate()+days);return d.toISOString().slice(0,10)}
function weekOf(date:string){const d=new Date(date+"T12:00:00Z");return plusDays(date,-((d.getUTCDay()+6)%7))}
function formatHoursCompact(minutes:number){const h=Math.floor(minutes/60),m=minutes%60;return m===0?`${h} h`:`${h} h ${m} min`}
function formatShortDate(isoDate:string){
  const raw=new Intl.DateTimeFormat("es",{weekday:"short",day:"numeric",month:"short",timeZone:"UTC"}).format(new Date(isoDate+"T12:00:00Z")).replace(/\./g,"");
  return raw.charAt(0).toUpperCase()+raw.slice(1);
}
function AttendanceStatus({value}:{value:string}){const s=attendanceStates[value]??attendanceStates.pending;return <Status tone={s.tone}>{s.label}</Status>}

export function AttendancePage(){
  const router=useRouter();
  const{organization,location,user,can}=useSession();
  const money=useMoney();
  const{notify}=useFeedback();
  const qc=useQueryClient();
  const today=localDate(new Date(),location?.timezone??"UTC");
  const[tab,setTab]=useState<Tab>("marks");
  const[from,setFrom]=useState(today.slice(0,7)+"-01");
  const[to,setTo]=useState(()=>new Date(Date.UTC(Number(today.slice(0,4)),Number(today.slice(5,7)),0,12)).toISOString().slice(0,10));
  const[q,setQ]=useState("");
  const debouncedQ=useDebouncedValue(q);
  const[schedulePage,setSchedulePage]=useState(1);
  const[scheduleSize,setScheduleSize]=useState(10);
  const[status,setStatus]=useState("");
  const[editor,setEditor]=useState<"ordinary"|"eventual"|"policy"|"holidays"|null>(null);
  const[detail,setDetail]=useState<Journey>();
  const[scheduleDetail,setScheduleDetail]=useState<{employee:Employee;firstWeek:string}>();
  const[scheduleForEmployeeId,setScheduleForEmployeeId]=useState<string>();
  const[editSchedule,setEditSchedule]=useState<Journey>();
  const[settle,setSettle]=useState<{id:string;name:string;amount:number}|null>(null);
  const currentWeek=weekOf(today);
  const scheduleTo=plusDays(currentWeek,34);
  const range=tab==="marks"?{from:plusDays(today,-1),to:today}:{from,to};
  const valid=range.from!==""&&range.to!==""&&range.from<=range.to&&new Date(range.to).getTime()-new Date(range.from).getTime()<=61*86400000;
  const workspaceView=tab==="marks"?"marks":"full";
  const query=useQuery({
    queryKey:["attendance",organization?.id,location?.id,user?.id,workspaceView,range.from,range.to],
    queryFn:()=>getAttendance(range.from,range.to,{view:workspaceView}),
    enabled:tab!=="schedules"&&valid,
    meta:{live:["attendance"],liveThrottle:1500,poll:qState=>tab==="marks"&&(qState.state.data as Workspace|undefined)?.rows.some(j=>!j.cancelled&&j.calculation.shiftStatus!=="finished")?30000:false},
  });
  const schedulesQuery=useQuery({
    queryKey:["attendance-schedules",organization?.id,location?.id,user?.id,currentWeek,debouncedQ.trim(),schedulePage,scheduleSize],
    queryFn:()=>getAttendanceSchedules({q:debouncedQ.trim(),page:schedulePage,pageSize:scheduleSize,from:currentWeek,to:scheduleTo}),
    enabled:tab==="schedules",
    meta:{live:["attendance"],liveThrottle:1500},
  });
  const data=query.data;
  const schedulesData=schedulesQuery.data;
  // One wake-up for the next scheduled start, with the same server snapshot.
  const refetch=query.refetch;
  useEffect(()=>{if(tab!=="marks"||!data)return;const delay=Math.min(...data.rows.flatMap(j=>j.segments.map(s=>Date.parse(s.start)-Date.parse(data.observedAt))).filter(d=>d>0));if(!Number.isFinite(delay))return;const timer=window.setTimeout(()=>{if(!document.hidden)void refetch({cancelRefetch:false})},Math.min(delay+100,2147483647));return()=>window.clearTimeout(timer)},[tab,data,refetch]);
  function refresh(){if(isLiveConnected())return;void qc.invalidateQueries({queryKey:["attendance"]});void qc.invalidateQueries({queryKey:["attendance-schedules"]});void qc.invalidateQueries({queryKey:["attendance-calendar"]});void qc.invalidateQueries({queryKey:["attendance-holidays"]});void qc.invalidateQueries({queryKey:["personnel-payments"]})}
  const mutation=useMutation({mutationFn:(work:()=>Promise<unknown>)=>work(),onSuccess:()=>{setEditor(null);setDetail(undefined);setEditSchedule(undefined);setScheduleForEmployeeId(undefined);setSettle(null);refresh();notify({tone:"success",title:"Asistencias actualizadas",message:"Los cambios se guardaron correctamente."})},onError:(error:Error)=>notify({tone:"danger",title:"No se pudo completar la acción",message:error.message})});
  const mark=useMutation({mutationFn:({id,kind,key}:{id:string;kind:string;key:string})=>markAttendance(id,kind,key),onSuccess:()=>{refresh();notify({tone:"success",title:"Marcación registrada",message:"Se utilizó la hora oficial del sistema."})},onError:(error:Error)=>notify({tone:"danger",title:"No se pudo registrar la marcación",message:error.message})});
  const[markKeys]=useState(()=>new Map<string,string>());
  function markNow(id:string,kind:string){const intent=id+":"+kind;let key=markKeys.get(intent);if(!key){key=newOperationKey();markKeys.set(intent,key)}mark.mutate({id,kind,key},{onSuccess:()=>markKeys.delete(intent)})}
  const needle=q.trim().toLocaleLowerCase();
  const filteredRows=(data?.rows??[]).filter(j=>(!status||j.calculation.status===status)&&(!needle||j.employeeName.toLocaleLowerCase().includes(needle)));
  const filteredSummaries=(data?.summaries??[]).filter(s=>!needle||s.name.toLocaleLowerCase().includes(needle));
  const exportData=data?{...data,summaries:filteredSummaries,balances:data.balances.filter(b=>(!needle||b.employeeName.toLocaleLowerCase().includes(needle))&&b.from>=from&&b.to<=to)}:undefined;
  const canManage=can("attendance.manage");
  const canOpenStaff=can("users.read")||canManage;
  const openStaff=()=>router.push(pageRoutes.usersSettings);
  const action=tab==="schedules"&&canManage?<><Button kind="secondary" icon="settings" onClick={()=>setEditor("policy")}>Políticas</Button><Button kind="secondary" icon="calendar" onClick={()=>setEditor("holidays")}>Feriados</Button><Button kind="secondary" onClick={()=>{setScheduleForEmployeeId(undefined);setEditor("eventual")}}>Programar jornal</Button><Button icon="plus" onClick={()=>{setEditSchedule(undefined);setScheduleForEmployeeId(undefined);setEditor("ordinary")}}>Horario semanal</Button></>:tab==="reports"&&exportData?<><DocumentButton format="excel" onClick={()=>void import("../infrastructure/export").then(m=>m.exportAttendanceExcel(exportData,filteredRows))}>Excel</DocumentButton><DocumentButton format="pdf" onClick={()=>void import("../infrastructure/export").then(m=>m.exportAttendancePdf(exportData,filteredRows))}>PDF</DocumentButton></>:undefined;
  function changeTab(next:Tab){setTab(next);setQ("");setSchedulePage(1);setStatus("")}
  const editorLocation=schedulesData?.location??data?.location;
  const editorWeekdays=schedulesData?.catalogs.weekdays??data?.catalogs.weekdays??[];
  const editorEmployees=schedulesData?.activeEmployees??(data?.employees.filter(e=>termsAt(e,today)?.active).map(e=>({value:e.id,label:e.name}))??[]);

  const totalPlanned=filteredRows.reduce((sum,j)=>sum+j.calculation.plannedMinutes,0);
  const totalEffective=filteredRows.reduce((sum,j)=>sum+j.calculation.effectiveMinutes,0);
  const finishedCount=filteredRows.filter(j=>j.calculation.shiftStatus==="finished").length;
  const totalEstimated=filteredSummaries.reduce((sum,s)=>sum+s.estimate.total,0);
  const canSelfMark=can("attendance.self");
  const myEmployee=data?.employees.find(e=>e.userId&&e.userId===user?.id);
  const myTodayJourneys=(data?.rows??[]).filter(j=>myEmployee&&j.employeeId===myEmployee.id&&j.date===today&&!j.cancelled);
  const todayHoliday=data?.holidays.find(h=>h.date===today);
  const showSelfCard=tab==="marks"&&Boolean(data)&&canSelfMark&&(myTodayJourneys.length>0||Boolean(todayHoliday));

  return <div className="attendance-page">
    <PageHeader title="Asistencias" description="Controla las marcaciones, horarios, incidencias y remuneraciones del local."/>
    <TabsBar action={action}><Tabs label="Asistencias" value={tab} items={tabs} onChange={changeTab}/></TabsBar>

    {tab==="reports"?<div className="attendance-report-stack">
      <section className="panel attendance-report-filters" aria-label="Filtros de reportes de asistencia">
        <div className="attendance-report-filters-grid">
          <FormField label="Colaborador">
            <SearchField label="Buscar colaborador" placeholder="Buscar colaborador…" value={q} onChange={e=>setQ(e.target.value)}/>
          </FormField>
          <FormField label="Estado">
            <Select aria-label="Estado de asistencia" value={status} onChange={e=>setStatus(e.target.value)}>
              <option value="">Todos los estados</option>
              {data?.catalogs.statuses.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
            </Select>
          </FormField>
          <FormField label="Desde">
            <Input aria-label="Desde" type="date" value={from} onChange={e=>setFrom(e.target.value)}/>
          </FormField>
          <FormField label="Hasta">
            <Input aria-label="Hasta" type="date" value={to} onChange={e=>setTo(e.target.value)}/>
          </FormField>
        </div>
      </section>

      {!valid?<section className="panel attendance-panel"><EmptyState icon="calendar" title="Revisa el período" text="Selecciona un rango válido de hasta 62 días."/></section>:query.isLoading?<>
        <div className="attendance-kpi-grid" role="status" aria-busy="true" aria-label="Cargando resumen">
          {Array.from({length:4}).map((_,i)=><div key={i} className="panel attendance-kpi-skeleton"><Skeleton width="55%" height="var(--size-14)"/><Skeleton width="70%" height="var(--size-28)"/><Skeleton width="80%" height="var(--size-12)"/></div>)}
        </div>
        <section className="panel standardized-management attendance-panel">
          <TableSkeleton columns={["Colaborador","Turno","Horas","Asistencia","Acciones"]} label="Cargando reportes de asistencia"/>
        </section>
      </>:query.isError?<section className="panel attendance-panel"><ErrorState title="No pudimos cargar los reportes" text={query.error.message} onRetry={()=>void query.refetch()} retrying={query.isFetching}/></section>:data&&<>
        <div className="attendance-kpi-grid">
          <StatCard icon="calendar" tone="primary" label="Jornadas" value={filteredRows.length} meta={`${finishedCount} ${finishedCount===1?"finalizada":"finalizadas"}`}/>
          <StatCard icon="clock" tone="neutral" label="Horas previstas" value={formatHoursCompact(totalPlanned)} meta="Programadas en el período"/>
          <StatCard icon="check" tone="brand" label="Horas efectivas" value={formatHoursCompact(totalEffective)} meta="Registradas con marcación"/>
          <StatCard icon="sales" tone="primary" label="Total estimado" value={money(totalEstimated/100)} meta="Remuneración del período"/>
        </div>

        <section className="panel standardized-management attendance-panel">
          <JourneyList data={data} rows={filteredRows} open={setDetail} openStaff={canOpenStaff?openStaff:undefined}/>
        </section>

        {filteredSummaries.length>0&&<section className="panel attendance-remunerations-panel">
          <header className="attendance-remunerations-head">
            <div className="attendance-remunerations-title">
              <IconTile name="sales" tone="brand" appearance="vivid" size="sm"/>
              <div>
                <h2>Remuneraciones del período</h2>
                <p>Estimación operativa del local activo. Los conceptos sin regla quedan pendientes de revisión.</p>
              </div>
            </div>
          </header>
          <div className="attendance-remuneration-list">
            {filteredSummaries.map(summary=>{
              const e=summary.estimate;
              const balances=data.balances.filter(b=>b.employeeId===summary.employeeId&&b.from>=from&&b.to<=to);
              const paid=balances.reduce((s,b)=>s+b.paid,0);
              const validated=balances.reduce((s,b)=>s+b.amount,0);
              const pendingBalance=Math.max(0,validated-paid);
              const extrasTotal=e.additional+e.adjustments+e.eventual;
              const tiles:SummaryTile[]=[
                {key:"habitual",label:"Habitual",value:money(e.habitual/100),icon:"clock",tone:"neutral"},
                {key:"extras",label:"Extras y jornales",value:money(extrasTotal/100),icon:"calendar",tone:extrasTotal>0?"brand":"neutral"},
                {key:"total",label:"Total estimado",value:money(e.total/100),icon:"sales",tone:"primary"},
                {key:"balance",label:"Saldo validado",value:money(pendingBalance/100),icon:"check",tone:pendingBalance>0?"warning":"brand"},
              ];
              return <article className="attendance-remuneration" key={summary.employeeId}>
                <header>
                  <div className="attendance-remuneration-name">
                    <h3>{summary.name}</h3>
                    {e.pending.length?<AttendanceStatus value="review"/>:<Status tone="blue">Estimación disponible</Status>}
                  </div>
                  {can("attendance.validate")&&!e.pending.length&&e.total-e.eventual>0&&<Button kind="secondary" onClick={()=>setSettle({id:summary.employeeId,name:summary.name,amount:e.total-e.eventual})}>Habilitar pago para Caja</Button>}
                </header>
                <SummaryTiles items={tiles} label={`Remuneración de ${summary.name}`}/>
                {e.pending.length>0&&<InlineNotice tone="warning">{e.pending.join(" · ")}</InlineNotice>}
                {balances.length>0&&<div className="attendance-balance-list">
                  {balances.map(b=><details key={b.id}><summary>{b.kind==="eventual"?"Jornal":"Remuneración habitual"} · {formatShortDate(b.from)} — {formatShortDate(b.to)} · Pendiente {money(b.pending/100)}</summary>{b.payments.length?b.payments.map(p=><p key={p.id}>{p.at} · {p.method} · {money(p.amount/100)} · {p.actor}</p>):<p className="field-help">Sin desembolsos registrados.</p>}</details>)}
                </div>}
              </article>;
            })}
          </div>
        </section>}
      </>}
    </div>:<div className="attendance-report-stack">
      {showSelfCard&&data&&<section className="panel attendance-self-card" aria-label="Mi asistencia de hoy">
        <div className="attendance-self-head">
          <div className="attendance-self-title">
            <IconTile name="clock" tone="primary" appearance="vivid" size="sm"/>
            <div>
              <h2>Tu asistencia hoy</h2>
              <p>La ubicación se solicita únicamente al marcar tu entrada o salida.</p>
            </div>
          </div>
          {!myTodayJourneys.length&&todayHoliday&&<Button kind="primary" icon="clock" disabled={mark.isPending} loading={mark.isPending} onClick={()=>markNow("","entry")}>Marcar trabajo en feriado</Button>}
        </div>
        {myTodayJourneys.length>0&&<div className="attendance-self-shifts">
          {myTodayJourneys.map(j=>{
            const hours=j.segments.map(s=>`${time(s.start,data.location.timezone)}–${time(s.end,data.location.timezone)}`).join(" · ");
            return <div className="attendance-self-shift" key={j.id}>
              <div className="attendance-self-shift-info">
                <b className="attendance-tabular">{hours||"Jornada en feriado"}</b>
                <AttendanceStatus value={j.calculation.status}/>
                {j.calculation.nextActions.length===0&&<small>{j.calculation.shiftStatus==="finished"?"Jornada completada":"Disponible al iniciar tu turno"}</small>}
              </div>
              {j.calculation.nextActions.length>0&&<div className="attendance-row-actions">
                {j.calculation.nextActions.map((a,i)=><Button kind={i===0?"primary":"secondary"} icon="clock" key={a.value} disabled={mark.isPending} loading={mark.isPending} onClick={()=>markNow(j.id,a.value)}>{a.label}</Button>)}
              </div>}
            </div>;
          })}
        </div>}
      </section>}

      <section className="panel standardized-management attendance-panel">
        <div className="toolbar attendance-toolbar">
          <SearchField label="Buscar colaborador" placeholder="Buscar colaborador…" value={q} onChange={e=>{setQ(e.target.value);setSchedulePage(1)}}/>
          {tab==="marks"&&<Select chip aria-label="Estado de asistencia" value={status} onChange={e=>setStatus(e.target.value)}>
            <option value="">Todos los estados</option>
            {data?.catalogs.statuses.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>}
        </div>
        {tab==="schedules"?(schedulesQuery.isLoading?<TableSkeleton columns={["Colaborador","Días","Horario","Horas por semana","Acciones"]} label="Cargando horarios"/>:schedulesQuery.isError?<ErrorState title="No pudimos cargar los horarios" text={schedulesQuery.error.message} onRetry={()=>void schedulesQuery.refetch()} retrying={schedulesQuery.isFetching}/>:schedulesData&&<SchedulesTable
          data={schedulesData}
          page={schedulePage}
          size={scheduleSize}
          onPage={setSchedulePage}
          onSize={v=>{setScheduleSize(v);setSchedulePage(1)}}
          canManage={canManage}
          openStaff={canOpenStaff?openStaff:undefined}
          onView={item=>setScheduleDetail({employee:item.employee,firstWeek:item.firstWeek||currentWeek})}
          onProgram={e=>{setEditSchedule(undefined);setScheduleForEmployeeId(e.id);setEditor("ordinary")}}
        />):query.isLoading?<TableSkeleton columns={["Colaborador","Turno","Horas","Asistencia","Acciones"]} label="Cargando asistencias"/>:query.isError?<ErrorState title="No pudimos cargar Asistencias" text={query.error.message} onRetry={()=>void query.refetch()} retrying={query.isFetching}/>:data&&<JourneyList data={data} rows={filteredRows} open={setDetail} mark={markNow} marking={mark.isPending} canMark={canSelfMark} openStaff={canOpenStaff?openStaff:undefined} emptyTitle="Sin turnos programados para hoy ni ayer" emptyText="Aquí aparecen las jornadas de ayer y hoy para registrar y controlar marcaciones." emptyAction={canManage?<Button kind="secondary" icon="calendar" onClick={()=>changeTab("schedules")}>Ver horarios</Button>:undefined}/>}
      </section>
    </div>}

    {editorLocation&&(editor==="ordinary"||editor==="eventual")&&<ScheduleEditor location={editorLocation} employees={editorEmployees} weekdays={editorWeekdays} today={today} kind={editor} initial={editSchedule} defaultEmployeeId={scheduleForEmployeeId} busy={mutation.isPending} close={()=>{setEditor(null);setEditSchedule(undefined);setScheduleForEmployeeId(undefined)}} run={work=>mutation.mutate(work)}/>}
    {schedulesData&&scheduleDetail&&<EmployeeScheduleDetail employee={scheduleDetail.employee} location={schedulesData.location} initialWeek={scheduleDetail.firstWeek} today={today} close={()=>setScheduleDetail(undefined)} onSelectJourney={j=>{setScheduleDetail(undefined);setDetail(j)}}/>}
    {schedulesData&&editor==="policy"&&<PolicyEditor location={schedulesData.location} policies={schedulesData.policies} absenceRules={schedulesData.catalogs.absenceRules??[]} today={today} busy={mutation.isPending} close={()=>setEditor(null)} run={work=>mutation.mutate(work)}/>}
    {editor==="holidays"&&<HolidayEditor year={Number(today.slice(0,4))} busy={mutation.isPending} close={()=>setEditor(null)} run={work=>mutation.mutate(work)}/>}
    {detail&&<JourneyDetail journey={detail} timezone={editorLocation?.timezone??location?.timezone??"UTC"} busy={mutation.isPending} close={()=>setDetail(undefined)} run={work=>mutation.mutate(work)} canCorrect={can("attendance.correct")} canValidate={can("attendance.validate")} canManage={canManage} changeSchedule={j=>{setDetail(undefined);setEditSchedule(j);setEditor("ordinary")}}/>}
    {settle&&<SettlementConfirm name={settle.name} amount={money(settle.amount/100)} from={from} to={to} busy={mutation.isPending} close={()=>setSettle(null)} confirm={key=>mutation.mutate(()=>settleAttendance(settle.id,from,to,key))}/>}
  </div>;
}

function SettlementConfirm({name,amount,from,to,busy,close,confirm}:{name:string;amount:string;from:string;to:string;busy:boolean;close:()=>void;confirm:(key:string)=>void}){const[key]=useState(newOperationKey);return <Modal title="Habilitar remuneración para Caja" onClose={close} busy={busy}><ModalBody><p><b>{name}</b> · {from} — {to}</p><p>Se habilitarán {amount} como remuneración habitual pendiente. Los pagos se ejecutan desde Caja.</p></ModalBody><ModalFooter><ModalCancel/><Button loading={busy} onClick={()=>confirm(key)}>Habilitar pago</Button></ModalFooter></Modal>}
function time(value:string,zone:string){return new Intl.DateTimeFormat("es",{timeZone:zone,hour:"2-digit",minute:"2-digit",hourCycle:"h23"}).format(new Date(value))}
const weekdayOrder=[1,2,3,4,5,6,0];
const weekdayShort:Record<number,string>={1:"Lun",2:"Mar",3:"Mié",4:"Jue",5:"Vie",6:"Sáb",0:"Dom"};

function formatWeekdaysSummary(days:number[]){
  if(!days.length)return "";
  const set=new Set(days);
  const ordered=weekdayOrder.filter(d=>set.has(d));
  if(ordered.length===7)return "Todos los días";
  const indices=ordered.map(d=>weekdayOrder.indexOf(d));
  const contiguous=ordered.length>=3&&indices.every((idx,i)=>i===0||idx===indices[i-1]+1);
  if(contiguous)return `${weekdayShort[ordered[0]]} – ${weekdayShort[ordered[ordered.length-1]]}`;
  return ordered.map(d=>weekdayShort[d]).join(", ");
}

function journeyNotes(j:Journey){
  const notes:string[]=[];
  if(j.calculation.lateMinutes>0){
    notes.push(j.calculation.beyondTolerance>0?`Tardanza ${j.calculation.lateMinutes} min (+${j.calculation.beyondTolerance})`:`Tardanza ${j.calculation.lateMinutes} min`);
  }
  if(j.calculation.extraMinutes>0)notes.push(`+${j.calculation.extraMinutes} min extra`);
  if(j.calculation.earlyMinutes>0)notes.push(`Salida -${j.calculation.earlyMinutes} min`);
  return notes.join(" · ");
}

function SchedulesTable({data,page,size,onPage,onSize,canManage,openStaff,onView,onProgram}:{data:SchedulePage;page:number;size:number;onPage:(page:number)=>void;onSize:(size:number)=>void;canManage:boolean;openStaff?:()=>void;onView:(item:ScheduleEmployeeItem)=>void;onProgram:(e:Employee)=>void}){
  if(!data.hasEmployees){
    return <EmptyState icon="users" title="Aún no hay personal con condiciones laborales" text="Registra a tu equipo en Personal y roles para programar horarios." action={openStaff?<Button icon="users" onClick={openStaff}>Ir a Personal y roles</Button>:undefined}/>;
  }
  if(!data.items.length){
    return <EmptyState icon="search" title="Sin coincidencias" text="Ningún colaborador coincide con la búsqueda."/>;
  }
  return <>
    <DataTable label="Horarios del personal" containerClassName="attendance-table">
      <thead><tr>{["Colaborador","Días","Horario","Horas por semana","Acciones"].map(c=><th key={c}>{c}</th>)}</tr></thead>
      <tbody>
        {data.items.map((item,i)=>{
          const daysText=formatWeekdaysSummary(item.days);
          const upcomingNote=item.startsFrom?`Desde ${item.startsFrom}`:"";
          return <tr className={i%2?"alternate":""} key={item.employee.id}>
            <td><b>{item.employee.name}</b><small>{item.jobTitle||"Sin cargo vigente"}</small></td>
            <td>{daysText?<><b>{daysText}</b>{upcomingNote&&<small>{upcomingNote}</small>}</>:<Tag>Sin programar</Tag>}</td>
            <td><div className="attendance-schedule-cell">{item.pattern&&<span>{item.pattern}</span>}{item.eventualCount>0&&<Tag>{item.eventualCount===1?"1 jornal":`${item.eventualCount} jornales`}</Tag>}{!item.pattern&&!item.eventualCount&&<span className="field-help">—</span>}</div></td>
            <td>{item.shiftsCount?<><b>{minuteLabel(item.plannedMinutes)}</b><small>{item.shiftsCount} {item.shiftsCount===1?"turno":"turnos"}</small></>:<span className="field-help">—</span>}</td>
            <td><div className="table-actions"><RowActionButton action="view" label="Ver calendario" onClick={()=>onView(item)}/>{canManage&&<RowActionButton action="edit" label="Programar horario" onClick={()=>onProgram(item.employee)}/>}</div></td>
          </tr>;
        })}
      </tbody>
    </DataTable>
    <div className="management-cards attendance-cards">
      {data.items.map(item=>{
        const daysText=formatWeekdaysSummary(item.days);
        const upcomingNote=item.startsFrom?`Desde ${item.startsFrom}`:"";
        return <article key={item.employee.id}>
          <header><div><b>{item.employee.name}</b><small>{item.jobTitle||"Sin cargo vigente"}</small></div>{daysText?<Tag>{daysText}</Tag>:<Tag>Sin programar</Tag>}</header>
          <p>{item.pattern||(item.eventualCount>0?`${item.eventualCount} jornal(es)`:"Sin turnos programados")}{item.shiftsCount?` · ${minuteLabel(item.plannedMinutes)}`:""}{upcomingNote?` · ${upcomingNote}`:""}</p>
          <footer className="attendance-row-actions"><RowActionButton action="view" label="Ver calendario" onClick={()=>onView(item)}/>{canManage&&<RowActionButton action="edit" label="Programar horario" onClick={()=>onProgram(item.employee)}/>}</footer>
        </article>;
      })}
    </div>
    <Pagination page={page} size={size} total={data.total} onPage={onPage} onSize={onSize}/>
  </>;
}

function JourneyList({data,rows,open,mark,marking,canMark,openStaff,emptyTitle="Aún no hay jornadas para este período",emptyText="Los turnos y jornales programados aparecerán aquí.",emptyAction}:{data:Workspace;rows:Journey[];open:(j:Journey)=>void;mark?:(id:string,kind:string)=>void;marking?:boolean;canMark?:boolean;openStaff?:()=>void;emptyTitle?:string;emptyText?:string;emptyAction?:ReactNode}){
  const{user}=useSession();
  const[page,setPage]=useState(1);
  const[size,setSize]=useState(10);
  if(!data.employees.length){
    return <EmptyState icon="users" title="Aún no hay personal con condiciones laborales" text="Registra a tu equipo en Personal y roles para programar horarios y controlar asistencias." action={openStaff?<Button icon="users" onClick={openStaff}>Ir a Personal y roles</Button>:undefined}/>;
  }
  if(!rows.length)return <EmptyState icon="calendar" title={emptyTitle} text={emptyText} action={emptyAction}/>;
  const totalPages=Math.max(1,Math.ceil(rows.length/size));
  const safePage=Math.min(page,totalPages);
  const visible=rows.slice((safePage-1)*size,safePage*size);
  const actions=(j:Journey)=><div className="table-actions"><RowActionButton action="view" label="Ver jornada" onClick={()=>open(j)}/>{canMark&&data.employees.some(e=>e.id===j.employeeId&&e.userId===user?.id)&&j.calculation.nextActions.map((a,i)=><Button kind={i===0?"primary":"secondary"} key={a.value} disabled={marking} loading={marking} onClick={()=>mark?.(j.id,a.value)}>{a.label}</Button>)}</div>;
  return <>
    <DataTable label="Jornadas de asistencia" containerClassName="attendance-table attendance-journeys">
      <thead><tr>{["Colaborador","Turno","Horas","Asistencia","Acciones"].map(c=><th key={c}>{c}</th>)}</tr></thead>
      <tbody>{visible.map((j,i)=>{
        const marksText=(j.revisions.at(-1)?.corrected??j.marks).map(m=>time(m.at,data.location.timezone)).join(" · ");
        const notes=journeyNotes(j);
        return <tr className={i%2?"alternate":""} key={j.id}>
          <td>
            <div className="attendance-cell-main">
              <b>{j.employeeName}</b>
              <small>{formatShortDate(j.date)} · {j.locationName}</small>
              {(j.holiday||j.kind==="eventual")&&<div className="attendance-inline-tags">{j.holiday&&<Tag>Feriado</Tag>}{j.kind==="eventual"&&<Tag>Jornal</Tag>}</div>}
            </div>
          </td>
          <td>
            <div className="attendance-cell-main">
              <span className="attendance-tabular">{j.segments.map(s=>`${time(s.start,data.location.timezone)}–${time(s.end,data.location.timezone)}`).join(" · ")||"Sin turno"}</span>
              <small>{marksText||"Sin marcaciones"}</small>
            </div>
          </td>
          <td>
            <div className="attendance-cell-main">
              <b className="attendance-tabular">{formatHoursCompact(j.calculation.plannedMinutes)}</b>
              <small className="attendance-tabular">Efectivas: {formatHoursCompact(j.calculation.effectiveMinutes)}{notes?` · ${notes}`:""}</small>
            </div>
          </td>
          <td>
            <div className="attendance-cell-status">
              <AttendanceStatus value={j.calculation.status}/>
              {j.justified&&<Tag>{j.paidAbsence?"Remunerada":"No remunerada"}</Tag>}
            </div>
          </td>
          <td>{actions(j)}</td>
        </tr>;
      })}</tbody>
    </DataTable>
    <div className="management-cards attendance-cards">{visible.map(j=>{
      const notes=journeyNotes(j);
      return <article key={j.id}>
        <header><div><b>{j.employeeName}</b><small>{formatShortDate(j.date)} · {j.locationName}</small></div><AttendanceStatus value={j.calculation.status}/></header>
        <p className="attendance-tabular">{j.segments.map(s=>`${time(s.start,data.location.timezone)}–${time(s.end,data.location.timezone)}`).join(" · ")}</p>
        <dl><div><dt>Previstas</dt><dd>{formatHoursCompact(j.calculation.plannedMinutes)}</dd></div><div><dt>Efectivas</dt><dd>{formatHoursCompact(j.calculation.effectiveMinutes)}</dd></div></dl>
        {notes&&<p className="field-help">{notes}</p>}
        <footer>{actions(j)}</footer>
      </article>;
    })}</div>
    <Pagination page={safePage} size={size} total={rows.length} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/>
  </>;
}
