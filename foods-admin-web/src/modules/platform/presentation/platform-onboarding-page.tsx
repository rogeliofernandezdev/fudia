"use client";
import "./platform-onboarding.css";
import Link from "next/link";
import {useEffect,useState} from "react";
import {Controller,useForm,useWatch} from "react-hook-form";
import {useMutation,useQuery} from "@tanstack/react-query";
import {Icon,IconName} from "@/design-system/icons";
import {GeographicFields} from "@/modules/organizations";
import {LocationMap} from "@/design-system/location-map";
import {ApiClientError} from "@/shared/api/client";
import {Button,EmptyState,ErrorState,FormSection,FormField as Field,Input,PageHeader,Select} from "@/design-system";
import {pageRoutes} from "@/shared/routing/page-routes";
import {TimezoneSelect} from "@/design-system/timezone-select";
import {TipSettingsFields} from "@/modules/operations/tips";
import {countryLocationDefaults} from "../domain/onboarding-defaults";
import {useFeedback} from "@/providers/feedback-provider";
import type {PlatformOnboardingDraft} from "../domain/types";
import {onboardingResolver,onboardingStepFields} from "../domain/onboarding-schemas";
import {createPlatformOrganization,getPlatformOnboardingContext} from "../infrastructure/platform-api";
import {RestaurantProfileFields} from "@/modules/organizations/presentation/restaurant-profile-fields";
import {saveRestaurantProfile,type RestaurantProfileDraft} from "@/modules/organizations/infrastructure/restaurant-profile-api";
import {PlatformOnboardingSkeleton} from "./platform-skeletons";
import {SpecialRegimeSwitch} from "@/modules/organizations/presentation/special-tax-switch";
import {regimesForCountry} from "@/shared/fiscal/special-tax";
import {trialDaysLabel} from "../domain/subscription-status";

const blank:PlatformOnboardingDraft={
 legalName:"",tradeName:"",taxId:"",timezone:"",
 planId:"",billingCycle:"monthly",termsAccepted:false,
 country:"",currency:"",currencyPosition:"before",taxName:"IGV",taxRate:"18",taxIncluded:false,specialTaxRegime:"",
 locationName:"",locationCode:"",districtCode:"",address:"",locationPhone:"",locationHours:"",latitude:"",longitude:"",
 adminName:"",adminEmail:"",adminPassword:"",sendActivationEmail:true,
};

const steps:Array<{key:string;title:string;icon:IconName;heading:string}>=[
  {key:"empresa",title:"Restaurante",icon:"building",heading:"Datos del restaurante"},
  {key:"plan",title:"Plan y contrato",icon:"contract",heading:"Suscripción SaaS"},
  {key:"fiscal",title:"Fiscal",icon:"receipt",heading:"Perfil fiscal del primer local"},
  {key:"local",title:"Primer local",icon:"mapPin",heading:"Sede inicial"},
  {key:"admin",title:"Administrador",icon:"userCheck",heading:"Administrador de empresa"},
];
const lastStep=steps.length-1;

