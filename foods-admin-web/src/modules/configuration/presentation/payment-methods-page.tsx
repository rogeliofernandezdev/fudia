"use client";
import {DataTable} from "@/design-system/data-table";
import {Dialog} from "@/design-system/dialog";
import "./payment-methods.css";
import {useState} from "react";
import {useForm,useWatch} from "react-hook-form";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,EmptyState,ErrorState,FormField,IconButton,IconTile,InlineNotice,Input,PageHeader,Pagination,RowActionButton,SearchField,Select,Status,TableSkeleton,Textarea,ModalHeader,ModalForm,ModalBody,ModalFooter,FormSection} from "@/design-system";
import {ConfirmDialog} from "@/design-system/confirm-dialog";
import {Icon} from "@/design-system/icons";
import {useFeedback} from "@/providers/feedback-provider";
import {useSession} from "@/providers/session-context";
import type {PaymentMethod,PaymentMethodDraft} from "../domain/payment-method";
import {paymentMethodResolver} from "../domain/payment-method-schema";
import {listPaymentMethods,reorderPaymentMethods,savePaymentMethod,setPaymentMethodActive} from "../infrastructure/payment-methods-api";

const blank:PaymentMethodDraft={
 name:"",
 description:"",
 salesEnabled:true,
 expensesEnabled:true,
 affectsCash:false,
};

