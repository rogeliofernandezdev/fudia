"use client";
import {Dialog} from "@/design-system/dialog";
import {useState} from "react";
import {Controller,useForm,useWatch} from "react-hook-form";
import {Button,FormField,Icon,Input,MoneyInput,Select,Tabs,Textarea,ModalBody,ModalFooter,ModalForm,ModalHeader,type TabItem} from "@/design-system";
import {useSession} from "@/providers/session-context";
import {useCurrency} from "@/providers/use-money";
import {formatRegionalNumber} from "@/shared/i18n/regional-format";
import {newOperationKey} from "@/shared/api/idempotency";
import {inventoryAdjustmentResolver} from "../domain/inventory-adjustment-schema";
import {InventoryItemLookup} from "./inventory-item-lookup";
import type {InventoryAdjustmentDraft,InventoryAdjustmentReasonOption,InventoryAdjustmentType,InventoryProductOption} from "../domain/types";

// Entrada, Salida y Costo cambian los campos del formulario: se eligen con las pestañas compartidas.
const movementTabs:TabItem<InventoryAdjustmentType>[]=[
  {value:"entry",label:"Entrada",icon:"plus"},
  {value:"exit",label:"Salida",icon:"minus"},
  {value:"cost_adjustment",label:"Costo",icon:"tag"},
];

