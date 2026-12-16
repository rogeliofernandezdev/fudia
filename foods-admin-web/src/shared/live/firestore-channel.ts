import {deleteApp,initializeApp,type FirebaseOptions} from "firebase/app";
import {getAuth,initializeAuth,inMemoryPersistence,signInWithCustomToken,signOut} from "firebase/auth";
import {doc,getFirestore,initializeFirestore,memoryLocalCache,onSnapshot,terminate,type Unsubscribe} from "firebase/firestore";
import type {LiveChannelOptions} from "./live-channel-options";
import {applyLiveResponse,decodeLiveResponse,liveSources,onLiveSources,seedLiveResponse,setLiveResponseConnection} from "./live-responses";
import {setLiveAccessError} from "./live-state";

type Bootstrap={uid:string;token:string;config:FirebaseOptions;renewAfterMs:number;sources?:Parameters<typeof seedLiveResponse>[1][]};
type Packet={kind:"sources";tab:string;uid:string;ids:string[]}|{kind:"ready";uid:string;connected:boolean}|{kind:"data";uid:string;id:string;data:Record<string,unknown>}|{kind:"request"};
type Sink={events:LiveChannelOptions["events"];onConnected:LiveChannelOptions["onConnected"]};
const brokers=new Map<string,{sinks:Set<Sink>;close:()=>void;connected:boolean}>();
const recoveryDelay=(attempt:number)=>Math.min(30_000,1_000*2**Math.min(attempt,5)+Math.random()*250);

/** A Web Lock owns the only remote client. Followers receive complete payloads
 * through BroadcastChannel. Firebase uses memory cache, so logout has no
 * persistent business-data cache to erase. Closing/freezing a leader releases
 * its lock; another tab takes over and resumes from document versions. */
export function openFirestoreChannel(url:string,options:LiveChannelOptions,preloaded?:Bootstrap):()=>void{
  url=url.replace(/\/menu-events$/,"/events");
  let broker=brokers.get(url);
  if(!broker){
    const sinks=new Set<Sink>();
    broker={sinks,close:()=>{},connected:false};
    const current=broker;
    broker.close=startBroker(url,sinks,value=>{current.connected=value},preloaded);brokers.set(url,broker);
  }
  broker.sinks.add(options);
  const current=broker;
  if(broker.connected)queueMicrotask(()=>{if(current.sinks.has(options))options.onConnected(current.connected)});
  return()=>{current.sinks.delete(options);if(!current.sinks.size){current.close();brokers.delete(url)}};
}