export function PaymentMethodsPage(){
 const{can,organization}=useSession();
 const{notify}=useFeedback();
 const client=useQueryClient();
 const canManage=can("organizations.manage");
 const columns=canManage?["Medio","Ventas","Gastos","Caja","Orden","Estado","Acciones"]:["Medio","Ventas","Gastos","Caja","Estado"];
 const[q,setQ]=useState("");
 const[status,setStatus]=useState("");
 const[page,setPage]=useState(1);
 const[size,setSize]=useState(20);
 const[draft,setDraft]=useState<PaymentMethodDraft|null>(null);
 const[editingCode,setEditingCode]=useState<string|undefined>();
 const[statusTarget,setStatusTarget]=useState<PaymentMethod|null>(null);
 const query=useQuery({queryKey:["payment-methods-admin",organization?.id,q,status,page,size],queryFn:()=>listPaymentMethods({q,status,page,pageSize:size})});
 const canCreate=canManage&&!query.isLoading&&!query.isError&&Boolean(query.data&&query.data.catalogTotal<query.data.catalogLimit);
 const save=useMutation({
  mutationFn:(value:PaymentMethodDraft)=>savePaymentMethod(value,editingCode),
  onSuccess:()=>{setDraft(null);setEditingCode(undefined);void client.invalidateQueries({queryKey:["payment-methods-admin"]});void client.invalidateQueries({queryKey:["payment-methods"]});notify({tone:"success",title:"Medio de pago guardado",message:"La configuración ya está disponible para los flujos correspondientes."})},
  onError:e=>{void client.invalidateQueries({queryKey:["payment-methods-admin"]});notify({tone:"danger",title:"No se pudo guardar",message:e.message})},
 });
 const changeStatus=useMutation({
  mutationFn:(item:PaymentMethod)=>setPaymentMethodActive(item.code,!item.active),
  onSuccess:()=>{setStatusTarget(null);void client.invalidateQueries({queryKey:["payment-methods-admin"]});void client.invalidateQueries({queryKey:["payment-methods"]});notify({tone:"success",title:"Estado actualizado",message:"El catálogo operativo se actualizó correctamente."})},
  onError:e=>{setStatusTarget(null);notify({tone:"danger",title:"No se pudo actualizar",message:e.message})},
 });
 const reorder=useMutation({
  mutationFn:(codes:string[])=>reorderPaymentMethods(codes),
  onSuccess:()=>{void client.invalidateQueries({queryKey:["payment-methods-admin"]});void client.invalidateQueries({queryKey:["payment-methods"]})},
  onError:e=>notify({tone:"danger",title:"No se pudo cambiar el orden",message:e.message}),
 });
 function create(){if(!canCreate)return;setEditingCode(undefined);setDraft({...blank})}
 function edit(item:PaymentMethod){setEditingCode(item.code);setDraft({name:item.name,description:item.description,salesEnabled:item.salesEnabled,expensesEnabled:item.expensesEnabled,affectsCash:item.affectsCash})}
 const filtered=Boolean(q||status);
 const items=query.data?.items??[];
 function move(index:number,direction:-1|1){
  const target=index+direction;
  if(!canManage||filtered||reorder.isPending||target<0||target>=items.length||items[target].active!==items[index].active)return;
  const next=[...items];
  [next[index],next[target]]=[next[target],next[index]];
  reorder.mutate(next.map(item=>item.code));
 }
 const reorderControls=(item:PaymentMethod,index:number)=>{
  const canUp=!filtered&&!reorder.isPending&&index>0&&items[index-1].active===item.active;
  const canDown=!filtered&&!reorder.isPending&&index<items.length-1&&items[index+1].active===item.active;
  return <div className="payment-method-order"><IconButton icon="chevronUp" label="Subir" accessibleLabel={`Subir ${item.name}`} disabled={!canUp} onClick={()=>move(index,-1)}/><IconButton icon="chevronDown" label="Bajar" accessibleLabel={`Bajar ${item.name}`} disabled={!canDown} onClick={()=>move(index,1)}/></div>;
 };
 const actions=(item:PaymentMethod)=>canManage&&<><RowActionButton action="edit" onClick={()=>edit(item)}/><RowActionButton action={item.active?"deactivate":"activate"} stateLabel={`Estado de ${item.name}`} onClick={()=>setStatusTarget(item)}/></>;
 return <><PageHeader title="Medios de pago" description="Administra el catálogo único utilizado por cobros, caja y gastos. Puedes registrar hasta 4 medios en total, incluidos los inactivos." action={canCreate?<Button icon="plus" onClick={create}>Nuevo medio</Button>:undefined}/>
  <section className="panel management standardized-management payment-methods-panel">
   <div className="toolbar">
    <SearchField value={q} onChange={e=>{setQ(e.target.value);setPage(1)}} placeholder="Buscar por nombre o descripción..." label="Buscar medios de pago"/>
    <Select chip aria-label="Filtrar por estado" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}>
     <option value="">Todos los estados</option>
     <option value="active">Activos</option>
     <option value="inactive">Inactivos</option>
    </Select>
   </div>
   {query.isLoading?<TableSkeleton columns={columns} label="Cargando medios de pago"/>:query.isError?<ErrorState title="No pudimos cargar los medios de pago" text={query.error.message} onRetry={()=>void query.refetch()} retrying={query.isFetching}/>:!items.length?<EmptyState icon={filtered?"search":"payment"} title={filtered?"Sin coincidencias":"Aún no hay medios de pago"} text={filtered?"Ningún medio de pago coincide con los filtros.":"Crea el primer medio de pago de la empresa."} action={canCreate&&!filtered?<Button icon="plus" onClick={create}>Nuevo medio</Button>:undefined}/>:<>
    <DataTable label="Medios de pago" containerClassName="hover-scroll" className="payment-method-table"><thead><tr>{columns.map(column=><th key={column}>{column}</th>)}</tr></thead><tbody>{items.map((item,i)=><tr className={i%2?"alternate":""} key={item.code}><td><div className="payment-method-name"><div><span className={`row-icon r${i%3}`}><Icon name="payment" size={18}/></span><b>{item.name}</b></div><small>{item.description||"Sin descripción"}</small></div></td><td><Availability on={item.salesEnabled}/></td><td><Availability on={item.expensesEnabled}/></td><td><CashImpact on={item.affectsCash}/></td>{canManage&&<td>{reorderControls(item,i)}</td>}<td><Status active={item.active}>{item.active?"Activo":"Inactivo"}</Status></td>{canManage&&<td><div className="table-actions">{actions(item)}</div></td>}</tr>)}</tbody></DataTable>
    <div className="management-cards">{items.map((item,i)=><article key={item.code}><header><span className="row-icon"><Icon name="payment"/></span><div><b>{item.name}</b><small>{item.description||"Sin descripción"}</small></div><Status active={item.active}>{item.active?"Activo":"Inactivo"}</Status></header><dl><div><dt>Ventas</dt><dd><Availability on={item.salesEnabled}/></dd></div><div><dt>Gastos</dt><dd><Availability on={item.expensesEnabled}/></dd></div><div><dt>Caja</dt><dd><CashImpact on={item.affectsCash}/></dd></div>{canManage&&<div><dt>Orden</dt><dd>{reorderControls(item,i)}</dd></div>}</dl>{canManage&&<footer>{actions(item)}</footer>}</article>)}</div>
   </>}
   <Pagination page={page} size={size} total={query.data?.total??0} onPage={setPage} onSize={value=>{setSize(value);setPage(1)}}/>
  </section>
  {draft&&<PaymentMethodDialog value={draft} editing={Boolean(editingCode)} active={items.find(x=>x.code===editingCode)?.active} busy={save.isPending} close={()=>{setDraft(null);setEditingCode(undefined)}} save={value=>save.mutate(value)}/>}
  <ConfirmDialog open={Boolean(statusTarget)} title={statusTarget?.active?"Desactivar medio de pago":"Activar medio de pago"} description={statusTarget?.active?`“${statusTarget?.name??""}” dejará de aparecer en nuevos cobros o gastos según su configuración. El historial se conserva.`:`“${statusTarget?.name??""}” volverá a estar disponible en los flujos configurados.`} tone={statusTarget?.active?"danger":"success"} confirmLabel={statusTarget?.active?"Desactivar":"Activar"} pending={changeStatus.isPending} onCancel={()=>setStatusTarget(null)} onConfirm={()=>statusTarget&&changeStatus.mutate(statusTarget)}/>
 </>;
}

