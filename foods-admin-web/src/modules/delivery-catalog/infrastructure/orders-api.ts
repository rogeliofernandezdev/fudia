import {apiFetch} from "@/shared/api/client";

export type ExternalReceipt = {
  id: string;
  status: "received"|"accepted"|"rejected"|"cancelled";
  orderId?: string;
  businessName?: string;
  productNames?: string[];
  productLocalPrices?: (number|null)[];
  receivedAt: string;
  order: {
    customerName?: string;
    notes?: string;
    lines: {quantity:number; unitMinor:number; originalUnitMinor?:number; discountMinor?:number; note?:string}[];
    amounts: {
      currency:string; totalMinor:number; restaurantCollectMinor?:number; restaurantReceivableMinor?:number;
      commissionMinor?:number; commissionTaxMinor?:number; deliveryMinor?:number;
    };
  };
};
export const externalOrdersKey=["external-delivery-orders"];

export function listExternalOrders(signal?:AbortSignal) {
  return apiFetch<{items:ExternalReceipt[]}>("external-delivery-orders",{signal});
}

export function decideExternalOrder(id:string,decision:"accept"|"reject",reason:string) {
  return apiFetch<ExternalReceipt>("external-delivery-orders/"+id+"/decision",{
    method:"POST",body:JSON.stringify({decision,reason}),
  });
}

export function storeOrderCredential(id:string,token:string) {
  return apiFetch<void>("delivery-integrations/"+id+"/orders-credential",{method:"PUT",body:JSON.stringify({token})});
}
