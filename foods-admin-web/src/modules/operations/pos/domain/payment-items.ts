import type {PayableItem,PaymentItemInput} from "./types";

/** Mirrors the server's incremental cent rounding, including fractional quantities. */
export function paymentItemAmount(item:PayableItem,qty:number){
 const price=Number(item.unitPrice),before=Number(item.qty)-Number(item.remainingQty);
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
