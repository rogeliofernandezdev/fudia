"use client";

import type {LiveChannelOptions} from "@/shared/live/live-channel-options";
import {applyLiveResponse,liveSources,onLiveSources,setLiveResponseConnection} from "@/shared/live/live-responses";
import {setLiveAccessError} from "@/shared/live/live-state";
import {readSSE,type SSEPacket} from "./sse-protocol";

type Bootstrap={transport:"sse";uid:string;endpoint:string;controlEndpoint:string;ticket:string;controlToken:string;backgroundTimeoutMs:number};
type Sink={options:LiveChannelOptions;menu:boolean};
type Broker={sinks:Set<Sink>;close:()=>void;connected:boolean};
const brokers=new Map<string,Broker>();

/** One connection per QR/tab, shared by conversation, menu and order tracking.
 * Only an explicit bootstrap selects Firestore rollback; network errors never
 * change transport and never schedule HTTP reads of business state. */
export function openChatLiveChannel(url:string,options:LiveChannelOptions):()=>void{
  const canonical=url.replace(/\/menu-events$/,"/events");
  let broker=brokers.get(canonical);
  if(!broker){
    const sinks=new Set<Sink>();
    broker={sinks,connected:false,close:()=>{}};
    const current=broker;
    broker.close=start(canonical,sinks,value=>{current.connected=value});brokers.set(canonical,broker);
  }
  const sink={options,menu:url.endsWith("/menu-events")};broker.sinks.add(sink);
  const current=broker;
  if(current.connected)queueMicrotask(()=>{if(current.sinks.has(sink))options.onConnected(true)});
  return()=>{current.sinks.delete(sink);if(!current.sinks.size){current.close();brokers.delete(canonical)}};
}

