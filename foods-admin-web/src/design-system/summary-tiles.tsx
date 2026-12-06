import "./styles/summary-tiles.css";
import type {ReactNode} from "react";
import type {IconName} from "./icons";
import {IconTile} from "./icon-tile";

/** Familia de color de una cifra del resumen; comparte nombre con los tonos de `IconTile`. */
export type SummaryTileTone="primary"|"brand"|"sky"|"danger"|"warning"|"indigo"|"purple"|"neutral";
export type SummaryTile={key:string;label:ReactNode;value:ReactNode;icon:IconName;tone:SummaryTileTone;/** Marca propia en lugar del icono (p. ej. el círculo de Yape/Plin, 2026-12-05). */media?:ReactNode};

/**
 * Resumen de cifras de un formulario o modal (2026-12-05): una tarjeta tintada por dato, con icono
 * suave y la cifra en el tono oscuro de su familia. Reemplaza las franjas grises con varias cifras.
 */
export function SummaryTiles({items,label,className=""}:{items:SummaryTile[];label?:string;className?:string}){
  return <dl className={`summary-tiles ${className}`.trim()} aria-label={label}>
    {items.map(item=><div key={item.key} className={`summary-tile tone-${item.tone}`}>
      {item.media??<IconTile name={item.icon} tone={item.tone} size="sm"/>}
      <div><dt>{item.label}</dt><dd>{item.value}</dd></div>
    </div>)}
  </dl>;
}
