"use client";
import {DataTable} from "@/design-system/data-table";
import {Dialog} from "@/design-system/dialog";
import {LocationMap} from "@/design-system/location-map";
import "./customers.css";
import {useRef,useState} from "react";import {useForm,useWatch} from "react-hook-form";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,ConfirmDialog,EmptyState,ErrorState,FormDisclosure,FormField,Icon,IconTile,InlineNotice,Input,PageHeader,Pagination,RemoteModalSkeleton,RowActionButton,SearchField,Select,Status,TableSkeleton,ModalHeader,ModalForm,ModalBody,ModalFooter,FormSection,DetailHero,DetailContact,DetailFacts,Tag,type DetailFact} from "@/design-system";
import {formatCustomerPhone,hasPurchases,marketingConsentLabel} from "../domain/customer-display";
import {customerResolver} from "../domain/customer-schema";import type {Address,Customer,CustomerDraft,Option} from "../domain/types";
import {cacheConfirmedCustomer} from "../infrastructure/customer-cache";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {getCustomer,listCustomers,saveCustomer,setCustomerActive} from "../infrastructure/customers-api";
import {useFeedback} from "@/providers/feedback-provider";
import {useMoney} from "@/providers";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {useSession} from "@/providers/session-context";
import {formatRegionalDateTime} from "@/shared/i18n/regional-format";

const empty:CustomerDraft={customerType:"person",displayName:"",documentType:"DNI",documentNumber:"",phone:"",email:"",preferredChannel:"none",preferences:"",notes:"",marketingConsent:false,vipOverride:false,addresses:[]};
const segmentLabels:Record<string,string>={new:"Nuevo",recurrent:"Recurrente",frequent:"Frecuente",vip:"VIP"};
const columns=["Cliente","Contacto","Segmento","Actividad","Estado","Acciones"];

