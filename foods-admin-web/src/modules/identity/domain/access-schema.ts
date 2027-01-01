import {z} from "zod";
import {zodResolver} from "@/shared/forms/zod-resolver";
import type {RoleDraft,StaffDraft,UserDraft} from "./types";

export const userSchema=z.object({
  id:z.string().optional(),
  fullName:z.string().trim().min(1,"Ingresa el nombre completo.").max(180,"El nombre no puede superar 180 caracteres."),
  email:z.string().trim().min(1,"Ingresa el correo electrónico.").email("Ingresa un correo válido."),
  password:z.string(),
  assignments:z.array(z.object({
    roleId:z.string().min(1,"Selecciona un rol."),
    locationId:z.string().min(1,"Selecciona un local."),
  })).min(1,"Agrega al menos un acceso."),
}).superRefine((value,ctx)=>{
  if(!value.id&&value.password.length<8)ctx.addIssue({code:"custom",path:["password"],message:"La contraseña temporal debe tener al menos 8 caracteres."});
  if(value.id&&value.password&&value.password.length<8)ctx.addIssue({code:"custom",path:["password"],message:"La nueva contraseña debe tener al menos 8 caracteres."});
  const seen=new Set<string>();
  value.assignments.forEach((item,index)=>{
    const key=item.roleId+"@"+item.locationId;
    if(item.roleId&&item.locationId&&seen.has(key))ctx.addIssue({code:"custom",path:["assignments",index,"roleId"],message:"Este rol ya está asignado en ese local."});
    seen.add(key);
  });
});
export const userResolver=zodResolver<UserDraft>(userSchema.passthrough());

export const staffSchema=z.object({
  id:z.string().optional(),
  userId:z.string().optional(),
  employeeId:z.string().optional(),
  hasAccess:z.boolean(),
  hasEmployment:z.boolean(),
  fullName:z.string().trim().min(1,"Ingresa el nombre completo.").max(180,"El nombre no puede superar 180 caracteres."),
  email:z.string(),
  password:z.string(),
  sendActivationEmail:z.boolean().optional(),
  assignments:z.array(z.object({
    roleId:z.string(),
    locationId:z.string(),
  })),
  employment:z.object({
    documentType:z.string(),
    document:z.string(),
    contact:z.string(),
    jobTitle:z.string(),
    locationId:z.string(),
    active:z.boolean(),
    mode:z.string(),
    rate:z.string(),
    effectiveFrom:z.string(),
    weekdayRates:z.record(z.string(),z.string()),
  }),
}).superRefine((value,ctx)=>{
  if(!value.hasAccess&&!value.hasEmployment){
    ctx.addIssue({code:"custom",path:["hasAccess"],message:"Activa el acceso a FudIA o las condiciones laborales."});
  }
  if(value.hasAccess){
    const email=value.email.trim();
    if(!email){
      ctx.addIssue({code:"custom",path:["email"],message:"Ingresa el correo electrónico."});
    }else if(!z.string().email().safeParse(email).success){
      ctx.addIssue({code:"custom",path:["email"],message:"Ingresa un correo válido."});
    }
    if(!value.userId&&!value.sendActivationEmail&&value.password.length<8){
      ctx.addIssue({code:"custom",path:["password"],message:"La contraseña temporal debe tener al menos 8 caracteres."});
    }
    if(value.userId&&value.password&&value.password.length<8){
      ctx.addIssue({code:"custom",path:["password"],message:"La nueva contraseña debe tener al menos 8 caracteres."});
    }
    if(!value.assignments.length){
      ctx.addIssue({code:"custom",path:["assignments","root"],message:"Agrega al menos un acceso."});
    }
    const seen=new Set<string>();
    value.assignments.forEach((item,index)=>{
      if(!item.roleId)ctx.addIssue({code:"custom",path:["assignments",index,"roleId"],message:"Selecciona un rol."});
      if(!item.locationId)ctx.addIssue({code:"custom",path:["assignments",index,"locationId"],message:"Selecciona un local."});
      const key=item.roleId+"@"+item.locationId;
      if(item.roleId&&item.locationId&&seen.has(key))ctx.addIssue({code:"custom",path:["assignments",index,"roleId"],message:"Este rol ya está asignado en ese local."});
      seen.add(key);
    });
  }
  if(value.hasEmployment){
    const emp=value.employment;
    const docType=emp.documentType.trim();
    const doc=emp.document.trim();
    if(!docType){
      ctx.addIssue({code:"custom",path:["employment","documentType"],message:"Selecciona el tipo de documento."});
    }
    const rules:Record<string,{pattern:RegExp;message:string}>={
      DNI:{pattern:/^\d{8}$/,message:"El DNI tiene 8 dígitos."},
      CE:{pattern:/^[A-Za-z0-9]{8,12}$/,message:"El carné de extranjería tiene entre 8 y 12 caracteres."},
      PASAPORTE:{pattern:/^[A-Za-z0-9]{6,20}$/,message:"El pasaporte tiene entre 6 y 20 caracteres."},
    };
    const rule=rules[docType];
    if(!doc){
      ctx.addIssue({code:"custom",path:["employment","document"],message:"Ingresa el número de documento."});
    }else if(rule&&!rule.pattern.test(doc)){
      ctx.addIssue({code:"custom",path:["employment","document"],message:rule.message});
    }else if(!rule&&(doc.length<3||doc.length>25)){
      ctx.addIssue({code:"custom",path:["employment","document"],message:"Ingresa un número de documento válido (3 a 25 caracteres)."});
    }
    if(emp.contact.trim().length>180)ctx.addIssue({code:"custom",path:["employment","contact"],message:"El contacto no puede superar 180 caracteres."});
    if(!emp.jobTitle.trim()||emp.jobTitle.trim().length>100)ctx.addIssue({code:"custom",path:["employment","jobTitle"],message:"Ingresa el cargo laboral."});
    if(!emp.locationId)ctx.addIssue({code:"custom",path:["employment","locationId"],message:"Selecciona el local principal."});
    if(!emp.effectiveFrom)ctx.addIssue({code:"custom",path:["employment","effectiveFrom"],message:"Selecciona la fecha de vigencia."});
    if(!emp.mode)ctx.addIssue({code:"custom",path:["employment","mode"],message:"Selecciona la modalidad."});
    const rate=Number(emp.rate);
    if(!emp.rate.trim()||!Number.isFinite(rate)||rate<=0||rate>1000000){
      ctx.addIssue({code:"custom",path:["employment","rate"],message:"Ingresa un importe o tarifa mayor a 0."});
    }
    for(const [day,raw] of Object.entries(emp.weekdayRates??{})){
      if(raw&&raw.trim()){
        const val=Number(raw);
        if(!Number.isFinite(val)||val<0||val>1000000){
          ctx.addIssue({code:"custom",path:["employment","weekdayRates",day],message:"Ingresa una tarifa válida."});
        }
      }
    }
  }
});
export const staffResolver=zodResolver<StaffDraft>(staffSchema.passthrough());

export const roleSchema=z.object({
  name:z.string().trim().min(1,"Ingresa el nombre del rol.").max(100,"El nombre no puede superar 100 caracteres."),
  description:z.string().trim().min(1,"Describe las responsabilidades del rol.").max(240,"La descripción no puede superar 240 caracteres."),
});
export const roleResolver=zodResolver<RoleDraft>(roleSchema.passthrough());
