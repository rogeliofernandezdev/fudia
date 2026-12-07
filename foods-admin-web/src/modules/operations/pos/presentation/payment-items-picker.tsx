"use client";
import {FormField,Input,Status} from "@/design-system";
import type {PayableItem} from "../domain/types";
import "./payment-items-picker.css";

export function PaymentItemsPicker({items,quantities,onChange,busy,formatMoney}:{items:PayableItem[];quantities:Record<string,string>;onChange:(next:Record<string,string>)=>void;busy:boolean;formatMoney:(value:number)=>string}){
 return <fieldset className="pos-item-picker" disabled={busy}>
  <legend className="sr-only">Productos de este cobro</legend>
  {items.map(item=>{
   const left=Number(item.remainingQty),value=quantities[item.orderItemId]??"0",selected=Number(value)>0;
   const set=(qty:string)=>onChange({...quantities,[item.orderItemId]:qty});
   return <div key={item.orderItemId} className="pos-item-choice" data-selected={selected} data-paid={left<=0}>
    <label className="pos-item-check"><input type="checkbox" checked={selected} disabled={left<=0} onChange={event=>set(event.target.checked?String(Math.min(1,left)):"0")}/><span><b>{item.name}</b><small>{formatMoney(Number(item.unitPrice))} c/u{left>0?` · ${left} sin pagar`:""}</small></span></label>
    {left>0?<FormField label="Cantidad" icon={false}><Input type="number" inputMode="decimal" min="0" max={item.remainingQty} step="0.01" value={value} aria-label={`Cantidad a pagar de ${item.name}`} onChange={event=>set(event.target.value)}/></FormField>:<Status tone="green">Pagado</Status>}
   </div>;
  })}
 </fieldset>;
}
