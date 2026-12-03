import {convertMeasurementQuantity,type MeasurementUnit} from "@/shared/units/measurement-unit";

export type RecipeCapacityOption={label:string;unit?:string;stockQuantity?:string};
export type RecipeCapacityLine={inventoryItemId:string;quantity:string;wastePercent:string;consumptionUnit?:string};

export type DraftRecipeShortage={
 ingredientName:string;
 maxPortions:number;
 required:string;
 available:string;
 unit:string;
};

export type DraftRecipeCapacity={
 complete:boolean;
 maxPortions:number|null;
 limitingIngredient:string|null;
 check:(pendingPortions:number)=>DraftRecipeShortage|null;
};

const SCALE=BigInt("1000000000");
const ZERO=BigInt(0);
const HUNDRED=BigInt(100);

function parseScaled(raw:string):bigint|null{
 const clean=raw.trim();
 if(!/^\d+(\.\d{1,9})?$/.test(clean))return null;
 const[whole,fraction=""]=clean.split(".");
 return BigInt(whole)*SCALE+BigInt(fraction.padEnd(9,"0"));
}

function formatNumberTrimmed(value:number):string{
 if(!Number.isFinite(value)||value<=0)return "0";
 const rounded=Math.round(value*1000)/1000;
 if(rounded===0&&value>0)return String(Number(value.toFixed(6)));
 return String(rounded);
}

/**
 * Calcula en cliente la capacidad orientativa según existencias actuales del local
 * para dar retroalimentación inmediata en el modal de Recetas; el backend valida en
 * transacción al guardar.
 */
export function evaluateDraftRecipeCapacity(
 yieldQuantity:string,
 items:RecipeCapacityLine[],
 ingredientOptions:Record<string,RecipeCapacityOption>,
 units:MeasurementUnit[],
):DraftRecipeCapacity{
 const yieldScaled=parseScaled(yieldQuantity);
 if(!yieldScaled||yieldScaled<=ZERO||items.length===0){
  return {complete:false,maxPortions:null,limitingIngredient:null,check:()=>null};
 }

 type ParsedLine={
  name:string;
  unit:string;
  consumptionUnit:string;
  baseUnitObj?:MeasurementUnit;
  consumptionUnitObj?:MeasurementUnit;
  stockBase:bigint;
  needOneNum:bigint;
  needOneDen:bigint;
  maxPortions:number;
 };

 const parsed:ParsedLine[]=[];
 for(const item of items){
  const opt=ingredientOptions[item.inventoryItemId];
  if(!opt||opt.stockQuantity===undefined||!opt.unit)return {complete:false,maxPortions:null,limitingIngredient:null,check:()=>null};
  const baseUnitObj=units.find(u=>u.code===opt.unit);
  const consumptionUnit=item.consumptionUnit||opt.unit;
  const consumptionUnitObj=units.find(u=>u.code===consumptionUnit);
  const baseQuantityText=consumptionUnit===opt.unit
   ?item.quantity
   :convertMeasurementQuantity(item.quantity,consumptionUnitObj,baseUnitObj);
  const qtyScaled=parseScaled(baseQuantityText);
  const wasteScaled=parseScaled(item.wastePercent||"0");
  const stockBase=parseScaled(opt.stockQuantity);
  const hundredScaled=HUNDRED*SCALE;
  if(!qtyScaled||qtyScaled<=ZERO||wasteScaled===null||wasteScaled>=hundredScaled||stockBase===null){
   return {complete:false,maxPortions:null,limitingIngredient:null,check:()=>null};
  }
  // Merma estándar por rendimiento: bruto = neto / (1 - merma/100) = neto * 100 / (100 - merma).
  // perPortion = (qtyScaled / yieldScaled) * (100*SCALE) / (100*SCALE - wasteScaled)
  // Representado como fracción exacta en unidades base escaladas por SCALE:
  // needOne_base = needOneNum / needOneDen (donde stockBase está escalado por SCALE)
  const needOneNum=qtyScaled*hundredScaled;
  const needOneDen=yieldScaled*(hundredScaled-wasteScaled);
  if(needOneNum<=ZERO)continue;
  // floor((stockBase / SCALE) / (needOneNum / needOneDen)) = floor((stockBase * needOneDen) / (SCALE * needOneNum))
  const whole=(stockBase*needOneDen)/(SCALE*needOneNum);
  const maxPortions=whole>BigInt(Number.MAX_SAFE_INTEGER)?Number.MAX_SAFE_INTEGER:Number(whole);
  parsed.push({
   name:opt.label,
   unit:opt.unit,
   consumptionUnit,
   baseUnitObj,
   consumptionUnitObj,
   stockBase,
   needOneNum,
   needOneDen,
   maxPortions,
  });
 }

 if(parsed.length===0){
  return {complete:false,maxPortions:null,limitingIngredient:null,check:()=>null};
 }

 let best=parsed[0];
 for(const line of parsed){
  if(line.maxPortions<best.maxPortions)best=line;
 }

 function check(pendingPortions:number):DraftRecipeShortage|null{
  if(!Number.isInteger(pendingPortions)||pendingPortions<=0)return null;
  let worst:ParsedLine|null=null;
  const p=BigInt(pendingPortions);
  for(const line of parsed){
   // needTotal_base > stockBase/SCALE  <=>  p * needOneNum * SCALE > stockBase * needOneDen
   if(p*line.needOneNum*SCALE>line.stockBase*line.needOneDen){
    if(!worst||line.maxPortions<worst.maxPortions)worst=line;
   }
  }
  if(!worst)return null;
  const needBaseNumber=Number(p*worst.needOneNum)/Number(worst.needOneDen);
  const stockBaseNumber=Number(worst.stockBase)/Number(SCALE);
  let displayUnit=worst.unit;
  let requiredVal=needBaseNumber;
  let availableVal=stockBaseNumber;
  if(worst.consumptionUnitObj&&worst.baseUnitObj&&worst.consumptionUnit!==worst.unit&&worst.consumptionUnitObj.family===worst.baseUnitObj.family){
   const baseFactor=Number(worst.baseUnitObj.referenceFactor);
   const consFactor=Number(worst.consumptionUnitObj.referenceFactor);
   if(Number.isFinite(baseFactor)&&Number.isFinite(consFactor)&&consFactor>0){
    const ratio=baseFactor/consFactor;
    displayUnit=worst.consumptionUnit;
    requiredVal=needBaseNumber*ratio;
    availableVal=stockBaseNumber*ratio;
   }
  }
  return {
   ingredientName:worst.name,
   maxPortions:worst.maxPortions,
   required:formatNumberTrimmed(requiredVal),
   available:formatNumberTrimmed(availableVal),
   unit:displayUnit,
  };
 }

 return {
  complete:true,
  maxPortions:best.maxPortions,
  limitingIngredient:best.name,
  check,
 };
}
