"use client";
import {useQuery} from "@tanstack/react-query";
import {ErrorState,FieldLabel,Skeleton} from "@/design-system";
import {useCurrency,useMoney,useSession} from "@/providers";
import {convertMeasurementQuantity,type MeasurementUnit} from "@/shared/units/measurement-unit";
import {formatRegionalNumber} from "@/shared/i18n/regional-format";
import {isPermissionError} from "@/shared/api/client";
import {getRecipePricingSettings,loadRecipeCostSource,type RecipeCostSource,type RecipeDraft} from "../infrastructure/recipes-api";
import "./recipe-cost-panel.css";

export function calculateRecipeReference(draft:RecipeDraft,source:RecipeCostSource,units:MeasurementUnit[],foodCostPercent:number,decimals:number){
 const yieldQuantity=Number(draft.yieldQuantity),salePrice=Number(source.price);
 const missing:string[]=[];let base=0,waste=0;
 let invalid=!draft.items.length||!Number.isFinite(yieldQuantity)||yieldQuantity<=0||source.price.trim()===""||!Number.isFinite(salePrice)||salePrice<0;
 for(const item of draft.items){
  const stock=source.items.find(value=>value.id===item.inventoryItemId);
  const unitCost=Number(stock?.averageUnitCost),loss=Number(item.wastePercent||0);
  const quantity=Number(convertMeasurementQuantity(item.quantity,units.find(unit=>unit.code===item.consumptionUnit),units.find(unit=>unit.code===stock?.unit)));
  if(!stock||stock.averageUnitCost==null||!Number.isFinite(unitCost)||unitCost<=0){missing.push(stock?.name??"un insumo");continue}
  if(!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(loss)||loss<0||loss>=100){invalid=true;continue}
  const netCost=quantity*unitCost;
  const grossCost=netCost/(1-loss/100);
  base+=netCost;waste+=grossCost-netCost;
 }
 const complete=!invalid&&!missing.length;
 const portionCost=complete?(base+waste)/yieldQuantity:null;
 const margin=portionCost==null?null:salePrice-portionCost;
 const validTarget=Number.isFinite(foodCostPercent)&&foodCostPercent>0&&foodCostPercent<=100;
 const scale=10**decimals;
 const suggestedPrice=portionCost!=null&&validTarget?Math.max(1,Math.ceil(portionCost/(foodCostPercent/100)*scale-1e-8))/scale:null;
 return{complete,missing,invalid,baseCost:complete?base/yieldQuantity:null,wasteCost:complete?waste/yieldQuantity:null,portionCost,margin,marginPercent:margin!=null&&salePrice>0?margin/salePrice*100:null,suggestedPrice};
}

export function RecipeCostPanel({draft,ingredients,units}:{draft:RecipeDraft;ingredients:Record<string,{label:string}>;units:MeasurementUnit[]}){
 const money=useMoney();const currency=useCurrency();const{organization,location}=useSession();
 const pricing=useQuery({queryKey:["recipe-pricing-settings",organization?.id],queryFn:getRecipePricingSettings,staleTime:30000});
 const selected=draft.items.filter(item=>item.inventoryItemId).map(item=>({id:item.inventoryItemId,name:ingredients[item.inventoryItemId]?.label??"Insumo"}));
 const ready=Boolean(draft.productId&&selected.length&&selected.length===draft.items.length&&units.length);
 const source=useQuery({queryKey:["recipe-cost-source",organization?.id,location?.id,draft.productId,selected],queryFn:()=>loadRecipeCostSource(draft.productId,selected),enabled:ready,staleTime:30000});
 const amount=(value:number|null)=>value==null?"—":money(value);
 const rate=(value:number,digits=2)=>formatRegionalNumber(value,location?.country,{maximumFractionDigits:digits})+" %";
 const values=source.data&&pricing.data?calculateRecipeReference(draft,source.data,units,pricing.data.foodCostPercent,currency.decimals):null;
 const target=pricing.data?.foodCostPercent??0;
 const salePrice=Number(source.data?.price);
 const costShare=values?.portionCost!=null&&salePrice>0?values.portionCost/salePrice*100:null;
 const error=source.error??pricing.error;
 return <section className="recipe-cost-panel" aria-labelledby="recipe-cost-title">
  <header className="recipe-cost-head">
   <h3 id="recipe-cost-title" className="modal-section-title">Costo y precio</h3>
   {ready&&source.data&&<p className="recipe-cost-price">En Carta <strong>{money(source.data.price)}</strong></p>}
  </header>
  {!ready?<p className="recipe-cost-note">Selecciona el plato y sus insumos para calcular el costo.</p>
  :error?<ErrorState title="No pudimos consultar los costos" text={error.message} onRetry={isPermissionError(error)?undefined:()=>{void source.refetch();void pricing.refetch()}} retrying={source.isFetching||pricing.isFetching}/>
  :source.isPending||pricing.isPending?<div role="status" aria-label="Consultando costos de los insumos"><Skeleton height="var(--size-64)"/></div>
  :values?<>{!values.complete&&<p className="recipe-cost-note" role="status">{values.missing.length?"Falta el costo de "+values.missing.join(", ")+" en Inventario.":"Revisa las porciones, cantidades y unidades de los insumos."}</p>}
   {costShare!=null&&values.marginPercent!=null&&<RecipeCostBar costShare={costShare} target={target} label={`Costo ${rate(costShare,0)} y margen ${rate(values.marginPercent,0)} del precio en Carta; objetivo ${rate(target)}`} targetLabel={"Objetivo "+rate(target)}/>}
   <dl className="recipe-cost-facts">
    <div><dt><i className="recipe-cost-swatch" data-part="cost" aria-hidden="true"/>Costo{costShare!=null?" · "+rate(costShare,0):""}</dt><dd>{amount(values.portionCost)}</dd></div>
    <div><dt><i className="recipe-cost-swatch" data-part="margin" aria-hidden="true"/>Margen{values.marginPercent!=null?" · "+rate(values.marginPercent,0):""}</dt><dd data-negative={values.margin!=null&&values.margin<0||undefined}>{amount(values.margin)}</dd></div>
    <div className="recipe-cost-suggested"><dt><FieldLabel hint={`Costo por porción con merma entre el costo objetivo de ${rate(target)} (Mi restaurante). No incluye impuestos; el precio final lo defines en Carta.`}>Precio sugerido</FieldLabel></dt><dd>{amount(values.suggestedPrice)}</dd></div>
   </dl>
  </>:<p className="recipe-cost-note">No hay información de costos para esta receta.</p>}
 </section>;
}

function RecipeCostBar({costShare,target,label,targetLabel}:{costShare:number;target:number;label:string;targetLabel:string}){
 const clamp=(value:number)=>Math.min(100,Math.max(0,value));
 const marker=clamp(target);
 const edge=marker<15?"start":marker>85?"end":"center";
 return <div className="recipe-cost-bar" role="img" aria-label={label}>
  <div className="recipe-cost-track"><span className="recipe-cost-fill" data-full={costShare>=100||undefined} style={{width:clamp(costShare)+"%"}}/>{target>0&&<span className="recipe-cost-marker" style={{left:marker+"%"}}/>}</div>
  {target>0&&<span className="recipe-cost-target" data-edge={edge} style={{left:marker+"%"}} aria-hidden="true">{targetLabel}</span>}
 </div>;
}