export function CustomersManager(){const qc=useQueryClient();const{notify}=useFeedback();const money=useMoney();const{can}=useSession();const canManage=can("customers.manage");const[q,setQ]=useState("");const debouncedQ=useDebouncedValue(q);const[status,setStatus]=useState("");const[segment,setSegment]=useState("");const[page,setPage]=useState(1);const[size,setSize]=useState(10);const[draft,setCustomerDraft]=useState<CustomerDraft|null>(null);const[draftLoading,setDraftLoading]=useState(false);const cancelledDraft=useRef<string|null>(null);const[draftBase,setDraftBase]=useState<Customer|null>(null);const[detailId,setDetailId]=useState<string|null>(null);const[target,setTarget]=useState<Customer|null>(null);
 const list=useQuery({queryKey:["customers",debouncedQ,status,segment,page,size],queryFn:context=>listCustomers({q:debouncedQ,status,segment,page,pageSize:size},context?.signal),meta:{live:["customers","orders","payments"],liveThrottle:1000,poll:30000}});const currentCustomerId=draft?.id||detailId;const detail=useQuery({queryKey:["customer",currentCustomerId],queryFn:()=>getCustomer(currentCustomerId!),enabled:Boolean(currentCustomerId),staleTime:0,meta:{live:["customers","orders","payments"],liveThrottle:1000,poll:30000}});
 const save=useMutation({mutationFn:(v:CustomerDraft)=>saveCustomer(v),onSuccess:customer=>{cacheConfirmedCustomer(qc,customer);setCustomerDraft(null);void refreshQueriesAfterWrite(qc,[["customers"],["customer"]],[["customer",customer.id]]);notify({tone:"success",title:"Cliente guardado",message:"Los datos del cliente quedaron actualizados."})},onError:e=>notify({tone:"danger",title:"No se pudo guardar",message:e.message})});
 const changeStatus=useMutation({mutationFn:(c:Customer)=>setCustomerActive(c.id,!c.active),onSuccess:()=>{setTarget(null);void refreshQueriesAfterWrite(qc,[["customers"],["customer"]]);notify({tone:"success",title:"Estado actualizado",message:"El cliente conserva su historial y preferencias."})},onError:e=>notify({tone:"danger",title:"No se pudo actualizar",message:e.message})});
 async function edit(id:string){cancelledDraft.current=null;setDraftLoading(true);setCustomerDraft({...empty,id});try{const c=await qc.fetchQuery({queryKey:["customer",id],queryFn:()=>getCustomer(id),staleTime:0,meta:{live:["customers","orders","payments"]}});if(cancelledDraft.current===id){cancelledDraft.current=null;return}setDraftBase(c);setCustomerDraft({id:c.id,customerType:c.customerType,displayName:c.displayName,documentType:c.documentType,documentNumber:c.documentNumber,phone:c.phone,email:c.email,preferredChannel:c.preferredChannel,preferences:c.preferences,notes:c.notes,marketingConsent:c.marketingConsent,vipOverride:c.vipOverride,addresses:c.addresses??[]})}catch(e){if(cancelledDraft.current!==id){setCustomerDraft(null);notify({tone:"danger",title:"No se pudo cargar",message:(e as Error).message})}}finally{setDraftLoading(false)}}
 const items=list.data?.items??[];const filtered=Boolean(debouncedQ||status||segment);return <><PageHeader title="Clientes" description="Directorio maestro, preferencias e historial de relación con tus clientes." action={canManage?<Button icon="plus" onClick={()=>setCustomerDraft({...empty})}>Nuevo cliente</Button>:undefined}/><section className="panel management standardized-management customers-panel"><div className="toolbar"><SearchField value={q} onChange={e=>{setQ(e.target.value);setPage(1)}} placeholder="Buscar por nombre, documento, teléfono o correo…" label="Buscar clientes"/><Select chip aria-label="Filtrar por segmento" value={segment} onChange={e=>{setSegment(e.target.value);setPage(1)}}><option value="">Todos los segmentos</option>{(list.data?.segmentOptions??[]).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</Select><Select chip aria-label="Filtrar por estado" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="">Todos los estados</option><option value="active">Activos</option><option value="inactive">Inactivos</option></Select></div>
 {list.isLoading?<TableSkeleton columns={columns} label="Cargando clientes"/>:list.isError?<ErrorState title="No pudimos cargar los clientes" text={list.error.message} onRetry={()=>void list.refetch()} retrying={list.isFetching}/>:!items.length?(filtered?<EmptyState icon="search" title="Sin coincidencias" text="No hay clientes que coincidan con la búsqueda o los filtros."/>:<EmptyState icon="users" title="Aún no hay clientes" text={canManage?"Registra el primer cliente para guardar sus datos y preferencias.":"Los clientes registrados aparecerán aquí."} action={canManage?<Button icon="plus" onClick={()=>setCustomerDraft({...empty})}>Nuevo cliente</Button>:undefined}/>):<><DataTable label="Listado de clientes" containerClassName="hover-scroll"><thead><tr>{columns.map(c=><th key={c}>{c}</th>)}</tr></thead><tbody>{items.map((c,i)=><tr className={i%2?"alternate":""} key={c.id}><td><span className={`row-icon r${i%3}`}><Icon name="users" size={18}/></span><b>{c.displayName}</b>{c.documentNumber?<small className="doc-beside">{c.documentType} {c.documentNumber}</small>:null}</td><td>{c.phone||c.email||"Sin contacto"}<small>{c.phone&&c.email?c.email:""}</small></td><td><Status tone={c.segment==="vip"?"blue":c.segment==="frequent"?"green":"gray"}>{segmentLabels[c.segment]}</Status></td><td><b>{c.visitCount} visitas</b><small>{money(c.totalSpent)} acumulado</small></td><td><Status active={c.active}>{c.active?"Activo":"Inactivo"}</Status></td><td><div className="table-actions"><RowActionButton action="view" onClick={()=>setDetailId(c.id)}/>{canManage&&<><RowActionButton action="edit" onClick={()=>void edit(c.id)}/><RowActionButton action={c.active?"deactivate":"activate"} stateLabel={`Estado de ${c.displayName}`} onClick={()=>setTarget(c)}/></>}</div></td></tr>)}</tbody></DataTable><div className="management-cards">{items.map(c=><article key={c.id}><header><span className="row-icon r0"><Icon name="users"/></span><div><b>{c.displayName}</b>{c.documentNumber?<small className="doc-beside">{c.documentType} {c.documentNumber}</small>:null}</div><Status active={c.active}>{c.active?"Activo":"Inactivo"}</Status></header><dl><div><dt>Contacto</dt><dd>{c.phone||c.email||"Sin contacto"}</dd></div><div><dt>Segmento</dt><dd>{segmentLabels[c.segment]}</dd></div><div><dt>Actividad</dt><dd>{c.visitCount} visitas · {money(c.totalSpent)}</dd></div></dl><footer><RowActionButton action="view" onClick={()=>setDetailId(c.id)}/>{canManage&&<><RowActionButton action="edit" onClick={()=>void edit(c.id)}/><RowActionButton action={c.active?"deactivate":"activate"} stateLabel={`Estado de ${c.displayName}`} onClick={()=>setTarget(c)}/></>}</footer></article>)}</div></>}
 <Pagination page={page} size={size} total={list.data?.total??0} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/></section>{draft&&(draftLoading||list.isLoading?<RemoteModalSkeleton className="customer-modal" label="Cargando cliente" title={draft.id?"Editar cliente":"Nuevo cliente"} close={()=>{if(draft.id)cancelledDraft.current=draft.id;setCustomerDraft(null);setDraftLoading(false)}}/>:<CustomerDialog initial={draft} referenceError={draft.id?detail.error?.message:undefined} retryReference={()=>void detail.refetch()} remoteChanged={Boolean(draft.id&&draftBase&&detail.data&&JSON.stringify(draftBase)!==JSON.stringify(detail.data))} documentTypes={list.data?.documentTypeOptions??[]} busy={save.isPending} close={()=>setCustomerDraft(null)} save={v=>save.mutate(v)}/>)} {detailId&&<CustomerDetail channelOptions={list.data?.channelOptions??[]} loading={detail.isLoading} customer={detail.data} error={detail.error?.message} retry={()=>void detail.refetch()} retrying={detail.isFetching} close={()=>setDetailId(null)}/>}<ConfirmDialog open={Boolean(target)} title={target?.active?"Desactivar cliente":"Activar cliente"} subject={target?{label:"Cliente",name:target.displayName}:undefined} description={target?.active?"Dejará de estar disponible; su historial y preferencias se conservarán.":"Volverá a estar disponible para nuevos pedidos."} tone={target?.active?"danger":"success"} confirmLabel={target?.active?"Desactivar":"Activar"} pending={changeStatus.isPending} onCancel={()=>setTarget(null)} onConfirm={()=>target&&changeStatus.mutate(target)}/></>}

const blankAddress:Address={label:"Principal",address:"",reference:"",district:"",city:"",countryCode:"PE",default:true,latitude:null,longitude:null};
/** El formulario edita una sola dirección: la predeterminada va primero; las demás se conservan sin cambios al guardar. */
function withPrimaryAddress(addresses:Address[]):Address[]{
 const index=Math.max(0,addresses.findIndex(a=>a.default));
 const primary=addresses[index]??blankAddress;
 return [{...primary,default:true},...addresses.filter((_,n)=>n!==index).map(a=>({...a,default:false}))];
}

function hasAddressContent(address?:Address){
 if(!address)return false;
 return Boolean(address.address.trim()||address.reference.trim()||address.district.trim()||address.city.trim()||address.latitude!=null||address.longitude!=null);
}

function CustomerDialog({initial,documentTypes,busy,close,save,remoteChanged=false,referenceError,retryReference}:{referenceError?:string;retryReference?:()=>void;remoteChanged?:boolean;initial:CustomerDraft;documentTypes:Option[];busy:boolean;close:()=>void;save:(v:CustomerDraft)=>void}){
 const primaryAddresses=withPrimaryAddress(initial.addresses);
 const{control,register,setValue,clearErrors,handleSubmit,formState:{errors,isDirty,isSubmitted}}=useForm<CustomerDraft>({defaultValues:{...initial,addresses:primaryAddresses},resolver:customerResolver,mode:"onSubmit",reValidateMode:"onChange"});
 const address=useWatch({control,name:"addresses.0"})??blankAddress;
 const documentType=useWatch({control,name:"documentType"})??"";
 const addressError=errors.addresses?.[0];
 const[addressResolving,setAddressResolving]=useState(false);
 const hasErrors=Object.keys(errors).length>0;
 const[showAddress,setShowAddress]=useState(()=>hasAddressContent(primaryAddresses[0]));
 const[confirmDiscard,setConfirmDiscard]=useState(false);
 // El documento define el tipo: RUC es empresa; DNI, CE o pasaporte es persona; sin documento conserva el tipo guardado.
 const isCompany=documentType?documentType==="RUC":initial.customerType==="company";
 const documentMaxLength=documentType==="DNI"?8:documentType==="RUC"?11:documentType==="CE"?12:30;
 const addressFilled=hasAddressContent(address);
 const placeSummary=[address.district.trim(),address.city.trim()].filter(Boolean).join(", ");
 const addressSummary=placeSummary||(address.latitude!=null&&address.longitude!=null?"Ubicada en el mapa":addressFilled?"Agregada":"Opcional");
 function requestClose(){
  if(busy)return;
  if(isDirty){setConfirmDiscard(true);return}
  close();
 }
 function clearAddress(){
  setValue("addresses.0.address","",{shouldDirty:true});
  setValue("addresses.0.district","",{shouldDirty:true});
  setValue("addresses.0.city","",{shouldDirty:true});
  setValue("addresses.0.reference","",{shouldDirty:true});
  setValue("addresses.0.latitude",null,{shouldDirty:true});
  setValue("addresses.0.longitude",null,{shouldDirty:true});
  clearErrors("addresses");
 }
 const submit=handleSubmit(
  values=>{if(addressResolving||referenceError)return;values.customerType=isCompany?"company":"person";save(values)},
  invalid=>{if(invalid.addresses?.[0])setShowAddress(true)},
 );
 return <><div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal customer-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="customer-dialog-title" aria-busy={busy||undefined}>
  <ModalHeader title={initial.id?"Editar cliente":"Nuevo cliente"} titleId="customer-dialog-title" onClose={requestClose} busy={busy} closeLabel="Cerrar"/>
  <ModalForm onSubmit={submit} noValidate inert={busy}><ModalBody className="customer-form-body">
   <div className="form-sections-flow customer-form-flow">
    {referenceError&&<ErrorState title="No pudimos actualizar el cliente" text={referenceError} onRetry={retryReference}/>}
    {remoteChanged&&!busy&&<InlineNotice tone="warning" title="El cliente cambió">Otra persona actualizó este cliente. Tus cambios se conservan; revisa la información antes de guardar.</InlineNotice>}
    <FormSection icon="user" title="Datos del cliente" bare>
     <div className="form-grid customer-main-grid">
      <div className="customer-doc-row">
       <FormField label="Documento" icon={false}><Select {...register("documentType")}>{documentTypes.map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</Select></FormField>
       <FormField label="Número de documento" error={errors.documentNumber?.message}><Input icon="badge" maxLength={documentMaxLength} inputMode={documentType==="DNI"||documentType==="RUC"?"numeric":undefined} disabled={!documentType} {...register("documentNumber")} placeholder={documentType==="RUC"?"Ej. 20123456789":documentType?"Ej. 12345678":"No aplica"}/></FormField>
      </div>
      <FormField className="customer-field-full" label={isCompany?"Razón social":"Nombre"} error={errors.displayName?.message}><Input icon={isCompany?"building":"user"} maxLength={180} {...register("displayName")} placeholder={isCompany?"Ej. Inversiones Torres S.A.C.":"Ej. María Torres"}/></FormField>
      <FormField className="customer-field-contact" label="Teléfono" error={errors.phone?.message}><Input icon="phone" type="tel" inputMode="tel" {...register("phone")} placeholder="Ej. 987 654 321"/></FormField>
      <FormField className="customer-field-contact" label="Correo electrónico" optional error={errors.email?.message}><Input icon="mail" type="email" inputMode="email" {...register("email")} placeholder="cliente@correo.com"/></FormField>
     </div>
    </FormSection>

    <section className="customer-preferences" aria-label="Preferencias del cliente">
     <label className="customer-toggle">
      <input type="checkbox" {...register("vipOverride")}/>
      <IconTile name="star" tone="primary" size="sm"/>
      <span className="customer-toggle-copy"><b>Marcar como VIP</b><small>Destaca al cliente en el directorio</small></span>
      <span className="customer-toggle-track" aria-hidden="true"/>
     </label>
     <label className="customer-toggle">
      <input type="checkbox" {...register("marketingConsent")}/>
      <IconTile name="whatsapp" tone="digital" size="sm"/>
      <span className="customer-toggle-copy"><b>Acepta promociones por WhatsApp</b><small>Permite enviar novedades y ofertas</small></span>
      <span className="customer-toggle-track" aria-hidden="true"/>
     </label>
    </section>

    <FormDisclosure className="customer-address-disclosure" title="Dirección de entrega" summary={addressSummary} open={showAddress} onToggle={()=>setShowAddress(open=>!open)}>
     <div className="customer-address-panel">
      <div className="customer-address-map">
       <LocationMap onResolvingChange={setAddressResolving} addressLabel="Dirección" mapLabel="Mapa de la dirección de entrega" addressError={addressError?.address?.message} latitude={address.latitude??null} longitude={address.longitude??null} address={address.address??""} onAddressChange={value=>setValue("addresses.0.address",value,{shouldDirty:true,shouldValidate:Boolean(addressError?.address)})} onChange={point=>{setValue("addresses.0.latitude",point.lat,{shouldDirty:true});setValue("addresses.0.longitude",point.lng,{shouldDirty:true})}} onPlaceChange={place=>{setValue("addresses.0.district",place.district,{shouldDirty:true});setValue("addresses.0.city",place.city,{shouldDirty:true})}}/>
      </div>
      {(placeSummary||addressFilled)&&<div className="customer-location-bar">
       {placeSummary?<span className="customer-location-place"><Icon name="mapPin" size={14}/><span>{placeSummary}</span></span>:<span className="customer-location-place is-muted"><Icon name="mapPin" size={14}/><span>Distrito y ciudad se completan al elegir una sugerencia</span></span>}
       {addressFilled&&<button type="button" className="customer-location-clear" onClick={clearAddress} disabled={busy}>Quitar dirección</button>}
      </div>}
      <FormField label="Referencia" error={addressError?.reference?.message}><Input icon="note" {...register("addresses.0.reference")} placeholder="Ej. Frente al parque, timbre 202"/></FormField>
     </div>
    </FormDisclosure>

    {isSubmitted&&hasErrors&&<InlineNotice tone="danger">Revisa los campos marcados antes de guardar.</InlineNotice>}
   </div>
  </ModalBody><ModalFooter><Button action="cancel" onClick={requestClose} disabled={busy}>Cancelar</Button><Button type="submit" icon="check" disabled={busy||addressResolving||Boolean(referenceError)} loading={busy}>{busy?"Guardando…":"Guardar"}</Button></ModalFooter></ModalForm></Dialog></div>
  <ConfirmDialog open={confirmDiscard} title="¿Descartar los cambios?" description="Los datos que ingresaste no se guardarán." confirmLabel="Descartar" onCancel={()=>setConfirmDiscard(false)} onConfirm={()=>{setConfirmDiscard(false);close()}}/></>;
}
function CustomerDetail({customer,channelOptions,loading,error,retry,retrying,close}:{customer?:Customer;channelOptions:Option[];loading:boolean;error?:string;retry:()=>void;retrying:boolean;close:()=>void}){
 const{location}=useSession();const money=useMoney();
 return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal customer-detail modal-panel-in" role="dialog" aria-modal="true" aria-busy={loading}>
  {loading?<CustomerDetailSkeleton close={close}/>:<>
   <ModalHeader title="Detalle del cliente" onClose={close} closeLabel="Cerrar"/>
   {error?<div className="customer-detail-body"><ErrorState title="No pudimos cargar el detalle" text={error} onRetry={retry} retrying={retrying}/></div>:customer&&<CustomerDetailContent customer={customer} channelOptions={channelOptions} money={money} lastPurchase={customer.lastPurchaseAt?formatRegionalDateTime(customer.lastPurchaseAt,{country:location?.country,timeZone:location?.timezone},{dateStyle:"medium"}):"—"}/>}
  </>}
</Dialog></div>
}

function CustomerDetailContent({customer,channelOptions,money,lastPurchase}:{customer:Customer;channelOptions:Option[];money:(value:string)=>string;lastPurchase:string}){
 const document=customer.documentNumber?`${customer.documentType} ${customer.documentNumber}`:"";
 const contactName=customer.phone?formatCustomerPhone(customer.phone):customer.email||"Sin teléfono registrado";
 const contactParts=[document,customer.phone?customer.email||"Sin correo registrado":customer.email?"":"Sin correo registrado"].filter(Boolean);
 const contactDetail=contactParts.length?<span className="customer-contact-meta">{contactParts.map(part=><span key={part}>{part}</span>)}</span>:undefined;
 const channel=customer.preferredChannel&&customer.preferredChannel!=="none"?channelOptions.find(o=>o.value===customer.preferredChannel)?.label:undefined;
 const facts:DetailFact[]=[
  {label:"Promociones por WhatsApp",value:marketingConsentLabel(customer)},
  ...(channel?[{label:"Canal preferido",value:channel}]:[]),
  ...(customer.preferences?.trim()?[{label:"Preferencias",value:customer.preferences,wide:true}]:[]),
  ...(customer.notes?.trim()?[{label:"Notas",value:customer.notes,wide:true}]:[]),
 ];
 const addresses=customer.addresses??[];
 return <div className="customer-detail-body">
  <DetailHero title={customer.displayName} status={<><Status active={customer.active}>{customer.active?"Activo":"Inactivo"}</Status><Tag>{segmentLabels[customer.segment]??customer.segment}</Tag>{customer.vipOverride&&customer.segment!=="vip"&&<Tag icon="star">VIP</Tag>}</>}/>
  <DetailContact icon={customer.phone?"phone":"user"} name={contactName} detail={contactDetail} actions={customer.phone&&<a className="button secondary" href={`tel:${customer.phone.replace(/[\s-]+/g,"")}`} aria-label={`Llamar a ${contactName}`}><Icon name="phone" size={16}/><span>Llamar</span></a>}/>
  <section className="customer-detail-relation" aria-label="Compras">
   {hasPurchases(customer)?<dl>
    <div><dt>Visitas</dt><dd>{customer.visitCount}</dd></div>
    <div><dt>Acumulado</dt><dd>{money(customer.totalSpent)}</dd></div>
    <div><dt>Última compra</dt><dd>{lastPurchase}</dd></div>
   </dl>:<p><Icon name="receipt" size={18}/>Aún no registra compras.</p>}
  </section>
  <DetailFacts label="Preferencias del cliente" items={facts}/>
  <section className="customer-detail-section">
   <h3 className="modal-section-title modal-section-rule">{addresses.length>1?"Direcciones de entrega":"Dirección de entrega"}</h3>
   {addresses.length?addresses.map(a=><div className="customer-detail-address" key={a.id??a.address}>
    {(addresses.length>1||a.label)&&<div><b>{a.label}</b>{a.default&&addresses.length>1&&<Tag>Predeterminada</Tag>}</div>}
    <p>{[a.address,a.district,a.city].filter(Boolean).join(", ")}</p>
    {(a.latitude!=null&&a.longitude!=null||a.reference)&&<small>{a.latitude!=null&&a.longitude!=null&&<span className="customer-detail-located"><Icon name="mapPin" size={14}/>Ubicada en el mapa</span>}{a.reference&&<span>Ref.: {a.reference}</span>}</small>}
   </div>):<p className="customer-detail-empty">Sin dirección registrada.</p>}
  </section>
 </div>;
}

function CustomerDetailSkeleton({close}:{close:()=>void}){
 return <>
  <ModalHeader title="Detalle del cliente" onClose={close} closeLabel="Cerrar" initialFocusClose/>
  <div className="customer-detail-body customer-detail-skeleton-body" aria-label="Cargando detalle del cliente">
   <section className="customer-detail-skeleton-hero"><b/><i/><i/></section>
   <section className="detail-contact customer-detail-skeleton-contact"><span/><div><b/><i/></div></section>
   <section className="customer-detail-relation customer-detail-skeleton-relation"><dl>{Array.from({length:3},(_,i)=><div key={i}><dt><i/></dt><dd><b/></dd></div>)}</dl></section>
   <section className="customer-detail-fields customer-detail-skeleton-fields">
    {Array.from({length:2},(_,i)=><div key={i}><small><i/></small><b/></div>)}
   </section>
   <section className="customer-detail-section customer-detail-skeleton-section">
    <header><b/></header>
    <div className="customer-detail-skeleton-lines"><i/><i/></div>
   </section>
  </div>
 </>;
}
