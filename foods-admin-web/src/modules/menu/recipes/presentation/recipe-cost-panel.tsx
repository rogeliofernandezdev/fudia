"use client";
import {useQuery} from "@tanstack/react-query";
import {ErrorState,Skeleton} from "@/design-system";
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
  base+=quantity*unitCost;waste+=quantity*unitCost*loss/100;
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
 const rate=(value:number|null)=>value==null?"—":formatRegionalNumber(value,location?.country,{maximumFractionDigits:2})+" %";
 const values=source.data&&pricing.data?calculateRecipeReference(draft,source.data,units,pricing.data.foodCostPercent,currency.decimals):null;
 const error=source.error??pricing.error;
 return <section className="recipe-cost-panel" aria-labelledby="recipe-cost-title">
  <h3 id="recipe-cost-title" className="modal-section-title">Costo y precio de referencia</h3>
  {!ready?<p>Selecciona el plato y sus insumos para calcular el costo.</p>
  :error?<ErrorState title="No pudimos consultar los costos" text={error.message} onRetry={isPermissionError(error)?undefined:()=>{void source.refetch();void pricing.refetch()}} retrying={source.isFetching||pricing.isFetching}/>
  :source.isPending||pricing.isPending?<div role="status" aria-label="Consultando costos de los insumos"><Skeleton height="var(--size-64)"/></div>
  :values?<>{!values.complete&&<p role="status">{values.missing.length?"Costeo incompleto. Falta registrar el costo de "+values.missing.join(", ")+".":"Revisa las porciones, cantidades y unidades de los insumos."}</p>}
   <dl className="recipe-cost-facts">
    <div><dt>Insumos por porción</dt><dd>{amount(values.baseCost)}</dd></div>
    <div><dt>Merma por porción</dt><dd>{amount(values.wasteCost)}</dd></div>
    <div><dt>Costo por porción</dt><dd>{amount(values.portionCost)}</dd></div>
    <div><dt>Precio en Carta</dt><dd>{source.data?money(source.data.price):"—"}</dd></div>
    <div><dt>Margen estimado</dt><dd>{amount(values.margin)}<small>{rate(values.marginPercent)}</small></dd></div>
    <div><dt>Precio sugerido sin impuestos</dt><dd><strong>{amount(values.suggestedPrice)}</strong><small>Costo objetivo: {rate(pricing.data?.foodCostPercent??null)}</small></dd></div>
   </dl>
   <p>Calculado automáticamente con el costo promedio de Inventario y las mermas de la receta. El costo objetivo se configura para todas las recetas en Mi restaurante. La sugerencia no incluye impuestos; el margen mostrado aún debe cubrir impuestos y gastos operativos. Tú defines el precio final en Carta.</p>
  </>:<p>No hay información de costos para esta receta.</p>}
 </section>;
}
