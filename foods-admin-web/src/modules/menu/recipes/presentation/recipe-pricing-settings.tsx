"use client";
import {useId,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {ErrorState,FormField,Input,Skeleton} from "@/design-system";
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

export function RecipePricingField({state,disabled}:{state:ReturnType<typeof useRecipePricingSettings>;disabled:boolean}){
 const id=useId();
 const{query}=state;
 if(query.isPending)return <div role="status" aria-label="Cargando porcentaje de recetas"><Skeleton height="var(--control-height)"/></div>;
 if(query.isError)return <ErrorState title="No pudimos cargar el porcentaje de recetas" text={query.error.message} onRetry={()=>void query.refetch()} retrying={query.isFetching}/>;
 if(!query.data)return <p>No hay configuración de costeo disponible.</p>;
 return <FormField label="Costo objetivo de insumos" help="Se aplica a todas las recetas. El precio sugerido divide el costo por porción, con merma, entre este porcentaje." error={state.invalid?"Ingresa un valor entre 0,01 y 100, con hasta dos decimales.":undefined}>
  <span className="money-input suffix">
   <Input id={id} aria-label="Costo objetivo de insumos, en porcentaje" type="number" inputMode="decimal" min="0.01" max="100" step="0.01" required disabled={disabled} aria-invalid={state.invalid} value={state.value} onChange={event=>state.change(event.target.value)}/>
   <span aria-hidden="true">%</span>
  </span>
 </FormField>;
}
