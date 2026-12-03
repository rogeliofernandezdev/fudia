"use client";
import {useId,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {ErrorState,FormField,MoneyInput,Skeleton} from "@/design-system";
import {useSession} from "@/providers";
import {getRecipePricingSettings,saveRecipePricingSettings} from "../infrastructure/recipes-api";

export function useRecipePricingSettings(enabled:boolean){
 const{organization}=useSession(),client=useQueryClient();
 const key=["recipe-pricing-settings",organization?.id];
 const query=useQuery({queryKey:key,queryFn:getRecipePricingSettings,enabled,staleTime:30000});
 const[draft,setDraft]=useState<string|null>(null);
 const value=draft??(query.data?String(query.data.foodCostPercent):"");
 const number=Number(value);
 const invalid=draft!==null&&(value.trim()===""||!Number.isFinite(number)||number<0.01||number>100||Math.abs(number*100-Math.round(number*100))>1e-7);
 const dirty=enabled&&draft!==null&&value!==String(query.data?.foodCostPercent);
 async function persist(){
  if(!dirty)return;
  if(invalid)throw new Error("Indica un porcentaje mayor que 0 y hasta 100, con hasta dos decimales.");
  client.setQueryData(key,await saveRecipePricingSettings(number));setDraft(null);
  void client.invalidateQueries({queryKey:["recipes"]});
 }
 return{query,value,invalid,dirty,change:setDraft,reset:()=>setDraft(null),persist};
}

const foodCostPresets=["28","30","35"];

export function RecipePricingField({state,disabled}:{state:ReturnType<typeof useRecipePricingSettings>;disabled:boolean}){
 const id=useId();
 const{query}=state;
 if(query.isPending)return <div role="status" aria-label="Cargando porcentaje de recetas"><Skeleton height="var(--control-height)"/></div>;
 if(query.isError)return <ErrorState title="No pudimos cargar el porcentaje de recetas" text={query.error.message} onRetry={()=>void query.refetch()} retrying={query.isFetching}/>;
 if(!query.data)return <p>No hay configuración de costeo disponible.</p>;
 const currentNumber=Number(state.value);
 const validPercent=Number.isFinite(currentNumber)&&currentNumber>0&&currentNumber<=100;
 const costWidth=validPercent?Math.min(100,Math.max(0,currentNumber)):0;
 const marginPercent=validPercent?Math.max(0,Math.round((100-costWidth)*100)/100):0;
 return <FormField as="div" className="span-2" label="Costo objetivo de insumos" help="Se aplica a todas las recetas. El precio sugerido divide el costo por porción, con merma, entre este porcentaje." error={state.invalid?"Ingresa un valor entre 0,01 y 100, con hasta dos decimales.":undefined}>
  <div className="organization-recipe-card">
   <div className="organization-recipe-target">
    <MoneyInput id={id} symbol="%" position="after" aria-label="Costo objetivo de insumos, en porcentaje" required disabled={disabled} aria-invalid={state.invalid} value={state.value} onChange={event=>state.change(event.target.value)}/>
    <div className="organization-recipe-presets" role="group" aria-label="Porcentajes frecuentes">
     {foodCostPresets.map(preset=><button key={preset} type="button" className={`organization-recipe-preset${currentNumber===Number(preset)?" is-active":""}`} disabled={disabled} onClick={()=>state.change(preset)}>{preset}%</button>)}
    </div>
   </div>
   {validPercent&&<div className="organization-recipe-split" aria-label={`Costo objetivo ${costWidth}% y margen bruto ${marginPercent}%`}>
    <div className="organization-recipe-split-bar" aria-hidden="true">
     <span className="is-cost" style={{width:`${costWidth}%`}}/>
     <span className="is-margin"/>
    </div>
    <div className="organization-recipe-split-legend">
     <span className="is-cost"><i className="is-cost"/>Costo insumos <b>{costWidth}%</b></span>
     <span className="is-margin"><i className="is-margin"/>Margen bruto <b>{marginPercent}%</b></span>
    </div>
   </div>}
  </div>
 </FormField>;
}
