"use client";

import {useCallback,useRef} from "react";
import {newOperationKey} from "@/shared/api/idempotency";

/**
 * Claves de intento para acciones de un clic sobre un registro (enviar a
 * cocina, cerrar cuenta, aprobar, reintentar, devolver garantía). El intento se
 * nombra con la acción y el id del registro: la clave nace con el primer clic,
 * sobrevive a los reintentos de ese mismo intento (error, timeout, doble clic)
 * y rota solo cuando el intento se confirma (`settle`). Otro registro u otra
 * acción es otro intento y nunca comparte clave.
 */
export function useIntentKeys(){
  const keys=useRef(new Map<string,string>());
  const keyFor=useCallback((intent:string)=>{
    let key=keys.current.get(intent);
    if(!key){key=newOperationKey();keys.current.set(intent,key);}
    return key;
  },[]);
  const settle=useCallback((intent:string)=>{keys.current.delete(intent);},[]);
  return {keyFor,settle};
}
