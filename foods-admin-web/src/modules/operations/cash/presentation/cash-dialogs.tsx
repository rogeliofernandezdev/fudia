"use client";
import {Dialog} from "@/design-system/dialog";
import {cashShiftAttribution,cashShiftTeamName} from "../domain/shift-attribution";
import {useRef,useState} from "react";
import dynamic from "next/dynamic";
import type {TipWorkspace} from "../../tips";
import {CashReportContent} from "./cash-report-content";
import {useForm,useWatch} from "react-hook-form";
import {Button,EmptyState,ErrorState,FormField,Icon,Input,MoneyInput,Select,Skeleton,Status,Textarea,ModalHeader,ModalFooter,ModalWorkspace,DetailHero,DetailContact,DetailFacts,IconTile,SummaryTiles,type IconName} from "@/design-system";
import {useQuery} from "@tanstack/react-query";
import {listCashExpenseCategories} from "../infrastructure/cash-api";
import {cashExpenseResolver,cashMovementResolver,cashRegisterResolver,closeCashShiftResolver,openCashShiftResolver} from "../domain/cash-schema";
import {newOperationKey} from "@/shared/api/idempotency";
import {useSettings} from "@/providers/settings-context";
import type {CashMovementDraft,CashMovementType,CashRegister,CashRegisterDraft,CashShift,CashShiftReport,CloseCashShiftDraft,OpenCashShiftDraft} from "../domain/types";

// El reparto de propinas usa react-select: se descarga al cerrar un turno con propinas,
// no con la página de Caja.
const TipClosingSection=dynamic(()=>import("../../tips").then(module=>module.TipClosingSection),{ssr:false,loading:()=><Skeleton height="var(--size-48)"/>});

