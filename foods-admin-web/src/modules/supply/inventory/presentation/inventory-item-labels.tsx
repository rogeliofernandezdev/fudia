import {Status,Tag} from "@/design-system";
import type {InventoryStatus} from "../domain/types";

const stockStatus={
 ok:{label:"Saludable",tone:"green"},
 low:{label:"Stock bajo",tone:"orange"},
 out:{label:"Sin stock",tone:"gray"},
} as const;

export function InventoryStockStatus({active,status}:{active:boolean;status?:InventoryStatus}){
 if(!active)return <Status active={false}>Inactivo</Status>;
 const meta=status&&stockStatus[status];
 return meta?<Status tone={meta.tone}>{meta.label}</Status>:<Status active>Activo</Status>;
}

export function InventoryAreaTags({labels}:{labels?:string[]}){
 if(!labels)return "No disponible";
 if(!labels.length)return "Sin área";
 return <div className="inventory-area-tags">{labels.map(label=><Tag key={label}>{label}</Tag>)}</div>;
}
