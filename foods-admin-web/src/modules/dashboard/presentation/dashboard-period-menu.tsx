"use client";
import {useEffect,useRef,useState} from "react";
import {Icon} from "@/design-system/icons";
import type {DashboardPeriodKey} from "../domain/types";

export type DashboardPeriod={key:DashboardPeriodKey;label:string;title:string};

/**
 * Selector de periodo de la cabecera (botón «Hoy» de la portada Dinely): botón secundario con calendario y
 * un menú de opciones excluyentes. Se cierra al elegir, con Escape o al hacer clic fuera.
 */
export function DashboardPeriodMenu({periods,value,onChange}:{periods:DashboardPeriod[];value:DashboardPeriodKey;onChange:(key:DashboardPeriodKey)=>void}){
  const[open,setOpen]=useState(false);
  const ref=useRef<HTMLDivElement>(null);
  const current=periods.find(item=>item.key===value)??periods[0];
  useEffect(()=>{
    if(!open)return;
    const outside=(event:MouseEvent)=>{if(!ref.current?.contains(event.target as Node))setOpen(false)};
    const escape=(event:KeyboardEvent)=>{if(event.key==="Escape")setOpen(false)};
    document.addEventListener("mousedown",outside);document.addEventListener("keydown",escape);
    return()=>{document.removeEventListener("mousedown",outside);document.removeEventListener("keydown",escape)};
  },[open]);
  return <div className="dash-period-menu" ref={ref}>
    <button type="button" className="button secondary dash-period-trigger" aria-haspopup="menu" aria-expanded={open} aria-label={`Periodo del resumen: ${current.title}`} onClick={()=>setOpen(state=>!state)}>
      <Icon name="calendar" size={18}/><b>{current.label}</b><Icon name="chevronDown" size={16}/>
    </button>
    {open&&<ul className="dash-period-popover" role="menu" aria-label="Periodo del resumen">
      {periods.map(item=><li key={item.key} role="none"><button type="button" role="menuitemradio" aria-checked={item.key===value} className={item.key===value?"active":""} onClick={()=>{onChange(item.key);setOpen(false)}}>
        <span>{item.title}</span>{item.key===value&&<Icon name="check" size={16}/>}
      </button></li>)}
    </ul>}
  </div>;
}
