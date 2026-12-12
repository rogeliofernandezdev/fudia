"use client";

import {useEffect,useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {openLiveChannel} from "./live-channel";
import {liveThrottleWait} from "./live-state";

/** Signals for a public capability or QR. The HTTP query owns its authorization. */
export function useQueryEvents(name:string,scope:string,url:string,enabled:boolean){
  const client=useQueryClient();
  const [connected,setConnected]=useState(false);
  useEffect(()=>{
    if(!enabled)return;
    const queryKey=scope?[name,scope]:[name];
    let timer:ReturnType<typeof setTimeout>|undefined;
    const refresh=(terminal=false)=>{
      const query=client.getQueryCache().find({queryKey,exact:true});
      const hidden=document.hidden&&!query?.meta?.liveWhileHidden;
      const wait=query&&!terminal&&!hidden?liveThrottleWait(query):0;
      if(wait>0){if(!timer)timer=setTimeout(()=>{timer=undefined;refresh()},wait);return}
      void client.invalidateQueries({queryKey,exact:true,refetchType:hidden?"none":"active"},{cancelRefetch:false});
    };
    const close=openLiveChannel(url,{
      events:{change:()=>refresh(),expired:()=>refresh(true)},terminal:["expired"],
      onConnected:setConnected,
    });
    const resume=()=>{
      if(document.hidden)return;
      const query=client.getQueryCache().find({queryKey,exact:true});
      if(query?.state.isInvalidated)refresh(true);
    };
    document.addEventListener("visibilitychange",resume);
    return ()=>{close();setConnected(false);if(timer)clearTimeout(timer);document.removeEventListener("visibilitychange",resume)};
  },[client,name,scope,url,enabled]);
  return enabled&&connected;
}
