"use client";
import {DataTable} from "@/design-system/data-table";
import {Dialog} from "@/design-system/dialog";
import "./cash.css";
import {useState,type ReactNode} from "react";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {cacheConfirmedCashShift} from "../infrastructure/cash-cache";
import {useRouter} from "next/navigation";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,ConfirmDialog,EmptyState,ErrorState,Icon,IconButton,IconTile,PageHeader,Pagination,RemoteModalSkeleton,RowActionButton,SearchField,Select,Skeleton,Status,SummaryTiles,TableSkeleton,type SummaryTile,Tabs,TabsBar,ModalHeader,type TabItem} from "@/design-system";
import {PayNotificationsPanel} from "@/modules/payment-devices";
// Import directo: el barrel `@/modules/expenses` cambió de exportación y next dev
// conserva el mapa viejo de `optimizePackageImports` hasta borrar su caché.
import {ExpensesPanel} from "@/modules/expenses/presentation/expenses-page";
import {PersonnelPanel} from "@/modules/attendance";
import {useFeedback,useMoney,useSession} from "@/providers";
import {useSettings} from "@/providers/settings-context";
import {formatRegionalCalendarDate,formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {cashShiftAttribution,cashShiftTeamName} from "../domain/shift-attribution";
import {pageRoutes} from "@/shared/routing/page-routes";
import {canCloseCashShift} from "../domain/shift-ownership";
import type {CashMovementType,CashRegister,CashRegisterDraft,CashShift} from "../domain/types";
import {assignCashShiftUser,closeCashShift,createCashMovement,createCashOperation,createCashRegister,getCashShift,listCashRegisters,listCashShifts,listCashShiftUsers,listCashUserOptions,openCashShift,setCashRegisterActive,unassignCashShiftUser,updateCashRegister} from "../infrastructure/cash-api";
import {CashMovementDialog,CashRegisterDialog,CashShiftDetailDialog,OpenCashShiftDialog} from "./cash-dialogs";
import {CashClosingDialog} from "./cash-closing-dialog";
import {CashReportDialog} from "./cash-report-dialog";
import {CashOperationDialog,CashTeamDialog} from "./cash-advanced-dialogs";

export type CashTab="registers"|"history"|"payments"|"expenses"|"outflows";
const historyColumns=["Caja","Día operativo","Cajero / cierre","Apertura","Cierre","Efectivo esperado","Efectivo contado","Resultado","Estado","Acciones"];

function recordedAmount(value:string|null|undefined){
  if(value==null||value.trim()==="")return null;
  const amount=Number(value);
  return Number.isFinite(amount)?amount:null;
}

export function CashPage({initialTab="registers"}:{initialTab?:CashTab}={}){
  const router=useRouter();
  const qc=useQueryClient();
  const{notify}=useFeedback();
  const{can,location,user,organization,modules}=useSession();
  const settings=useSettings();
  const money=useMoney();
  const canManage=can("cash.manage");
  const canManageRegisters=can("cash.registers.manage");
  // Gastos es la pestaña del módulo `costos`: solo con el plan y el permiso de ver gastos.
  const showExpenses=Boolean(user?.platformAdmin)||(Boolean(modules?.costos)&&can("expenses.read"))||(Boolean(modules?.personal)&&(can("personnel.pay")||can("personnel.approve")));
  // Con el módulo `costos`, el egreso del turno se registra como gasto (un solo registro).
  const cashExpenses=Boolean(modules?.costos);
  const[tab,setTab]=useState<CashTab>(initialTab==="expenses"&&!showExpenses?"registers":initialTab);
  const[q,setQ]=useState("");
  const[status,setStatus]=useState("");
  const[page,setPage]=useState(1);
  const[size,setSize]=useState(10);
  const[registerDialog,setRegisterDialog]=useState(false);
  const[registerEditTarget,setRegisterEditTarget]=useState<CashRegister|null>(null);
  const[registerStatusTarget,setRegisterStatusTarget]=useState<CashRegister|null>(null);
  const[shiftTarget,setShiftTarget]=useState<CashRegister|null>(null);
  const[movementTarget,setMovementTarget]=useState<{shift:CashShift;type:CashMovementType}|null>(null);
  const[closeTarget,setCloseTarget]=useState<CashShift|null>(null);
  const[teamTarget,setTeamTarget]=useState<CashShift|null>(null);
  const[operationTarget,setOperationTarget]=useState<CashShift|null>(null);
  const[detailId,setDetailId]=useState<string|null>(null);
  const[reportId,setReportId]=useState<string|null>(null);
  const activeShiftId=detailId??closeTarget?.id??teamTarget?.id??operationTarget?.id;

  const registers=useQuery({
    queryKey:["cash-registers",organization?.id,location?.id,user?.id],
    queryFn:()=>listCashRegisters(),
    meta:{live:["cash","payments"],poll:30000},
  });
  const history=useQuery({
    queryKey:["cash-shifts",organization?.id,location?.id,user?.id,q,status,page,size],
    queryFn:()=>listCashShifts({q,status,page,pageSize:size}),
    enabled:tab==="history",
    meta:{live:["cash","payments"],poll:query=>(query.state.data as {items?:CashShift[]}|undefined)?.items?.some(shift=>shift.status==="open")?30000:false},
  });
  const detail=useQuery({
    queryKey:["cash-shift",organization?.id,location?.id,user?.id,activeShiftId],
    queryFn:()=>getCashShift(activeShiftId!),
    enabled:Boolean(activeShiftId),
    staleTime:0,
    meta:{live:["cash","payments"],poll:query=>(query.state.data as CashShift|undefined)?.status==="closed"?false:30000},
  });
  const teamUsers=useQuery({
    queryKey:["cash-shift-users",teamTarget?.id],
    queryFn:()=>listCashShiftUsers(teamTarget!.id),
    enabled:Boolean(teamTarget),
    meta:{live:["cash","access"],poll:30000},
  });
  const userOptions=useQuery({
    queryKey:["cash-user-options",organization?.id,location?.id,user?.id],
    queryFn:listCashUserOptions,
    meta:{live:["cash","access"],poll:30000},
    enabled:Boolean(teamTarget),
  });

  function refreshCash(confirmed?:CashShift){
    const scope=[organization?.id,location?.id,user?.id];
    if(confirmed)cacheConfirmedCashShift(qc,scope,confirmed);
    void refreshQueriesAfterWrite(qc,["cash-registers","cash-shifts","cash-shift","cash-report","cash-shift-current","cash-shift-users","cash-user-options","pos-cash-access","cash-tips","dashboard"].map(key=>[key]),confirmed?[["cash-shift",...scope,confirmed.id]]:[]);
  }

  function openNewRegister(){
    if(!canManageRegisters)return;
    setRegisterEditTarget(null);
    setRegisterDialog(true);
  }

  function openEditRegister(item:CashRegister){
    if(!canManageRegisters)return;
    setRegisterEditTarget(item);
    setRegisterDialog(true);
  }

  const saveRegister=useMutation({
    mutationFn:({target,draft}:{target:CashRegister|null;draft:CashRegisterDraft})=>target?updateCashRegister(target.id,draft):createCashRegister(draft),
    onSuccess:(item,variables)=>{
      setRegisterDialog(false);
      setRegisterEditTarget(null);
      refreshCash();
      notify({
        tone:"success",
        title:variables.target?"Caja actualizada":"Caja registrada",
        message:variables.target?item.name+" quedó actualizada.":item.name+" ya puede recibir turnos.",
      });
    },
    onError:error=>notify({tone:"danger",title:"No se pudo guardar la caja",message:error.message}),
  });

  const toggleRegister=useMutation({
    mutationFn:(item:CashRegister)=>setCashRegisterActive(item.id,!item.active),
    onSuccess:(_,item)=>{
      setRegisterStatusTarget(null);
      refreshCash();
      notify({tone:"success",title:item.active?"Caja desactivada":"Caja activada",message:item.name+" quedó "+(item.active?"fuera":"disponible")+" para nuevos turnos."});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo cambiar el estado de la caja",message:error.message}),
  });

  const startShift=useMutation({
    mutationFn:({cashRegisterId,draft,key}:{cashRegisterId:string;draft:Parameters<typeof openCashShift>[1];key:string})=>openCashShift(cashRegisterId,draft,key),
    onSuccess:shift=>{
      setShiftTarget(null);
      refreshCash(shift);
      notify({tone:"success",title:"Turno iniciado",message:`${shift.cashRegisterName} quedó operativa con un turno nuevo.`});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo iniciar el turno",message:error.message}),
  });

  const movement=useMutation({
    mutationFn:({shiftId,draft,key}:{shiftId:string;draft:Parameters<typeof createCashMovement>[1];key:string})=>createCashMovement(shiftId,draft,key),
    onSuccess:(_,variables)=>{
      setMovementTarget(null);
      refreshCash();
      notify({
        tone:"success",
        title:variables.draft.movementType==="income"?"Ingreso registrado":variables.draft.categoryId?"Gasto registrado":"Egreso registrado",
        message:"El saldo esperado del turno quedó actualizado.",
      });
      if(variables.draft.categoryId)void qc.invalidateQueries({queryKey:["expenses"]});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo registrar el movimiento",message:error.message}),
  });

  const assignUser=useMutation({
    mutationFn:({shiftId,userId}:{shiftId:string;userId:string})=>assignCashShiftUser(shiftId,userId),
    onSuccess:()=>{
      refreshCash();
      notify({tone:"success",title:"Usuario asignado",message:"Ya puede operar este turno desde Caja y POS."});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo asignar el usuario",message:error.message}),
  });

  const unassignUser=useMutation({
    mutationFn:({shiftId,userId}:{shiftId:string;userId:string})=>unassignCashShiftUser(shiftId,userId),
    onSuccess:()=>{
      refreshCash();
      notify({tone:"success",title:"Usuario retirado",message:"Ya no puede operar este turno."});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo retirar el usuario",message:error.message}),
  });

  const cashOperation=useMutation({
    mutationFn:({shiftId,draft,key}:{shiftId:string;draft:Parameters<typeof createCashOperation>[1];key:string})=>createCashOperation(shiftId,draft,key),
    onSuccess:(_,variables)=>{
      setOperationTarget(null);
      refreshCash();
      const label=variables.draft.operationType==="transfer"?"Transferencia registrada":variables.draft.operationType==="deposit"?"Depósito registrado":"Retiro registrado";
      notify({tone:"success",title:label,message:"El efectivo esperado quedó actualizado."});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo completar la operación",message:error.message}),
  });

  const closeShiftMutation=useMutation({
    retry:false,
    mutationFn:({shiftId,draft,key}:{shiftId:string;draft:Parameters<typeof closeCashShift>[1];key:string})=>closeCashShift(shiftId,draft,key),
    onSuccess:shift=>{
      setCloseTarget(null);
      refreshCash(shift);
      notify({
        tone:"success",
        title:"Turno cerrado",
        message:Number(shift.varianceAmount??0)===0?"El arqueo quedó cuadrado.":"El cierre quedó guardado con su diferencia de caja.",
        onClose:()=>setReportId(shift.id),
      });
    },
    onError:error=>notify({tone:"danger",title:"No se pudo cerrar el turno",message:error.message}),
  });

  const registerItems=registers.data?.items??[];
  const historyItems=history.data?.items??[];
  const currentShift=(shift:CashShift)=>detail.data?.id===shift.id?detail.data:shift;

  /** Fecha y hora del local; `part` devuelve solo la fecha o solo la hora para tablas de dos líneas. */
  function dateTime(value:string,part?:"date"|"time"){
    const options:Intl.DateTimeFormatOptions=part==="date"?{dateStyle:"medium"}:part==="time"?{timeStyle:"short"}:{dateStyle:"medium",timeStyle:"short"};
    return formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},options);
  }

  function businessDate(value:string){
    return formatRegionalCalendarDate(value,location?.country,{dateStyle:"medium"});
  }

  function changeTab(next:CashTab){
    setTab(next);
    router.replace(`${pageRoutes.cash}?tab=${next}`,{scroll:false});
    setQ("");
    setStatus("");
    setPage(1);
    if(next==="history")void qc.invalidateQueries({queryKey:["cash-shifts"]});
  }

  const headerAction=tab==="registers"&&canManageRegisters&&registerItems.length>0
    ?<Button icon="plus" onClick={openNewRegister}>Registrar caja</Button>
    :undefined;

  const tabItems:TabItem<CashTab>[]=[
    {value:"registers",label:"Cajas",icon:"sales",...(registerItems.length?{count:registerItems.length}:{})},
    {value:"history",label:"Turnos",icon:"clock"},
    {value:"payments",label:"Pagos detectados",icon:"wallet"},
    ...(showExpenses?[{value:"expenses" as const,label:"Gastos",icon:"receipt" as const}]:[]),
    ...(modules?.personal&&(can("personnel.pay")||can("personnel.approve"))?[{value:"outflows" as const,label:"Egresos",icon:"wallet" as const}]:[]),
  ];
  const tabsBar=(action?:ReactNode)=><TabsBar action={action}>
      <Tabs label="Caja y turnos" value={tab} onChange={changeTab} items={tabItems}/>
    </TabsBar>;

  return <div className="cash-page">
    <PageHeader
      title="Caja y turnos"
      description="Controla las cajas del local, sus turnos y el efectivo esperado en tiempo real."
    />

    {tab==="expenses"?(can("expenses.read")?<ExpensesPanel renderTabsBar={tabsBar}/>:<>{tabsBar()}<section className="panel standardized-management cash-panel"><h2 className="attendance-section-title">Pago de personal</h2><PersonnelPanel kind="habitual"/></section></>):<>{tabsBar(headerAction)}

    <section className="panel standardized-management cash-panel">

      {tab==="outflows"?<><h2 className="attendance-section-title">Pago de jornal</h2><PersonnelPanel kind="eventual"/></>:tab==="payments"
        ?<><h2 className="sr-only">Pagos detectados</h2><PayNotificationsPanel dateTime={dateTime}/></>
        :tab==="registers"
        ?<><h2 className="sr-only">Cajas</h2><CashRegisters
          items={registerItems}
          loading={registers.isLoading}
          error={registers.isError?registers.error.message:null}
          canManage={canManage}
          canManageRegisters={canManageRegisters}
          currentUserId={user?.id}
          money={money}
          dateTime={dateTime}
          businessDate={businessDate}
          retry={()=>registers.refetch()}
          create={openNewRegister}
          edit={openEditRegister}
          toggleStatus={item=>{if(canManageRegisters)setRegisterStatusTarget(item)}}
          start={setShiftTarget}
          view={shift=>setDetailId(shift.id)}
          movement={(shift,type)=>setMovementTarget({shift,type})}
          cashExpenses={cashExpenses}
          team={setTeamTarget}
          operation={setOperationTarget}
          close={shift=>{if(canCloseCashShift(shift,user?.id,canManage))setCloseTarget(shift)}}
        /></>
        :<section className="cash-history">
          <h2 className="sr-only">Turnos</h2>
          <div className="cash-history-toolbar">
            <SearchField value={q} onChange={event=>{setQ(event.target.value);setPage(1)}} placeholder="Buscar por caja o persona…" label="Buscar turnos por caja o persona"/>
            <Select chip aria-label="Filtrar turnos" value={status} onChange={event=>{setStatus(event.target.value);setPage(1)}}>
              <option value="">Todos los turnos</option>
              <option value="open">Abiertos</option>
              <option value="closed">Cerrados</option>
            </Select>
            <p><Icon name="lock" size={14}/>Los turnos cerrados conservan su arqueo y trazabilidad.</p>
          </div>

          {history.isLoading?<TableSkeleton columns={historyColumns} rows={6} label="Cargando turnos"/>
          :history.isError?<ErrorState title="No pudimos cargar los turnos" text={history.error.message} onRetry={()=>void history.refetch()}/>
          :!historyItems.length?<EmptyState icon={q||status?"search":"clock"} title={q||status?"Sin coincidencias":"Aún no hay turnos registrados"} text={q||status?"Ajusta la búsqueda o el filtro.":"Cuando una caja cierre su primer turno aparecerá aquí para consulta."}/>
          :<DataTable label="Historial de turnos de caja" containerClassName="hover-scroll cash-history-table">
            <thead><tr>{historyColumns.map((column,index)=><th className={index>=5&&index<=7?"cash-history-amount":undefined} scope="col" key={column}>{column}</th>)}</tr></thead>
            <tbody>{historyItems.map((item,index)=>{
              const closed=item.status==="closed";
              const expected=recordedAmount(closed?item.closingExpectedAmount:item.expectedVisible?item.expectedAmount:null);
              const counted=closed?recordedAmount(item.closingCountedAmount):null;
              const variance=closed?recordedAmount(item.varianceAmount):null;
              const attribution=cashShiftAttribution(item);
              return <tr className={index%2?"alternate":""} key={item.id}>
                <td>{item.cashRegisterName}<small>{item.movementCount} {item.movementCount===1?"movimiento":"movimientos"}</small></td>
                <td>{businessDate(item.businessDate)}</td>
                <td className="cash-attribution"><span>{attribution.name}</span><small>{attribution.label}</small></td>
                <td><time dateTime={item.openedAt}>{dateTime(item.openedAt)}</time></td>
                <td>{item.closedAt?<time dateTime={item.closedAt}>{dateTime(item.closedAt)}</time>:"—"}</td>
                <td className="cash-history-amount">{!closed&&!item.expectedVisible?<span className="cash-neutral">Cierre ciego</span>:expected===null?<span className="cash-neutral">Sin registro</span>:money(expected)}</td>
                <td className="cash-history-amount">{!closed?"—":counted===null?<span className="cash-neutral">Sin registro</span>:money(counted)}</td>
                <td className="cash-history-amount">{!closed?<span className="cash-neutral">Pendiente</span>:variance===null?<span className="cash-neutral">Sin registro</span>:<>
                  <Status tone={variance===0?"green":variance>0?"blue":"red"}>{variance===0?"Cuadrado":variance>0?"Sobrante":"Faltante"}</Status>
                  {variance!==0&&<small>{money(Math.abs(variance))}</small>}
                </>}</td>
                <td><Status tone={item.status==="open"?"green":"gray"}>{item.status==="open"?"Abierto":"Cerrado"}</Status></td>
                <td><div className="table-actions"><RowActionButton action="view" label={`Ver turno de ${item.cashRegisterName} del ${businessDate(item.businessDate)}`} onClick={()=>setDetailId(item.id)}/></div></td>
              </tr>;
            })}</tbody>
          </DataTable>}

          {!history.isLoading&&!history.isError&&<Pagination page={page} size={size} total={history.data?.total??0} onPage={setPage} onSize={value=>{setSize(value);setPage(1)}}/>}
        </section>
      }
    </section></>}

    {registerDialog&&canManageRegisters&&<CashRegisterDialog initial={registerEditTarget} busy={saveRegister.isPending} close={()=>{setRegisterDialog(false);setRegisterEditTarget(null)}} save={draft=>{if(canManageRegisters)saveRegister.mutate({target:registerEditTarget,draft})}}/>}
    {shiftTarget&&<OpenCashShiftDialog cashRegister={shiftTarget} busy={startShift.isPending} close={()=>setShiftTarget(null)} save={(draft,key)=>startShift.mutate({cashRegisterId:shiftTarget.id,draft,key})}/>}
    {movementTarget&&<CashMovementDialog type={movementTarget.type} asExpense={cashExpenses} busy={movement.isPending} close={()=>setMovementTarget(null)} save={(draft,key)=>movement.mutate({shiftId:movementTarget.shift.id,draft,key})}/>}
    {closeTarget&&canCloseCashShift(closeTarget,user?.id,canManage)&&<CashClosingDialog referenceError={detail.error?.message} retryReference={()=>void detail.refetch()} shift={currentShift(closeTarget)} busy={closeShiftMutation.isPending} currency={settings.currency} formatMoney={money} close={()=>setCloseTarget(null)} save={async(draft,key)=>{if(!canCloseCashShift(currentShift(closeTarget),user?.id,canManage))return;try{await closeShiftMutation.mutateAsync({shiftId:closeTarget.id,draft,key});}catch{/* onError reports the API response. */}}}/>}
    {reportId&&<CashReportDialog shiftId={reportId} close={()=>setReportId(null)}/>}
    {teamTarget&&<CashTeamDialog
      shift={currentShift(teamTarget)}
      users={teamUsers.data?.items??[]}
      options={userOptions.data?.items??[]}
      loading={teamUsers.isLoading||userOptions.isLoading}
      error={detail.error?.message||teamUsers.error?.message||userOptions.error?.message}
      retrying={detail.isFetching||teamUsers.isFetching||userOptions.isFetching}
      retry={()=>{void detail.refetch();void teamUsers.refetch();void userOptions.refetch()}}
      busyUserId={assignUser.isPending?assignUser.variables?.userId??null:unassignUser.isPending?unassignUser.variables?.userId??null:null}
      close={()=>setTeamTarget(null)}
      assign={userId=>assignUser.mutate({shiftId:teamTarget.id,userId})}
      unassign={userId=>unassignUser.mutate({shiftId:teamTarget.id,userId})}
    />}
    {operationTarget&&<CashOperationDialog
      referenceError={detail.error?.message} retryReference={()=>void detail.refetch()}
      shift={currentShift(operationTarget)}
      registers={registerItems}
      busy={cashOperation.isPending}
      close={()=>setOperationTarget(null)}
      save={(draft,key)=>cashOperation.mutate({shiftId:operationTarget.id,draft,key})}
    />}
    {detailId&&(detail.isLoading
      ?<RemoteModalSkeleton className="cash-detail-modal" label="Cargando turno de caja" rows={6} title="Detalle del turno" close={()=>setDetailId(null)}/>
      :detail.isError
        ?<CashDetailError message={detail.error.message} retrying={detail.isFetching} retry={()=>void detail.refetch()} close={()=>setDetailId(null)}/>
        :detail.data&&<CashShiftDetailDialog shift={detail.data} formatMoney={money} formatDateTime={dateTime} formatBusinessDate={businessDate} close={()=>setDetailId(null)} viewReport={()=>{setDetailId(null);setReportId(detailId);}}/>)}

    <ConfirmDialog
      open={Boolean(registerStatusTarget)&&canManageRegisters}
      title={registerStatusTarget?.active?"Desactivar caja":"Activar caja"}
      description={registerStatusTarget?.active
        ?"“"+(registerStatusTarget?.name??"")+"” dejará de admitir nuevos turnos. Su historial se conservará."
        :"“"+(registerStatusTarget?.name??"")+"” volverá a estar disponible para iniciar turnos."}
      tone={registerStatusTarget?.active?"danger":"success"}
      confirmLabel={registerStatusTarget?.active?"Desactivar":"Activar"}
      pending={toggleRegister.isPending}
      onCancel={()=>setRegisterStatusTarget(null)}
      onConfirm={()=>canManageRegisters&&registerStatusTarget&&toggleRegister.mutate(registerStatusTarget)}
    />
  </div>;
}

function CashRegisters({items,loading,error,canManage,canManageRegisters,currentUserId,money,dateTime,businessDate,retry,create,edit,toggleStatus,start,view,movement,team,operation,close,cashExpenses}:{cashExpenses:boolean;items:CashRegister[];loading:boolean;error:string|null;canManage:boolean;canManageRegisters:boolean;currentUserId?:string;money:(value:number)=>string;dateTime:(value:string)=>string;businessDate:(value:string)=>string;retry:()=>void;create:()=>void;edit:(item:CashRegister)=>void;toggleStatus:(item:CashRegister)=>void;start:(item:CashRegister)=>void;view:(shift:CashShift)=>void;movement:(shift:CashShift,type:CashMovementType)=>void;team:(shift:CashShift)=>void;operation:(shift:CashShift)=>void;close:(shift:CashShift)=>void}){
  if(loading)return <CashRegistersSkeleton/>;
  if(error)return <ErrorState title="No pudimos cargar las cajas" text={error} onRetry={retry}/>;
  if(!items.length)return <EmptyState
    icon="sales"
    title="Aún no hay cajas registradas"
    text={canManageRegisters?"Registra la primera caja del local. Luego podrás iniciar turnos, controlar el efectivo y cerrar con arqueo.":"Pide al administrador que registre una caja para este local. Luego podrás abrir tu turno."}
    action={canManageRegisters?<Button icon="plus" onClick={create}>Registrar caja</Button>:undefined}
  />;

  const active=items.filter(item=>item.active);
  const open=active.filter(item=>item.openShift);
  const visibleOpen=open.filter(item=>item.openShift?.detailsVisible!==false);
  const restricted=visibleOpen.length!==open.length;
  const hiddenExpected=visibleOpen.some(item=>!item.openShift?.expectedVisible);
  const expected=visibleOpen.reduce((sum,item)=>sum+(item.openShift?.expectedVisible?Number(item.openShift.expectedAmount):0),0);

  // Resumen como «Registrar lote preparado» (opción A, 2026-12-05): una ficha de color por cifra.
  return <div className="cash-registers-workspace">
    <SummaryTiles className="cash-overview" label="Resumen operativo de cajas" items={[
      {key:"active",label:"Cajas activas",value:active.length,icon:"register",tone:"neutral"},
      {key:"open",label:"Turnos abiertos",value:open.length,icon:"clock",tone:"brand"},
      {key:"expected",label:restricted?"Efectivo de tu turno":"Efectivo esperado",value:restricted&&!visibleOpen.length?"—":hiddenExpected?"Cierre ciego":money(expected),icon:"cash",tone:"primary"},
    ]}/>

    <div className="cash-registers-heading"><h2>Cajas del local</h2><span><Icon name="refresh" size={14}/>Actualización automática</span></div>

    <div className="cash-registers-grid">{items.map(item=>{
      const shift=item.openShift;
      const otherMethods=shift?.otherMethods??[];
      const statusLabel=!item.active?"Inactiva":shift?"Turno abierto":"Disponible";
      const statusTone=!item.active?"gray":shift?"green":"blue";
      const cardClass="cash-register-card"+(!item.active?" inactive":shift?" open":"");
      const flow:SummaryTile[]=shift?[
        {key:"opening",label:"Fondo inicial",value:money(Number(shift.openingAmount)),icon:"wallet",tone:"sky"},
        {key:"income",label:"Ingresos",value:"+ "+money(Number(shift.incomeAmount)),icon:"plus",tone:"brand"},
        {key:"expense",label:"Egresos",value:"− "+money(Number(shift.expenseAmount)),icon:"minus",tone:"danger"},
        ...(otherMethods.length?[{key:"digital",label:"Pagos digitales",value:"+ "+money(otherMethods.reduce((sum,method)=>sum+Number(method.amount),0)),icon:"payment" as const,tone:"purple" as const}]:[]),
        ...(otherMethods.length&&shift.totalAmount?[{key:"total",label:"Total del turno",value:money(Number(shift.totalAmount)),icon:"ledger" as const,tone:"neutral" as const}]:[]),
        {key:"expected",label:"Efectivo esperado",value:money(Number(shift.expectedAmount)),icon:"cash",tone:"primary"},
      ]:[];
      return <article className={cardClass} key={item.id}>
        {/* Cabecera como la sección vivid de «Registrar lote preparado»: icono sólido de 32 px, título 16 px y línea fina. */}
        <header>
          <IconTile name="register" tone={item.active?"primary":"neutral"} appearance={item.active?"vivid":"soft"}/>
          <div className="cash-register-name"><h3>{item.name}</h3>{shift&&<dl className="cash-register-meta">
            <div><dt>Apertura</dt><dd><time dateTime={shift.openedAt}>{dateTime(shift.openedAt)}</time></dd></div>
            <div><dt>Día operativo</dt><dd>{businessDate(shift.businessDate)}</dd></div>
          </dl>}</div>
          <div className="cash-register-header-actions">
            <Status tone={statusTone}>{statusLabel}</Status>
            {canManageRegisters&&<div className="cash-register-admin">
              <RowActionButton action="edit" label={`Editar caja ${item.name}`} onClick={()=>edit(item)}/>
              <RowActionButton action={item.active?"deactivate":"activate"} stateLabel={`Estado de ${item.name}`} label={item.active&&shift?"Cierra el turno antes de desactivar":undefined} disabled={Boolean(item.active&&shift)} onClick={()=>toggleStatus(item)}/>
            </div>}
          </div>
        </header>

        {shift?<>
          <div className="cash-register-content">
          <section className="cash-register-live">
            <div className="cash-register-person">
              <span className="cash-register-avatar" aria-hidden="true">{initials(cashShiftAttribution(shift).name)}</span>
              <div><b><span className="sr-only">Cajero: </span>{cashShiftAttribution(shift).name}</b>{shift.detailsVisible!==false&&<small>{shift.activeUserNames?.length?"Equipo: "+cashShiftTeamName(shift):cashShiftTeamName(shift)} · {shift.movementCount} {shift.movementCount===1?"movimiento":"movimientos"}</small>}</div>
            </div>
          </section>
          {shift.detailsVisible===false?<div className="cash-register-blind"><Icon name="lock" size={14}/><span>Este turno está a cargo de otro cajero.</span></div>
          :shift.expectedVisible?<SummaryTiles className="cash-register-flow" label="Efectivo del turno" items={flow}/>
          :<div className="cash-register-blind"><Icon name="lock" size={14}/><span>El detalle de efectivo está oculto hasta cerrar el turno.</span></div>}
          </div>
          {shift.detailsVisible!==false&&<>
          <footer>
            <div className="cash-register-tools">
              <Button kind="secondary" icon="eye" aria-label={`Ver turno de ${item.name}`} onClick={()=>view(shift)}>Ver turno</Button>
              {canManage&&<>
                <IconButton icon="users" label="Equipo del turno" onClick={()=>team(shift)}/>
                <IconButton icon="share" label="Operaciones de caja" onClick={()=>operation(shift)}/>
              </>}
            </div>
            {canManage&&<div className="cash-register-actions">
              <Button kind="secondary" icon="plus" onClick={()=>movement(shift,"income")}>Ingreso</Button>
              <Button kind="secondary" icon="minus" onClick={()=>movement(shift,"expense")}>{cashExpenses?"Gasto":"Egreso"}</Button>
              {canCloseCashShift(shift,currentUserId,canManage)&&<Button kind="danger-outline" icon="lock" onClick={()=>close(shift)}>Cerrar turno</Button>}
            </div>}
          </footer>
          </>}
        </>:<div className="cash-register-idle">
          <span><Icon name={item.active?"clock":"power"} size={20}/></span>
          <div><b>{item.active?"Sin turno activo":"Caja desactivada"}</b><p>{item.active?"Inicia un turno para registrar fondo, movimientos y arqueo.":"Actívala cuando vuelva a utilizarse en el local."}</p></div>
          {canManage&&item.active&&<Button icon="clock" onClick={()=>start(item)}>Iniciar turno</Button>}
        </div>}
      </article>;
    })}</div>
  </div>;
}

/** Iniciales del cajero para el avatar de la ficha (patrón de Dinely). */
function initials(name:string){return name.trim().split(/\s+/).slice(0,2).map(part=>part.charAt(0)).join("").toUpperCase()}

/** Skeleton con la forma final: resumen operativo y tarjetas de caja con identidad, estado y acción. */
function CashRegistersSkeleton(){return <div className="cash-registers-workspace" role="status" aria-busy="true" aria-label="Cargando cajas">
  <div className="cash-overview cash-overview-skeleton" aria-hidden="true">{Array.from({length:3},(_,index)=><div className="cash-sk-tile" key={index}><Skeleton className="cash-sk-icon"/><span className="cash-sk-lines"><Skeleton className="cash-sk-line short"/><Skeleton className="cash-sk-value"/></span></div>)}</div>
  <div className="cash-registers-grid" aria-hidden="true">{Array.from({length:4},(_,index)=><article className="cash-register-card" key={index}>
    <header><div className="cash-register-name"><span className="cash-sk-lines"><Skeleton className="cash-sk-line short"/><Skeleton className="cash-sk-line"/></span></div><Skeleton className="cash-sk-pill"/></header>
    <div className="cash-register-idle"><Skeleton className="cash-sk-icon"/><span className="cash-sk-lines"><Skeleton className="cash-sk-line short"/><Skeleton className="cash-sk-line"/><Skeleton className="cash-sk-line"/></span><Skeleton className="cash-sk-action"/></div>
  </article>)}</div>
</div>}

function CashDetailError({message,retrying,retry,close}:{message:string;retrying:boolean;retry:()=>void;close:()=>void}){return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal cash-detail-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="cash-detail-error-title"><ModalHeader title="Detalle no disponible" titleId="cash-detail-error-title" onClose={close} closeLabel="Cerrar"/><ErrorState title="No pudimos cargar el detalle" text={message} retrying={retrying} onRetry={retry}/></Dialog></div>}