export function PlatformOnboardingPage(){
  const{notify}=useFeedback();
  const[step,setStep]=useState(0);
  const[addressResolving,setAddressResolving]=useState(false);
 const[identity,setIdentity]=useState<RestaurantProfileDraft>({foundedOn:"",logo:null,pages:[]});
 const[createdId,setCreatedId]=useState<string|null>(null),[readingImages,setReadingImages]=useState(false);
  const[reached,setReached]=useState(0);
  const context=useQuery({queryKey:["platform-onboarding-context"],queryFn:getPlatformOnboardingContext});
  const ctx=context.data;
  const loadError=context.error instanceof Error?context.error.message:"";
  const firstPlanId=ctx?.plans[0]?.id??"";

  const{register,control,setValue,setError,getValues,trigger,reset,handleSubmit,formState:{errors}}=useForm<PlatformOnboardingDraft>({
    defaultValues:blank,resolver:onboardingResolver,mode:"onSubmit",reValidateMode:"onChange",
  });
  const[planId,billingCycle,address,latitude,longitude,districtCode]=useWatch({control,name:["planId","billingCycle","address","latitude","longitude","districtCode"]});
  const country=useWatch({control,name:"country"});
  const sendActivationEmail=useWatch({control,name:"sendActivationEmail"});
  const[enrolled,taxName,taxRate]=useWatch({control,name:["specialTaxRegime","taxName","taxRate"]});
  const selectedPlan=ctx?.plans.find(plan=>plan.id===planId)??null;

  useEffect(()=>{if(firstPlanId&&!getValues("planId"))setValue("planId",firstPlanId)},[firstPlanId,getValues,setValue]);
  useEffect(()=>{
    if(!ctx?.countryOptions.length||!ctx.currencyOptions.length)return;
    const currentCountry=getValues("country");
    const selectedCountry=ctx.countryOptions.find(country=>country.code===currentCountry)??ctx.countryOptions[0];
    const countryChanged=currentCountry!==selectedCountry.code;
    const defaults=countryLocationDefaults(selectedCountry,getValues());
    setValue("timezone",defaults.timezone);
    if(countryChanged)setValue("country",selectedCountry.code);
    const currentCurrency=getValues("currency");
    const defaultCurrency=ctx.currencyOptions.some(currency=>currency.code===selectedCountry.defaultCurrency)
      ?selectedCountry.defaultCurrency
      :ctx.currencyOptions[0].code;
    if(countryChanged||!ctx.currencyOptions.some(currency=>currency.code===currentCurrency))setValue("currency",defaultCurrency);
  },[ctx,getValues,setValue]);

  const save=useMutation({
    mutationFn:async(values:PlatformOnboardingDraft)=>{
 let id=createdId;
 if(!id){const created=await createPlatformOrganization({...values,foundedOn:identity.foundedOn});id=created.organizationId;setCreatedId(id);}
 await saveRestaurantProfile(identity,id,id);
 return id;
 },
    onSuccess:(_id,values)=>{
      setCreatedId(null);setIdentity({foundedOn:"",logo:null,pages:[]});
      const country=ctx?.countryOptions[0];
      const currency=country&&ctx?.currencyOptions.some(option=>option.code===country.defaultCurrency)
        ?country.defaultCurrency
        :ctx?.currencyOptions[0]?.code??"";
      notify({tone:"success",title:"Empresa registrada",message:values.sendActivationEmail
        ?"Enviaremos el enlace de activación al administrador de la empresa."
        :"La empresa, su suscripción, el local y el Administrador de empresa quedaron listos."});
      reset({...blank,planId:firstPlanId,country:country?.code??"",currency,timezone:country?.defaultTimezone??""});
      setStep(0);setReached(0);
    },
    onError:e=>{
      if(e instanceof ApiClientError&&e.code==="admin_email_already_registered"){setStep(lastStep);setError("adminEmail",{type:"server",message:e.message},{shouldFocus:true});}
      const message=e instanceof ApiClientError&&e.status>=500&&e.correlationId?`${e.message} Código de seguimiento: ${e.correlationId}`:e.message;
      notify({tone:"danger",title:createdId?"Restaurante creado; falta guardar la identidad":"No se pudo registrar",message});
    },
  });

  function goTo(index:number){if(!addressResolving&&index<=reached)setStep(index)}
  async function next(){
    if(addressResolving)return;
    if(!await trigger(onboardingStepFields[step],{shouldFocus:true}))return;
    const target=step+1;
    setStep(target);setReached(r=>Math.max(r,target));
  }
  const submit=handleSubmit(values=>{if(!addressResolving)save.mutate(values)},invalid=>{
    const index=onboardingStepFields.findIndex(fields=>fields.some(field=>invalid[field]));
    if(index>=0&&index!==step)setStep(index);
  });
  const err=(field:keyof PlatformOnboardingDraft)=>errors[field]?.message;
  const changeCountry=(code:string)=>{
    const country=ctx?.countryOptions.find(option=>option.code===code);
    if(!country)return;
    const current=getValues();
    const defaults=countryLocationDefaults(country,current);
    setValue("country",code,{shouldDirty:true,shouldValidate:Boolean(errors.country)});
    setValue("districtCode","");
    setValue("specialTaxRegime","");
    setValue("timezone",defaults.timezone,{shouldDirty:true,shouldValidate:Boolean(errors.timezone)});
    if(ctx?.currencyOptions.some(currency=>currency.code===country.defaultCurrency))setValue("currency",country.defaultCurrency);
  };
  const current=steps[step];

  return <><PageHeader title="Registrar empresa" description="Alta única y transaccional: empresa, contrato, fiscalidad, primer local y Administrador de empresa."/>
  {loadError?<ErrorState title="No pudimos cargar los catálogos" text={loadError} retrying={context.isFetching} onRetry={()=>void context.refetch()}/>:
  context.isLoading?<PlatformOnboardingSkeleton stepCount={steps.length}/>:
  !ctx?.plans.length?<EmptyState icon="settings" title="Primero crea un plan comercial" text="El alta de una empresa exige un plan activo con precio, límites, condiciones y módulos definidos." action={<Link className="button primary" href={pageRoutes.platformPlans}><Icon name="plus" size={18}/><span>Crear plan</span></Link>}/>:
  !ctx.countryOptions.length||!ctx.currencyOptions.length?<EmptyState icon="settings" title="Configura un país con WhatsApp activo" text="El onboarding necesita al menos un país activo, su moneda predeterminada activa y un canal de WhatsApp habilitado." action={<Link className="button primary" href={pageRoutes.platformGlobalSettings}><Icon name="settings" size={18}/><span>Abrir Países y WhatsApp</span></Link>}/>:
  <div className="onboarding-wizard">
 {createdId&&<p role="status">El restaurante ya fue creado. Reintenta guardar para completar el logo y la carta virtual sin volver a registrarlo.</p>}
    {createdId?<section className="panel management"><h2>Completar identidad del restaurante</h2><RestaurantProfileFields value={identity} onChange={setIdentity} maxPages={ctx.maxMenuPages} disabled={save.isPending} onBusy={setReadingImages}/><Button loading={save.isPending} disabled={save.isPending||readingImages} onClick={()=>save.mutate(getValues())}>Completar registro</Button></section>:<>
    <nav className="wizard-steps" aria-label="Pasos del registro">
      {steps.map((s,i)=><button key={s.key} type="button" className={"wizard-step"+(i===step?" active":i<reached?" done":"")} onClick={()=>goTo(i)} disabled={i>reached||save.isPending} aria-current={i===step?"step":undefined}>
        <span className="wizard-step-icon">{i<reached&&i!==step?<Icon name="check" size={18}/>:<Icon name={s.icon} size={18}/>}</span>
        <span className="wizard-step-label"><small>{i===step?"En curso":i<reached?"Completado":"Pendiente"}</small><b>{s.title}</b></span>
      </button>)}
    </nav>

    <form className="onboarding-form" noValidate onSubmit={e=>{e.preventDefault();if(step===lastStep)void submit();else void next()}}>
      <section className="panel management">
        <header><span className="modal-title-icon"><Icon name={current.icon} size={18}/></span><h2>{current.heading}</h2></header>

        {step===0&&<div className="form-grid">
          <Field className="span-2" label="Razón social" error={err("legalName")}><Input maxLength={180} {...register("legalName")} placeholder="Restaurante Perú SAC" autoComplete="organization"/></Field>
          <Field label="Nombre comercial" error={err("tradeName")}><Input maxLength={180} {...register("tradeName")} placeholder="Mi restaurante"/></Field>
          <Field label="Identificación fiscal" error={err("taxId")}><Input icon="badge" maxLength={32} inputMode="numeric" {...register("taxId")} placeholder="RUC 20512345678"/></Field>
        <div className="span-2"><RestaurantProfileFields value={identity} onChange={setIdentity} maxPages={ctx.maxMenuPages} disabled={save.isPending||readingImages} onBusy={setReadingImages}/></div></div>}

        {step===1&&<>
          <div className="form-grid">
            <Field className="span-2" label="Plan contratado" error={err("planId")}><Select {...register("planId")}>{ctx.plans.map(plan=><option key={plan.id} value={plan.id}>{plan.name+" · "+plan.code}</option>)}</Select></Field>
            <Field label="Ciclo de facturación"><Select {...register("billingCycle")}><option value="monthly">Mensual</option><option value="annual">Anual</option></Select></Field>
            <Field label="Precio contratado"><Input readOnly tabIndex={-1} value={selectedPlan?(selectedPlan.currency+" "+Number(billingCycle==="annual"?selectedPlan.annualPrice:selectedPlan.monthlyPrice).toFixed(2)):""}/></Field>
          </div>
          {selectedPlan&&<dl className="onboarding-plan-summary">
            <div><dt>Prueba gratuita</dt><dd>{trialDaysLabel(selectedPlan.trialDays,"No incluida")}</dd></div>
            <div><dt>Límite de locales</dt><dd>{selectedPlan.maxLocations??"Sin límite"}</dd></div>
            <div><dt>Límite de usuarios</dt><dd>{selectedPlan.maxUsers??"Sin límite"}</dd></div>
            <div><dt>Módulos</dt><dd>{selectedPlan.moduleKeys.length}</dd></div>
            <div><dt>Condiciones</dt><dd>{selectedPlan.termsVersion}</dd></div>
          </dl>}
          <label className={"onboarding-terms"+(errors.termsAccepted?" has-error":"")}>
            <input type="checkbox" {...register("termsAccepted")}/><span aria-hidden="true"><Icon name="check" size={14}/></span>
            <div><b>Condiciones aceptadas por el cliente</b>{err("termsAccepted")&&<small className="field-error" role="alert">{err("termsAccepted")}</small>}</div>
          </label>
        </>}

        {step===2&&<div className="form-grid">
          <Field label="País" error={err("country")}><Select {...register("country")} onChange={event=>changeCountry(event.target.value)}>{ctx.countryOptions.map(c=><option key={c.code} value={c.code}>{c.name+" ("+c.code+")"}</option>)}</Select></Field>
          <Field label="Moneda asociada" help="Se asigna automáticamente según el país." error={err("currency")}><Input className="onboarding-currency-readonly" readOnly tabIndex={-1} {...register("currency")}/></Field>
          <Field label="Nombre del impuesto" error={err("taxName")}><Input maxLength={30} {...register("taxName")} placeholder="IGV"/></Field>
          <Field label="Porcentaje %" error={err("taxRate")}><Input type="number" inputMode="decimal" min="0" max="100" step="0.0001" {...register("taxRate")} placeholder="18"/></Field>
          <Field label="Posición del símbolo"><Select {...register("currencyPosition")}><option value="before">Antes del monto</option><option value="after">Después del monto</option></Select></Field>
          <label className="switch-row compact"><input type="checkbox" {...register("taxIncluded")}/><span/><b>Impuesto incluido en el precio</b></label>
          {regimesForCountry(ctx.specialTaxRegimeOptions,country).map(regime=><SpecialRegimeSwitch key={regime.code} regime={regime} country={country} general={`${taxName} ${taxRate} %`} checked={enrolled===regime.code} onChange={on=>setValue("specialTaxRegime",on?regime.code:"",{shouldDirty:true})}/>)}
        </div>}

        {step===3&&<>
          <div className="form-grid">
            <Field as="div" className="span-2" label="Zona horaria" help="Sugerida según el país. Puedes cambiarla para este local." error={err("timezone")}>
              <Controller name="timezone" control={control} render={({field})=><TimezoneSelect value={field.value} onChange={field.onChange} onBlur={field.onBlur} name={field.name} inputRef={field.ref} invalid={Boolean(errors.timezone)} disabled={save.isPending||readingImages}/>}/>
            </Field>
            <Field className="span-2" label="Nombre del local" error={err("locationName")}><Input {...register("locationName")} placeholder="Sede principal"/></Field>
            <Field label="Teléfono"><Input icon="phone" type="tel" {...register("locationPhone")} placeholder="+51 999 888 777"/></Field>
            <Field label="Fecha de apertura" optional><Input type="date" {...register("locationOpenedOn")}/></Field>
            <Field className="span-2" label="Horario de atención"><Input {...register("locationHours")} placeholder="Lun-Dom 12:00-23:00"/></Field>
            {country==="PE"&&<GeographicFields key={country} value={districtCode??""} error={err("districtCode")} onChange={code=>setValue("districtCode",code,{shouldValidate:true})}/>}
            <div className="span-2">
              <LocationMap onResolvingChange={setAddressResolving} addressError={err("address")} latitude={latitude?Number(latitude):null} longitude={longitude?Number(longitude):null} address={address} onAddressChange={a=>setValue("address",a,{shouldValidate:Boolean(errors.address)})} onChange={c=>{setValue("latitude",c.lat.toFixed(7));setValue("longitude",c.lng.toFixed(7))}}/>
            </div>
          </div>
          {ctx.tipOptions&&<div className="onboarding-tips-section"><FormSection title="Propinas" icon="percent" bare><Controller name="tipSettings" control={control} render={({field})=><div className="tip-settings-form">
            <label className="tip-toggle">
              <input type="checkbox" checked={Boolean(field.value)} disabled={save.isPending||readingImages} onChange={event=>field.onChange(event.target.checked?(ctx.tipOptions!.countryDefaults[country]??ctx.tipOptions!.defaults):undefined)}/>
              <span className="tip-toggle-copy">
                <b>Configurar propinas para este local ahora</b>
                <small>Opcional. Puedes configurarlas después al editar el local en Locales.</small>
              </span>
              <span className="tip-toggle-track" aria-hidden="true"/>
            </label>
            {field.value&&<TipSettingsFields value={field.value} onChange={field.onChange} disabled={save.isPending||readingImages} currency={getValues("currency")} channelOptions={ctx.tipOptions!.channels}/>}
            {err("tipSettings")&&<p className="field-error" role="alert">{err("tipSettings")}</p>}
          </div>}/></FormSection></div>}
        </>}

        {step===4&&<div className="form-grid">
          <Field className="span-2" label="Nombre completo" error={err("adminName")}><Input {...register("adminName")} placeholder="Juan Pérez" autoComplete="off"/></Field>
          <Field className="span-2" label="Correo electrónico" error={err("adminEmail")}><Input icon="mail" type="email" {...register("adminEmail")} placeholder="admin@restaurante.com" autoComplete="off"/></Field>
          <label className="switch-row span-2">
            <input type="checkbox" {...register("sendActivationEmail")}/>
            <span aria-hidden="true"/>
            <b>Enviar enlace de activación<small>El administrador define su contraseña desde el correo.</small></b>
          </label>
          {!sendActivationEmail&&<Field className="span-2" label="Contraseña" error={err("adminPassword")}><Input type="password" {...register("adminPassword")} placeholder="Mínimo 8 caracteres" autoComplete="new-password"/></Field>}
        </div>}
      </section>

      <div className="wizard-footer">
        <div>{step>0&&<Button action="back" onClick={()=>setStep(s=>s-1)} disabled={save.isPending||readingImages}>Atrás</Button>}</div>
        <div>{step<lastStep
          ?<Button type="submit" action="continue" disabled={addressResolving}>Siguiente</Button>
          :<Button type="submit" icon="check" disabled={save.isPending||readingImages||addressResolving} loading={save.isPending}>{save.isPending?"Guardando…":"Guardar"}</Button>}</div>
      </div>
    </form></>}
  </div>}
  </>;
}
