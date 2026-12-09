import {z} from "zod";
import {zodResolver} from "@/shared/forms/zod-resolver";
import type {LocationDraft,Organization,ProfileDraft,RateDraft} from "./types";

export const locationSchema=z.object({
 districtCode:z.string().regex(/^$|^[0-9]{6}$/,"Selecciona un distrito válido.").optional(),
 name:z.string().trim().min(1,"Ingresa el nombre del local.").max(120,"El nombre no puede superar 120 caracteres."),
 address:z.string().trim().min(3,"Ingresa la dirección del local."),
 phone:z.string().trim().max(40,"El teléfono no puede superar 40 caracteres."),
 openedOn:z.union([z.literal(""),z.iso.date()]).nullable().optional(),
 openingHours:z.string().trim().max(120,"El horario no puede superar 120 caracteres."),
 timezone:z.string().trim().min(3,"Indica la zona horaria."),
 fiscalProfileId:z.string().min(1,"Selecciona el perfil fiscal."),
 reservationPreNoticeMinutes:z.union([z.string(),z.number()]).refine(value=>{const minutes=Number(value);return String(value).trim()!==""&&Number.isInteger(minutes)&&minutes>=0&&minutes<=240},"Usa un preaviso entre 0 y 240 minutos."),
 reservationToleranceMinutes:z.union([z.string(),z.number()]).refine(value=>{const minutes=Number(value);return String(value).trim()!==""&&Number.isInteger(minutes)&&minutes>=0&&minutes<=240},"Usa una tolerancia entre 0 y 240 minutos."),
 reservationAutoConfirm:z.boolean().optional(),
 reservationDepositEnabled:z.boolean().optional(),
 reservationDepositAmount:z.string().optional(),
}).superRefine((value,ctx)=>{
 const deposit=(value.reservationDepositAmount??"").trim();
 if(value.reservationDepositEnabled&&(!/^[0-9]{1,10}([.][0-9]{1,2})?$/.test(deposit)||Number(deposit)<=0)){
  ctx.addIssue({code:"custom",path:["reservationDepositAmount"],message:"Ingresa un importe mayor a cero, con hasta dos decimales."});
 }
});
export const locationResolver=zodResolver<LocationDraft>(locationSchema.passthrough());

export const profileSchema=z.object({
 country:z.string().min(2,"Selecciona el país."),
 currency:z.string().min(3,"Selecciona la moneda."),
 currencyPosition:z.enum(["before","after"]),
 taxName:z.string().trim().min(1,"Ingresa el nombre del impuesto.").max(30,"Máximo 30 caracteres."),
 taxPercent:z.string().trim().min(1,"Ingresa el porcentaje.").refine(value=>{const n=Number(value);return Number.isFinite(n)&&n>=0&&n<=100},"Usa un porcentaje entre 0 y 100."),
 taxIncluded:z.boolean(),
 default:z.boolean(),
 specialTaxRegime:z.string(),
});
export const profileResolver=zodResolver<ProfileDraft>(profileSchema.passthrough());

export const rateSchema=z.object({
 baseCurrency:z.string().min(3,"Selecciona la moneda origen."),
 quoteCurrency:z.string().min(3,"Selecciona la moneda destino."),
 rate:z.string().trim().regex(/^[0-9]+([.][0-9]+)?$/,"Ingresa una tasa numérica.").refine(value=>Number(value)>0,"La tasa debe ser mayor que cero."),
 effectiveAt:z.string().min(1,"Indica desde cuándo rige la tasa."),
 source:z.enum(["manual","provider"]),
 providerReference:z.string().trim().max(120,"Máximo 120 caracteres."),
}).superRefine((value,ctx)=>{
 if(value.baseCurrency===value.quoteCurrency)ctx.addIssue({code:"custom",path:["quoteCurrency"],message:"La moneda destino debe ser distinta de la origen."});
 if(value.source==="provider"&&!value.providerReference)ctx.addIssue({code:"custom",path:["providerReference"],message:"Indica la referencia del proveedor."});
});
export const rateResolver=zodResolver<RateDraft>(rateSchema);

export const organizationSchema=z.object({
 legalName:z.string().trim().min(1,"Ingresa la razón social.").max(180,"La razón social no puede superar 180 caracteres."),
 tradeName:z.string().trim().min(1,"Ingresa el nombre comercial.").max(180,"El nombre comercial no puede superar 180 caracteres."),
 taxId:z.string().trim().min(6,"La identificación fiscal debe tener al menos 6 caracteres.").max(32,"La identificación fiscal no puede superar 32 caracteres."),
});
export type OrganizationErrors=Partial<Record<keyof z.infer<typeof organizationSchema>,string>>;
export function organizationErrors(value:Organization):OrganizationErrors{
 const result=organizationSchema.safeParse(value);
 if(result.success)return {};
 const errors:OrganizationErrors={};
 for(const issue of result.error.issues){const key=issue.path[0] as keyof OrganizationErrors;errors[key]??=issue.message}
 return errors;
}
