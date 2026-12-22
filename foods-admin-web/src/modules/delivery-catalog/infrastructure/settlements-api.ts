import {apiFetch} from "@/shared/api/client";

type MoneyBreakdown={
  currency:string; totalMinor:number; restaurantCollectMinor?:number; restaurantReceivableMinor?:number;
  restaurantPayableMinor?:number; commissionMinor?:number; commissionTaxMinor?:number; deliveryMinor?:number;
};
type Line={quantity:number;unitMinor:number;originalUnitMinor?:number;discountMinor?:number};
export type SettlementInput={currency:string;confirmedMinor:number;adjustmentMinor:number;reference:string};
export type SettlementEntry={
  id:string;orderCode:string;receivedAt:string;amounts:MoneyBreakdown;lines:Line[];productNames:string[];productLocalPrices:(number|null)[];
  /** El cliente pagó en la app: la plataforma le debe al local, y no al revés. */
  platformOwes?:boolean;
  estimatedMinor:number|null;recorded?:SettlementInput&{confirmedAt:string};
};
export const settlementsKey=["external-delivery-settlements"];
export function getSettlements(id:string,page:number,pageSize:number,signal?:AbortSignal) {
  const query=new URLSearchParams({page:String(page),pageSize:String(pageSize)});
  return apiFetch<{items:SettlementEntry[];total:number}>("delivery-integrations/"+id+"/settlements?"+query,{signal});
}
export function confirmSettlement(id:string,entry:string,input:SettlementInput) {
  return apiFetch<SettlementEntry>("delivery-integrations/"+id+"/settlements/"+entry,{method:"POST",body:JSON.stringify(input)});
}
