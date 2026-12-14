import type {PayableItem,PaymentItemInput,POSOrderItem} from "./types";

export type PayableItemGroup={key:string;name:string;unitPrice:string;remainingQty:number;items:PayableItem[]};

/** Agrupa la presentación; cada línea conserva su identidad para el cobro y su redondeo. */
export function groupPayableItems(items:PayableItem[],orderItems:POSOrderItem[]=[]){
 const details=new Map(orderItems.map(item=>[item.id,item]));
 const groups=new Map<string,PayableItemGroup>();
 for(const item of items){
  const detail=details.get(item.orderItemId);
  // Sin la identidad completa no es seguro juntar dos productos por su nombre.
  const key=detail?.productId?JSON.stringify([
   detail.productId,detail.itemType??"product",item.name,Number(item.unitPrice),detail.note??"",
   (detail.selections??[]).map(selection=>JSON.stringify([selection.groupName,selection.name,Number(selection.surcharge??0)])).sort(),
   (detail.modifiers??[]).map(modifier=>JSON.stringify([modifier.groupName,modifier.name])).sort(),
  ]):JSON.stringify([item.orderItemId]);
  let group=groups.get(key);
  if(!group){group={key,name:item.name,unitPrice:item.unitPrice,remainingQty:0,items:[]};groups.set(key,group)}
  group.items.push(item);
  group.remainingQty=(Math.round(group.remainingQty*100)+Math.round(Number(item.remainingQty)*100))/100;
 }
 return [...groups.values()];
}

export function paymentGroupQuantity(group:PayableItemGroup,quantities:Record<string,string>){
 return group.items.reduce((total,item)=>total+Math.round(Number(quantities[item.orderItemId]??0)*100),0)/100;
}

/** Reparte la cantidad elegida entre las líneas pendientes, sin enviar IDs inventados al API. */
export function selectPaymentGroup(group:PayableItemGroup,quantities:Record<string,string>,qty:number){
 const next={...quantities};let remaining=Math.round(qty*100);
 for(const item of group.items){
  const selected=Math.min(Math.max(0,remaining),Math.round(Number(item.remainingQty)*100));
  next[item.orderItemId]=String(selected/100);remaining-=selected;
 }
 return next;
}

/** Mirrors the server's incremental cent rounding, including fractional quantities. */
export function paymentItemAmount(item:PayableItem,qty:number){
 const price=Number(item.unitPrice),before=Number(item.qty)-Number(item.remainingQty);
 if(item.segments?.length){const value=(quantity:number)=>{let left=quantity,cents=0;for(const segment of item.segments!){const q=Number(segment.qty),take=Math.min(Math.max(0,left),q);cents+=Math.round(Number(segment.amount)*take/q*100+1e-7);left-=take}return cents};return (value(before+qty)-value(before))/100}
 return (Math.round((before+qty)*price*100+1e-7)-Math.round(before*price*100+1e-7))/100;
}
export function paymentItemsDraft(items:PayableItem[],quantities:Record<string,string>){
 const selected:PaymentItemInput[]=[];let cents=0,error="";
 for(const item of items){
  const value=quantities[item.orderItemId]??"0";
  if(value===""||value==="0")continue;
  const qty=Number(value);
  if(!/^(0|[1-9][0-9]*)(\.[0-9]{1,2})?$/.test(value)||!Number.isFinite(qty)||qty<=0||qty>Number(item.remainingQty)){error="Revisa las cantidades: no pueden superar lo pendiente.";continue}
  selected.push({orderItemId:item.orderItemId,qty:value});cents+=Math.round(paymentItemAmount(item,qty)*100);
 }
 return {items:selected,amount:cents/100,error};
}
