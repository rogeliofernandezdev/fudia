"use client";
import {Dialog} from "@/design-system/dialog";
import {useState} from "react";
import {useForm,useWatch} from "react-hook-form";
import {Button,ErrorState,FormField,Icon,IconTile,Input,Status,Textarea,ModalHeader,ModalFooter} from "@/design-system";
import {useMoney} from "@/providers";
import {useSession} from "@/providers/session-context";
import {formatRegionalCalendarDate,formatRegionalDateTime,formatRegionalNumber} from "@/shared/i18n/regional-format";
import {purchaseReceiptResolver} from "../domain/purchase-schema";
import {requiresWholeQuantity} from "../domain/purchase-totals";
import type {PurchaseOrder,PurchaseReceiptDraft} from "../domain/types";

// El API devuelve números DECIMAL como texto con escala fija («1.000»);
// el campo «Recibir ahora» se prefiere sin ceros de relleno (1, 0.04).
const trimDecimal=(value:string)=>{const n=Number(value);return value.trim()!==""&&Number.isFinite(n)?String(n):value};
const roundQty=(value:number)=>String(Math.round(value*1000)/1000);

export function PurchaseReceiptDialog({order,busy,close,save,referenceError,retryReference}:{referenceError?:string;retryReference?:()=>void;order:PurchaseOrder;busy:boolean;close:()=>void;save:(draft:PurchaseReceiptDraft)=>void}){
  const reference=JSON.stringify([order.status,order.items.map(item=>[item.id,item.pendingQuantity])]);
  const[openedReference]=useState(reference);
  const{location}=useSession();
  const money=useMoney();
  const defaults:PurchaseReceiptDraft={
    purchaseOrderId:order.id,
    idempotencyKey:crypto.randomUUID(),
    notes:"",
    items:order.items.map(item=>({purchaseOrderItemId:item.id,quantity:trimDecimal(item.pendingQuantity)})),
  };
  const{register,control,setValue,clearErrors,handleSubmit,setError,formState:{errors}}=useForm<PurchaseReceiptDraft>({
    defaultValues:defaults,
    resolver:purchaseReceiptResolver,
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  const watchedItems=useWatch({control,name:"items"})??defaults.items;
  const qty=(value:string|number)=>formatRegionalNumber(Number(value),location?.country,{maximumFractionDigits:3});

  const totalRequested=order.items.reduce((sum,item)=>sum+Number(item.quantity),0);
  const totalPreviouslyReceived=order.items.reduce((sum,item)=>sum+Number(item.receivedQuantity),0);
  const pendingCount=order.items.filter(item=>Number(item.pendingQuantity)>0).length;

  let receivingLines=0;
  let receivingTotal=0;
  let incomingUnits=0;
  let remainingAfter=0;

  order.items.forEach((item,index)=>{
    const pending=Number(item.pendingQuantity);
    const raw=Number(watchedItems[index]?.quantity??0);
    const entered=Number.isFinite(raw)&&raw>0?raw:0;
    const clamped=Math.min(entered,Math.max(0,pending));
    if(entered>0){
      receivingLines+=1;
      receivingTotal+=entered*Number(item.unitCost);
    }
    if(pending>0){
      incomingUnits+=clamped;
      remainingAfter+=Math.max(0,pending-clamped);
    }
  });

  const prevPct=totalRequested>0?Math.min(100,(totalPreviouslyReceived/totalRequested)*100):0;
  const incomingPct=totalRequested>0?Math.min(100-prevPct,(incomingUnits/totalRequested)*100):0;
  const combinedPct=Math.min(100,Math.round(prevPct+incomingPct));
  const isFullReceipt=pendingCount>0&&remainingAfter<=0.000001&&receivingLines>0;
  const createdAt=formatRegionalDateTime(order.createdAt,{country:location?.country,timeZone:location?.timezone},{dateStyle:"medium",timeStyle:"short"});

  function setLineQuantity(index:number,next:number){
    const clean=Math.max(0,Math.round(next*1000)/1000);
    setValue(`items.${index}.quantity`,roundQty(clean),{shouldDirty:true,shouldValidate:true});
    clearErrors(`items.${index}.quantity`);
    clearErrors("items");
  }

  function submit(draft:PurchaseReceiptDraft){
    if(referenceError)return;
    if(!["approved","partially_received"].includes(order.status)){setError("items",{type:"manual",message:"La orden ya no admite recepciones. Revisa su estado actualizado."});return;}
    for(let index=0;index<draft.items.length;index++){
      const line=draft.items[index];
      const orderLine=order.items.find(item=>item.id===line.purchaseOrderItemId);
      if(!orderLine)continue;
      const quantity=Number(line.quantity);
      const pending=Number(orderLine.pendingQuantity);
      if(quantity>pending+0.000001){
        setError(`items.${index}.quantity`,{type:"manual",message:"No puede superar la cantidad pendiente."});
        return;
      }
      if(quantity>0&&requiresWholeQuantity(orderLine.presentationType)&&!Number.isInteger(quantity)){
        setError(`items.${index}.quantity`,{type:"manual",message:"Esta presentación se recibe en cantidades enteras."});
        return;
      }
    }
    save(draft);
  }

  return <div className="modal-backdrop modal-overlay-in" role="presentation">
    <Dialog onResponseClose={close} className="crud-modal purchase-receipt-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="purchase-receipt-title" aria-busy={busy}>
      <ModalHeader title="Recibir mercadería" titleId="purchase-receipt-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
      <form onSubmit={handleSubmit(submit)} noValidate>
        <div className="purchase-receipt-body" inert={busy}>
          {referenceError&&<ErrorState title="No pudimos actualizar la orden" text={referenceError} onRetry={retryReference}/>}
          {!busy&&openedReference!==reference&&<p role="status" className="form-help">La orden cambió mientras preparabas la recepción. Tus cantidades se conservan; revisa los pendientes actualizados antes de confirmar.</p>}
          <section className="purchase-receipt-hero" aria-label="Resumen de la orden">
            <div className="purchase-detail-identity">
              <IconTile name="truck" tone="primary" appearance="vivid" size="lg"/>
              <div className="purchase-receipt-supplier">
                <b>{order.supplierName}</b>
                <p className="purchase-receipt-meta-line">
                  <span>Creada {createdAt}</span>
                  {order.expectedAt&&<span>Entrega {formatRegionalCalendarDate(order.expectedAt,location?.country,{dateStyle:"medium"})}</span>}
                </p>
              </div>
            </div>
            <div className="purchase-receipt-coverage">
              <div className="purchase-receipt-coverage-head">
                <span>{receivingLines===0?"Sin ingreso seleccionado":isFullReceipt?"Completa la orden":"Recepción parcial"}</span>
                <strong>{combinedPct}%</strong>
              </div>
              <div className="purchase-receipt-meter" role="progressbar" aria-label="Cobertura total de la orden" aria-valuenow={combinedPct} aria-valuemin={0} aria-valuemax={100}>
                {prevPct>0&&<span className="purchase-receipt-meter-prev" style={{width:`${prevPct}%`}}/>}
                {incomingPct>0&&<span className="purchase-receipt-meter-now" style={{width:`${incomingPct}%`}}/>}
              </div>
              <div className="purchase-receipt-coverage-legend">
                <span>Antes {qty(totalPreviouslyReceived)}</span>
                <span>Ahora +{qty(incomingUnits)}</span>
                <span>Total {qty(totalRequested)}</span>
              </div>
            </div>
          </section>

          <section className="purchase-form-section" aria-labelledby="purchase-receipt-items-title">
            <div className="purchase-receipt-section-head">
              <div>
                <h3 id="purchase-receipt-items-title">Artículos por recibir</h3>
                <p className="purchase-receipt-subtitle">Registra únicamente lo que llegó. Lo pendiente quedará disponible para otra recepción.</p>
              </div>
              <span className="purchase-section-count">{order.items.length} {order.items.length===1?"artículo":"artículos"}</span>
            </div>

            <div className="purchase-receipt-table-box">
              <div className="purchase-receipt-lines-head" aria-hidden="true">
                <span>Artículo</span>
                <span>Avance</span>
                <span>Recibir ahora</span>
                <span>Subtotal</span>
              </div>
              <div className="purchase-receipt-lines">
                {order.items.map((item,index)=>{
                  const pending=Number(item.pendingQuantity);
                  const raw=Number(watchedItems[index]?.quantity??0);
                  const entered=Number.isFinite(raw)&&raw>0?raw:0;
                  const whole=requiresWholeQuantity(item.presentationType);
                  const lineTotal=entered*Number(item.unitCost);
                  const exceeds=entered>pending+0.000001;
                  const completesLine=pending>0&&!exceeds&&Math.abs(entered-pending)<=0.000001;
                  const skipped=pending>0&&entered===0;
                  const stockEquivalent=item.presentationType!=="unit"&&entered>0?entered*Number(item.unitsPerPresentation):0;
                  const presentationLabel=item.presentationType==="unit"?(item.unitName??item.unit):(item.presentationName??item.presentationType)+" · "+(item.unitName??item.unit);
                  const rowState=pending<=0?" is-done":exceeds?" is-invalid":skipped?" is-skipped":completesLine?" is-full":" is-partial";
                  return <article className={"purchase-receipt-line"+rowState} key={item.id}>
                    <div className="purchase-receipt-item">
                      <b>{item.itemName}</b>
                      <small>{presentationLabel} · {money(item.unitCost)} c/u</small>
                      {stockEquivalent>0&&<span className="purchase-line-equivalence">+{qty(stockEquivalent)} {item.unitName??item.unit} en inventario</span>}
                    </div>

                    <div className="purchase-receipt-progress-cell">
                      <span className="purchase-receipt-fraction">
                        <b>{qty(item.receivedQuantity)} / {qty(item.quantity)}</b> recibido
                      </span>
                      {pending<=0?
                        <small className="is-ok">Sin pendiente</small>
                      :exceeds?
                        <small className="is-danger">Máximo {qty(pending)}</small>
                      :completesLine?
                        <small className="is-ok">Completa la línea</small>
                      :entered>0?
                        <small className="is-warn">Quedan {qty(pending-entered)} pendientes</small>
                      :
                        <small>No llega ahora · {qty(pending)} pendiente</small>
                      }
                    </div>

                    <div className="purchase-receipt-control-cell">
                      {pending<=0?
                        <div className="purchase-receipt-done">
                          <Status tone="green">Completo</Status>
                          <input type="hidden" {...register(`items.${index}.quantity`)}/>
                        </div>
                      :
                        <>
                          <span className="purchase-receipt-input-label">Recibir ahora</span>
                          <div className="purchase-receipt-control-row">
                            <div className={"purchase-receipt-stepper"+(errors.items?.[index]?.quantity||exceeds?" has-error":"")}>
                              <button type="button" className="purchase-receipt-step-btn" aria-label={`Restar cantidad de ${item.itemName}`} disabled={busy||entered<=0} onClick={()=>setLineQuantity(index,Math.max(0,entered-1))}>
                                <Icon name="minus" size={16}/>
                              </button>
                              <Input className="purchase-qty-input purchase-receipt-step-input" type="number" min="0" max={item.pendingQuantity} step={whole?"1":"0.001"} inputMode="decimal" aria-label={`Recibir ahora de ${item.itemName}`} {...register(`items.${index}.quantity`)} aria-invalid={Boolean(errors.items?.[index]?.quantity||exceeds)}/>
                              <button type="button" className="purchase-receipt-step-btn" aria-label={`Sumar cantidad de ${item.itemName}`} disabled={busy||entered>=pending} onClick={()=>setLineQuantity(index,Math.min(pending,entered+1))}>
                                <Icon name="plus" size={16}/>
                              </button>
                            </div>
                            {entered<pending&&<button type="button" className="purchase-receipt-max-btn" disabled={busy} onClick={()=>setLineQuantity(index,pending)}>Máx</button>}
                          </div>
                          {errors.items?.[index]?.quantity?.message&&<small className="field-error" role="alert">{errors.items[index]?.quantity?.message}</small>}
                        </>
                      }
                    </div>

                    <div className="purchase-receipt-subtotal">
                      <small>Subtotal</small>
                      <strong className={entered>0?"":"is-zero"}>{money(lineTotal)}</strong>
                    </div>
                    <input type="hidden" {...register(`items.${index}.purchaseOrderItemId`)}/>
                  </article>;
                })}
              </div>
            </div>
          </section>

          {typeof errors.items?.message==="string"&&<div className="purchase-validation" role="alert"><Icon name="alert" size={16}/>{errors.items.message}</div>}

          <FormField className="purchase-receipt-notes-field" label="Observación" optional error={errors.notes?.message}>
            <Textarea rows={2} maxLength={500} {...register("notes")} placeholder="Guía de remisión, lote, incidencia o referencia de esta recepción"/>
          </FormField>
        </div>

        <div className="purchase-total">
          <div className="purchase-total-meta">
            <b>{receivingLines===0?"Sin artículos para recibir":isFullReceipt?`Recepción completa · ${order.supplierName}`:`Recepción parcial · ${order.supplierName}`}</b>
            <span>{receivingLines} de {pendingCount} {pendingCount===1?"artículo pendiente":"artículos pendientes"}{remainingAfter>0?` · Quedan ${qty(remainingAfter)} por recibir`:""}</span>
          </div>
          <div className="purchase-total-card">
            <span>Total a recibir</span>
            <strong>{money(receivingTotal)}</strong>
          </div>
        </div>

        <ModalFooter>
          <Button type="button" action="cancel" onClick={close} disabled={busy}>Cancelar</Button>
          <Button type="submit" kind="primary" disabled={busy||Boolean(referenceError)||receivingLines===0} loading={busy}>{busy?"Confirmando…":"Confirmar recepción"}</Button>
        </ModalFooter>
      </form>
    </Dialog>
  </div>;
}