function start(url:string,sinks:Set<Sink>,status:(connected:boolean)=>void){
  const prefix=url.slice(0,url.lastIndexOf("/events"));
  const allowedSources=new Set(["state","menu","tracking"].map(operation=>prefix+"/"+operation));
  const controller=new AbortController();
  let attempt:AbortController|undefined,credentials:Bootstrap|undefined,firestore:(()=>void)|undefined;
  let uid="",cursor="",closed=false,connecting=false,connected=false,permanent=false,idle=false,suspended=false;
  let failures=0,lastActivity=Date.now(),lastActivitySent=Date.now(),sourceSignature="",sending=false,controlPending=false,resumePending=false;
  let retry:ReturnType<typeof setTimeout>|undefined,hiddenTimer:ReturnType<typeof setTimeout>|undefined;
  let controlTimer:ReturnType<typeof setTimeout>|undefined,watchdog:ReturnType<typeof setTimeout>|undefined;
  const pendingModels=new Map<string,Record<string,unknown>>();
  setLiveAccessError(url);
  const emit=(name:string,data="{}")=>sinks.forEach(sink=>sink.options.events[name]?.(data));
  const mark=(value:boolean,unavailable=false)=>{
    connected=value;status(value);setLiveResponseConnection(uid,value);sinks.forEach(sink=>sink.options.onConnected(value));
    if(unavailable)emit("unavailable");
  };
  const changed=(topics:string[])=>{
    if(!topics.length)return;
    const data=JSON.stringify({topics});
    sinks.forEach(sink=>{if(sink.menu?topics.includes("menu"):topics.some(topic=>topic!=="menu"))sink.options.events.change?.(data)});
  };
  const localSources=()=>liveSources(uid||undefined).filter(source=>allowedSources.has(source.source));
  const receiveModel=(data:Record<string,unknown>)=>{
    if(typeof data.source!=="string"||!allowedSources.has(data.source)||typeof data.id!=="string")return;
    const existing=localSources().some(source=>source.uid===uid&&source.id===data.id);
    if(!existing){
      const previous=pendingModels.get(data.id);
      if(!previous||BigInt(String(data.version))>BigInt(String(previous.version)))pendingModels.set(data.id,data);
      return;
    }
    changed(applyLiveResponse(uid,data.id,data));
  };
  const terminal=()=>{
    permanent=true;credentials=undefined;attempt?.abort();mark(false);emit("expired");
    setLiveAccessError(url,"expired");
  };
  const packet=(event:SSEPacket)=>{
    if(closed)return;
    if(event.event==="ready"){failures=0;mark(true);queueControl();return}
    if(event.event==="expired"||event.event==="revoked"){terminal();return}
    if(event.event==="idle"||event.event==="suspended"){
      idle=event.event==="idle";suspended=event.event==="suspended";credentials=undefined;attempt?.abort();mark(false);return;
    }
    if(["slow","unavailable","maintenance"].includes(event.event))throw new Error("chat_sse_reconnect");
    if(event.event==="model"||event.event==="snapshot")receiveModel(JSON.parse(event.data) as Record<string,unknown>);
    if(event.id){
      if(!event.id.startsWith(uid+":"))throw new Error("chat_sse_scope_changed");
      const next=event.id.slice(uid.length+1);
      if(!/^\d{1,20}-\d{1,20}$/.test(next))throw new Error("chat_sse_invalid_cursor");
      const [ms,sequence]=next.split("-").map(BigInt);
      const [oldMs,oldSequence]=(cursor?cursor.slice(uid.length+1):"0-0").split("-").map(BigInt);
      if(ms>oldMs||(ms===oldMs&&sequence>=oldSequence))cursor=event.id;
    }
  };
  const touchWatchdog=()=>{
    if(watchdog)clearTimeout(watchdog);
    watchdog=setTimeout(()=>{mark(false,true);attempt?.abort()},90_000);
  };
  function schedule(wait=0){
    if(closed||permanent||idle||suspended||document.hidden||retry)return;
    const delay=Math.max(wait,Math.min(30_000,1000*2**Math.min(failures++,5))*(0.75+Math.random()*0.5));
    retry=setTimeout(()=>{retry=undefined;void connect()},delay);
  }
  async function connect(){
    if(closed||connecting||permanent||document.hidden||firestore)return;
    connecting=true;idle=false;suspended=false;
    const lifetime=new AbortController();attempt=lifetime;
    let retryAfter=0;
    try{
      const sourceIds=localSources().map(source=>source.id);
      const response=await fetch(url,{headers:{Accept:"application/json","X-Fudia-Live-Sources":sourceIds.join(",")},cache:"no-store",signal:AbortSignal.any([controller.signal,lifetime.signal,AbortSignal.timeout(25_000)])});
      if(!response.ok){
        if([401,403,410].includes(response.status)){terminal();return}
        retryAfter=Math.min(120_000,Math.max(0,Number(response.headers.get("Retry-After"))||0)*1000);
        throw new Error("chat_bootstrap_unavailable");
      }
      const initial=await response.json();
      if(closed||lifetime.signal.aborted)return;
      if(initial.transport==="firestore"){
        const transport=await import("@/shared/live/firestore-channel");
        if(closed||lifetime.signal.aborted)return;
        firestore=transport.openFirestoreChannel(url,{events:{change:data=>{const parsed=JSON.parse(data) as {topics?:string[]};changed(parsed.topics??["chat"])},unavailable:()=>mark(false,true),expired:terminal},onConnected:value=>mark(value)},initial);
        return;
      }
      if(initial.transport!=="sse"||!/^[-a-f0-9]{64}$/.test(initial.uid))throw new Error("chat_transport_invalid");
      const endpoint=new URL(initial.endpoint),controlEndpoint=new URL(initial.controlEndpoint);
      if(endpoint.protocol!=="https:"||endpoint.origin!==controlEndpoint.origin||endpoint.pathname!=="/api/chat/live/events"||controlEndpoint.pathname!=="/api/chat/live/subscriptions"||endpoint.search||controlEndpoint.search)throw new Error("chat_endpoint_invalid");
      if(uid&&uid!==initial.uid){setLiveResponseConnection(uid,false);cursor="";pendingModels.clear()}
      uid=initial.uid;credentials=initial as Bootstrap;sourceSignature="";lastActivitySent=Date.now();
      const stream=await fetch(endpoint,{headers:{Accept:"text/event-stream",Authorization:`Bearer ${initial.ticket}`,...(cursor?{"Last-Event-ID":cursor}:{})},credentials:"omit",cache:"no-store",redirect:"error",signal:lifetime.signal});
      if(!stream.ok||!stream.body||!stream.headers.get("content-type")?.includes("text/event-stream")){
        if(stream.status===410){terminal();return}
        if(stream.status===400){cursor=""}
        retryAfter=Math.min(120_000,Math.max(0,Number(stream.headers.get("Retry-After"))||0)*1000);
        throw new Error("chat_stream_unavailable");
      }
      touchWatchdog();await readSSE(stream.body,packet,touchWatchdog,lifetime.signal);
      if(!idle&&!suspended&&!permanent)throw new Error("chat_stream_closed");
    }catch{
      if(!closed&&!permanent&&!idle&&!suspended){mark(false,!document.hidden);schedule(retryAfter)}
    }finally{
      if(watchdog){clearTimeout(watchdog);watchdog=undefined}
      if(attempt===lifetime){attempt=undefined;credentials=undefined}
      connecting=false;
      if(resumePending&&!closed&&!permanent&&!document.hidden){resumePending=false;queueMicrotask(()=>void connect())}
    }
  }
  function queueControl(){
    if(closed||permanent||firestore)return;
    for(const [id,data] of pendingModels){if(localSources().some(source=>source.uid===uid&&source.id===id)){pendingModels.delete(id);receiveModel(data)}}
    if(!connected||!credentials)return;
    const signature=localSources().map(source=>source.id).sort().join(",");
    const activity=lastActivity>lastActivitySent&&Date.now()-lastActivitySent>=60_000;
    if(signature===sourceSignature&&!activity)return;
    controlPending=true;
    if(!controlTimer)controlTimer=setTimeout(()=>{controlTimer=undefined;void sendControl()},100);
  }
  async function sendControl(force=false){
    if(sending){controlPending=true;return}
    if(!credentials||!connected||closed||permanent)return;
    sending=true;controlPending=false;
    const selected=credentials;
    const ids=localSources().map(source=>source.id).sort(),activity=lastActivity>lastActivitySent;
    try{
      const response=await fetch(selected.controlEndpoint,{method:"POST",headers:{Authorization:`Bearer ${selected.controlToken}`,"Content-Type":"application/json"},body:JSON.stringify({sources:ids,activity,hidden:document.hidden}),credentials:"omit",cache:"no-store",redirect:"error",signal:AbortSignal.any([controller.signal,AbortSignal.timeout(10_000)])});
      if(!response.ok)throw new Error("chat_subscription_unavailable");
      if(credentials===selected){sourceSignature=ids.join(",");if(activity)lastActivitySent=Date.now()}
    }catch{if(!closed&&!permanent&&!idle&&!suspended){mark(false,!document.hidden);attempt?.abort()}}
    finally{sending=false;if(controlPending||force)queueControl()}
  }
  const activity=(event:Event)=>{
    if(!(event.target instanceof Element)||!event.target.closest(".restaurant-chat"))return;
    lastActivity=Date.now();
    if(idle&&!document.hidden){idle=false;if(connecting)resumePending=true;else void connect()}else queueControl();
  };
  const visibility=()=>{
    if(document.hidden){
      if(retry){clearTimeout(retry);retry=undefined}
      void sendControl();
      if(hiddenTimer)clearTimeout(hiddenTimer);
      hiddenTimer=setTimeout(()=>{suspended=true;attempt?.abort();mark(false)},credentials?.backgroundTimeoutMs??60_000);
    }else{
      if(hiddenTimer){clearTimeout(hiddenTimer);hiddenTimer=undefined}
      if(retry){clearTimeout(retry);retry=undefined}
      failures=0;
      if(suspended){suspended=false;if(connecting)resumePending=true;else void connect()}else if(connected)void sendControl();else if(!idle){if(connecting&&attempt?.signal.aborted)resumePending=true;else void connect()}
    }
  };
  const online=()=>{
    if(closed||permanent||document.hidden||connected)return;
    if(retry){clearTimeout(retry);retry=undefined}
    failures=0;idle=false;suspended=false;
    if(connecting)resumePending=true;else void connect();
  };
  const unsubscribe=onLiveSources(queueControl);
  document.addEventListener("pointerdown",activity);document.addEventListener("keydown",activity);document.addEventListener("visibilitychange",visibility);
  if(typeof window!=="undefined")window.addEventListener("online",online);
  queueMicrotask(()=>{if(!closed)void connect()});
  return()=>{
    closed=true;controller.abort();attempt?.abort();credentials=undefined;firestore?.();unsubscribe();pendingModels.clear();
    if(retry)clearTimeout(retry);if(hiddenTimer)clearTimeout(hiddenTimer);if(controlTimer)clearTimeout(controlTimer);if(watchdog)clearTimeout(watchdog);
    document.removeEventListener("pointerdown",activity);document.removeEventListener("keydown",activity);document.removeEventListener("visibilitychange",visibility);
    if(typeof window!=="undefined")window.removeEventListener("online",online);
    setLiveResponseConnection(uid,false);
  };
}
