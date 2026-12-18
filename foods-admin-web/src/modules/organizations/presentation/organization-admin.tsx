"use client";
import {DataTable} from "@/design-system/data-table";
import {Dialog} from "@/design-system/dialog";
import "./organization-admin.css";
import {useState} from "react";
import {Controller,useForm,useWatch} from "react-hook-form";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {ConfirmDialog} from "@/design-system/confirm-dialog";
import {useFeedback} from "@/providers/feedback-provider";
import {useSession} from "@/providers/session-context";
import {useAccessScope,useSubscriptionCapacity} from "@/modules/identity";
import {TipSettingsFields,getTipSettings,tipDraftFromPolicy,type TipSettings} from "@/modules/operations/tips";
import {LocationDeliverySection} from "@/modules/delivery";
import {RecipePricingField,useRecipePricingSettings} from "@/modules/menu/recipes";
import {ApiClientError} from "@/shared/api/client";
import {ProfileLogoSlot,ProfileMenuPanel,useRestaurantProfile} from "./restaurant-profile-settings";
import {GeographicFields} from "./geographic-fields";
import {OrganizationPanel} from "./organization-panel";
import {formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {Icon} from "@/design-system/icons";
import {LocationMap} from "@/design-system/location-map";
import {PayDevicesPanel,useActivePayDeviceCount} from "@/modules/payment-devices";
import {Button,EmptyState,ErrorState,FormDisclosure,FormField,IconTile,InlineNotice,Input,MoneyInput,PageHeader,Pagination,RowActionButton,Select,Skeleton,Status,TableSkeleton,Tabs,ModalHeader,ModalForm,ModalBody,ModalFooter,FormSection} from "@/design-system";
import {RemoteModalSkeleton} from "@/design-system/remote-modal-skeleton";
import {TimezoneSelect} from "@/design-system/timezone-select";
import type {Country,Currency,List,Location,LocationDraft,Organization,Profile,ProfileDraft,ProfilesResponse,SpecialTaxRegime} from "../domain/types";
import {regimesForCountry,specialTaxStatusOn} from "@/shared/fiscal/special-tax";
import {percentOf,specialTaxNotice,SpecialRegimeSwitch} from "./special-tax-switch";
import {locationResolver,organizationErrors,profileResolver} from "../domain/organization-schemas";
import {deactivateLocation,deactivateProfile as removeProfileApi,getOrganization,listLocations,listProfiles,saveLocation,saveProfile as persistProfile,updateOrganization} from "../infrastructure/organizations-api";

const locationColumns=["Local","Contacto","País / moneda","Horario","Estado","Acciones"],profileColumns=["País","Moneda","Impuesto","Locales","Estado","Acciones"];
function OrganizationFormSkeleton(){return <div className="organization-layout" role="status" aria-busy="true" aria-label="Cargando datos de la empresa"><section className="panel organization-panel tone-primary organization-identity" aria-hidden="true"><header className="organization-panel-header"><div className="organization-panel-title"><Skeleton width="var(--size-32)" height="var(--size-32)" radius="var(--radius-tile)"/><Skeleton width="var(--size-160)" height="var(--size-11)"/></div></header><div className="organization-panel-body"><Skeleton width="var(--size-120)" height="var(--size-120)" radius="var(--radius-tile)"/><div className="form-section-grid">{[0,1,2,3].map(field=><div className="organization-field-skeleton" key={field}><Skeleton width="var(--size-120)" height="var(--size-11)"/><Skeleton height="var(--control-height)"/></div>)}</div></div></section></div>}

export function CompanySettings(){
 const{notify}=useFeedback();
 const{can,modules}=useSession();
 const canManage=can("organizations.manage");
 const showRecipePricing=Boolean(modules?.recetas&&modules?.inventario&&can("menu.read"));
 const recipePricing=useRecipePricingSettings(showRecipePricing);
 const client=useQueryClient();
 const query=useQuery({queryKey:["organization"],queryFn:getOrganization});
 const profile=useRestaurantProfile();
 const[draft,setDraft]=useState<Partial<Organization>>({});
 const[submitted,setSubmitted]=useState(false);
 const value={...query.data,...draft} as Organization;
 const companyDirty=Object.keys(draft).length>0;
 const dirty=companyDirty||profile.dirty||recipePricing.dirty;
 const errors=submitted?organizationErrors(value):{};
 const save=useMutation({
  // Company first: a failed identity upload must not discard already valid legal data.
  mutationFn:async()=>{const images=profile.dirty;if(companyDirty){client.setQueryData(["organization"],await updateOrganization(value));setDraft({});setSubmitted(false);}await profile.persist();await recipePricing.persist();return images;},
  onSuccess:images=>{void client.invalidateQueries({queryKey:["einvoicing-checkout"]});void client.invalidateQueries({queryKey:["einvoicing-settings"]});notify({tone:"success",title:"Cambios guardados",message:images?"Tu restaurante quedó actualizado. Las imágenes se optimizan en segundo plano.":"Los datos de tu restaurante quedaron actualizados."})},
  onError:e=>notify({tone:"danger",title:"No se pudo guardar",message:e.message}),
 });
 const locked=!canManage||save.isPending;
 function change<K extends keyof Organization>(key:K,value:Organization[K]){setDraft(current=>({...current,[key]:value}))}
 function cancel(){setDraft({});setSubmitted(false);profile.reset();recipePricing.reset()}
 function submit(){if(!canManage||!dirty||save.isPending||profile.reading)return;setSubmitted(true);if(Object.keys(organizationErrors(value)).length||recipePricing.invalid)return;save.mutate()}
 const hasLogo=Boolean(profile.value?.logo?.file||profile.value?.logo?.image?.url);
 const recipePercent=recipePricing.value&&!recipePricing.invalid?`${recipePricing.value} %`:"";
 return <><PageHeader title="Mi restaurante" description="Datos, logo y carta virtual."/>
  {query.isLoading?<OrganizationFormSkeleton/>:query.isError?<section className="panel management"><ErrorState title="No pudimos cargar la empresa" text={query.error.message} onRetry={()=>void query.refetch()} retrying={query.isFetching}/></section>:
  <form className="organization-layout" noValidate onSubmit={event=>{event.preventDefault();submit()}}>
   <OrganizationPanel icon="building" tone="primary" title="Datos del restaurante" subtitle="Identidad comercial y datos legales de la empresa" className="organization-identity" aside={hasLogo?<span className="organization-panel-pill is-brand"><i aria-hidden="true"/>Logo activo</span>:undefined}>
    <ProfileLogoSlot profile={profile} disabled={locked}/>
    <div className="form-section-grid">
     <FormField label="Nombre comercial" error={errors.tradeName}><Input icon="store" required readOnly={!canManage} maxLength={180} value={value.tradeName} onChange={event=>change("tradeName",event.target.value)}/></FormField>
     <FormField label="Fecha de fundación" optional icon={false}><Input type="date" readOnly={!canManage} disabled={save.isPending||!profile.value} value={profile.value?.foundedOn??""} onChange={event=>profile.value&&profile.change({...profile.value,foundedOn:event.target.value})}/></FormField>
     <FormField label="Razón social" error={errors.legalName}><Input icon="building" required readOnly={!canManage} maxLength={180} value={value.legalName} onChange={event=>change("legalName",event.target.value)}/></FormField>
     <FormField label="Identificación fiscal" error={errors.taxId}><Input icon="badge" required readOnly={!canManage} minLength={6} maxLength={32} value={value.taxId} onChange={event=>change("taxId",event.target.value)}/></FormField>
    </div>
   </OrganizationPanel>
   <ProfileMenuPanel profile={profile} disabled={locked}/>
   {showRecipePricing&&<OrganizationPanel icon="cookingPot" tone="brand" title="Recetas" subtitle="Referencia global para calcular el precio sugerido" aside={recipePercent?<span className="organization-panel-pill is-brand">Objetivo {recipePercent}</span>:undefined}><div className="form-section-grid"><RecipePricingField state={recipePricing} disabled={locked}/></div></OrganizationPanel>}
   {canManage&&(dirty||save.isPending)&&<footer className="panel organization-savebar">
    <div className="organization-savebar-status"><IconTile name="alert" tone="warning" appearance="vivid" size="sm"/><div><b>Cambios sin guardar</b><small>Guarda para aplicar los cambios de tu restaurante.</small></div></div>
    <div className="organization-savebar-actions"><Button action="cancel" disabled={save.isPending} onClick={cancel}>Cancelar</Button><Button type="submit" icon="check" disabled={save.isPending||profile.reading} loading={save.isPending}>{save.isPending?"Guardando…":"Guardar"}</Button></div>
   </footer>}
  </form>}
 </>;
}

const blankLocation:LocationDraft={districtCode:"",name:"",code:"",address:"",phone:"",openingHours:"",openedOn:"",latitude:null,longitude:null,timezone:"America/Lima",fiscalProfileId:"",active:true,reservationAutoConfirm:false,reservationPreNoticeMinutes:30,reservationToleranceMinutes:15,reservationDepositEnabled:false,reservationDepositAmount:""};
export function LocationsManager(){
 const{notify}=useFeedback();
 const{can,organization}=useSession();
 const client=useQueryClient();
 const capacity=useSubscriptionCapacity("locations");
 const{subscription,reason}=capacity;
 const canManage=can("organizations.manage");
 // Editar o desactivar exige administrar ese local; mientras carga el alcance rige el permiso de la sesión y el backend valida.
 const scope=useAccessScope();
 const canManageLocation=(id:string)=>canManage&&(scope.data?scope.data.locations.some(l=>l.id===id&&l.manageLocation):true);
 const canReadPlan=capacity.canRead;
 const[page,setPage]=useState(1);
 const[size,setSize]=useState(10);
 const[draft,setDraft]=useState<LocationDraft|null>(null);
 const[remove,setRemove]=useState<Location|null>(null);
 const locations=useQuery({queryKey:["locations",organization?.id,page,size],queryFn:()=>listLocations(page,size)});
 const profiles=useQuery({queryKey:["fiscal-profiles-options",organization?.id],queryFn:()=>listProfiles(1,100)});
 const save=useMutation({
  mutationFn:({value,tips}:{value:LocationDraft;tips?:TipSettings})=>saveLocation(value,tips),
  onSuccess:(_,variables)=>{
   const tips=variables?.tips;
   const value=variables?.value;
   // Editar toma sus datos de la fila: actualizar el punto confirmado antes de
   // cerrar evita recuperar la dirección anterior durante la recarga de fondo.
   if(value?.id)client.setQueriesData<List<Location>>({queryKey:["locations",organization?.id]},current=>current?{...current,items:current.items.map(item=>item.id===value.id?{...item,address:value.address,latitude:value.latitude,longitude:value.longitude}:item)}:current);
   setDraft(null);
   notify({tone:"success",title:"Local guardado",message:tips?"Los datos del local y sus propinas quedaron guardados.":"El local y su perfil fiscal quedaron asociados correctamente."});
   if(tips){void client.invalidateQueries({queryKey:["tip-settings"]});void client.invalidateQueries({queryKey:["pos-order"]});}
   void client.invalidateQueries({queryKey:["locations"]});
   void client.invalidateQueries({queryKey:["salon-floor"]});
   void client.invalidateQueries({queryKey:["available-locations"]});
   void client.invalidateQueries({queryKey:["access-scope"]});
   void client.invalidateQueries({queryKey:["fiscal-profiles"]});
   void client.invalidateQueries({queryKey:["organization-subscription"]});
  },
  onError:e=>{void client.invalidateQueries({queryKey:["organization-subscription"]});notify({tone:"danger",title:"No se pudo guardar",message:e.message});},
 });
 const deactivate=useMutation({
  mutationFn:(id:string)=>deactivateLocation(id),
  onSuccess:()=>{
   setRemove(null);
   notify({tone:"success",title:"Local desactivado",message:"El local conserva su historial y ya no admite nuevas operaciones."});
   void client.invalidateQueries({queryKey:["locations"]});
   void client.invalidateQueries({queryKey:["available-locations"]});
   void client.invalidateQueries({queryKey:["access-scope"]});
   void client.invalidateQueries({queryKey:["organization-subscription"]});
  },
  onError:e=>{setRemove(null);notify({tone:"danger",title:"No se pudo desactivar",message:e.message});},
 });
 const list=locations.data;
 const createDisabled=!canManage||capacity.blocked||save.isPending||deactivate.isPending;
 function create(){if(!createDisabled)setDraft({...blankLocation,fiscalProfileId:profiles.data?.items.find(x=>x.default)?.id??""});}
 return <><PageHeader title="Locales" description={reason||"Administra sedes y asigna a cada una su jurisdicción fiscal."} action={canManage?<><Button icon="plus" onClick={create} disabled={createDisabled} title={reason||undefined}>Nuevo local</Button>{canReadPlan&&subscription.isError&&<Button kind="secondary" icon="refresh" onClick={()=>subscription.refetch()}>Reintentar</Button>}</>:undefined}/>
  <section className="panel management catalog-panel">
   {locations.isLoading||canReadPlan&&subscription.isLoading?<TableSkeleton columns={locationColumns} label="Cargando locales"/>:locations.isError?<ErrorState title="No pudimos cargar los locales" text={locations.error.message} onRetry={()=>void locations.refetch()}/>:!list?.items.length?<EmptyState icon="store" title="Aún no hay locales" text="Registra el primer local para iniciar la operación." action={canManage?<Button icon="plus" onClick={create} disabled={createDisabled}>Nuevo local</Button>:undefined}/>:<DataTable label="Locales de la organización" containerClassName="hover-scroll"><thead><tr><th>Local</th><th>Contacto</th><th>País / moneda</th><th>Horario</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{list.items.map((item,i)=><tr className={i%2?"alternate":""} key={item.id}><td><span className={`row-icon r${i%3}`}><Icon name="store"/></span><b>{item.name}</b><small>{item.address||"Sin dirección"}</small></td><td>{item.phone||"—"}<small>{item.openingHours||""}</small></td><td><b>{item.country} / {item.currency}</b></td><td>{item.timezone}</td><td><Status active={item.active}>{item.active?"Activo":"Inactivo"}</Status></td><td>{canManageLocation(item.id)&&<div className="table-actions"><RowActionButton action="edit" onClick={()=>setDraft({...item})}/>{item.active&&<RowActionButton action="deactivate" stateLabel={`Estado de ${item.name}`} onClick={()=>setRemove(item)}/>}</div>}</td></tr>)}</tbody></DataTable>}
   <Pagination page={page} size={size} total={list?.total??0} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/>
  </section>
  {draft&&(profiles.isLoading?<RemoteModalSkeleton className="size-lg" label="Cargando datos del local" title={draft.id?"Editar local":"Nuevo local"} close={()=>setDraft(null)}/>:<LocationDialog value={draft} profiles={profiles.data?.items.filter(x=>x.active)??[]} busy={save.isPending} close={()=>setDraft(null)} save={(value,tips)=>save.mutate({value,tips})}/>)}
  <ConfirmDialog open={Boolean(remove)} title="Desactivar local" description={`El local “${remove?.name??""}” dejará de admitir nuevas operaciones, pero conservará su historial.`} confirmLabel="Desactivar" pending={deactivate.isPending} onCancel={()=>setRemove(null)} onConfirm={()=>remove&&deactivate.mutate(remove.id)}/>
 
 </>;
}
// Tips are part of the location form. Only the reserved company administrator
// sees the section (editable); they are sent only when changed, so saving an
// untouched new location keeps inheriting the company's settings.
// Delivery (enlace/QR del local) solo aparece al editar: necesita el id del local.
// Lo mismo la pestaña «Dispositivos de pago»: los teléfonos que reportan Yape y
// Plin quedan ligados a este local, se vinculan por QR y solo se revocan.
function tipSummary(value:TipSettings|null){
 if(!value||value.mode==="disabled")return "Desactivadas";
 return `${value.mode==="suggest"?"Sugerir":"Cobrar"} ${value.percentage}%`;
}
function LocationDialog({value:initial,profiles,busy,close,save}:{value:(typeof blankLocation)&{id?:string};profiles:Profile[];busy:boolean;close:()=>void;save:(v:typeof initial,tips?:TipSettings)=>void}){
 const{organization,can,modules}=useSession();
 const deposit=Number(initial.reservationDepositAmount??0)>0;
 const{register,control,setValue,setError,handleSubmit,formState:{errors,isDirty,isSubmitted}}=useForm<typeof initial>({defaultValues:{...initial,reservationPreNoticeMinutes:initial.reservationPreNoticeMinutes??30,reservationDepositEnabled:deposit,reservationDepositAmount:deposit?initial.reservationDepositAmount:""},resolver:locationResolver,mode:"onSubmit",reValidateMode:"onChange"});
 const[address,latitude,longitude]=useWatch({control,name:["address","latitude","longitude"]});
 const[addressResolving,setAddressResolving]=useState(false);
 const tipPolicy=useQuery({queryKey:["tip-settings",organization?.id,"location-form",initial.id??"new"],queryFn:()=>initial.id?getTipSettings("location",initial.id):getTipSettings("organization"),retry:false,refetchOnWindowFocus:false});
 const[tips,setTips]=useState<TipSettings|null>(null);
 const[confirmDiscard,setConfirmDiscard]=useState(false);
 const[showReservations,setShowReservations]=useState(false);
 const[showTipsPanel,setShowTipsPanel]=useState(false);
 const forbidden=tipPolicy.error instanceof ApiClientError&&tipPolicy.error.status===403;
 const showTips=tipPolicy.isLoading||(tipPolicy.isError&&!forbidden)||Boolean(tipPolicy.data?.editable);
 const tipValue=tips??(tipPolicy.data?tipDraftFromPolicy(tipPolicy.data):null);
 const profileId=useWatch({control,name:"fiscalProfileId"});
 const districtCode=useWatch({control,name:"districtCode"});
 const preNoticeMinutes=useWatch({control,name:"reservationPreNoticeMinutes"});
 const toleranceMinutes=useWatch({control,name:"reservationToleranceMinutes"});
 const autoConfirm=useWatch({control,name:"reservationAutoConfirm"});
 const depositEnabled=useWatch({control,name:"reservationDepositEnabled"});
 const depositAmount=useWatch({control,name:"reservationDepositAmount"});
 const currency=profiles.find(profile=>profile.id===profileId);
 const country=currency?.country;
 const showDevices=Boolean(initial.id)&&can("organizations.manage");
 const[tab,setTab]=useState<"data"|"devices">("data");
 const activeDevices=useActivePayDeviceCount(initial.id,showDevices);
 const hasErrors=Object.keys(errors).length>0;
 const dirty=isDirty||Boolean(tips);
 const hasPin=latitude!=null&&longitude!=null;
 const hasDeposit=Boolean(depositEnabled)&&Number(depositAmount)>0;
 const depositSummary=hasDeposit?`Garantía ${currency?.currencySymbol?`${currency.currencySymbol} `:""}${depositAmount}`:"Sin garantía";
 const preNoticeValue=Number(preNoticeMinutes??30);
 const preNoticeSummary=preNoticeValue>0?`Preaviso ${preNoticeValue} min`:"Sin preaviso";
 const reservationsSummary=<span className={`location-summary-pill${hasDeposit?" is-warning":""}`}>{autoConfirm?"Confirmación automática":"Confirmación del local"} · {preNoticeSummary} · Tolerancia {Number(toleranceMinutes??15)} min · {depositSummary}</span>;
 const tipsTone=tipPolicy.isLoading||tipPolicy.isError||!tipValue||tipValue.mode==="disabled"?"":tipValue.mode==="collect"?" is-brand":" is-primary";
 const tipsSummary=<span className={`location-summary-pill${tipsTone}`}>{tipPolicy.isLoading?"Cargando…":tipPolicy.isError?"No disponible":tipSummary(tipValue)}</span>;
 const dateTime=(value:string)=>formatRegionalDateTime(value,{country,timeZone:initial.timezone},{dateStyle:"medium",timeStyle:"short"});
 function requestClose(){
  if(busy)return;
  if(dirty){setConfirmDiscard(true);return}
  close();
 }
 function clearPin(){
  setValue("latitude",null,{shouldDirty:true});
  setValue("longitude",null,{shouldDirty:true});
 }
 const submitLocation=(v:typeof initial)=>{if(addressResolving)return;if(country==="PE"&&!v.districtCode){setError("districtCode",{message:"Selecciona el distrito del local."});return;}save({...v,districtCode:country==="PE"?v.districtCode:""},tips&&tipPolicy.data?.editable?tips:undefined)};
 const submit=handleSubmit(submitLocation,invalid=>{if(invalid.reservationPreNoticeMinutes||invalid.reservationToleranceMinutes||invalid.reservationDepositAmount)setShowReservations(true)});
 return <><div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal size-lg location-dialog modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="location-dialog-title" aria-busy={busy||undefined}><ModalHeader title={initial.id?"Editar local":"Nuevo local"} titleId="location-dialog-title" onClose={requestClose} busy={busy} closeLabel="Cerrar"/>{showDevices&&<div className="location-dialog-tabs"><Tabs label="Secciones del local" value={tab} onChange={setTab} items={[{value:"data",label:"Datos",icon:"store"},{value:"devices",label:"Dispositivos",icon:"phoneApp",count:activeDevices}]}/></div>}<ModalForm hidden={tab!=="data"} onSubmit={submit} noValidate inert={busy}><ModalBody className="location-dialog-body"><div className="form-sections-flow location-form-flow"><FormSection icon="store" tone="primary" title="Datos del local" bare><div className="form-grid location-form-grid"><div className="location-row-identity"><FormField label="Nombre" error={errors.name?.message}><Input icon="store" maxLength={120} {...register("name")} placeholder="Sede Miraflores"/></FormField><FormField label="Perfil fiscal" error={errors.fiscalProfileId?.message}><Select {...register("fiscalProfileId")}><option value="">Seleccionar perfil</option>{profiles.map(p=><option key={p.id} value={p.id}>{p.countryName} · {p.currency} · {p.taxName} {Number(p.taxRate)*100}%</option>)}</Select></FormField><FormField as="div" label="Zona horaria" error={errors.timezone?.message}><Controller name="timezone" control={control} render={({field})=><TimezoneSelect value={field.value} onChange={field.onChange} onBlur={field.onBlur} name={field.name} inputRef={field.ref} invalid={Boolean(errors.timezone)} disabled={busy}/>}/></FormField></div><div className="location-row-schedule"><FormField label="Teléfono" optional error={errors.phone?.message}><Input icon="phone" type="tel" inputMode="tel" {...register("phone")} placeholder="+51 999 888 777"/></FormField><FormField label="Horario de atención" optional error={errors.openingHours?.message}><Input {...register("openingHours")} placeholder="Lun–Dom 12:00 – 23:00"/></FormField><FormField label="Fecha de apertura" optional icon={false}><Input type="date" {...register("openedOn")}/></FormField></div></div></FormSection><FormSection icon="mapPin" tone="brand" title="Ubicación" bare><div className="form-grid location-form-grid">{country==="PE"&&<GeographicFields key={country} value={districtCode??""} disabled={busy} error={errors.districtCode?.message} onChange={code=>setValue("districtCode",code,{shouldDirty:true,shouldValidate:true})}/>}<div className="span-2 location-map-stack"><LocationMap onResolvingChange={setAddressResolving} addressError={errors.address?.message} latitude={latitude} longitude={longitude} address={address} onAddressChange={a=>setValue("address",a,{shouldDirty:true,shouldValidate:Boolean(errors.address)})} onChange={c=>{setValue("latitude",c.lat,{shouldDirty:true});setValue("longitude",c.lng,{shouldDirty:true})}}/><div className={`location-place-bar${hasPin?" is-located":""}`}><span className={`location-place-status${hasPin?"":" is-muted"}`}><Icon name="mapPin" size={14}/><span>{hasPin?"Ubicada en el mapa":"Elige una sugerencia o haz clic en el mapa para fijar el pin"}</span></span>{hasPin&&<button type="button" className="location-place-clear" onClick={clearPin} disabled={busy}>Quitar pin</button>}</div></div></div></FormSection><div className="location-disclosures">{modules?.reservas&&<FormDisclosure className="location-disclosure" title="Reservas" summary={reservationsSummary} open={showReservations} onToggle={()=>setShowReservations(open=>!open)}><div className="location-disclosure-panel"><label className="location-toggle"><input type="checkbox" {...register("reservationAutoConfirm")}/><IconTile name="check" tone={autoConfirm?"primary":"neutral"} size="sm"/><span className="location-toggle-copy"><b>Confirmar reservas automáticamente</b><small>Confirma las reservas del chat cuando haya una mesa disponible. Si lo desactivas, el equipo debe confirmarlas.</small></span><span className="location-toggle-track" aria-hidden="true"/></label><label className="location-toggle is-warning"><input type="checkbox" {...register("reservationDepositEnabled")}/><IconTile name="wallet" tone={depositEnabled?"warning":"neutral"} size="sm"/><span className="location-toggle-copy"><b>Cobrar garantía</b><small>Solicita un adelanto al registrar cada reserva</small></span><span className="location-toggle-track" aria-hidden="true"/></label><div className="location-reservations-grid"><FormField label="Preaviso en mesa" error={errors.reservationPreNoticeMinutes?.message}><MoneyInput symbol="min" position="after" {...register("reservationPreNoticeMinutes")}/></FormField><FormField label="Tolerancia de llegada" error={errors.reservationToleranceMinutes?.message}><MoneyInput symbol="min" position="after" {...register("reservationToleranceMinutes")}/></FormField><FormField label="Importe de garantía" error={errors.reservationDepositAmount?.message}><MoneyInput symbol={currency?.currencySymbol??""} position={currency?.currencyPosition} disabled={!depositEnabled} placeholder={depositEnabled?"0.00":"Sin costo"} {...register("reservationDepositAmount")}/></FormField></div><p className="location-section-note">Política del local: se aplica automáticamente a todas las reservas nuevas. El preaviso alerta en la mesa antes del inicio (0 desactiva el preaviso).</p></div></FormDisclosure>}{showTips&&<FormDisclosure className="location-disclosure" title="Propinas" summary={tipsSummary} open={showTipsPanel} onToggle={()=>setShowTipsPanel(open=>!open)}><div className="location-disclosure-panel">{tipPolicy.isLoading?<div className="organization-field-skeleton" role="status" aria-busy="true" aria-label="Cargando propinas"><Skeleton width="var(--size-120)" height="var(--size-11)"/><Skeleton height="var(--control-height)"/></div>:tipPolicy.isError?<ErrorState title="No pudimos cargar las propinas" text={tipPolicy.error.message} onRetry={()=>void tipPolicy.refetch()} retrying={tipPolicy.isFetching}/>:tipValue&&tipPolicy.data&&<TipSettingsFields value={tipValue} onChange={setTips} disabled={busy} currency={tipPolicy.data.currency} channelOptions={tipPolicy.data.channelOptions}/>}</div></FormDisclosure>}{initial.id&&<LocationDeliverySection locationId={initial.id} locationName={initial.name} disabled={busy} editable={can("organizations.manage")}/>}</div>{isSubmitted&&hasErrors&&<InlineNotice tone="danger">Revisa los campos marcados antes de guardar.</InlineNotice>}</div></ModalBody><ModalFooter status={initial.id?<Status active={initial.active}>{initial.active?"Activo":"Inactivo"}</Status>:undefined}><Button action="cancel" onClick={requestClose} disabled={busy}>Cancelar</Button><Button type="submit" icon="check" disabled={busy||addressResolving||(showTips&&tipPolicy.isLoading)} loading={busy}>{busy?"Guardando…":"Guardar"}</Button></ModalFooter></ModalForm>{showDevices&&tab==="devices"&&initial.id&&<ModalBody className="location-devices-body"><PayDevicesPanel locationId={initial.id} locationName={initial.name} dateTime={dateTime}/></ModalBody>}</Dialog></div><ConfirmDialog open={confirmDiscard} title="¿Descartar los cambios?" description="Los datos que ingresaste no se guardarán." confirmLabel="Descartar" onCancel={()=>setConfirmDiscard(false)} onConfirm={()=>{setConfirmDiscard(false);close()}}/></>}

const blankProfile:ProfileDraft={country:"PE",currency:"PEN",currencyPosition:"before",taxName:"IGV",taxPercent:"18",taxIncluded:false,default:false,specialTaxRegime:""};
export function FiscalManager(){const{notify}=useFeedback();const{can}=useSession();const canManage=can("organizations.manage");const client=useQueryClient();const[page,setPage]=useState(1);const[size,setSize]=useState(10);const[draft,setDraft]=useState<(typeof blankProfile)&{id?:string}|null>(null);const[removeProfile,setRemoveProfile]=useState<Profile|null>(null);const profiles=useQuery({queryKey:["fiscal-profiles",page,size],queryFn:()=>listProfiles(page,size)});const saveProfile=useMutation({mutationFn:(v:ProfileDraft)=>persistProfile(v),onSuccess:()=>{setDraft(null);void client.invalidateQueries({queryKey:["fiscal-profiles"]});void client.invalidateQueries({queryKey:["org-settings"]});notify({tone:"success",title:"Perfil fiscal guardado",message:"La jurisdicción ya está disponible para los locales de la empresa."})},onError:e=>notify({tone:"danger",title:"No se pudo guardar",message:e.message})});const deactivateProfile=useMutation({mutationFn:(id:string)=>removeProfileApi(id),onSuccess:()=>{setRemoveProfile(null);void client.invalidateQueries({queryKey:["fiscal-profiles"]});notify({tone:"success",title:"Perfil desactivado",message:"El perfil conserva su historial."})},onError:e=>{setRemoveProfile(null);notify({tone:"danger",title:"No se pudo desactivar",message:e.message})}});const currencies=profiles.data?.currencyOptions??[];const countries=profiles.data?.countryOptions??[];const canCreate=canManage&&countries.length>0;const newProfile=()=>{const first=countries[0];if(first)setDraft({...blankProfile,country:first.code,currency:first.defaultCurrency,default:!profiles.data?.total})};const editing=profiles.data?.items.find(p=>p.id===draft?.id);return <><PageHeader title="Impuestos" description="Impuesto de cada país donde opera la empresa." action={canCreate&&<Button icon="plus" onClick={newProfile}>Nuevo perfil</Button>}/><SpecialTaxNotices profiles={profiles.data?.items??[]}/><ProfilesTable query={profiles} page={page} size={size} setPage={setPage} setSize={setSize} edit={setDraft} create={canCreate?newProfile:undefined} remove={setRemoveProfile} canManage={canManage}/> {draft&&(profiles.isLoading?<RemoteModalSkeleton label="Cargando opciones fiscales" title={draft.id?"Editar perfil":"Nuevo perfil"} close={()=>setDraft(null)}/>:<ProfileDialog value={draft} shared={(profiles.data?.total??0)>(draft.id?1:0)} current={editing&&{code:editing.country,name:editing.countryName,defaultCurrency:editing.currency}} countries={countries} currencies={currencies} specialRegimes={profiles.data?.specialTaxRegimeOptions??[]} busy={saveProfile.isPending} close={()=>setDraft(null)} save={v=>saveProfile.mutate(v)}/>)}<ConfirmDialog open={Boolean(removeProfile)} title="Desactivar perfil fiscal" description={`El perfil de ${removeProfile?.countryName??""} dejará de estar disponible para nuevos locales.`} confirmLabel="Desactivar" pending={deactivateProfile.isPending} onCancel={()=>setRemoveProfile(null)} onConfirm={()=>removeProfile&&deactivateProfile.mutate(removeProfile.id)}/></>}

// Every enrolled profile whose reduced IGV is ending or ended warns on top.
function SpecialTaxNotices({profiles}:{profiles:Profile[]}){return <>{profiles.map(p=>{const notice=p.active&&p.specialTax?specialTaxNotice(p.specialTax,`${p.taxName} ${percentOf(p.taxRate,p.country)}`,p.country):null;return notice&&<InlineNotice key={p.id} className="special-tax-notice" tone={notice.tone} title={`${p.countryName}: ${notice.title.charAt(0).toLowerCase()}${notice.title.slice(1)}`}>{notice.text}</InlineNotice>})}</>}
function ProfilesTable({query,page,size,setPage,setSize,edit,create,remove,canManage}:{query:ReturnType<typeof useQuery<ProfilesResponse,Error>>;page:number;size:number;setPage:(n:number)=>void;setSize:(n:number)=>void;edit:(v:(typeof blankProfile)&{id?:string})=>void;create?:()=>void;remove:(p:Profile)=>void;canManage:boolean}){return <section className="panel management catalog-panel">{query.isLoading?<TableSkeleton columns={profileColumns} label="Cargando perfiles fiscales"/>:query.isError?<ErrorState title="No pudimos cargar los perfiles fiscales" text={query.error.message} onRetry={()=>void query.refetch()}/>:!query.data?.items.length?(create?<EmptyState icon="receipt" title="Aún no hay perfiles fiscales" text="Crea una jurisdicción para configurar tus locales." action={<Button icon="plus" onClick={create}>Nuevo perfil</Button>}/>:<EmptyState icon="receipt" title="Sin perfiles fiscales" text="No hay perfiles disponibles para consultar."/>):<DataTable label="Perfiles fiscales" containerClassName="hover-scroll"><thead><tr><th>País</th><th>Moneda</th><th>Impuesto</th><th>Locales</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{query.data.items.map((p,i)=><tr className={i%2?"alternate":""} key={p.id}><td><span className={`row-icon r${i%3}`}><Icon name="receipt" size={18}/></span><b>{p.countryName}</b><small>{p.country}{p.default&&query.data.total>1?" · Para locales nuevos":""}</small></td><td>{p.currency} · {p.currencySymbol}</td><td>{p.taxName} · {percentOf(p.taxRate,p.country)}{p.specialTax&&<small>{p.specialTax.rate?`MYPE: ${percentOf(p.specialTax.rate,p.country)} hoy`:"MYPE: sin tasa hoy"}</small>}</td><td>{p.assignedLocations}</td><td><Status active={p.active}>{p.active?"Activo":"Inactivo"}</Status></td><td><div className="table-actions">{canManage&&<><RowActionButton action="edit" onClick={()=>edit({id:p.id,country:p.country,currency:p.currency,currencyPosition:p.currencyPosition,taxName:p.taxName,taxPercent:String(Number(p.taxRate)*100),taxIncluded:p.taxIncluded,default:p.default,specialTaxRegime:p.specialTaxRegime??""})}/>{p.active&&!p.default&&<RowActionButton action="deactivate" stateLabel={`Estado de ${p.countryName}`} onClick={()=>remove(p)}/>}</>}</div></td></tr>)}</tbody></DataTable>}<Pagination page={page} size={size} total={query.data?.total??0} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/></section>}
function formatFiscalSample(amount:number,symbol:string,position:"before"|"after",decimals:number){
 const formatted=amount.toFixed(decimals);
 return position==="before"?`${symbol} ${formatted}`:`${formatted} ${symbol}`;
}
function ProfileDialog({value:initial,shared,current,countries:available,currencies,specialRegimes,busy,close,save}:{value:(typeof blankProfile)&{id?:string};shared:boolean;current?:Country;countries:Country[];currencies:Currency[];specialRegimes:SpecialTaxRegime[];busy:boolean;close:()=>void;save:(v:typeof initial)=>void}){
 const{register,setValue,handleSubmit,control,formState:{errors}}=useForm<typeof initial>({defaultValues:initial,resolver:profileResolver,mode:"onSubmit",reValidateMode:"onChange"});
 const countries=current?[current,...available]:available;
 const[country,currency,currencyPosition,enrolled,taxName,taxPercent,taxIncluded]=useWatch({control,name:["country","currency","currencyPosition","specialTaxRegime","taxName","taxPercent","taxIncluded"]});
 const currencyInfo=currencies.find(c=>c.code===currency);
 const currencyName=currencyInfo?.name;
 const currencySymbol=currencyInfo?.symbol||currency||"S/";
 const currencyDecimals=currencyInfo?.decimals??2;
 const countryRegimes=regimesForCountry(specialRegimes,country);
 const activeRegime=countryRegimes.find(r=>r.code===enrolled);
 const activeRegimeStatus=activeRegime?specialTaxStatusOn(activeRegime,new Date().toLocaleDateString("en-CA")):null;
 const parsedPercent=Number(taxPercent);
 const generalRate=Number.isFinite(parsedPercent)&&parsedPercent>=0&&parsedPercent<=100?parsedPercent/100:0;
 const effectiveRate=activeRegimeStatus?.rate?Number(activeRegimeStatus.rate):generalRate;
 const effectiveRateLabel=activeRegimeStatus?.rate?percentOf(activeRegimeStatus.rate,country):`${Number.isFinite(parsedPercent)&&parsedPercent>=0&&parsedPercent<=100?parsedPercent:0}%`;
 const taxLabel=taxName.trim()||"Impuesto";
 const sampleTotal=taxIncluded?100:100*(1+effectiveRate);
 const sampleBase=taxIncluded?100/(1+effectiveRate):100;
 const sampleTax=sampleTotal-sampleBase;
 const sampleBefore=formatFiscalSample(100,currencySymbol,"before",currencyDecimals);
 const sampleAfter=formatFiscalSample(100,currencySymbol,"after",currencyDecimals);
 const countryField=register("country",{onChange:e=>{const found=countries.find(x=>x.code===e.target.value);if(found)setValue("currency",found.defaultCurrency);setValue("specialTaxRegime","")}});
 return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal profile-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="profile-dialog-title" aria-busy={busy||undefined}>
  <ModalHeader title={initial.id?"Editar perfil":"Nuevo perfil"} titleId="profile-dialog-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
  <ModalForm onSubmit={handleSubmit(v=>save(v))} noValidate inert={busy}>
   <ModalBody className="profile-dialog-body">
    <div className="form-sections-flow profile-form-flow">
     <FormSection icon="mapPin" tone="primary" appearance="vivid" title="Jurisdicción y moneda" bare>
      <div className="form-grid profile-form-grid">
       <FormField label="País" error={errors.country?.message}><Select {...countryField}>{countries.map(c=><option key={c.code} value={c.code}>{c.name} ({c.code})</option>)}</Select></FormField>
       <FormField label="Moneda" help="Según el país." error={errors.currency?.message}><Input readOnly tabIndex={-1} value={currencyName?`${currency} — ${currencyName}`:currency}/></FormField>
       <FormField as="div" className="span-2" label="Posición del símbolo">
        <div className="profile-position-group" role="radiogroup" aria-label="Posición del símbolo">
         <label className="profile-position-option"><input type="radio" value="before" {...register("currencyPosition")}/><span className="profile-position-check" aria-hidden="true"><Icon name="check" size={14}/></span><b>Antes del monto</b><span className="profile-position-sample">{sampleBefore}</span></label>
         <label className="profile-position-option"><input type="radio" value="after" {...register("currencyPosition")}/><span className="profile-position-check" aria-hidden="true"><Icon name="check" size={14}/></span><b>Después del monto</b><span className="profile-position-sample">{sampleAfter}</span></label>
        </div>
       </FormField>
      </div>
     </FormSection>
     <FormSection icon="tax" tone="brand" appearance="vivid" title="Impuesto y régimen" bare>
      <div className="form-grid profile-form-grid">
       <FormField label="Nombre del impuesto" error={errors.taxName?.message}><Input icon="tax" maxLength={30} {...register("taxName")} placeholder="IGV"/></FormField>
       <FormField label="Porcentaje" icon={false} error={errors.taxPercent?.message}><MoneyInput symbol="%" position="after" min="0" max="100" step="0.0001" {...register("taxPercent")}/></FormField>
       <div className="span-2 profile-toggles">
        <label className="profile-toggle">
         <input type="checkbox" {...register("taxIncluded")}/>
         <IconTile name="percent" tone={taxIncluded?"primary":"neutral"} size="sm"/>
         <span className="profile-toggle-copy"><b>Impuesto incluido en el precio</b><small>{taxIncluded?"Los precios de tu carta ya incluyen el impuesto.":"El impuesto se suma al subtotal al cobrar."}</small></span>
         <span className="profile-toggle-track" aria-hidden="true"/>
        </label>
        {countryRegimes.map(regime=><SpecialRegimeSwitch key={regime.code} variant="card" regime={regime} country={country} general={`${taxName} ${taxPercent} %`} checked={enrolled===regime.code} disabled={busy} onChange={on=>setValue("specialTaxRegime",on?regime.code:"",{shouldDirty:true})}/>)}
        {shared&&<label className="switch-row compact span-2"><input type="checkbox" {...register("default")}/><span/><b>Usar para locales nuevos</b></label>}
       </div>
      </div>
     </FormSection>
    </div>
   </ModalBody>
   <div className="profile-preview-bar" aria-live="polite">
    <div className="profile-preview-copy">
     <IconTile name="receipt" tone="navy" appearance="vivid" size="sm"/>
     <div>
      <div className="profile-preview-head"><b>Ejemplo de cobro</b>{activeRegimeStatus?.rate&&<span className="profile-preview-badge">MYPE {effectiveRateLabel}</span>}</div>
      <small>Base {formatFiscalSample(sampleBase,currencySymbol,currencyPosition,currencyDecimals)} + {taxLabel} ({effectiveRateLabel}) {formatFiscalSample(sampleTax,currencySymbol,currencyPosition,currencyDecimals)}</small>
     </div>
    </div>
    <strong className="profile-preview-total">{formatFiscalSample(sampleTotal,currencySymbol,currencyPosition,currencyDecimals)}</strong>
   </div>
   <ModalFooter><Button action="cancel" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" icon="check" disabled={busy} loading={busy}>{busy?"Guardando…":"Guardar"}</Button></ModalFooter>
  </ModalForm>
 </Dialog></div>;
}