function startBroker(url:string,sinks:Set<Sink>,status:(value:boolean)=>void,preloaded?:Bootstrap){
  setLiveAccessError(url);
  const prefix=url.slice(0,url.lastIndexOf("/events"));
  const ownsSource=(source:string)=>source.startsWith(prefix)||(prefix==="/api/admin"&&source.startsWith("/api/platform/"));
  const tab=crypto.randomUUID();
  const channel=typeof BroadcastChannel!=="undefined"?new BroadcastChannel(`fudia-live:${url}`):undefined;
  const controller=new AbortController();
  const owners=new Map<string,{ids:string[];seen:number}>();
  const latest=new Map<string,Record<string,unknown>>();
  let uid="",leader=false,stopped=false,connected=false,acquiring=false,accessDenied=false;
  let release:(()=>void)|undefined;
  let reset:(()=>void)|undefined;
  let refresh:(()=>void)|undefined;
  let retry:ReturnType<typeof setTimeout>|undefined;
  let retryAttempt=0;
  let flush:ReturnType<typeof setTimeout>|undefined;
  let urgentFlush=false;
  const topics=new Set<string>();
  const emitTopics=()=>{
    // A DTO can arrive immediately before Firestore reports disconnection.
    // Keep its notice until memory reads are available again.
    if(!connected||stopped||!topics.size)return;
    const value=JSON.stringify({topics:[...topics]});topics.clear();sinks.forEach(sink=>sink.events.change?.(value));
  };
  const queueTopics=(incoming:string[])=>{
    incoming.forEach(topic=>topics.add(topic));
    if(!connected||!topics.size)return;
    // Bell/toast and payment sounds must not wait for the general batching
    // timer, which browsers can delay substantially in a hidden tab.
    if(topics.has("notices")||topics.has("pay")){
      if(flush){clearTimeout(flush);flush=undefined}
      if(!urgentFlush){urgentFlush=true;queueMicrotask(()=>{urgentFlush=false;emitTopics()})}
    }else if(!flush&&!urgentFlush)flush=setTimeout(()=>{flush=undefined;emitTopics()},200);
  };
  let seeded=false;
  const mark=(value:boolean,broadcast=true)=>{
    if(value)retryAttempt=0;
    if(!value)sinks.forEach(sink=>sink.events.unavailable?.("{}"));
    if(connected===value){
      if(!value&&broadcast)channel?.postMessage({kind:"ready",uid,connected:false} satisfies Packet);
      return;
    }
    connected=value;status(value);setLiveResponseConnection(uid,value);sinks.forEach(sink=>sink.onConnected(value));
    if(broadcast){channel?.postMessage({kind:"ready",uid,connected:value} satisfies Packet);if(value){for(const [id,data] of latest)channel?.postMessage({kind:"data",uid,id,data} satisfies Packet)}}
    if(value&&seeded){seeded=false;queueTopics(["delivery"])}
    else if(value)queueTopics([]);
  };
  const receiveData=(owner:string,id:string,data:Record<string,unknown>)=>{
    if(owner!==uid)return;
    queueTopics(applyLiveResponse(owner,id,data));
  };
  const announce=()=>{
    if(accessDenied)return;
    const expected=liveSources().filter(source=>ownsSource(source.source)).map(source=>source.uid);
    if(leader&&uid&&expected.length&&!expected.includes(uid)){mark(false);schedule();return}
    if(!uid){if(!leader)channel?.postMessage({kind:"request"} satisfies Packet);return}
    const sources=liveSources(uid);const ids=sources.map(source=>source.id);
    if(leader){owners.set(tab,{ids,seen:Date.now()});refresh?.()}
    else channel?.postMessage({kind:"sources",tab,uid,ids} satisfies Packet);
  };
  if(channel)channel.onmessage=event=>{
    const packet=event.data as Packet;
    if(packet.kind==="request"){if(leader&&uid){channel?.postMessage({kind:"ready",uid,connected} satisfies Packet);if(connected)for(const [id,data] of latest)channel?.postMessage({kind:"data",uid,id,data} satisfies Packet)}if(uid)announce();return}
    if(packet.kind==="ready"){
      if(leader)return;
      const changed=uid!==packet.uid||connected!==packet.connected;
      if(uid!==packet.uid)setLiveResponseConnection(uid,false);
      uid=packet.uid;mark(packet.connected,false);if(changed)announce();return;
    }
    if(packet.kind==="sources"&&leader&&packet.uid===uid){
      const previous=owners.get(packet.tab)?.ids??[];
      owners.set(packet.tab,{ids:packet.ids,seen:Date.now()});refresh?.();
      for(const id of packet.ids)if(!previous.includes(id)){const data=latest.get(id);if(data)channel?.postMessage({kind:"data",uid,id,data} satisfies Packet)}
      return;
    }
    if(packet.kind==="data")receiveData(packet.uid,packet.id,packet.data);
  };
  async function own(){
    leader=true;
    let active=true,released=false;
    const lifetime=new AbortController();
    const ownership=new Promise<void>(resolve=>{release=()=>{released=true;lifetime.abort();resolve()}});
    let app:ReturnType<typeof initializeApp>|undefined;
    let renewal:ReturnType<typeof setTimeout>|undefined;
    let renewalSoon:(()=>void)|undefined;
    let renewed=new Set<string>();
    let renewing=false;
    let renewalAttempt=0;
    const subscriptions=new Map<string,Unsubscribe>();
    const served=new Set<string>();
    const close=()=>{
      active=false;lifetime.abort();
      refresh=undefined;subscriptions.forEach(stop=>stop());subscriptions.clear();
      if(renewal)clearTimeout(renewal);
      if(app){const instance=app;app=undefined;void signOut(getAuth(instance)).catch(()=>{}).finally(()=>{void terminate(getFirestore(instance)).catch(()=>{}).finally(()=>deleteApp(instance))})}
    };
    reset=close;
    try{
      const bootstrap=async()=>{
        const local=liveSources(uid||undefined).filter(source=>ownsSource(source.source));
        const ids=[...new Set([...owners.values()].flatMap(owner=>owner.ids).concat(local.map(source=>source.id)))];
        if(ids.length>100)throw new Error("live_sources_limit");
        if(preloaded){const result=preloaded;preloaded=undefined;renewed=new Set(ids);result.sources?.forEach(source=>renewed.add(source.id));return result}
        const response=await fetch(url,{headers:{Accept:"application/json","X-Fudia-Live-Sources":ids.join(",")},cache:"no-store",signal:AbortSignal.any([controller.signal,lifetime.signal,AbortSignal.timeout(25_000)])});
        if(!response.ok){
          if([401,403,410].includes(response.status)){
            accessDenied=true;setLiveAccessError(url,response.status===403?"forbidden":"expired");
            mark(false);if(response.status!==403)sinks.forEach(sink=>sink.events.expired?.("{}"));release?.();
          }
          throw new Error(`live_${response.status}`);
        }
        const result=await response.json() as Bootstrap;renewed=new Set(ids);result.sources?.forEach(source=>renewed.add(source.id));return result;
      };
      const initial=await bootstrap();
      if(stopped||released)return;
      uid=initial.uid;
      const seed=(next:Bootstrap)=>{
        next.sources?.forEach(source=>{seedLiveResponse(uid,source);latest.set(source.id,{...source,payload:JSON.stringify(source.payload),topics:["delivery"],encoding:"json"})});
        if(next.sources?.length){seeded=true;if(connected){seeded=false;queueTopics(["delivery"]);for(const [id,data] of latest)channel?.postMessage({kind:"data",uid,id,data} satisfies Packet)}}
      };
      seed(initial);
      app=initializeApp(initial.config,`fudia-live-${uid}-${tab}`);
      const auth=initializeAuth(app,{persistence:inMemoryPersistence});
      const db=initializeFirestore(app,{localCache:memoryLocalCache()});
      await Promise.race([signInWithCustomToken(auth,initial.token),ownership]);
      if(stopped||released)return;
      const desired=()=>new Set([...owners.values()].filter(owner=>Date.now()-owner.seen<65_000).flatMap(owner=>owner.ids));
      refresh=()=>{
        const ids=desired();
        if(ids.size>100){mark(false);schedule();return}
        if([...ids].some(id=>!renewed.has(id)))renewalSoon?.();
        for(const [id,stop] of subscriptions)if(!ids.has(id)){stop();subscriptions.delete(id);latest.delete(id);served.delete(id)}
        for(const id of ids){
          if(subscriptions.has(id)||!/^[-a-z0-9]{36,80}$/.test(id))continue;
          const stop=onSnapshot(doc(db,"liveUsers",uid,"queries",id),{includeMetadataChanges:true},async snapshot=>{
            if(snapshot.exists()){
              try{const data=await decodeLiveResponse(snapshot.data());if(stopped||!active)return;latest.set(id,data);receiveData(uid,id,data);channel?.postMessage({kind:"data",uid,id,data} satisfies Packet)}catch{if(active){mark(false);schedule()}return}
            }
            if(!snapshot.metadata.fromCache){served.add(id);mark(true)}else if(served.has(id))mark(false);
          },()=>{mark(false);schedule()});
          subscriptions.set(id,stop);
        }
        if(!ids.size)mark(true);
      };
      const renew=async()=>{
        if(renewing)return;renewing=true;
        let succeeded=false;
        try{
          const next=await bootstrap();if(!active||released)return;
          if(next.uid!==uid){mark(false);schedule();return}
          seed(next);await signInWithCustomToken(auth,next.token);
          if(active&&!released){succeeded=true;renewalAttempt=0;renewal=setTimeout(()=>void renew(),next.renewAfterMs)}
        }catch{
          // A failed technical renewal is not evidence that the existing
          // Firestore listener disconnected. Keep it and retry credentials;
          // snapshots still report loss of connectivity or revoked access.
          if(active&&!released&&!accessDenied)renewal=setTimeout(()=>void renew(),recoveryDelay(renewalAttempt++));
        }finally{
          renewing=false;
          if(succeeded&&active&&[...desired()].some(id=>!renewed.has(id)))renewalSoon?.();
        }
      };
      renewalSoon=()=>{if(renewing)return;if(renewal)clearTimeout(renewal);renewal=setTimeout(()=>void renew(),100)};
      renewal=setTimeout(()=>void renew(),initial.renewAfterMs);
      channel?.postMessage({kind:"request"} satisfies Packet);announce();
      if(!stopped)await ownership;
    }catch{if(!released&&!stopped){mark(false);schedule()}}
    finally{close();leader=false;release=undefined;reset=undefined}
  }
  function schedule(){
    if(stopped||retry||accessDenied)return;
    release?.();
    retry=setTimeout(()=>{retry=undefined;acquire()},recoveryDelay(retryAttempt++));
  }
  function acquire(){
    if(stopped||acquiring||accessDenied)return;
    acquiring=true;
    if(navigator.locks&&channel)void navigator.locks.request(`fudia-live:${url}`,{signal:controller.signal},async()=>{if(!stopped)await own()}).catch(()=>{}).finally(()=>{acquiring=false});
    else void own().finally(()=>{acquiring=false});
  }
  const unsubscribe=onLiveSources(announce);
  let lastPulse=Date.now();
  const resume=()=>{if(!document.hidden){announce();if(!leader)channel?.postMessage({kind:"request"} satisfies Packet);if(!acquiring)acquire()}};
  const pulse=setInterval(()=>{const now=Date.now();if(now-lastPulse>90000)resume();lastPulse=now;announce()},20_000);
  const freeze=()=>{release?.()};
  const online=()=>{if(retry){clearTimeout(retry);retry=undefined;acquire()}};
  document.addEventListener("visibilitychange",resume);document.addEventListener("resume",resume);document.addEventListener("freeze",freeze);window.addEventListener("online",online);
  acquire();announce();
  return()=>{
    stopped=true;controller.abort();release?.();reset?.();unsubscribe();clearInterval(pulse);
    if(retry)clearTimeout(retry);if(flush)clearTimeout(flush);
    channel?.close();document.removeEventListener("visibilitychange",resume);document.removeEventListener("resume",resume);document.removeEventListener("freeze",freeze);window.removeEventListener("online",online);
    setLiveResponseConnection(uid,false);
  };
}
