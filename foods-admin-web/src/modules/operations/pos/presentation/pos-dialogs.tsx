"use client";
import {Dialog} from "@/design-system/dialog";
import {useEffect,useRef,useState} from "react";
import {useForm,useWatch} from "react-hook-form";
import {Button,FormDisclosure,FormField,FormSection,Icon,IconTile,InlineNotice,Input,MoneyInput,Select,Textarea,ModalHeader,ModalForm,ModalBody,ModalFooter,type IconTileTone} from "@/design-system";
import {calculateTip,canCollectTip,tipInputValue,type TipPolicy,type TipReceipt} from "../../tips";
import {formatRegionalNumber} from "@/shared/i18n/regional-format";
import {newOperationKey} from "@/shared/api/idempotency";
import {CheckoutFiscalSection,blankFiscalDraft,fiscalRequest,validateFiscalDraft,type CheckoutOptions,type FiscalDraft,type FiscalErrors} from "@/modules/einvoicing";
import {PaymentItemsPicker} from "./payment-items-picker";
import {paymentItemsDraft} from "../domain/payment-items";
import {cashChange,cashSuggestions,paymentResolverFor,refundResolver} from "../domain/pos-schema";
import type {PayableItem,DepositOption,POSCollectionShift,Payment,PaymentDraft,PaymentMethodOption,POSOrder,POSOrderSummary,RefundDraft} from "../domain/types";

/** «S/ 50.00 · pagada con Yape · reserva de las 20:30 · Mesa 5» */
function depositLine(deposit:DepositOption,formatMoney:(value:number)=>string,formatTime?:(value:string)=>string){
  return [formatMoney(Number(deposit.amount)),`pagada con ${deposit.methodName}`,formatTime?`reserva de las ${formatTime(deposit.startsAt)}`:"",deposit.tableName].filter(Boolean).join(" · ");
}

/** El icono sigue a «Impacta caja»; el nombre y el orden vienen del catálogo. */
export function paymentMethodIcon(affectsCash:boolean){return affectsCash?"cash" as const:"wallet" as const}

const digitalTones:IconTileTone[]=["peach","digital","sky","teal","rose"];
/**
 * Color de identidad de cada medio, sin depender de su nombre: el efectivo es verde y los
 * demás reciben un tono distinto según su orden en el catálogo del API.
 */
/** Iniciales del mozo para el avatar del resumen: «Rosmeri Dias» → «RD». */
function initials(name:string){return name.trim().split(/\s+/).slice(0,2).map(part=>part.charAt(0)).join("").toUpperCase()}

export function paymentMethodTones(methods:PaymentMethodOption[]){
  let digital=0;
  return Object.fromEntries(methods.map(method=>[method.code,method.affectsCash?"brand":digitalTones[digital++%digitalTones.length]])) as Record<string,IconTileTone>;
}

