import {z} from "zod";
import {zodResolver} from "@/shared/forms/zod-resolver";
import type {MeasurementUnit} from "@/shared/units/measurement-unit";
export type InventoryUnit=MeasurementUnit&{id:string;countable:boolean};
/** Solo el nombre: el código interno lo genera el backend a partir de él. */
export type InventoryUnitDraft={name:string};
export const inventoryUnitSchema=z.object({
 name:z.string().trim().min(1,"Ingresa el nombre de la unidad.").max(80,"El nombre no puede superar 80 caracteres."),
});
export const inventoryUnitResolver=zodResolver<InventoryUnitDraft>(inventoryUnitSchema);
