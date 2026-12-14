import { z } from "zod";
import { zodResolver } from "@/shared/forms/zod-resolver";

export type BenefitGroupDraft = { name: string; percentage: string; description: string };
export type ExternalBeneficiaryDraft = { name: string; taxId: string; email: string; phone: string };

const name = z.string().trim().min(1, "Ingresa el nombre.").max(180, "Usa hasta 180 caracteres.");

export const benefitGroupSchema = z.object({
  name,
  percentage: z.string().trim().transform((value) => value.replace(",", "."))
    .refine((value) => /^\d+(\.\d{1,2})?$/.test(value) && Number(value) >= 0 && Number(value) <= 100,
      "Ingresa un porcentaje de 0 a 100 con hasta dos decimales."),
  description: z.string().trim().max(500, "Usa hasta 500 caracteres."),
});

export const externalBeneficiarySchema = z.object({
  name,
  taxId: z.string().trim().refine((value) => !value || /^\d{11}$/.test(value), "Ingresa los 11 dígitos del RUC."),
  email: z.union([z.literal(""), z.email("Ingresa un correo válido.")]),
  phone: z.string().trim(),
});

export const benefitGroupResolver = zodResolver<BenefitGroupDraft>(benefitGroupSchema);
export const externalBeneficiaryResolver = zodResolver<ExternalBeneficiaryDraft>(externalBeneficiarySchema);
