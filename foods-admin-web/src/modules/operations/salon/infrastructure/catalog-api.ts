import {queryOptions} from "@tanstack/react-query";
import {apiFetch} from "@/shared/api/client";
import type {ComboDetail,ComboList,ProductModifierConfig} from "../domain/catalog-types";

export function listOrderCategories(){
 return apiFetch<{items:{id:string;name:string}[]}>("categories?pageSize=100");
}
export async function listSalonProducts(input:{categoryId:string;q:string;page:number;pageSize:number;productIds?:string[]},signal?:AbortSignal){
 const params=new URLSearchParams({page:String(input.page),pageSize:String(input.pageSize),excludeCombos:"true"});
 if(input.categoryId)params.set("categoryId",input.categoryId);
 if(input.q.trim())params.set("q",input.q.trim());
 if(input.productIds?.length)params.set("productIds",input.productIds.join(","));
 const data=await apiFetch<{items:Array<{productId:string;name:string;description:string;allergens:string[];price:string;categoryId:string|null;categoryName?:string|null;imageUrl:string|null;quantityControl?:"none"|"portions"|"inventory";status:"available"|"low"|"sold_out"|"unavailable";source?:"always"|"portions"|"inventory"|"recipe"|"manual_override"|"schedule"|"combo_components"|"batch";portionQuantity?:number|null;soldQuantity?:number;remaining:number|null;inventoryUnit?:string|null;note?:string;hasModifiers?:boolean;serviceDestination?:"kitchen"|"bar"|"direct";hasRecipe?:boolean;recipeMaxPortions?:number|null;recipeLimitingIngredient?:string|null;batchMode?:boolean;batchRemaining?:number|null;prepMinutes?:number|null;featured?:boolean;availableFrom?:string|null;availableUntil?:string|null;availableDays?:number[]|null;availableUntilTime?:string|null}>;total:number}>(`product-availability?${params.toString()}`,{signal});
 return{
  total:data.total,
  items:data.items.map(item=>({
   id:item.productId,
   name:item.name,
   description:item.description?.trim()??"",
   allergens:item.allergens??[],
   price:item.price,
   categoryId:item.categoryId,
   categoryName:item.categoryName??null,
   imageUrl:item.imageUrl,
   availabilityStatus:item.status,
   availabilitySource:item.source,
   quantityControl:item.quantityControl,
   portionQuantity:item.portionQuantity??null,
   soldQuantity:item.soldQuantity,
   remaining:item.remaining,
   inventoryUnit:item.inventoryUnit??null,
   note:item.note?.trim()??"",
   hasModifiers:Boolean(item.hasModifiers),
   serviceDestination:item.serviceDestination,
   hasRecipe:Boolean(item.hasRecipe),
   recipeMaxPortions:item.recipeMaxPortions??null,
   recipeLimitingIngredient:item.recipeLimitingIngredient??null,
   batchMode:Boolean(item.batchMode),
   batchRemaining:item.batchRemaining??null,
   prepMinutes:item.prepMinutes??null,
   featured:Boolean(item.featured),
   availableFrom:item.availableFrom??null,
   availableUntil:item.availableUntil??null,
   availableDays:item.availableDays??null,
   availableUntilTime:item.availableUntilTime??null,
  })),
 };
}
/** Opciones del plato para elegirlas al tomar el pedido (término, acompañamiento, adicionales). */
export function getProductModifiers(productId:string){
 return apiFetch<ProductModifierConfig>(`products/${productId}/modifiers`);
}

export const orderProductModifiersQuery=(productId:string)=>queryOptions({
 queryKey:["order-product-modifiers",productId],
 queryFn:()=>getProductModifiers(productId),
 staleTime:30_000,
 meta:{live:["catalog"]},
});
/** Consulta acotada de los productos elegidos, independiente de filtros y páginas de la carta. */
export async function listSelectedProductAvailability(productIds:string[]){
 const batches=[];
 for(let index=0;index<productIds.length;index+=100)batches.push(productIds.slice(index,index+100));
 const pages=await Promise.all(batches.map(ids=>listSalonProducts({categoryId:"",q:"",page:1,pageSize:100,productIds:ids})));
 return {items:pages.flatMap(page=>page.items)};
}
export function listOrderCombos(input:{q:string;page:number;pageSize:number},signal?:AbortSignal){
 const params=new URLSearchParams({page:String(input.page),pageSize:String(input.pageSize)});
 if(input.q.trim())params.set("q",input.q.trim());
 return apiFetch<ComboList>(`order-combos?${params.toString()}`,{signal});
}
export function getOrderCombo(id:string){
 return apiFetch<ComboDetail>(`order-combos/${id}`);
}

export const orderComboQuery=(id:string)=>queryOptions({
 queryKey:["order-combo",id],
 queryFn:()=>getOrderCombo(id),
 staleTime:20_000,
 meta:{live:["availability","catalog","inventory","orders"]},
 refetchIntervalInBackground:false,
});
/** Varios menús de la comanda en una petición por cada 20 (antes, una por menú). Si uno falla, falla el lote, como antes `Promise.all`. */
export async function listOrderComboDetails(ids:string[]){
 const batches=[];
 for(let index=0;index<ids.length;index+=20)batches.push(ids.slice(index,index+20));
 const pages=await Promise.all(batches.map(batch=>apiFetch<{items:ComboDetail[]}>(`order-combo-details?${new URLSearchParams({ids:batch.join(",")}).toString()}`)));
 return pages.flatMap(page=>page.items);
}
