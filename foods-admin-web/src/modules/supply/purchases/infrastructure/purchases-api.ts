import {apiFetch} from "@/shared/api/client";
import type {PurchaseCombination,PurchasePresentation,PurchasePresentationDraft} from "../domain/types";

export function listPurchaseCombinations(unit=""){
  return apiFetch<{items:PurchaseCombination[]}>("purchase-combinations?"+new URLSearchParams({unit}));
}
export function savePurchaseCombination(input:{unit:string;code:string;name:string;isDefault:boolean}){
  return apiFetch<PurchaseCombination>("purchase-combinations",{method:"POST",body:JSON.stringify(input)});
}
export function savePurchasePresentation(id:string,draft:PurchasePresentationDraft){
  return apiFetch<PurchasePresentation>(`purchase-inventory-items/${id}/presentations`,{method:"POST",body:JSON.stringify({...draft,unitsPerPresentation:Number(draft.unitsPerPresentation)})});
}
import type {AssignableItem,LinkableProduct,PurchaseInventoryItemDraft,PurchaseInventoryOption,PurchaseInventoryPage,PurchaseItemCategory,PurchaseOrder,PurchaseOrderDraft,PurchaseOrdersResponse,PurchaseReceiptDetail,PurchaseReceiptDraft,PurchaseReceiptResult,PurchaseReturnDraft,PurchaseStatus,Supplier,SupplierDraft,SuppliersResponse} from "../domain/types";

export function listPurchaseOrders(input:{q:string;status:string;page:number;pageSize:number}){
  const params=new URLSearchParams({q:input.q,status:input.status,page:String(input.page),pageSize:String(input.pageSize)});
  return apiFetch<PurchaseOrdersResponse>(`purchase-orders?${params.toString()}`);
}

export function getPurchaseOrder(id:string){
  return apiFetch<PurchaseOrder>(`purchase-orders/${id}`);
}

export function savePurchaseOrder(draft:PurchaseOrderDraft){
  const payload={
    supplierId:draft.supplierId,
    expectedAt:draft.expectedAt,
    notes:draft.notes.trim(),
    items:draft.items.map(item=>({
      inventoryItemId:item.inventoryItemId,
      presentationId:item.presentationId,
      quantity:Number(item.quantity),
      unitCost:item.unitCost.trim(),
    })),
  };
  return apiFetch<{id:string;number:string;status:PurchaseStatus}>(draft.id?`purchase-orders/${draft.id}`:"purchase-orders",{
    method:draft.id?"PATCH":"POST",
    body:JSON.stringify(payload),
  });
}

export function setPurchaseOrderStatus(id:string,status:"draft"|"pending_approval"|"cancelled"){
  return apiFetch<void>(`purchase-orders/${id}/status`,{method:"PATCH",body:JSON.stringify({status})});
}
export function approvePurchaseOrder(id:string,operationKey:string){
  return apiFetch<void>(`purchase-orders/${id}/approve`,{method:"POST",headers:{"Idempotency-Key":operationKey}});
}

export function receivePurchaseOrder(draft:PurchaseReceiptDraft){
  return apiFetch<PurchaseReceiptResult>(`purchase-orders/${draft.purchaseOrderId}/receive`,{
    method:"POST",
    body:JSON.stringify({
      idempotencyKey:draft.idempotencyKey,
      notes:draft.notes.trim(),
      items:draft.items.filter(item=>Number(item.quantity)>0).map(item=>({
        purchaseOrderItemId:item.purchaseOrderItemId,
        quantity:Number(item.quantity),
      })),
    }),
  });
}

export function listSuppliers(input:{q?:string;status?:string;page?:number;pageSize?:number}={}){
  const params=new URLSearchParams({
    q:input.q??"",
    status:input.status??"",
    page:String(input.page??1),
    pageSize:String(input.pageSize??20),
  });
  return apiFetch<SuppliersResponse>(`suppliers?${params.toString()}`);
}

export function saveSupplier(draft:SupplierDraft,key:string){
  const payload=draft.thirdPartyId && !draft.id ? {thirdPartyId:draft.thirdPartyId}
    : {taxId:draft.taxId.trim(),name:draft.name.trim(),email:draft.email.trim(),phone:draft.phone.trim()};
  return apiFetch<Supplier>(draft.id?`suppliers/${draft.id}`:"suppliers",{
    method:draft.id?"PATCH":"POST",
    headers:{"Idempotency-Key":key},
    body:JSON.stringify(payload),
  });
}

