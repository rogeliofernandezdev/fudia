"use client";
import {useEffect,useRef} from "react";
import {usePathname,useRouter} from "next/navigation";

/**
 * Abre el detalle indicado por `?orderId=` (por ejemplo, al elegir un aviso de la
 * campana) y consume el parámetro de inmediato: la URL vuelve a la pantalla y el
 * mismo aviso puede reabrir el detalle aunque ya se haya cerrado.
 */
export function useOrderDeepLink(orderId:string|undefined,open:(id:string)=>void,returnQuery=""){
  const router=useRouter();
  const pathname=usePathname();
  const openRef=useRef(open);
  useEffect(()=>{openRef.current=open});
  useEffect(()=>{
    if(!orderId)return;
    openRef.current(orderId);
    router.replace(`${pathname}${returnQuery}`,{scroll:false});
  },[orderId,pathname,router,returnQuery]);
}

/**
 * `?new=1` (acción «Nuevo pedido» del Dashboard) abre el alta manual en cuanto el
 * formulario puede usarse y consume el parámetro, igual que `?orderId=`.
 */
export function useCreateDeepLink(requested:boolean,ready:boolean,open:()=>void,returnQuery=""){
  const router=useRouter();
  const pathname=usePathname();
  const pending=useRef(requested);
  const openRef=useRef(open);
  useEffect(()=>{openRef.current=open});
  useEffect(()=>{
    if(!pending.current||!ready)return;
    pending.current=false;
    openRef.current();
    router.replace(`${pathname}${returnQuery}`,{scroll:false});
  },[ready,pathname,router,returnQuery]);
}
