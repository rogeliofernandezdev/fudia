"use client";
import {MutationCache,QueryCache,QueryClient,QueryClientProvider} from "@tanstack/react-query";import {useEffect,useState} from "react";
import {FeedbackProvider} from "./feedback-provider";
import {expectContextChange,listenForSessionChange,rememberContextReload} from "@/shared/session/session-events";
import {TooltipLayer} from "@/design-system/tooltip-layer";
import {NumberInputBehavior} from "@/design-system/number-input-behavior";
import {PayCollectionProvider} from "@/modules/payment-devices";
import {liveRefetchInterval} from "@/shared/live/live-state";
import {isPermissionError,isUnauthorizedApiError} from "@/shared/api/client";
import {expireBrowserSession} from "@/shared/session/expire-session";
import {bindLiveQueries,clearLiveResponses} from "@/shared/live/live-responses";

/** Un 403 refresca el contexto de sesión como máximo una vez en este lapso. */
const PERMISSION_REFRESH_MS=15_000;

function createClient(){
  let permissionRefreshAt=0;
  // Un 403 suele significar que el rol cambió con la sesión abierta: se vuelve a
  // leer el contexto una sola vez para que menú y botones dejen de ofrecer la
  // acción. El backend ya la rechazó; esto solo pone la pantalla al día.
  const onError=(error:unknown)=>{
    if(isUnauthorizedApiError?.(error)){expireBrowserSession?.();return}
    if(!isPermissionError(error))return;
    const now=Date.now();
    if(now-permissionRefreshAt<PERMISSION_REFRESH_MS)return;
    permissionRefreshAt=now;
    void client.invalidateQueries({queryKey:["session-context"]});
  };
  const client:QueryClient=new QueryClient({
    queryCache:new QueryCache({onError}),
    mutationCache:new MutationCache({onError}),
    // Reintentar un 401 o 403 no lo resuelve: solo retrasa la salida al login o el aviso.
    defaultOptions:{queries:{staleTime:20_000,refetchOnWindowFocus:false,refetchOnReconnect:false,retry:(failures,error)=>!isPermissionError(error)&&!isUnauthorizedApiError?.(error)&&failures<1,refetchInterval:liveRefetchInterval}},
  });
  bindLiveQueries(client);
  return client;
}

export function Providers({children}:{children:React.ReactNode}){
  const[client]=useState(createClient);
  useEffect(()=>listenForSessionChange(event=>{
    clearLiveResponses();
    client.clear();
    if(event==="context-changed"){
      // Otra pestaña cambió de local: se recarga aquí con el contexto nuevo.
      expectContextChange();
      rememberContextReload();
      window.location.reload();
      return;
    }
    window.location.assign("/login");
  }),[client]);
  return <QueryClientProvider client={client}><FeedbackProvider><PayCollectionProvider>{children}<TooltipLayer/><NumberInputBehavior/></PayCollectionProvider></FeedbackProvider></QueryClientProvider>;
}