export function InventoryAdjustmentDialog({reasons,busy,close,save}:{
  reasons:InventoryAdjustmentReasonOption[];
  busy:boolean;
  close:()=>void;
  save:(draft:InventoryAdjustmentDraft,operationKey:string)=>void;
}){
  const{location}=useSession();
  const currency=useCurrency();
  const[selected,setSelected]=useState<InventoryProductOption|null>(null);
  // Clave del intento de ajuste: un reintento tras timeout recupera el movimiento ya aplicado.
  const[operationKey]=useState(()=>newOperationKey());
  const firstEntryReason=reasons.find(r=>r.movementType==="entry")?.code??"";
  const{
    control,register,handleSubmit,setValue,setError,clearErrors,
    formState:{errors,isSubmitted},
  }=useForm<InventoryAdjustmentDraft>({
    defaultValues:{
      inventoryItemId:"",
      movementType:"entry",
      reason:firstEntryReason,
      quantity:"",
      observation:"",
      unitCost:"",
    },
    resolver:inventoryAdjustmentResolver(reasons),
    mode:"onSubmit",
    reValidateMode:"onChange",
  });

  const movementType=useWatch({control,name:"movementType"})??"entry";
  const selectedReasonCode=useWatch({control,name:"reason"})??"";
  const quantityValue=useWatch({control,name:"quantity"});
  const unitCostValue=useWatch({control,name:"unitCost"});
  const typeReasons=reasons.filter(r=>r.movementType===movementType);
  const currentReason=typeReasons.find(r=>r.code===selectedReasonCode);
  const requiresObservation=Boolean(currentReason?.requiresObservation);
  const isCostAdjustment=movementType==="cost_adjustment";

  const currentStock=Number(selected?.quantity??0);
  const quantity=Number(quantityValue||0);
  const projected=movementType==="entry"?currentStock+quantity:currentStock-quantity;
  const averageCost=Number(selected?.averageUnitCost??0);
  const nextCost=Number(unitCostValue);
  const hasValidNextCost=unitCostValue.trim()!==""&&Number.isFinite(nextCost)&&nextCost>=0;
  const amount=(value:number)=>formatRegionalNumber(value,location?.country,{maximumFractionDigits:6});
  const money=(value:number)=>formatRegionalNumber(value,location?.country,{minimumFractionDigits:2,maximumFractionDigits:4});
  const totalMoney=(value:number)=>formatRegionalNumber(value,location?.country,{minimumFractionDigits:2,maximumFractionDigits:2});
  const hasErrors=Object.keys(errors).length>0;
  const costHelp=!selected?undefined
    :isCostAdjustment?`Costo promedio actual: ${currency.symbol} ${money(averageCost)}`
    :averageCost>0?`Vacío usa el promedio actual: ${money(averageCost)}`
    :"Obligatorio: el artículo aún no tiene costo promedio.";

  function changeMovement(type:InventoryAdjustmentType){
    const nextReasons=reasons.filter(r=>r.movementType===type);
    setValue("movementType",type,{shouldDirty:true,shouldValidate:isSubmitted});
    setValue("reason",nextReasons[0]?.code??"",{shouldDirty:true,shouldValidate:isSubmitted});
    clearErrors(["quantity","unitCost","reason","observation"]);
    if(type==="exit"){
      setValue("unitCost","",{shouldValidate:false});
    }else if(type==="cost_adjustment"){
      setValue("quantity","",{shouldValidate:false});
    }
  }

  function submit(draft:InventoryAdjustmentDraft){
    if(draft.movementType==="exit"&&selected&&Number(draft.quantity)>Number(selected.quantity)){
      setError("quantity",{type:"manual",message:"La salida no puede superar el stock actual."});
      return;
    }
    // Without an average, the entry would be worth zero: the cost is required.
    if(draft.movementType==="entry"&&selected&&averageCost<=0&&draft.unitCost.trim()===""){
      setError("unitCost",{type:"manual",message:"Ingresa el costo unitario: el artículo todavía no tiene costo promedio."});
      return;
    }
    if(draft.movementType==="cost_adjustment"&&selected&&Math.abs(Number(draft.unitCost)-averageCost)<0.00005){
      setError("unitCost",{type:"manual",message:"Ingresa un costo diferente al promedio actual."});
      return;
    }
    save(draft,operationKey);
  }

  const itemHelp=selected
    ?isCostAdjustment
      ?`Stock actual: ${amount(currentStock)} ${selected.unit} · Costo prom.: ${currency.symbol} ${money(averageCost)}`
      :`Stock actual: ${amount(currentStock)} ${selected.unit}`
    :undefined;

  return <div className="modal-backdrop modal-overlay-in" role="presentation">
    <Dialog onResponseClose={close} className="crud-modal inventory-adjustment-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="inventory-adjustment-title" aria-busy={busy}>

      <ModalHeader title="Registrar ajuste" titleId="inventory-adjustment-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
      <ModalForm onSubmit={handleSubmit(submit)} noValidate>
        <ModalBody>
          <div className="inventory-adjustment-fields">
            <FormField as="div" className="span-2" label="Artículo" error={errors.inventoryItemId?.message} help={itemHelp}>
              <Controller control={control} name="inventoryItemId" render={({field})=><InventoryItemLookup autoFocus ariaLabel="Artículo" placeholder="Buscar artículo existente..." value={selected} invalid={Boolean(errors.inventoryItemId)} disabled={busy} onChange={item=>{setSelected(item);field.onChange(item?.id??"")}}/>}/>
            </FormField>

            <Tabs className="span-2" label="Tipo de movimiento" value={movementType} onChange={changeMovement} items={movementTabs}/>

            <FormField label="Motivo" error={errors.reason?.message}>
              <Select {...register("reason")} disabled={busy}>
                {typeReasons.map(reason=><option value={reason.code} key={reason.code}>{reason.label}</option>)}
              </Select>
            </FormField>

            {isCostAdjustment
              ?<FormField label={selected?`Nuevo costo por ${selected.unit}`:"Nuevo costo unitario"} error={errors.unitCost?.message} help={costHelp}>
                <MoneyInput symbol={currency.symbol} position={currency.position} {...register("unitCost")} placeholder={averageCost>0?money(averageCost):"0.00"}/>
              </FormField>
              :<FormField label={selected?`Cantidad (${selected.unit})`:"Cantidad"} error={errors.quantity?.message}>
                <Input type="number" min="0.001" step="0.001" inputMode="decimal" {...register("quantity")} placeholder="0"/>
              </FormField>
            }

            {movementType==="entry"&&<FormField label={selected?`Costo unitario por ${selected.unit}`:"Costo unitario"} error={errors.unitCost?.message} help={costHelp}>
              <MoneyInput symbol={currency.symbol} position={currency.position} {...register("unitCost")} placeholder={averageCost>0?money(averageCost):"0.00"}/>
            </FormField>}

            <FormField className="span-2" label="Observación" optional={!requiresObservation} error={errors.observation?.message}>
              <Textarea maxLength={240} rows={3} {...register("observation")} placeholder={requiresObservation?"Explica el motivo de la corrección":"Agrega una referencia si necesitas explicar el ajuste"}/>
            </FormField>

            {!isCostAdjustment&&selected&&Number.isFinite(quantity)&&quantity>0&&<p className="inventory-adjustment-result span-2">
              <span>Stock resultante</span>
              <strong>{amount(Math.max(0,projected))} {selected.unit}</strong>
              <small>{amount(currentStock)} {movementType==="entry"?"+":"−"} {amount(quantity)}</small>
            </p>}

            {isCostAdjustment&&selected&&hasValidNextCost&&<p className="inventory-adjustment-result span-2">
              <span>Nuevo costo promedio</span>
              <strong>{currency.symbol} {money(nextCost)} / {selected.unit}</strong>
              <small>Antes {currency.symbol} {money(averageCost)} · Valor {currency.symbol} {totalMoney(currentStock*nextCost)}</small>
            </p>}

            {isSubmitted&&hasErrors&&<div className="inventory-validation span-2" role="alert"><Icon name="alert" size={16}/><span>Revisa los campos marcados antes de guardar.</span></div>}
          </div>
        </ModalBody>
        <ModalFooter><Button type="button" action="cancel" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" disabled={busy} loading={busy}>{busy?"Guardando…":"Guardar"}</Button></ModalFooter>
      </ModalForm>
    </Dialog>
  </div>;
}
