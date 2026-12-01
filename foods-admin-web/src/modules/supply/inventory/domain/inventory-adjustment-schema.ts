import {z} from "zod";
import type {FieldError,FieldErrors,Resolver} from "react-hook-form";
import type {InventoryAdjustmentDraft,InventoryAdjustmentReasonOption} from "./types";

export function inventoryAdjustmentResolver(reasons:InventoryAdjustmentReasonOption[]):Resolver<InventoryAdjustmentDraft>{
  const schema=z.object({
    inventoryItemId:z.string().trim().min(1,"Selecciona un artículo."),
    movementType:z.enum(["entry","exit","cost_adjustment"]),
    reason:z.string().trim().min(1,"Selecciona un motivo."),
    quantity:z.string().trim(),
    observation:z.string().max(240,"La observación no puede superar 240 caracteres."),
    unitCost:z.string().trim(),
  }).superRefine((value,ctx)=>{
    const selectedReason=reasons.find(r=>r.movementType===value.movementType&&r.code===value.reason);
    if(!selectedReason){
      ctx.addIssue({code:"custom",path:["reason"],message:"Selecciona un motivo válido para el tipo de movimiento."});
    }
    if(selectedReason?.requiresObservation&&value.observation.trim()===""){
      ctx.addIssue({code:"custom",path:["observation"],message:"Agrega una observación para explicar este ajuste."});
    }
    if(value.movementType==="cost_adjustment"){
      const parsed=Number(value.unitCost);
      if(value.unitCost===""||!Number.isFinite(parsed)||parsed<0||parsed>=1e10){
        ctx.addIssue({code:"custom",path:["unitCost"],message:"Ingresa un nuevo costo igual o mayor que cero."});
      }
      return;
    }
    const qty=Number(value.quantity);
    if(value.quantity===""||!Number.isFinite(qty)||qty<=0){
      ctx.addIssue({code:"custom",path:["quantity"],message:"Ingresa una cantidad mayor que cero."});
    }
    if(value.movementType==="entry"&&value.unitCost!==""){
      const parsed=Number(value.unitCost);
      if(!Number.isFinite(parsed)||parsed<0||parsed>=1e10){
        ctx.addIssue({code:"custom",path:["unitCost"],message:"Ingresa un costo igual o mayor que cero."});
      }
    }
  });

  return (values)=>{
    const result=schema.safeParse(values);
    if(result.success)return {values:result.data,errors:{}};

    const errors:Record<string,FieldError>={};
    for(const issue of result.error.issues){
      const field=issue.path[0];
      if(typeof field==="string"&&!errors[field]){
        errors[field]={type:issue.code,message:issue.message};
      }
    }
    return {values:{},errors:errors as FieldErrors<InventoryAdjustmentDraft>};
  };
}
