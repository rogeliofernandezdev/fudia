"use client";

import {useEffect,useState} from "react";
import {useQueryClient} from "@tanstack/react-query";
import {openEventStream} from "./live-channel";
import {LIVE_RESYNC_GRACE_MS,liveThrottleWait,usesFirestore} from "./live-state";

/** Signals for a public capability or QR. The HTTP query owns its authorization. */
export function useQueryEvents(name:string,scope:string,url:string,enabled:boolean){
  const client=useQueryClient();
  const [connected,setConnected]=useState(false);
  useEffect(()=>{
    if(!enabled||(!usesFirestore()&&typeof EventSource==="undefined"))return;
    const queryKey=[name,scope];
    let timer:ReturnType<typeof setTimeout>|undefined;
    const refresh=(resync=false,terminal=false)=>{
      const query=client.getQueryCache().find({queryKey,exact:true});
      const updated=query?.state.dataUpdatedAt??0;
      if(resync&&updated&&Date.now()-updated<LIVE_RESYNC_GRACE_MS)return;
      const hidden=document.hidden;
      const wait=query&&!terminal&&!hidden?liveThrottleWait(query):0;
      if(wait>0){if(!timer)timer=setTimeout(()=>{timer=undefined;refresh()},wait);return}
      void client.invalidateQueries({queryKey,exact:true,refetchType:hidden?"none":"active"},{cancelRefetch:false});
    };
    const close=openEventStream(url,{
      events:{change:()=>refresh(),expired:()=>refresh(false,true)},terminal:["expired"],
      onConnected:value=>{setConnected(value);if(!usesFirestore())refresh(true)},
    });
    const resume=()=>{
      if(document.hidden)return;
      const query=client.getQueryCache().find({queryKey,exact:true});
      if(query?.state.isInvalidated)refresh(false,true);
      else refresh(true);
    };
    document.addEventListener("visibilitychange",resume);
    return ()=>{close();if(timer)clearTimeout(timer);document.removeEventListener("visibilitychange",resume)};
  },[client,name,scope,url,enabled]);
  return enabled&&connected;
}
