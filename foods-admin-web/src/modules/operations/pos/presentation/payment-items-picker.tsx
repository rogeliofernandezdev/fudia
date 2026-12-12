"use client";
import {Icon,NumberStepper,Status} from "@/design-system";
import {groupPayableItems,paymentGroupQuantity,selectPaymentGroup} from "../domain/payment-items";
import type {PayableItem,POSOrderItem} from "../domain/types";
import "./payment-items-picker.css";

export function PaymentItemsPicker({items,orderItems,quantities,onChange,busy,formatMoney}:{items:PayableItem[];orderItems?:POSOrderItem[];quantities:Record<string,string>;onChange:(next:Record<string,string>)=>void;busy:boolean;formatMoney:(value:number)=>string}){
 return <fieldset className="pos-item-picker" disabled={busy}>
  <legend className="sr-only">Productos de este cobro</legend>
  <div className="pos-item-table">
   <div className="pos-item-head" aria-hidden="true"><span>Producto</span><span>Cantidad</span></div>
   {groupPayableItems(items,orderItems).map(item=>{
    const left=item.remainingQty,minimum=Math.min(1,left),stored=paymentGroupQuantity(item,quantities);
    const selected=left>0&&stored>0,qty=selected?Math.max(minimum,Math.min(left,stored)):left;
    const set=(value:number)=>onChange(selectPaymentGroup(item,quantities,value));
    const label=`Cantidad a pagar de ${item.name}`;
    return <div key={item.key} className="pos-item-choice" data-selected={selected} data-paid={left<=0}>
     <label className="pos-item-check">
      <span className="pos-item-checkbox"><input type="checkbox" checked={selected} disabled={left<=0||busy} aria-label={`Seleccionar ${item.name}`} onChange={event=>set(event.target.checked?left:0)}/><span className="pos-item-mark" aria-hidden="true"><Icon name="check" size={14}/></span></span>
      <span className="pos-item-copy"><b>{item.name}</b><small>{formatMoney(Number(item.unitPrice))} c/u{left>1?` · ${left} pendientes`:""}</small></span>
     </label>
     <div className="pos-item-quantity">
      {left<=0?<Status tone="green">Pagado</Status>:<NumberStepper appearance="soft" label={label} value={qty} min={minimum} max={left} disabled={left<=1||!selected||busy} onChange={value=>set(Math.max(minimum,Math.min(left,value)))}/>}
     </div>
    </div>;
   })}
  </div>
 </fieldset>;
}