export function PaymentForm({prepaid=false,fullOnly=false,benefits,sourceBalance,confirmedBenefitBalance,benefitCoversAccount=false,benefitNeedsReview=false,paymentError,order,methods,shiftName,shiftOptions=[],selectedShiftId="",selectShift,busy,formatMoney,currency,close,save,tipPolicy,registeredTip,fiscalOptions,fiscalIssue,deposits=[],formatTime,payableItems=[],itemPaymentIssue,hasItemPayments=false}:{/** El cliente ya pagó en la app de delivery: se registra ese pago completo. */prepaid?:boolean;/** Sin cobro parcial: ni por productos ni por monto. */fullOnly?:boolean;benefits?:React.ReactNode;sourceBalance?:string;confirmedBenefitBalance?:string;benefitCoversAccount?:boolean;benefitNeedsReview?:boolean;paymentError?:string;payableItems?:PayableItem[];itemPaymentIssue?:string;hasItemPayments?:boolean;order:POSOrderSummary&Pick<POSOrder,"waiterName"|"items">;methods:PaymentMethodOption[];shiftName:string;shiftOptions?:POSCollectionShift[];selectedShiftId?:string;selectShift?:(id:string)=>void;busy:boolean;formatMoney:(value:number)=>string;currency:{symbol:string;position:"before"|"after"};close:()=>void;save:(draft:PaymentDraft)=>void;tipPolicy?:TipPolicy;registeredTip?:TipReceipt;fiscalOptions?:CheckoutOptions;/** Module active but this location cannot issue yet: explained instead of hiding the receipt. */fiscalIssue?:string;/** Garantías de reserva que la cuenta puede descontar. */deposits?:DepositOption[];formatTime?:(value:string)=>string}){
  const[payByItems,setByItems]=useState(false);
  const byItems=payByItems&&!benefitCoversAccount;
  const[quantities,setQuantities]=useState<Record<string,string>>({});
  const[shiftSelectionError,setShiftSelectionError]=useState(false);
  const shiftField=useRef<HTMLSelectElement>(null);
  const[manualAmount,setManualAmount]=useState(false);
  const selection=byItems?paymentItemsDraft(payableItems,quantities):{items:[],amount:0,error:""};
  const tipAllowed=!benefitCoversAccount&&canCollectTip(tipPolicy,order.channel,Boolean(registeredTip))&&(!byItems||selection.amount+0.000001>=Number(order.remainingAmount));
  const tipBase=Math.max(0,Number(order.total)-Number(order.deliveryFee??0));
  const tipPercentage=tipPolicy?.percentage??0;
  const decimals=tipPolicy?.decimals??2;
  const balance=Number(order.remainingAmount);
  const publishedBalance=Number(sourceBalance??order.remainingAmount);
  const[openedBalance]=useState(publishedBalance);
  const balanceChanged=publishedBalance!==Number(confirmedBenefitBalance??openedBalance);
  // Solo se ofrecen las garantías que caben en el saldo; la de la mesa del pedido viene encendida.
  const usable=byItems||hasItemPayments?[]:deposits.filter(item=>Number(item.amount)<=balance+0.000001);
  const suggested=usable.find(item=>item.suggested);
  const[depositOn,setDepositOn]=useState(Boolean(suggested));
  const[depositId,setDepositId]=useState(suggested?.paymentId??usable[0]?.paymentId??"");
  const deposit=depositOn?usable.find(item=>item.paymentId===depositId):undefined;
  const discount=deposit?Number(deposit.amount):0;
  const accountRemaining=Math.max(0,balance-discount);
  const remaining=byItems?selection.amount:accountRemaining;
  const covered=benefitCoversAccount||(Boolean(deposit)&&remaining<=0.000001);
  // useForm toma el resolver de cada render: encender o apagar la garantía cambia el tope del cobro,
  // y si la garantía cubre todo el saldo no hay monto ni medio que validar.
  const{control,register,setValue,trigger,handleSubmit,formState:{errors}}=useForm<PaymentDraft>({
    defaultValues:{method:methods[0]?.code??"",amount:remaining.toFixed(decimals),reference:"",receivedAmount:"",tipEnabled:false,tipKind:tipPercentage>0?"percentage":"fixed",tipValue:""},
    resolver:covered?values=>({values,errors:{}}):paymentResolverFor(methods,remaining,tipPolicy,tipBase),
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  function chooseDeposit(on:boolean,id=depositId){
    setManualAmount(false);
    setDepositOn(on);
    setDepositId(id);
    const next=on?usable.find(item=>item.paymentId===id):undefined;
    setValue("amount",Math.max(0,balance-(next?Number(next.amount):0)).toFixed(decimals),{shouldDirty:true});
  }
  function chooseProducts(on:boolean){
    setManualAmount(false);
    setByItems(on);setDepositOn(false);
    setValue("amount",(on?paymentItemsDraft(payableItems,quantities).amount:balance).toFixed(decimals),{shouldDirty:true});
    setValue("tipEnabled",false);setValue("receivedAmount","");
  }
  function selectProducts(next:Record<string,string>){
    setQuantities(next);setValue("amount",paymentItemsDraft(payableItems,next).amount.toFixed(decimals),{shouldDirty:true});
    setValue("tipEnabled",false);
  }
  const method=useWatch({control,name:"method"});
  const amount=useWatch({control,name:"amount"});
  const previousBalance=useRef(remaining);
  useEffect(()=>{
    const prev=previousBalance.current;
    previousBalance.current=remaining;
    if(Math.abs(prev-remaining)<0.000001)return;
    // El saldo completo y el importe por productos son calculados. Un importe
    // escrito por el cajero conserva su valor y se valida contra el nuevo saldo.
    if(manualAmount)void trigger("amount");
    else setValue("amount",remaining.toFixed(decimals),{shouldValidate:true});
  },[decimals,manualAmount,remaining,setValue,trigger]);
  const received=useWatch({control,name:"receivedAmount"});
  const enabled=useWatch({control,name:"tipEnabled"});
  const kind=useWatch({control,name:"tipKind"})??"percentage";
  const value=useWatch({control,name:"tipValue"})??"";
  const tip=calculateTip(Boolean(enabled)&&tipAllowed,kind,tipInputValue(kind,tipPolicy,value),tipBase,tipPolicy?.decimals??2);
  const collected=(Number(amount)||0)+tip;
  const selected=methods.find(option=>option.code===method);
  const change=cashChange(String(collected),received);
  const tendered=Number(received);
  const missing=received?.trim()&&Number.isFinite(tendered)&&tendered>0&&tendered<collected?collected-tendered:0;
  const pending=Number(amount)>0&&Number(amount)<accountRemaining?accountRemaining-Number(amount):0;
  const suggestions=selected?.affectsCash?cashSuggestions(collected,decimals):[];
  const setTender=(next:string)=>setValue("receivedAmount",next,{shouldDirty:true,shouldValidate:Boolean(errors.receivedAmount)});
  const paid=Number(order.paidAmount);
  const[partial,setPartial]=useState(false);
  const showPartial=partial||pending>0||Boolean(errors.amount);
  const[tipOpen,setTipOpen]=useState(false);
  const showTip=tipOpen||Boolean(enabled)||Boolean(errors.tipKind||errors.tipValue);
  const result=missing>0?{tone:" short",label:"Falta",value:formatMoney(missing)}:change!==null?{tone:" ready",label:"Vuelto",value:formatMoney(change)}:{tone:"",label:"Vuelto",value:"—"};
  const adjusted=tip>0||pending>0;
  const facts=[discount>0&&`Garantía ${formatMoney(discount)} de ${formatMoney(Number(order.total))}`,paid>0&&`Pagado ${formatMoney(paid)} de ${formatMoney(Number(order.total))}`,tip>0&&`Incluye propina ${formatMoney(tip)}`].filter((fact):fact is string=>Boolean(fact));
  const tones=paymentMethodTones(methods);
  // Each selected group has its own document; amount-only partial payments retain the full-account rule.
  const[fiscal,setFiscal]=useState<FiscalDraft>(()=>({...blankFiscalDraft(fiscalOptions),customerName:order.channel==="salon"?"":order.customerName??""}));
  const[fiscalErrors,setFiscalErrors]=useState<FiscalErrors>({});
  const settles=covered||Number(amount)+0.000001>=remaining;
  const offerFiscal=!benefitCoversAccount&&Boolean(fiscalOptions?.enabled)&&settles;
  function submit(draft:PaymentDraft){
    if(benefitNeedsReview)return;
    if(byItems&&(!selection.items.length||selection.error))return;
    if(offerFiscal){
      const errors=validateFiscalDraft(fiscalOptions,fiscal,byItems||hasItemPayments?Number(amount):Number(order.total));
      setFiscalErrors(errors);
      if(Object.keys(errors).length)return;
    }
    save({...draft,tipEnabled:benefitCoversAccount?false:draft.tipEnabled,items:byItems?selection.items:undefined,amount:covered?"0":draft.amount,depositPaymentId:deposit?.paymentId,fiscal:offerFiscal?fiscalRequest(fiscalOptions,fiscal):undefined});
  }
  return <ModalForm onSubmit={event=>{
    if(shiftOptions.length>1&&!selectedShiftId){
      event.preventDefault();
      setShiftSelectionError(true);
      shiftField.current?.focus();
      return;
    }
    void handleSubmit(submit)(event);
  }} noValidate inert={busy}>
      <ModalBody className="pos-payment-body pos-checkout">
        <aside className="pos-checkout-summary" aria-label="Resumen del cobro">
          <div className="pos-checkout-due">
            <span>{prepaid?"Pagado en la app":byItems?"Total de este cobro":adjusted?"Total a cobrar":"Saldo a cobrar"}</span>
            <strong>{formatMoney(adjusted?collected:remaining)}</strong>
            {facts.map(fact=><small key={fact}>{fact}</small>)}
            {pending>0&&<p className={"pos-checkout-pending"+(byItems?" pos-checkout-pending-items":"")}>Queda <b>{formatMoney(pending)}</b> pendiente</p>}
          </div>
          {benefits&&<div className="pos-checkout-benefits">{benefits}</div>}
          {selected?.affectsCash&&!covered&&<p className={"pos-checkout-row pos-checkout-result"+result.tone} role="status" aria-live="polite"><span>{result.label}</span><strong>{result.value}</strong></p>}
          {shiftOptions.length<=1&&<p className="pos-checkout-row pos-checkout-shift"><span>Caja</span><b><span>{shiftName}</span></b></p>}
          {order.waiterName&&<p className="pos-checkout-row pos-checkout-person"><span>Atendió</span><b><span className="pos-checkout-avatar" aria-hidden="true">{initials(order.waiterName)}</span><span>{order.waiterName}</span></b></p>}
        </aside>
        <div className="pos-checkout-main">
          {prepaid&&<InlineNotice tone="info">El cliente ya pagó este pedido. No recibas dinero: no suma efectivo a la caja y la plataforma lo liquida después.</InlineNotice>}
          {benefitNeedsReview&&<InlineNotice tone="warning">El pedido cambió. Revisa el beneficio antes de cobrar.</InlineNotice>}
          {!benefitNeedsReview&&!busy&&balanceChanged&&<p role="status" className="form-help">El saldo del pedido cambió. Revisa el importe antes de cobrar.</p>}
          {paymentError&&<InlineNotice tone="danger">{paymentError}</InlineNotice>}
          {usable.length>0&&<div className="pos-deposit">
            <label className="switch-row pos-deposit-switch">
              <input type="checkbox" checked={depositOn} disabled={busy} onChange={event=>chooseDeposit(event.target.checked)}/>
              <span/>
              <b>{`Descontar garantía de ${(deposit??suggested??usable[0]).customerName}`}<small>{depositLine(deposit??suggested??usable[0],formatMoney,formatTime)}</small></b>
            </label>
            {depositOn&&usable.length>1&&<FormField label="Garantía de la reserva"><Select value={depositId} disabled={busy} onChange={event=>chooseDeposit(true,event.target.value)}>{usable.map(item=><option key={item.paymentId} value={item.paymentId}>{[item.customerName,formatMoney(Number(item.amount)),item.tableName].filter(Boolean).join(" · ")}</option>)}</Select></FormField>}
          </div>}
          {shiftOptions.length>1&&<FormField label="Caja para este cobro" error={shiftSelectionError&&!selectedShiftId?"Elige una de las cajas abiertas para registrar el cobro.":undefined}><Select ref={shiftField} value={selectedShiftId} disabled={busy} onChange={event=>{setShiftSelectionError(false);selectShift?.(event.target.value)}} required><option value="">Selecciona una caja abierta</option>{shiftOptions.map(option=><option key={option.id} value={option.id}>{option.cashRegisterName} · {option.openedByName}</option>)}</Select></FormField>}
          {!benefitCoversAccount&&(payableItems.length>0||itemPaymentIssue)&&<div className="pos-item-selection">
            <FormField label="Qué desea pagar" help={itemPaymentIssue} error={byItems?selection.error:undefined}><Select value={byItems?"items":"balance"} onChange={event=>chooseProducts(event.target.value==="items")} disabled={busy}><option value="balance">{paid>0?"Todo el saldo pendiente":"Toda la cuenta"}</option><option value="items" disabled={Boolean(itemPaymentIssue)||!payableItems.some(item=>Number(item.remainingQty)>0)}>Solo algunos productos</option></Select></FormField>
            {byItems&&<><p className="pos-checkout-pending pos-item-balance">Queda <b>{formatMoney(Math.max(0,accountRemaining-(Number(amount)||0)))}</b> pendiente</p><PaymentItemsPicker items={payableItems} orderItems={order.items} quantities={quantities} onChange={selectProducts} busy={busy} formatMoney={formatMoney}/></>}
          </div>}
          {!covered&&<><div className="pos-checkout-group">
          <p className="pos-checkout-label" aria-hidden="true">Medio de pago</p>
          <fieldset className="pos-methods">
            <legend className="sr-only">Medio de pago</legend>
            {methods.map(option=><label className={"pos-method"+(method===option.code?" active":"")} key={option.code}>
              <input type="radio" value={option.code} {...register("method")}/>
              <IconTile name={paymentMethodIcon(option.affectsCash)} tone={tones[option.code]}/>
              <span className="pos-method-name">{option.name}</span>
              <i className="pos-method-check" aria-hidden="true"><Icon name="check" size={14}/></i>
            </label>)}
            {errors.method?.message&&<small className="field-error">{errors.method.message}</small>}
          </fieldset>
          </div>
          {selected?.affectsCash&&<div className="pos-tender-entry">
              <FormField label="Efectivo recibido" error={errors.receivedAmount?.message}>
                <MoneyInput symbol={currency.symbol} position={currency.position} {...register("receivedAmount")} aria-invalid={Boolean(errors.receivedAmount)} placeholder={(0).toFixed(decimals)}/>
              </FormField>
              {suggestions.length>0&&<div className="pos-tender" role="group" aria-label="Montos rápidos de efectivo">
                {suggestions.map((value,index)=><button key={value} type="button" className={"pos-tender-option"+(tendered===value?" active":"")} aria-pressed={tendered===value} onClick={()=>setTender(value.toFixed(decimals))} disabled={busy}>{index===0?"Exacto":formatMoney(value)}</button>)}
              </div>}
          </div>}
          {!prepaid&&selected&&!selected.affectsCash&&<FormField label="Número de operación" error={errors.reference?.message}>
            <Input icon="invoice" maxLength={120} {...register("reference")} placeholder="Ej. 356723774"/>
          </FormField>}
          <div className="pos-checkout-options">
            {tipAllowed&&<FormDisclosure title="Propina" summary={tip>0?formatMoney(tip):"Opcional"} open={showTip} onToggle={()=>setTipOpen(!showTip)}>
              <div className="pos-payment-fields">
                <label className="pos-tip-toggle"><input type="checkbox" {...register("tipEnabled")}/><span>El cliente acepta dejar propina</span></label>
                {enabled&&<>
                  {tipPercentage>0&&tipPolicy?.allowFixed&&<FormField label="Tipo de propina" error={errors.tipKind?.message}><Select {...register("tipKind")}><option value="percentage">Porcentaje del local</option><option value="fixed">Monto libre</option></Select></FormField>}
                  {kind==="fixed"&&<FormField label="Monto de la propina" error={errors.tipValue?.message}><MoneyInput symbol={currency.symbol} position={currency.position} {...register("tipValue")} aria-invalid={Boolean(errors.tipValue)} placeholder={(0).toFixed(decimals)}/></FormField>}
                  <p className="pos-tip-help">{kind==="percentage"?`${formatRegionalNumber(tipPercentage,tipPolicy?.country,{maximumFractionDigits:2})} % sobre el consumo de ${formatMoney(tipBase)}. `:""}Se registra una sola vez por cuenta.</p>
                </>}
              </div>
            </FormDisclosure>}
            {registeredTip&&<p className="pos-tip-help">Propina ya registrada: {formatMoney(Number(registeredTip.amount))}. No se vuelve a cobrar.</p>}
            {!prepaid&&!fullOnly&&!byItems&&!hasItemPayments&&<FormDisclosure title="Cobrar solo una parte" summary={pending>0?`Queda ${formatMoney(pending)}`:"Opcional"} open={showPartial} onToggle={()=>setPartial(!showPartial)}>
              <FormField label="Monto de este cobro" help="El saldo restante queda pendiente para otro pago." error={errors.amount?.message}>
                <MoneyInput symbol={currency.symbol} position={currency.position} {...register("amount",{onChange:()=>setManualAmount(true)})} aria-invalid={Boolean(errors.amount)}/>
              </FormField>
            </FormDisclosure>}
          </div>
          </>}
          {offerFiscal&&fiscalOptions&&<CheckoutFiscalSection options={fiscalOptions} value={fiscal} onChange={next=>{setFiscal(next);setFiscalErrors({})}} errors={fiscalErrors} disabled={busy}/>}
          {!benefitCoversAccount&&!offerFiscal&&settles&&fiscalIssue&&<InlineNotice tone="warning" title="Boleta y factura no disponibles">{fiscalIssue}</InlineNotice>}
        </div>
      </ModalBody>
      <ModalFooter><Button type="button" action="cancel" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" disabled={busy||benefitNeedsReview||(byItems&&(!selection.items.length||Boolean(selection.error)))} loading={busy}>{prepaid?busy?"Registrando…":"Registrar pago":busy?"Cobrando…":"Cobrar"}</Button></ModalFooter>
    </ModalForm>;
}

export function RefundDialog({payment,busy,formatMoney,close,save}:{payment:Payment;busy:boolean;formatMoney:(value:number)=>string;close:()=>void;save:(draft:RefundDraft,operationKey:string)=>void}){
  const max=Number(payment.netAmount);
  // Clave del intento: un reintento tras timeout recupera la devolución confirmada.
  const[operationKey]=useState(()=>newOperationKey());
  const{register,handleSubmit,formState:{errors}}=useForm<RefundDraft>({
    defaultValues:{amount:max.toFixed(2),reason:"",note:""},
    resolver:refundResolver,
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal pos-payment-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="pos-refund-title" aria-busy={busy}>

    <ModalHeader title={<>Devolución · {payment.orderCode}</>} titleId="pos-refund-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
    <ModalForm onSubmit={handleSubmit(draft=>save(draft,operationKey))} noValidate inert={busy}>
      <ModalBody className="pos-payment-body">
        <div className="pos-refund-source"><span className={"pos-payment-method"+(payment.affectsCash?" cash":"")}><Icon name={paymentMethodIcon(payment.affectsCash)} size={16}/></span><div><small>Pago disponible para devolver</small><strong>{formatMoney(max)}</strong><span>{payment.methodName} · {payment.cashRegisterName}</span></div></div>
        <FormSection icon="undo" tone="peach" title="Datos de la devolución" bare>
        <div className="pos-payment-fields refund-fields">
        <FormField label="Monto a devolver" error={errors.amount?.message}>
          <Input autoFocus type="number" min="0.01" max={payment.netAmount} step="0.01" inputMode="decimal" {...register("amount")} aria-invalid={Boolean(errors.amount)}/>
        </FormField>
        <FormField label="Motivo" error={errors.reason?.message}>
          <Input maxLength={120} {...register("reason")} aria-invalid={Boolean(errors.reason)} placeholder="Ej. Cobro duplicado"/>
        </FormField>
        <FormField label="Observación" optional className="pos-refund-note">
          <Textarea rows={3} maxLength={240} {...register("note")} placeholder="Detalle adicional de la devolución"/>
        </FormField>
        </div>
        </FormSection>
        {payment.affectsCash&&<div className="pos-refund-warning"><Icon name="alert" size={14}/><span>La devolución saldrá del efectivo esperado del turno que estás operando ahora.</span></div>}
      </ModalBody>
      <ModalFooter><Button type="button" kind="ghost" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" kind="danger" icon="undo" disabled={busy} loading={busy}>{busy?"Devolviendo…":"Confirmar devolución"}</Button></ModalFooter>
    </ModalForm>
  </Dialog></div>;
}
