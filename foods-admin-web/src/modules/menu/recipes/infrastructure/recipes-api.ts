import {apiFetch} from "@/shared/api/client";
import type {MeasurementUnit} from "@/shared/units/measurement-unit";

export type RecipeConsumptionMode="on_sale"|"batch";
export type RecipeIngredient={id?:string;inventoryItemId:string;name?:string;unit?:string;quantity:string;wastePercent:string;consumptionUnit?:string;consumptionQuantity?:string;consumptionFactor?:string};
export type Recipe={id:string;productId:string;productName:string;yieldQuantity:string;consumptionMode:RecipeConsumptionMode;notes:string;active:boolean;updatedAt:string;items:RecipeIngredient[]};
export type RecipeSummary={id:string;productId:string;productName:string;yieldQuantity:string;consumptionMode:RecipeConsumptionMode;notes:string;active:boolean;updatedAt:string;itemCount:number;suggestedPrice:string|null};
export type RecipeDraft={productId:string;yieldQuantity:string;consumptionMode:RecipeConsumptionMode;notes:string;active:boolean;items:Array<{inventoryItemId:string;quantity:string;wastePercent:string;consumptionUnit?:string}>};

export type RecipePricingSettings={foodCostPercent:number};
export function getRecipePricingSettings(){return apiFetch<RecipePricingSettings>("recipes/pricing-settings")}
export function saveRecipePricingSettings(foodCostPercent:number){return apiFetch<RecipePricingSettings>("recipes/pricing-settings",{method:"PUT",body:JSON.stringify({foodCostPercent})})}

export function listRecipeUnits(){return apiFetch<{items:MeasurementUnit[]}>("inventory/units")}

/** Listado paginado en el servidor: el API corta cada página en 100, así que nunca se pide «todo». */
export function listRecipes({q="",page=1,pageSize=10}:{q?:string;page?:number;pageSize?:number}={}){
 const params=new URLSearchParams({q,page:String(page),pageSize:String(pageSize)});
 return apiFetch<{items:RecipeSummary[];total:number}>(`recipes?${params.toString()}`);
}
export function getRecipe(productId:string){return apiFetch<Recipe>(`recipes/${productId}`)}
export function saveRecipe(draft:RecipeDraft){return apiFetch<{id:string;productId:string;productName:string}>(`recipes/${draft.productId}`,{method:"PUT",body:JSON.stringify({
 yieldQuantity:Number(draft.yieldQuantity),consumptionMode:draft.consumptionMode,notes:draft.notes.trim(),active:draft.active,
 items:draft.items.map(i=>({inventoryItemId:i.inventoryItemId,...(i.consumptionUnit?{consumptionUnit:i.consumptionUnit,consumptionQuantity:Number(i.quantity)}:{quantity:Number(i.quantity)}),wastePercent:Number(i.wastePercent||0)})),
})})}
type RecipeProductLookup={items:Array<{id:string;name:string;quantityControl:string}>;total:number;page:number;pageSize:number};
export async function listRecipeProducts(q=""){
 const search=q.trim();
 if(!search)return apiFetch<RecipeProductLookup>("products?status=active&page=1&pageSize=10");
 const first=await apiFetch<RecipeProductLookup>(`products?status=active&q=${encodeURIComponent(search)}&page=1&pageSize=100`);
 if(first.items.length>=first.total)return first;
 const pages=Math.ceil(first.total/100);
 const rest=await Promise.all(Array.from({length:pages-1},(_,index)=>
  apiFetch<RecipeProductLookup>(`products?status=active&q=${encodeURIComponent(search)}&page=${index+2}&pageSize=100`)
 ));
 return {...first,items:[...first.items,...rest.flatMap(page=>page.items)]};
}
type RecipeInventoryLookup={items:Array<{id:string;name:string;kind:string;unit:string;quantity:string;minimumStock:string;averageUnitCost:string}>;total:number;page:number;pageSize:number};
export async function listRecipeInventory(q=""){
 const search=q.trim();
 if(!search)return apiFetch<RecipeInventoryLookup>("inventory/products?page=1&pageSize=10");
 const first=await apiFetch<RecipeInventoryLookup>(`inventory/products?q=${encodeURIComponent(search)}&page=1&pageSize=100`);
 if(first.items.length>=first.total)return first;
 const pages=Math.ceil(first.total/100);
 const rest=await Promise.all(Array.from({length:pages-1},(_,index)=>
  apiFetch<RecipeInventoryLookup>(`inventory/products?q=${encodeURIComponent(search)}&page=${index+2}&pageSize=100`)
 ));
 return {...first,items:[...first.items,...rest.flatMap(page=>page.items)]};
}

export type RecipeProductAvailability={productId:string;quantityControl:"none"|"portions"|"inventory";manualStatus:"available"|"sold_out";portionQuantity:number|null;soldQuantity:number;remaining:number|null};
export async function getRecipeProductAvailability(productId:string):Promise<RecipeProductAvailability|null>{
 const response=await apiFetch<{items:RecipeProductAvailability[]}>(`product-availability?productIds=${encodeURIComponent(productId)}&page=1&pageSize=1`);
 return response.items[0]??null;
}

export type RecipeCostSource={price:string;items:Array<{id:string;name:string;unit:string;averageUnitCost:string|null}>};
/** Solo lee precios y costos existentes; no guarda ni modifica la receta. */
export async function loadRecipeCostSource(productId:string,ingredients:Array<{id:string;name:string}>):Promise<RecipeCostSource>{
 const[product,items]=await Promise.all([
  apiFetch<{price:string}>(`products/${encodeURIComponent(productId)}`),
  Promise.all(ingredients.map(async ingredient=>{
   const response=await listRecipeInventory(ingredient.name);
   const found=response.items.find(item=>item.id===ingredient.id);
   return{id:ingredient.id,name:found?.name??ingredient.name,unit:found?.unit??"",averageUnitCost:found?.averageUnitCost??null};
  })),
 ]);
 return{price:product.price,items};
}
