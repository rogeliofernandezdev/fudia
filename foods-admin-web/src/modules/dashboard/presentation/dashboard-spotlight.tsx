"use client";
/* eslint-disable @next/next/no-img-element -- Product photos are signed storage URLs outside Next image domains. */
import Link from "next/link";
import type {CSSProperties} from "react";
import {Icon} from "@/design-system/icons";
import type {TopProduct} from "../domain/types";

/** Tarjetas visibles: los cinco más vendidos que entrega el backend (en móvil el #1 ocupa la fila y el resto va 2 × 2). */
export const SPOTLIGHT_SIZE=5;

/**
 * «Destacados» (Today's spotlight de Dinely): los productos que más venden en el periodo, con su foto del
 * catálogo, la posición, el importe vendido y las unidades. Es el único lugar del panel con el ranking de
 * productos. Sin foto, un recuadro neutro con icono; nunca una imagen inventada.
 */
export function DashboardSpotlight({title,products,money,units,menuHref,className="",style}:{title:string;products:TopProduct[];money:(value:string|number)=>string;units:(value:string|number)=>string;menuHref?:string;className?:string;style?:CSSProperties}){
  const items=products.slice(0,SPOTLIGHT_SIZE);
  return <section className={`panel dash-card dash-spotlight ${className}`.trim()} style={style} aria-label={title}>
    <header>
      <div className="dash-card-heading"><h2>{title}</h2><p>Los platos que más se venden</p></div>
      {menuHref&&<Link href={menuHref} className="button secondary dash-card-action">Ver carta</Link>}
    </header>
    {items.length?<ol className="dash-spotlight-grid">{items.map((product,index)=><li className="dash-food" key={product.productId??product.name}>
      <div className="dash-food-thumb">
        {product.imageUrl?<img src={product.imageUrl} alt={product.name} loading="lazy" decoding="async"/>:<span className="dash-food-placeholder" aria-hidden="true"><Icon name="utensils" size={28}/></span>}
        <span className="dash-food-rank">#{index+1}</span>
      </div>
      <div className="dash-food-body">
        <b title={product.name}>{product.name}</b>
        <p><span className="dash-food-revenue">{money(product.revenue)}</span><span className="dash-food-units">{units(product.qty)} und.</span></p>
      </div>
    </li>)}</ol>:<div className="dashboard-empty compact"><Icon name="utensils" size={20}/><b>Sin productos vendidos todavía</b><p>Aparecerán después de registrar cobros.</p></div>}
  </section>;
}
