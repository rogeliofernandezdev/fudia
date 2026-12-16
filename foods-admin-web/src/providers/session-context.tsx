"use client";
import {createContext,useContext,useEffect,useMemo,useRef,useState} from "react";
import {useQuery,useQueryClient} from "@tanstack/react-query";
import {loadSessionContext} from "@/shared/session/session-api";
import {expireBrowserSession,isSessionExpiring,subscribeSessionExpiration} from "@/shared/session/expire-session";
import {expectContextChange,isContextChangeExpected,rememberContextReload} from "@/shared/session/session-events";

export type SessionUser={id:string;name:string;platformAdmin:boolean};
export type SessionContext={user:SessionUser|null;organization:{id:string;name:string}|null;location:{id:string;name:string;country:string;timezone:string}|null;modules:Record<string,boolean>|null;menuAccess:string[];permissions:string[];setupRequired:boolean;cashCollection:boolean;canAccess:(access:string)=>boolean;can:(permission:string)=>boolean;isLoading:boolean;isError:boolean;isUnauthorized:boolean};

const Context=createContext<SessionContext>({user:null,organization:null,location:null,modules:null,menuAccess:[],permissions:[],setupRequired:false,cashCollection:false,canAccess:()=>false,can:()=>false,isLoading:true,isError:false,isUnauthorized:false});

const isUnauthorizedError=(error:unknown)=>String(error).includes("context_401");

export function SessionProvider({children}:{children:React.ReactNode}){
  // Un 401 es definitivo: reintentarlo solo retrasa la salida al login.
  // Los cambios de roles, asignaciones y módulos llegan por Firestore («access»).
  const query=useQuery({queryKey:["session-context"],queryFn:loadSessionContext,staleTime:300000,meta:{live:["access"]},refetchOnWindowFocus:false,retry:(failures,error)=>!isUnauthorizedError(error)&&failures<1});
  const [expiring,setExpiring]=useState(()=>Boolean(isSessionExpiring?.()));
  useEffect(()=>subscribeSessionExpiration?.(()=>setExpiring(Boolean(isSessionExpiring?.()))),[]);
  const contextUnauthorized=query.isError&&isUnauthorizedError(query.error);
  const isUnauthorized=contextUnauthorized||expiring;
  useEffect(()=>{if(contextUnauthorized)expireBrowserSession?.()},[contextUnauthorized]);
  const {data,isLoading,isError}=query;
  // La empresa o el local cambiaron fuera de esta pestaña (otra pestaña con la
  // misma cookie, sin BroadcastChannel o con el aviso perdido): la caché y la
  // pantalla son del local anterior. Se descartan y se recarga una sola vez.
  const client=useQueryClient();
  const scopeRef=useRef("");
  const scope=data?.organization&&data.location?`${data.organization.id}:${data.location.id}`:"";
  useEffect(()=>{
    if(!scope)return;
    const previous=scopeRef.current;
    scopeRef.current=scope;
    if(!previous||previous===scope||isContextChangeExpected())return;
    expectContextChange();
    rememberContextReload();
    client.clear();
    window.location.reload();
  },[client,scope]);
  // Un valor estable evita volver a renderizar a todos los consumidores de
  // useSession() cada vez que el proveedor se renderiza.
  const value=useMemo<SessionContext>(()=>{
    const permissions=data?.permissions??[];
    const menuAccess=data?.menuAccess??[];
    const cashCollection=Boolean(data?.cashCollection);
    return {user:data?.user??null,organization:data?.organization??null,location:data?.location??null,modules:data?.modules??null,menuAccess,permissions,setupRequired:data?.setupRequired??false,cashCollection,canAccess:(access)=>(access==="pos"&&cashCollection)||menuAccess.includes("*")||menuAccess.includes(access),can:(permission)=>permissions.includes("*")||permissions.includes(permission),isLoading,isError,isUnauthorized};
  },[data,isLoading,isError,isUnauthorized]);
  return <Context.Provider value={value}>{children}</Context.Provider>;
}

export function useSession(){return useContext(Context)}