export function setSupplierActive(id:string,active:boolean){
  return apiFetch<void>(`suppliers/${id}/status`,{method:"PATCH",body:JSON.stringify({active})});
}

export function listPurchaseInventory(q="",page=1,pageSize=20){
  const params=new URLSearchParams({q,page:String(page),pageSize:String(pageSize)});
  return apiFetch<PurchaseInventoryPage>(`purchase-inventory-items?${params.toString()}`);
}
/** Catálogo completo del local: el editor de órdenes resuelve nombre y presentaciones de todas sus líneas. */
export async function listPurchaseInventoryAll(){
  const pageSize=100;
  const items:PurchaseInventoryOption[]=[];
  let page=1;
  let total=0;
  do{
    const response=await listPurchaseInventory("",page,pageSize);
    items.push(...response.items);
    total=response.total;
    if(response.items.length===0)break;
    page++;
  }while(items.length<total);
  return {items};
}

export async function listPurchaseItemCategories(){
  const pageSize=100;
  const items:PurchaseItemCategory[]=[];
  let page=1;
  let total=0;
  do{
    const params=new URLSearchParams({page:String(page),pageSize:String(pageSize)});
    const response=await apiFetch<{items:PurchaseItemCategory[];total:number}>(`purchase-item-categories?${params.toString()}`);
    items.push(...response.items);
    total=response.total;
    if(response.items.length===0)break;
    page++;
  }while(items.length<total);
  return items;
}

export function listAssignableItems(q:string){
  return apiFetch<{items:AssignableItem[]}>(`purchase-assignable-items?${new URLSearchParams({q}).toString()}`);
}
/** Agrega al local activo un artículo existente de la empresa (o lo reactiva). */
export function assignInventoryItem(id:string){
  return apiFetch<void>(`purchase-inventory-items/${id}/assignment`,{method:"POST"});
}

export function listLinkableProducts(q:string){
  return apiFetch<{items:LinkableProduct[]}>(`purchase-linkable-products?${new URLSearchParams({q}).toString()}`);
}

export function createPurchaseInventoryItem(draft:PurchaseInventoryItemDraft){
  const common={
    unit:draft.unit,
    presentationType:draft.presentationType,
    unitsPerPresentation:Number(draft.presentationType==="unit"?1:draft.unitsPerPresentation),
    minimumStock:Number(draft.minimumStock||0),
    ...(draft.optimalStock?.trim()?{optimalStock:Math.max(Number(draft.minimumStock||0),Number(draft.optimalStock))}:{}),
    ...(draft.presentations?{presentations:draft.presentations.map(row=>({...row,unitsPerPresentation:Number(row.unitsPerPresentation)}))}:{}),
  };
  const payload=draft.mode==="link_product"
    ?{...common,productId:draft.productId}
    :draft.mode==="new_ingredient"
      ?{...common,newIngredient:{name:draft.name.trim()}}
      :{...common,newProduct:{
        sku:"",
        name:draft.name.trim(),
        categoryId:draft.categoryId.trim(),
        description:"",
        price:draft.price.trim(),
      }};
  return apiFetch<PurchaseInventoryOption>("purchase-inventory-items",{method:"POST",body:JSON.stringify(payload)});
}


export function getPurchaseReceipt(id:string){return apiFetch<PurchaseReceiptDetail>(`purchase-receipts/${id}`)}
export function createPurchaseReturn(draft:PurchaseReturnDraft){
 return apiFetch<{id:string;code:string;kind:string;purchaseOrderId:string;number:string}>(`purchase-receipts/${draft.purchaseReceiptId}/returns`,{method:"POST",body:JSON.stringify({
  idempotencyKey:draft.idempotencyKey,kind:draft.kind,reason:draft.reason.trim(),notes:draft.notes.trim(),
  items:draft.items.filter(i=>Number(i.quantity)>0).map(i=>({purchaseReceiptItemId:i.purchaseReceiptItemId,quantity:Number(i.quantity)})),
 })})
}