function Availability({on}:{on:boolean}){
 return <span className={`payment-method-flag ${on?"is-on":"is-off"}`}><Icon name={on?"check":"minus"} size={14}/>{on?"Habilitado":"No habilitado"}</span>;
}
function CashImpact({on}:{on:boolean}){
 return <span className={`payment-method-flag ${on?"is-on":"is-off"}`}><Icon name={on?"cash":"minus"} size={14}/>{on?"Impacta":"No impacta"}</span>;
}

function PaymentMethodDialog({value:initial,editing,active,busy,close,save}:{value:PaymentMethodDraft;editing:boolean;active?:boolean;busy:boolean;close:()=>void;save:(value:PaymentMethodDraft)=>void}){
 const{register,control,handleSubmit,formState:{errors}}=useForm<PaymentMethodDraft>({defaultValues:initial,resolver:paymentMethodResolver,mode:"onSubmit",reValidateMode:"onChange"});
 const[salesEnabled,expensesEnabled,affectsCash]=useWatch({control,name:["salesEnabled","expensesEnabled","affectsCash"]});
 const submit=handleSubmit(value=>save({...value,name:value.name.trim(),description:value.description.trim()}));
 return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal payment-method-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="payment-method-title" aria-busy={busy||undefined}>
  <ModalHeader title={editing?"Editar medio de pago":"Nuevo medio de pago"} titleId="payment-method-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
  <ModalForm onSubmit={submit} noValidate inert={busy}><ModalBody className="payment-method-dialog-body"><div className="form-sections-flow payment-method-form-body">
   <FormSection icon="payment" tone="primary" appearance="vivid" title="Datos del medio de pago" bare><div className="form-grid payment-method-grid">
    <FormField className="span-2" label="Nombre" error={errors.name?.message}><Input icon="payment" data-dialog-initial-focus maxLength={80} {...register("name")} placeholder="Ej. Vale corporativo"/></FormField>
    <FormField className="span-2" label="Descripción" optional error={errors.description?.message}><Textarea className="payment-method-description" maxLength={180} rows={2} {...register("description")} placeholder="Describe cuándo debe utilizarse este medio."/></FormField>
   </div></FormSection>
   <FormSection icon="layers" tone="brand" appearance="vivid" title="Dónde se usa" bare><div className="payment-method-toggles">
    <label className="payment-method-toggle">
     <input type="checkbox" {...register("salesEnabled")}/>
     <IconTile name="sales" tone={salesEnabled?"primary":"neutral"} size="sm"/>
     <span className="payment-method-toggle-copy"><b>Ventas</b><small>Disponible al cobrar pedidos.</small></span>
     <span className="payment-method-toggle-track" aria-hidden="true"/>
    </label>
    <label className="payment-method-toggle">
     <input type="checkbox" {...register("expensesEnabled")}/>
     <IconTile name="receipt" tone={expensesEnabled?"primary":"neutral"} size="sm"/>
     <span className="payment-method-toggle-copy"><b>Gastos</b><small>Disponible al registrar gastos.</small></span>
     <span className="payment-method-toggle-track" aria-hidden="true"/>
    </label>
    <label className="payment-method-toggle is-brand">
     <input type="checkbox" {...register("affectsCash")}/>
     <IconTile name="cash" tone={affectsCash?"brand":"neutral"} size="sm"/>
     <span className="payment-method-toggle-copy"><b>Impacta Caja</b><small>Se considera movimiento físico de efectivo en cobros y devoluciones.</small></span>
     <span className="payment-method-toggle-track" aria-hidden="true"/>
    </label>
   </div></FormSection>
   {errors.salesEnabled?.message&&<InlineNotice tone="warning">{errors.salesEnabled.message}</InlineNotice>}
  </div></ModalBody><ModalFooter status={editing&&typeof active==="boolean"?<Status active={active}>{active?"Activo":"Inactivo"}</Status>:undefined}><Button action="cancel" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" icon="check" disabled={busy} loading={busy}>{busy?"Guardando…":"Guardar"}</Button></ModalFooter></ModalForm>
 </Dialog></div>;
}
