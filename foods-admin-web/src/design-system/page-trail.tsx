"use client";
import Link from "next/link";
import {createContext,useContext,type ReactNode} from "react";
import {Icon} from "./icons";

/** Ruta de navegación de la página actual: el shell la conoce (grupo del menú) y `PageHeader` la muestra. */
export type PageTrail={homeHref:string;section?:string;page?:string};

const PageTrailContext=createContext<PageTrail|null>(null);

export function PageTrailProvider({value,children}:{value:PageTrail;children:ReactNode}){
 return <PageTrailContext.Provider value={value}>{children}</PageTrailContext.Provider>;
}

/** Inicio › Grupo › Página, como en Dinely: la última miga es la opción del menú (o el título si la ruta no está en el menú) y va en el color de acción. */
export function PageBreadcrumb({title}:{title:string}){
 const trail=useContext(PageTrailContext);
 if(!trail)return null;
 return <nav aria-label="Ruta de navegación"><ol className="page-breadcrumb">
  <li><Link href={trail.homeHref}>Inicio</Link></li>
  {trail.section&&<li><Icon name="chevron" size={14}/><span>{trail.section}</span></li>}
  <li><Icon name="chevron" size={14}/><span aria-current="page">{trail.page??title}</span></li>
 </ol></nav>;
}
