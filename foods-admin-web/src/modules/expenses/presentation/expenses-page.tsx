"use client";
import {DataTable} from "@/design-system/data-table";
import {Dialog} from "@/design-system/dialog";
import "./expenses.css";
import {useEffect,useState,type ReactNode} from "react";
import {Controller,useForm} from "react-hook-form";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,ConfirmDialog,EmptyState,ErrorState,FormField,Icon,Input,Pagination,RowActionButton,SearchField,Select,Status,TableSkeleton,Textarea,ModalHeader,ModalFooter,FormSection,Modal,ModalForm,ModalBody,ModalCancel,MoneyInput,Skeleton,DetailHero,DetailContact,DetailFacts} from "@/design-system";
import {useFeedback,useMoney,useSession,useSettings} from "@/providers";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {useIntentKeys} from "@/shared/hooks/use-intent-keys";
import {newOperationKey} from "@/shared/api/idempotency";
import {formatRegionalCalendarDate,formatRegionalDateTime} from "@/shared/i18n/regional-format";
import type {Expense,ExpenseCategory,ExpenseDraft,ExpensePaymentMethod,ExpenseTab} from "../domain/expense";
import {expenseResolver} from "../domain/expense-schema";
import {PaymentMethodPicker,type PaymentMethodOption} from "@/modules/operations/pos";
import {PersonnelLauncher} from "@/modules/attendance";
import {createExpense,listExpenseCategories,listExpensePaymentMethods,listExpenses,saveExpenseCategory,setExpenseCategoryActive,voidExpense} from "../infrastructure/expenses-api";

function todayLocal(){const now=new Date();return new Date(now.getTime()-now.getTimezoneOffset()*60000).toISOString().slice(0,10)}
const emptyDraft=(paymentMethod=""):ExpenseDraft=>({categoryId:"",description:"",amount:"",paymentMethod,businessDate:todayLocal(),reference:"",notes:""});
const expenseColumns=["Fecha","Gasto","Categoría","Medio","Importe","Estado","Acciones"];
const categoryColumns=["Categoría","Estado","Acciones"];

/**
 * Pestaña «Gastos» de Caja (módulo `costos`). Caja pinta su barra de pestañas con
 * las acciones de esta vista; las categorías se administran desde la misma pestaña.
 */
/** La segunda línea de la fecha solo repite la hora si el registro se hizo el mismo día operativo (zona del local). */
function registeredSameDay(createdAt:string,businessDate:string,timeZone?:string){
  try{return new Intl.DateTimeFormat("en-CA",{timeZone,year:"numeric",month:"2-digit",day:"2-digit"}).format(new Date(createdAt))===businessDate.slice(0,10)}catch{return false}
}