export function CashRegisterDialog({initial,busy,close,save}:{initial?:CashRegister|null;busy:boolean;close:()=>void;save:(draft:CashRegisterDraft)=>void}){
  const editing=Boolean(initial);
  const{register,handleSubmit,formState:{errors}}=useForm<CashRegisterDraft>({
    defaultValues:{name:initial?.name??"",blindClose:initial?.blindClose??false},
    resolver:cashRegisterResolver,
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal cash-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="cash-register-title" aria-busy={busy}>

    <ModalHeader title={editing?"Editar caja":"Registrar caja"} titleId="cash-register-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
    <form onSubmit={handleSubmit(save)} noValidate inert={busy}>
      <div className="cash-dialog-body">
        <p className="cash-dialog-intro">{editing?"Actualiza el nombre operativo de la caja. Su historial y turnos se conservarán.":"Crea una caja del local. Luego podrás iniciar y cerrar turnos sobre esta caja sin perder su historial."}</p>
        <FormField label="Nombre de la caja" icon="register" error={errors.name?.message}>
          <Input autoFocus maxLength={80} {...register("name")} placeholder="Ej. Caja principal"/>
        </FormField>
        <label className="switch-row cash-blind-switch">
          <input type="checkbox" {...register("blindClose")}/>
          <span/>
          <b>Cierre ciego<small>El cajero contará el efectivo sin ver el saldo esperado. Supervisores con permiso sí podrán consultarlo.</small></b>
        </label>
      </div>
      <ModalFooter><Button type="button" kind="ghost" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" disabled={busy} loading={busy}>{busy?"Guardando…":"Guardar"}</Button></ModalFooter>
    </form>
  </Dialog></div>;
}

export function OpenCashShiftDialog({cashRegister,busy,close,save}:{cashRegister:CashRegister;busy:boolean;close:()=>void;save:(draft:OpenCashShiftDraft,operationKey:string)=>void}){
  // Clave del intento de apertura: un reintento tras timeout recupera el turno ya iniciado.
  const[operationKey]=useState(()=>newOperationKey());
  const currency=useSettings();
  const{register,handleSubmit,formState:{errors}}=useForm<OpenCashShiftDraft>({
    defaultValues:{openingAmount:"0",note:""},
    resolver:openCashShiftResolver,
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal cash-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="cash-open-title" aria-busy={busy}>

    <ModalHeader title={<>{"Iniciar turno"} · {cashRegister.name}</>} titleId="cash-open-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
    <form onSubmit={handleSubmit(draft=>save(draft,operationKey))} noValidate inert={busy}>
      <div className="cash-dialog-body">
        <p className="cash-dialog-intro">Estás iniciando un turno en <b>{cashRegister.name}</b>. Registra el efectivo inicial que quedará como base del arqueo.</p>
        <FormField className="cash-amount" label="Fondo inicial" error={errors.openingAmount?.message}>
          <MoneyInput autoFocus symbol={currency.currencySymbol} position={currency.currencyPosition} {...register("openingAmount")} aria-invalid={Boolean(errors.openingAmount)} placeholder="0.00"/>
        </FormField>
        <FormField label="Observación" optional error={errors.note?.message}>
          <Textarea rows={3} maxLength={240} {...register("note")} placeholder="Ej. Fondo recibido del turno anterior"/>
        </FormField>
      </div>
      <ModalFooter><Button type="button" kind="ghost" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" disabled={busy} loading={busy}>{busy?"Iniciando…":"Iniciar turno"}</Button></ModalFooter>
    </form>
  </Dialog></div>;
}

export function CashMovementDialog({type,asExpense=false,busy,close,save}:{type:CashMovementType;asExpense?:boolean;busy:boolean;close:()=>void;save:(draft:CashMovementDraft,operationKey:string)=>void}){
  // La clave vive en el wrapper: estable para ambos formularios mientras el
  // intento está abierto, de modo que un reintento recupera el movimiento confirmado.
  const[operationKey]=useState(()=>newOperationKey());
  const saveWithKey=(draft:CashMovementDraft)=>save(draft,operationKey);
  return type==="expense"&&asExpense
    ?<CashExpenseDialog busy={busy} close={close} save={saveWithKey}/>
    :<CashManualMovementDialog type={type} busy={busy} close={close} save={saveWithKey}/>;
}

function CashManualMovementDialog({type,busy,close,save}:{type:CashMovementType;busy:boolean;close:()=>void;save:(draft:CashMovementDraft)=>void}){
  const isIncome=type==="income";
  const currency=useSettings();
  const{register,handleSubmit,formState:{errors}}=useForm<CashMovementDraft>({
    defaultValues:{movementType:type,amount:"",reason:"",note:"",categoryId:""},
    resolver:cashMovementResolver,
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal cash-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="cash-movement-title" aria-busy={busy}>

    <ModalHeader title={isIncome?"Registrar ingreso":"Registrar egreso"} titleId="cash-movement-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
    <form onSubmit={handleSubmit(save)} noValidate inert={busy}>
      <input type="hidden" {...register("movementType")}/>
      <div className="cash-dialog-body">
        <p className="cash-dialog-intro">{isIncome?"Registra efectivo que entra a la caja fuera de un cobro de venta.":"Registra efectivo que sale de caja y deja el motivo trazable."}</p>
        <FormField className="cash-amount" label="Monto" error={errors.amount?.message}>
          <MoneyInput autoFocus symbol={currency.currencySymbol} position={currency.currencyPosition} {...register("amount")} aria-invalid={Boolean(errors.amount)} placeholder="0.00"/>
        </FormField>
        <FormField label="Motivo" error={errors.reason?.message}>
          <Input maxLength={120} {...register("reason")} placeholder={isIncome?"Ej. Reposición de fondo":"Ej. Compra menor o retiro"}/>
        </FormField>
        <FormField label="Observación" optional error={errors.note?.message}>
          <Textarea rows={3} maxLength={240} {...register("note")} placeholder="Referencia o detalle adicional"/>
        </FormField>
      </div>
      <ModalFooter><Button type="button" kind="ghost" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" disabled={busy} loading={busy}>{busy?"Guardando…":isIncome?"Registrar ingreso":"Registrar egreso"}</Button></ModalFooter>
    </form>
  </Dialog></div>;
}

export function CloseCashShiftDialog({shift,report,tipWorkspace,busy,currency,formatMoney,close,save,referenceError,retryReference}:{referenceError?:string;retryReference?:()=>void;shift:CashShift;report?:CashShiftReport;tipWorkspace?:TipWorkspace;busy:boolean;currency:string;formatMoney:(value:number)=>string;close:()=>void;save:(draft:CloseCashShiftDraft,operationKey:string)=>void|Promise<void>}){
  const blind=shift.blindClose&&!shift.expectedVisible;
  const expected=Number(shift.expectedAmount||0);
  const[openedExpected]=useState(shift.expectedAmount);
  const closed=shift.status!=="open";
  const denominations=denominationsForCurrency(currency);
  const money=useSettings();
  const[byDenomination,setByDenomination]=useState(false);
  const sending=useRef(false);
  // Clave del intento de cierre: reintenta sin duplicar el arqueo si la respuesta se pierde.
  const[operationKey]=useState(()=>newOperationKey());
  const{control,register,handleSubmit,setValue,setError,formState:{errors}}=useForm<CloseCashShiftDraft>({
    defaultValues:{
      countedAmount:shift.expectedVisible&&Number.isFinite(expected)?expected.toFixed(2):"",
      note:"",
      counts:denominations.map(value=>({denomination:String(value),quantity:""})),
    },
    resolver:closeCashShiftResolver,
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  const tipPayout=useWatch({control,name:"tipPayout"});
  const countedValue=useWatch({control,name:"countedAmount"})??"";
  const countLines=useWatch({control,name:"counts"})??[];
  const denominationTotal=countLines.reduce((sum,line)=>sum+(Number(line.denomination)||0)*(Number(line.quantity)||0),0);
  const counted=byDenomination?denominationTotal:Number(countedValue);
  const difference=Number.isFinite(counted)?counted-expected:0;
  const differenceTone=Math.abs(difference)<.005?"balanced":difference>0?"positive":"negative";

  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal cash-modal cash-close-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="cash-close-title" aria-busy={busy}>

    <ModalHeader title={<>{"Cerrar turno"} · {shift.cashRegisterName}</>} titleId="cash-close-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
    <form onSubmit={event=>event.preventDefault()} onKeyDown={event=>{if(event.key==="Enter"&&(event.target as HTMLElement).tagName==="INPUT")event.preventDefault();}} noValidate inert={busy}>
      <div className="cash-dialog-body">
        {referenceError&&<ErrorState title="No pudimos actualizar el cierre" text={referenceError} onRetry={retryReference}/>}
        {closed&&<p role="status" className="form-help">Este turno ya está cerrado. Tu conteo se conserva como referencia.</p>}
        {report&&<CashReportContent report={report} showTips={false} showCashAmounts={false}/>}
        {!blind&&!busy&&openedExpected!==shift.expectedAmount&&<p role="status" className="form-help">El efectivo esperado cambió mientras revisabas el cierre. Tu conteo se conserva; revisa la diferencia antes de confirmar.</p>}
        {blind
          ?<div className="cash-blind-close-note"><Icon name="lock" size={16}/><span><b>Cierre ciego activo</b><small>Cuenta el efectivo sin consultar el saldo esperado. La diferencia se calculará al confirmar.</small></span></div>
          :<section className="cash-close-summary" aria-label="Efectivo esperado del turno">
            <div><span>Fondo inicial</span><b>{formatMoney(Number(shift.openingAmount))}</b></div>
            <div className="income"><span>Ingresos</span><b>+ {formatMoney(Number(shift.incomeAmount))}</b></div>
            <div className="expense"><span>Egresos</span><b>− {formatMoney(Number(shift.expenseAmount))}</b></div>
            <div className="expected"><small>Efectivo esperado</small><strong>{formatMoney(expected)}</strong></div>
          </section>}

        {tipWorkspace&&<TipClosingSection workspace={tipWorkspace} value={tipPayout} onChange={value=>setValue("tipPayout",value,{shouldValidate:Boolean(errors.tipPayout)})} busy={busy} error={errors.tipPayout?.message} formatMoney={formatMoney}/>}
        <div className="cash-field-group">
        <p className="cash-field-label" id="cash-count-mode-label">Conteo de efectivo</p>
        <div className="cash-segmented" role="radiogroup" aria-labelledby="cash-count-mode-label">
          <label><input type="radio" name="cash-count-mode" checked={!byDenomination} onChange={()=>setByDenomination(false)}/><span>Monto total</span></label>
          <label><input type="radio" name="cash-count-mode" checked={byDenomination} onChange={()=>setByDenomination(true)}/><span>Por denominaciones</span></label>
        </div>
        </div>

        {!byDenomination?<FormField className="cash-amount" label="Efectivo contado" help="Cuenta únicamente el efectivo de la operación. Mantén las propinas separadas de este conteo." error={errors.countedAmount?.message}>
          <MoneyInput autoFocus symbol={money.currencySymbol} position={money.currencyPosition} {...register("countedAmount")} aria-invalid={Boolean(errors.countedAmount)} placeholder="0.00"/>
        </FormField>:<section className="cash-denomination-count">
          <header><div><small>Conteo</small><b>Billetes y monedas</b></div><strong>{formatMoney(denominationTotal)}</strong></header>
          <div>{denominations.map((value,index)=><label key={value}>
            <span>{formatMoney(value)}</span>
            <input type="hidden" {...register(`counts.${index}.denomination`)}/>
            <Input type="number" min="0" step="1" inputMode="numeric" {...register(`counts.${index}.quantity`)} placeholder="0"/>
            <b>{formatMoney(value*(Number(countLines[index]?.quantity)||0))}</b>
          </label>)}</div>
          {errors.countedAmount?.message&&<small className="field-error" role="alert">{errors.countedAmount.message}</small>}
        </section>}

        {!blind&&Number.isFinite(counted)&&counted>=0&&<p className={"cash-close-difference "+differenceTone} role="status" aria-live="polite"><span>Diferencia</span><b><Status tone={differenceTone==="balanced"?"green":differenceTone==="positive"?"blue":"red"}>{differenceTone==="balanced"?"Caja cuadrada":differenceTone==="positive"?"Sobrante":"Faltante"}</Status><strong>{difference>0?"+":""}{formatMoney(difference)}</strong></b></p>}

        {/* Un solo campo: sin título de sección que repita su etiqueta. */}
        <FormField label="Observación" optional error={errors.note?.message}>
          <Textarea rows={3} maxLength={240} {...register("note")} placeholder="Explica cualquier diferencia si corresponde"/>
        </FormField>
        <p className="cash-close-warning"><Icon name="alert" size={14}/>Al cerrar el turno ya no se podrán registrar nuevos movimientos.</p>
      </div>
      <ModalFooter><Button type="button" kind="ghost" onClick={close} disabled={busy}>Cancelar</Button><Button type="button" icon="lock" disabled={busy||closed||Boolean(referenceError)} onClick={()=>{if(busy||closed||referenceError||sending.current)return;sending.current=true;if(byDenomination)setValue("countedAmount",denominationTotal.toFixed(2));else setValue("counts",denominations.map(value=>({denomination:String(value),quantity:""})));void handleSubmit(async draft=>{try{if(draft.tipPayout&&Number(draft.tipPayout.amount)>Number(tipWorkspace?.available??0)){setError("tipPayout",{type:"validate",message:"El monto supera las propinas pendientes."});return;}await save({...draft,counts:byDenomination?draft.counts:[]},operationKey);}finally{sending.current=false;}},()=>{sending.current=false;})().catch(()=>{sending.current=false;});}} loading={busy}>{busy?"Cerrando…":"Cerrar turno"}</Button></ModalFooter>
    </form>
  </Dialog></div>;
}

export function CashShiftDetailDialog({shift,formatMoney,formatDateTime,formatBusinessDate,close,viewReport}:{shift:CashShift;formatMoney:(value:number)=>string;formatDateTime:(value:string)=>string;formatBusinessDate:(value:string)=>string;close:()=>void;viewReport?:()=>void}){
  const closed=shift.status==="closed";
  const variance=Number(shift.varianceAmount??0);
  const movements=shift.movements??[];
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal cash-detail-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="cash-detail-title">
    <ModalHeader title="Detalle del turno" titleId="cash-detail-title" onClose={close} closeLabel="Cerrar"/>
    <ModalWorkspace summary={<section className="modal-summary cash-detail-summary" aria-label="Resumen de caja">
      <SummaryTiles className="cash-detail-tiles" label="Resumen de caja" items={[
        {key:"opening",label:"Fondo inicial",value:formatMoney(Number(shift.openingAmount)),icon:"wallet",tone:"sky"},
        {key:"income",label:"Ingresos",value:"+ "+formatMoney(Number(shift.incomeAmount)),icon:"plus",tone:"brand"},
        {key:"expense",label:"Egresos",value:"− "+formatMoney(Number(shift.expenseAmount)),icon:"minus",tone:"danger"},
        {key:"expected",label:"Efectivo esperado",value:formatMoney(Number(shift.closingExpectedAmount??shift.expectedAmount)),icon:"cash",tone:"primary"},
        ...(closed?[
          {key:"counted",label:"Efectivo contado",value:formatMoney(Number(shift.closingCountedAmount??0)),icon:"checklist" as const,tone:"indigo" as const},
          {key:"variance",label:variance===0?"Caja cuadrada":variance>0?"Sobrante":"Faltante",value:(variance>0?"+ ":"")+formatMoney(variance),icon:variance===0?"circleCheck" as const:"alert" as const,tone:variance===0?"brand" as const:variance>0?"sky" as const:"danger" as const},
        ]:[]),
      ]}/>
    </section>}>
    <div className="modal-body cash-detail-body" tabIndex={0} aria-label="Datos y movimientos del turno">
      <DetailHero title={shift.cashRegisterName} status={<Status tone={closed?"gray":"green"}>{closed?"Cerrado":"Abierto"}</Status>} meta={<><Icon name="calendar" size={14}/>Día operativo {formatBusinessDate(shift.businessDate)}</>}/>
      <DetailContact icon="user" name={shift.openedByName||"Sin responsable registrado"} detail={<>{closed?"Abrió el turno":"Cajero"} · <time dateTime={shift.openedAt}>{formatDateTime(shift.openedAt)}</time></>}/>
      <DetailFacts label="Datos del turno" items={[
        {label:"Apertura",value:<time dateTime={shift.openedAt}>{formatDateTime(shift.openedAt)}</time>},
        ...(closed
          ?[{label:"Cerrado por",value:<>{cashShiftAttribution(shift).name}{shift.closedAt&&<small>Cierre: <time dateTime={shift.closedAt}>{formatDateTime(shift.closedAt)}</time></small>}</>}]
          :[{label:"Equipo actual",value:cashShiftTeamName(shift)}]),
      ]}/>
      {(shift.openingNote||shift.closingNote)&&<section className="modal-detail-notes cash-detail-notes"><Icon name="edit" size={16}/><div><h3>Notas del turno</h3>{shift.openingNote&&<p><b>Apertura:</b> {shift.openingNote}</p>}{shift.closingNote&&<p><b>Cierre:</b> {shift.closingNote}</p>}</div></section>}
      <section className="cash-detail-section" aria-labelledby="cash-detail-movements-title">
        <header className="cash-detail-section-head modal-section-rule"><h3 id="cash-detail-movements-title" className="modal-section-title"><IconTile name="ledger" tone="primary" appearance="vivid"/>Movimientos</h3><span>{shift.movementCount} {shift.movementCount===1?"movimiento":"movimientos"}</span></header>
        {movements.length?<ol className="cash-detail-timeline" aria-label="Movimientos del turno">{movements.map(item=><li key={item.id} className={item.movementType}>
          <IconTile className="cash-detail-timeline-dot" name={cashMovementIcon(item.sourceType,item.movementType)} tone={item.movementType==="income"?"brand":"danger"} appearance="vivid"/>
          <div>
            <b>{item.reason}</b>
            <small><time dateTime={item.createdAt}>{formatDateTime(item.createdAt)}</time>{" · "}<span className="sr-only">{item.movementType==="income"?"Ingreso":"Egreso"} · </span>{[cashMovementSourceLabel(item.sourceType),item.createdByName].filter(Boolean).join(" · ")}</small>
            {item.note&&<p>{item.note}</p>}
          </div>
          <span className={"cash-detail-movement-amount "+item.movementType}>{item.movementType==="income"?"+ ":"− "}{formatMoney(Number(item.amount))}</span>
        </li>)}</ol>:<p className="cash-detail-empty">Este turno no registró movimientos.</p>}
      </section>
    </div></ModalWorkspace>
    {viewReport&&(closed||shift.expectedVisible)&&<ModalFooter><Button kind="secondary" icon="eye" onClick={viewReport}>Previsualizar informe</Button></ModalFooter>}
  </Dialog></div>;
}

/**
 * Gasto del turno (módulo `costos`): el egreso de efectivo y el gasto son un solo
 * registro, visible en el turno y en Caja › Gastos.
 */
function CashExpenseDialog({busy,close,save}:{busy:boolean;close:()=>void;save:(draft:CashMovementDraft)=>void}){
  const categories=useQuery({queryKey:["cash-expense-categories"],queryFn:listCashExpenseCategories,staleTime:30000});
  const currency=useSettings();
  const{register,handleSubmit,formState:{errors}}=useForm<CashMovementDraft>({
    defaultValues:{movementType:"expense",amount:"",reason:"",note:"",categoryId:""},
    resolver:cashExpenseResolver,
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  const items=categories.data?.items??[];
  const ready=!categories.isLoading&&!categories.isError&&items.length>0;
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal cash-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="cash-expense-title" aria-busy={busy}>
    <ModalHeader title="Registrar gasto" titleId="cash-expense-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
    <form onSubmit={handleSubmit(save)} noValidate inert={busy}>
      <input type="hidden" {...register("movementType")}/>
      <div className="cash-dialog-body">
        <p className="cash-dialog-intro">Sale del efectivo del turno y queda en Caja › Gastos.</p>
        {categories.isLoading?<div className="cash-expense-skeleton" role="status" aria-busy="true" aria-label="Cargando categorías"><Skeleton width="100%" height="var(--size-44)"/><Skeleton width="100%" height="var(--size-44)"/></div>
        :categories.isError?<ErrorState title="No pudimos cargar las categorías" text={categories.error.message} onRetry={()=>void categories.refetch()} retrying={categories.isFetching}/>
        :!items.length?<EmptyState icon="layers" title="Aún no hay categorías de gastos" text="Un administrador puede crearlas en Caja › Gastos › Categorías."/>
        :<>
          <FormField className="cash-amount" label="Monto" error={errors.amount?.message}>
            <MoneyInput autoFocus symbol={currency.currencySymbol} position={currency.currencyPosition} {...register("amount")} aria-invalid={Boolean(errors.amount)} placeholder="0.00"/>
          </FormField>
          <FormField label="Categoría" error={errors.categoryId?.message}>
            <Select {...register("categoryId")}><option value="">Selecciona una categoría</option>{items.map(item=><option key={item.id} value={item.id}>{item.name}</option>)}</Select>
          </FormField>
          <FormField label="Descripción" error={errors.reason?.message}>
            <Input maxLength={120} {...register("reason")} placeholder="Ej. Balón de gas, verduras, movilidad"/>
          </FormField>
          <FormField label="Observación" optional error={errors.note?.message}>
            <Textarea rows={3} maxLength={240} {...register("note")} placeholder="Referencia o detalle adicional"/>
          </FormField>
        </>}
      </div>
      <ModalFooter><Button type="button" kind="ghost" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" disabled={busy||!ready} loading={busy}>{busy?"Guardando…":"Registrar gasto"}</Button></ModalFooter>
    </form>
  </Dialog></div>;
}

/** Icono del movimiento según su origen, como los hitos de «Progreso del pedido». */
function cashMovementIcon(source:string,type:string):IconName{
  if(source==="cash_sale")return"receipt";
  if(source==="cash_refund"||source==="expense_void"||source==="reservation_deposit_refund")return"undo";
  if(source==="cash_pull")return"arrowUpRight";
  if(source==="deposit")return"arrowDownRight";
  if(source==="transfer_in"||source==="transfer_out")return"transfer";
  if(source==="expense")return"wallet";
  if(source==="reservation_deposit")return"calendarEvent";
  if(source==="adjustment")return"edit";
  return type==="income"?"plus":"minus";
}

function cashMovementSourceLabel(source:string){
  if(source==="cash_sale")return"Venta";
  if(source==="cash_refund")return"Devolución";
  if(source==="cash_pull")return"Retiro";
  if(source==="transfer_in")return"Transferencia entrada";
  if(source==="transfer_out")return"Transferencia salida";
  if(source==="deposit")return"Depósito";
  if(source==="adjustment")return"Ajuste";
  if(source==="expense")return"Gasto";
  if(source==="expense_void")return"Gasto anulado";
  if(source==="reservation_deposit")return"Garantía de reserva";
  if(source==="reservation_deposit_refund")return"Devolución de garantía";
  return"Manual";
}

function denominationsForCurrency(currency:string){
  if(currency==="PEN")return[200,100,50,20,10,5,2,1,.5,.2,.1];
  if(currency==="USD")return[100,50,20,10,5,1,.25,.1,.05,.01];
  if(currency==="EUR")return[200,100,50,20,10,5,2,1,.5,.2,.1,.05,.02,.01];
  return[100,50,20,10,5,1];
}