export function ExpensesPanel({renderTabsBar}:{renderTabsBar:(action?:ReactNode)=>ReactNode}){
 const qc=useQueryClient();const{notify}=useFeedback();const{can,location}=useSession();const settings=useSettings();const money=useMoney();
 const canManage=can("expenses.manage");const canVoid=can("expenses.void");
 const[tab,setTab]=useState<ExpenseTab>("expenses");const[q,setQ]=useState("");const debouncedQ=useDebouncedValue(q);const[status,setStatus]=useState("");const[categoryId,setCategoryId]=useState("");const[from,setFrom]=useState("");const[to,setTo]=useState("");const[page,setPage]=useState(1);const[size,setSize]=useState(10);
 const[draft,setDraft]=useState<ExpenseDraft|null>(null);const[detail,setDetail]=useState<Expense|null>(null);const[voidTarget,setVoidTarget]=useState<Expense|null>(null);const[categoryDraft,setCategoryDraft]=useState<ExpenseCategory|null|{id:"";name:string;active:true}>(null);const[categoryTarget,setCategoryTarget]=useState<ExpenseCategory|null>(null);
 const expenseList=useQuery({queryKey:["expenses",debouncedQ,categoryId,status,from,to,page,size],queryFn:({signal})=>listExpenses({q:debouncedQ,categoryId,status,from,to,page,pageSize:size},signal),enabled:tab==="expenses",meta:{live:["cash"]}});
 const methods=useQuery({queryKey:["payment-methods","expenses"],queryFn:listExpensePaymentMethods,staleTime:30000,enabled:Boolean(draft)});
 const categories=useQuery({queryKey:["expense-categories","lookup"],queryFn:()=>listExpenseCategories({page:1,pageSize:100}),staleTime:30000});
 const categoryList=useQuery({queryKey:["expense-categories",debouncedQ,status,page,size],queryFn:()=>listExpenseCategories({q:debouncedQ,status,page,pageSize:size}),enabled:tab==="categories"});
 const create=useMutation({mutationFn:({draft,key}:{draft:ExpenseDraft;key:string})=>createExpense(draft,key),onSuccess:item=>{setDraft(null);void qc.invalidateQueries({queryKey:["expenses"]});notify({tone:"success",title:"Gasto registrado",message:item.description+" quedó registrado por "+money(item.amount)+"."})},onError:error=>notify({tone:"danger",title:"No se pudo registrar el gasto",message:error.message})});
 const intents=useIntentKeys();
 const voidMutation=useMutation({mutationFn:(input:{id:string;reason:string})=>voidExpense(input.id,input.reason,intents.keyFor(`void:${input.id}`)),onSuccess:(item,input)=>{intents.settle(`void:${input.id}`);setVoidTarget(null);setDetail(item);void qc.invalidateQueries({queryKey:["expenses"]});notify({tone:"success",title:"Gasto anulado",message:"El registro se conserva con el motivo de anulación."})},onError:error=>notify({tone:"danger",title:"No se pudo anular el gasto",message:error.message})});
 const saveCategory=useMutation({mutationFn:saveExpenseCategory,onSuccess:()=>{setCategoryDraft(null);void qc.invalidateQueries({queryKey:["expense-categories"]});notify({tone:"success",title:"Categoría guardada",message:"El catálogo de gastos quedó actualizado."})},onError:error=>notify({tone:"danger",title:"No se pudo guardar la categoría",message:error.message})});
 const categoryStatus=useMutation({mutationFn:(category:ExpenseCategory)=>setExpenseCategoryActive(category.id,!category.active),onSuccess:()=>{setCategoryTarget(null);void qc.invalidateQueries({queryKey:["expense-categories"]});notify({tone:"success",title:"Estado actualizado",message:"La categoría conserva su historial."})},onError:error=>notify({tone:"danger",title:"No se pudo actualizar la categoría",message:error.message})});
 const activeCategories=(categories.data?.items??[]).filter(item=>item.active);const paymentOptions=expenseList.data?.paymentMethodOptions??[];const items=expenseList.data?.items??[];const categoryItems=categoryList.data?.items??[];
 function changeTab(next:ExpenseTab){setTab(next);setQ("");setStatus("");setCategoryId("");setFrom("");setTo("");setPage(1)}
 const expenseFiltered=Boolean(q||categoryId||status||from||to);const categoryFiltered=Boolean(q||status);const newExpense=()=>setDraft(emptyDraft());const newCategory=()=>setCategoryDraft({id:"",name:"",active:true});
 const headerAction=tab==="expenses"
  ?<><PersonnelLauncher/><Button kind="secondary" icon="layers" onClick={()=>changeTab("categories")}>Categorías</Button>{canManage&&<Button icon="plus" onClick={newExpense}>Nuevo gasto</Button>}</>
  :<><Button kind="secondary" icon="chevronLeft" onClick={()=>changeTab("expenses")}>Gastos</Button>{canManage&&<Button icon="plus" onClick={newCategory}>Nueva categoría</Button>}</>;
 return <>
  {renderTabsBar(headerAction)}
  <section className="panel standardized-management expenses-panel">
   {tab==="expenses"?<>
    <div className="toolbar expenses-toolbar">
     <SearchField value={q} onChange={e=>{setQ(e.target.value);setPage(1)}} placeholder="Buscar descripción, categoría o referencia…" label="Buscar gastos"/>
     <Select chip aria-label="Filtrar por categoría" value={categoryId} onChange={e=>{setCategoryId(e.target.value);setPage(1)}}><option value="">Todas las categorías</option>{(categories.data?.items??[]).map(c=><option value={c.id} key={c.id}>{c.name}{c.active?"":" · Inactiva"}</option>)}</Select>
     <Select chip aria-label="Filtrar por estado" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="">Todos los estados</option><option value="active">Vigentes</option><option value="void">Anulados</option></Select>
     <label className="ds-input-shell expenses-date"><span>Desde</span><Input type="date" value={from} onChange={e=>{setFrom(e.target.value);setPage(1)}}/></label><label className="ds-input-shell expenses-date"><span>Hasta</span><Input type="date" value={to} onChange={e=>{setTo(e.target.value);setPage(1)}}/></label>
    </div>
    {expenseList.isLoading?<TableSkeleton columns={expenseColumns} lead={false} label="Cargando gastos"/>:expenseList.isError?<ErrorState title="No pudimos cargar los gastos" text={expenseList.error.message} onRetry={()=>void expenseList.refetch()} retrying={expenseList.isFetching}/>:!items.length?(expenseFiltered?<EmptyState icon="search" title="Sin coincidencias" text="Ajusta los filtros para ampliar la búsqueda."/>:<EmptyState icon="receipt" title="Aún no hay gastos registrados" text={canManage?(activeCategories.length?"Registra el primer gasto operativo del local.":"Crea primero una categoría para comenzar."):"No hay gastos disponibles para este local."} action={canManage?(activeCategories.length?<Button icon="plus" onClick={newExpense}>Nuevo gasto</Button>:<Button icon="plus" onClick={()=>{changeTab("categories");newCategory()}}>Nueva categoría</Button>):undefined}/>):<>
     <DataTable label="Listado de gastos" containerClassName="hover-scroll expenses-table-wrap"><thead><tr>{expenseColumns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{items.map((item,i)=><tr className={i%2?"alternate":""} key={item.id}><td><b>{formatRegionalCalendarDate(item.businessDate,location?.country,{dateStyle:"medium"})}</b><small>{formatRegionalDateTime(item.createdAt,{country:location?.country,timeZone:location?.timezone},registeredSameDay(item.createdAt,item.businessDate,location?.timezone)?{timeStyle:"short"}:{dateStyle:"short",timeStyle:"short"})}</small></td><td><span className={"row-icon r"+(i%3)}><Icon name="receipt" size={18}/></span><b className="table-primary">{item.description}</b><small>{item.reference||item.createdByName}{item.sourceType==="courtesy"?" · Gasto automático por cortesía":""}</small></td><td>{item.categoryName}</td><td>{paymentLabel(item.paymentMethod,paymentOptions)}</td><td><b className={`expense-money table-amount${item.status==="void"?" is-void":""}`}>{money(item.amount)}</b></td><td><Status tone={item.status==="active"?"green":"gray"}>{item.status==="active"?"Vigente":"Anulado"}</Status></td><td><div className="table-actions"><RowActionButton action="view" onClick={()=>setDetail(item)}/>{canVoid&&item.sourceType!=="courtesy"&&item.status==="active"&&<RowActionButton action="remove" label="Anular gasto" onClick={()=>setVoidTarget(item)}/>}</div></td></tr>)}</tbody></DataTable>
     <div className="management-cards expenses-cards">{items.map(item=><article key={item.id}><header><span className="row-icon r0"><Icon name="receipt"/></span><div><b>{item.description}</b><small>{item.categoryName}</small></div><Status tone={item.status==="active"?"green":"gray"}>{item.status==="active"?"Vigente":"Anulado"}</Status></header><dl><div><dt>Fecha</dt><dd>{formatRegionalCalendarDate(item.businessDate,location?.country,{dateStyle:"medium"})}</dd></div><div><dt>Medio</dt><dd>{paymentLabel(item.paymentMethod,paymentOptions)}</dd></div><div><dt>Importe</dt><dd>{money(item.amount)}</dd></div></dl><footer><RowActionButton action="view" onClick={()=>setDetail(item)}/>{canVoid&&item.sourceType!=="courtesy"&&item.status==="active"&&<RowActionButton action="remove" label="Anular gasto" onClick={()=>setVoidTarget(item)}/>}</footer></article>)}</div>
    </>}
    {!expenseList.isLoading&&!expenseList.isError&&<Pagination page={page} size={size} total={expenseList.data?.total??0} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/>}
   </>:<>
    <div className="toolbar expenses-toolbar"><div className="toolbar-title"><b>Categorías de gastos</b></div><SearchField value={q} onChange={e=>{setQ(e.target.value);setPage(1)}} placeholder="Buscar categoría…" label="Buscar categorías"/><Select chip aria-label="Filtrar categorías por estado" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="">Todos los estados</option><option value="active">Activas</option><option value="inactive">Inactivas</option></Select></div>
    {categoryList.isLoading?<TableSkeleton columns={categoryColumns} label="Cargando categorías"/>:categoryList.isError?<ErrorState title="No pudimos cargar las categorías" text={categoryList.error.message} onRetry={()=>void categoryList.refetch()} retrying={categoryList.isFetching}/>:!categoryItems.length?(categoryFiltered?<EmptyState icon="search" title="Sin coincidencias" text="Ajusta la búsqueda o el estado para ver otras categorías."/>:<EmptyState icon="stock" title="Aún no hay categorías" text={canManage?"Crea una categoría para clasificar los gastos operativos.":"No hay categorías disponibles."} action={canManage?<Button icon="plus" onClick={newCategory}>Nueva categoría</Button>:undefined}/>):<>
     <DataTable label="Categorías de gastos" containerClassName="hover-scroll expenses-category-table"><thead><tr>{categoryColumns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{categoryItems.map((c,i)=><tr className={i%2?"alternate":""} key={c.id}><td><span className={"row-icon r"+(i%3)}><Icon name="stock" size={18}/></span><b>{c.name}</b></td><td><Status active={c.active}>{c.active?"Activa":"Inactiva"}</Status></td><td><div className="table-actions">{canManage&&<><RowActionButton action="edit" onClick={()=>setCategoryDraft(c)}/><RowActionButton action={c.active?"deactivate":"activate"} stateLabel={`Estado de ${c.name}`} onClick={()=>setCategoryTarget(c)}/></>}</div></td></tr>)}</tbody></DataTable>
     <div className="management-cards expenses-cards">{categoryItems.map(c=><article key={c.id}><header><span className="row-icon r0"><Icon name="stock"/></span><div><b>{c.name}</b></div><Status active={c.active}>{c.active?"Activa":"Inactiva"}</Status></header>{canManage&&<footer><RowActionButton action="edit" onClick={()=>setCategoryDraft(c)}/><RowActionButton action={c.active?"deactivate":"activate"} stateLabel={`Estado de ${c.name}`} onClick={()=>setCategoryTarget(c)}/></footer>}</article>)}</div>
    </>}
    {!categoryList.isLoading&&!categoryList.isError&&<Pagination page={page} size={size} total={categoryList.data?.total??0} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/>}
   </>}
  </section>
  {draft&&<ExpenseEditor draft={draft} categories={activeCategories} methods={methods.data?.items} methodsLoading={methods.isLoading} methodsError={methods.isError?methods.error.message:""} retryMethods={()=>void methods.refetch()} busy={create.isPending} currencySymbol={settings.currencySymbol} close={()=>setDraft(null)} save={(value,key)=>create.mutate({draft:value,key})}/>}
  {detail&&<ExpenseDetail expense={detail} paymentLabelText={paymentLabel(detail.paymentMethod,paymentOptions)} currency={money(detail.amount)} country={location?.country} timezone={location?.timezone} canVoid={canVoid&&detail.sourceType!=="courtesy"} close={()=>setDetail(null)} requestVoid={()=>{setDetail(null);setVoidTarget(detail)}}/>}
  {voidTarget&&<VoidDialog expense={voidTarget} busy={voidMutation.isPending} close={()=>{intents.settle(`void:${voidTarget.id}`);setVoidTarget(null)}} confirm={reason=>voidMutation.mutate({id:voidTarget.id,reason})}/>}
  {categoryDraft&&<CategoryEditor category={categoryDraft} busy={saveCategory.isPending} close={()=>setCategoryDraft(null)} save={value=>saveCategory.mutate(value)}/>}
  <ConfirmDialog open={Boolean(categoryTarget)} title={categoryTarget?.active?"¿Desactivar categoría?":"¿Activar categoría?"} description={categoryTarget?.active?"Ya no podrá seleccionarse en nuevos gastos, pero el historial se conservará.":"La categoría volverá a estar disponible para nuevos gastos."} tone={categoryTarget?.active?"danger":"success"} confirmLabel={categoryTarget?.active?"Desactivar":"Activar"} pending={categoryStatus.isPending} onCancel={()=>setCategoryTarget(null)} onConfirm={()=>categoryTarget&&categoryStatus.mutate(categoryTarget)}/>
 </>;
}

/** Icono de un medio de pago según su nombre; el catálogo viene del API. */
function ExpenseEditor({draft,categories,methods,methodsLoading,methodsError,retryMethods,busy,currencySymbol,close,save}:{draft:ExpenseDraft;categories:ExpenseCategory[];methods?:PaymentMethodOption[];methodsLoading:boolean;methodsError:string;retryMethods:()=>void;busy:boolean;currencySymbol:string;close:()=>void;save:(draft:ExpenseDraft,operationKey:string)=>void}){
 const[operationKey]=useState(()=>newOperationKey());
 const{register,handleSubmit,control,getValues,setValue,formState:{errors,isDirty}}=useForm<ExpenseDraft>({defaultValues:draft,resolver:expenseResolver});
 // Los medios llegan del catálogo (Configuración › Medios de pago, uso «gastos»), igual que en Caja. Los que mueven
 // efectivo se registran desde el turno, así que aquí se ofrecen solo los demás; su icono sale de `affectsCash`.
 const options=(methods??[]).filter(method=>!method.affectsCash);
 const cashFromShift=(methods??[]).some(method=>method.affectsCash);
 const firstMethod=options[0]?.code??"";
 // Preselecciona el primer medio registrado cuando el catálogo termina de cargar, sin marcar el formulario como modificado.
 useEffect(()=>{if(firstMethod&&!getValues("paymentMethod"))setValue("paymentMethod",firstMethod)},[firstMethod,getValues,setValue]);
 // Estándar de modales (como «Registrar lote preparado», 2026-12-05): Modal + ModalForm + ModalBody, una sola sección vivid naranja.
 return <Modal title="Nuevo gasto" size="md" onClose={close} dirty={isDirty} busy={busy} className="expense-editor">
  <ModalForm onSubmit={handleSubmit(draftValue=>save(draftValue,operationKey))} noValidate>
   <ModalBody>
    <FormSection icon="receipt" title="Datos del gasto" appearance="vivid">
     <FormField label="Categoría" error={errors.categoryId?.message}><Select autoFocus {...register("categoryId")}><option value="">Selecciona una categoría</option>{categories.map(c=><option value={c.id} key={c.id}>{c.name}</option>)}</Select></FormField>
     <FormField label="Fecha" error={errors.businessDate?.message}><Input type="date" {...register("businessDate")}/></FormField>
     <FormField className="span-2" label="Descripción" error={errors.description?.message}><Input {...register("description")} placeholder="Ej. Servicio de internet del local"/></FormField>
     <FormField label="Importe" error={errors.amount?.message}><MoneyInput symbol={currencySymbol} aria-invalid={Boolean(errors.amount)} {...register("amount")} placeholder="0.00"/></FormField>
     <FormField label="Referencia" optional error={errors.reference?.message}><Input icon="invoice" {...register("reference")} placeholder="N.º de operación, recibo o documento"/></FormField>
     <FormField as="div" className="span-2" label="Medio de pago" error={errors.paymentMethod?.message} help={cashFromShift&&options.length?"Los gastos en efectivo se registran desde el turno, en Caja › Cajas.":undefined}>
      {methodsLoading?<Skeleton className="expense-methods-skeleton"/>
      :methodsError?<ErrorState title="No pudimos cargar los medios de pago" text={methodsError} onRetry={retryMethods}/>
      :!options.length?<p className="field-help">No hay medios de pago activos para gastos. Actívalos en Configuración › Medios de pago.</p>
      :<Controller control={control} name="paymentMethod" render={({field})=><PaymentMethodPicker methods={options} value={field.value||""} name={field.name} disabled={busy} onChange={field.onChange}/>}/>}
     </FormField>
     <FormField className="span-2" label="Notas" optional error={errors.notes?.message}><Textarea rows={3} {...register("notes")} placeholder="Información adicional para el control interno"/></FormField>
    </FormSection>
   </ModalBody>
   <ModalFooter><ModalCancel/><Button type="submit" icon="check" disabled={busy} loading={busy}>{busy?"Guardando…":"Guardar"}</Button></ModalFooter>
  </ModalForm>
 </Modal>;
}

function ExpenseDetail({expense,paymentLabelText,currency,country,timezone,canVoid,close,requestVoid}:{expense:Expense;paymentLabelText:string;currency:string;country?:string|null;timezone?:string|null;canVoid:boolean;close:()=>void;requestVoid:()=>void}){
 return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal expense-detail modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="expense-detail-title"><ModalHeader title={expense.description} titleId="expense-detail-title" onClose={close} closeLabel="Cerrar"/><div className="expense-detail-body"><DetailHero title={currency} status={<Status tone={expense.status==="active"?"green":"gray"}>{expense.status==="active"?"Vigente":"Anulado"}</Status>} meta={<><Icon name="calendar" size={14}/>{formatRegionalCalendarDate(expense.businessDate,country,{dateStyle:"medium"})} · {expense.categoryName}</>}/><DetailContact icon="user" tone="primary" name={expense.createdByName} detail={`Registrado el ${formatRegionalDateTime(expense.createdAt,{country,timeZone:timezone},{dateStyle:"medium",timeStyle:"short"})}`}/><DetailFacts label="Datos del gasto" items={[{label:"Categoría",value:expense.categoryName},{label:"Fecha del gasto",value:formatRegionalCalendarDate(expense.businessDate,country,{dateStyle:"medium"})},{label:"Medio de pago",value:expense.cashRegisterName?`${paymentLabelText} · ${expense.cashRegisterName}`:paymentLabelText},{label:"Referencia",value:expense.reference||"Sin referencia"},{label:"Notas",value:expense.notes||"Sin notas",wide:true}]}/>{expense.status==="void"&&<section className="expense-void-audit"><Icon name="alert" size={18}/><div><small>Anulación</small><b>{expense.voidReason}</b><p>{expense.voidedByName}{expense.voidedAt?" · "+formatRegionalDateTime(expense.voidedAt,{country,timeZone:timezone},{dateStyle:"medium",timeStyle:"short"}):""}</p></div></section>}</div>{canVoid&&expense.status==="active"&&(!expense.cashRegisterName||expense.cashShiftOpen)&&<ModalFooter><Button kind="danger" icon="close" onClick={requestVoid}>Anular gasto</Button></ModalFooter>}</Dialog></div>;
}

function VoidDialog({expense,busy,close,confirm}:{expense:Expense;busy:boolean;close:()=>void;confirm:(reason:string)=>void}){
 const[reason,setReason]=useState("");const valid=reason.trim().length>=4&&reason.trim().length<=240;
 return <ConfirmDialog open title="¿Anular este gasto?" subject={{label:"Gasto",name:expense.description}} description={expense.cashRegisterName?`Se conservará el registro y el importe volverá al efectivo del turno de ${expense.cashRegisterName}.`:"Se conservará el registro y quedará marcado como anulado."} tone="danger" confirmLabel="Anular gasto" pending={busy} confirmDisabled={!valid} onCancel={close} onConfirm={()=>confirm(reason.trim())}><FormField label="Motivo de anulación" help="Entre 4 y 240 caracteres."><Textarea rows={3} value={reason} maxLength={240} onChange={e=>setReason(e.target.value)} placeholder="Explica por qué se anula este registro"/></FormField></ConfirmDialog>;
}

function CategoryEditor({category,busy,close,save}:{category:ExpenseCategory|{id:"";name:string;active:true};busy:boolean;close:()=>void;save:(input:{id?:string;name:string})=>void}){
 const[name,setName]=useState(category.name);const valid=name.trim().length>0&&name.trim().length<=100;
 return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal expense-category-editor modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="category-title" aria-busy={busy}><ModalHeader title={category.id?"Editar categoría":"Nueva categoría"} titleId="category-title" onClose={close} busy={busy} closeLabel="Cerrar"/><form onSubmit={e=>{e.preventDefault();if(valid&&!busy)save({id:category.id||undefined,name:name.trim()})}} noValidate><div className="expense-category-body"><FormField label="Nombre" help="Las categorías pertenecen a la empresa y pueden reutilizarse en cualquiera de sus locales."><Input autoFocus value={name} maxLength={100} onChange={e=>setName(e.target.value)} placeholder="Ej. Servicios, limpieza, mantenimiento"/></FormField></div><ModalFooter><Button kind="ghost" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" icon="check" disabled={busy||!valid} loading={busy}>{busy?"Guardando…":"Guardar"}</Button></ModalFooter></form></Dialog></div>;
}

function paymentLabel(method:ExpensePaymentMethod,options:Array<{value:string;label:string}>){return method?(options.find(option=>option.value===method)?.label??method):"Sin salida de efectivo"}
