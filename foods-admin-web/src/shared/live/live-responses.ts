/** Complete, authorized read models received from Firestore. Memory only: no
 * business data or credentials survive logout in IndexedDB/localStorage. */
import type {Query,QueryClient} from "@tanstack/react-query";
export type LiveResponse={uid:string;id:string;version:string;source:string;payload:unknown;status:number;topics:string[];receivedAt:number;needsRead?:boolean};
const sources=new Map<string,LiveResponse>();
const owners=new Map<string,Set<Query>>();
const receipts=new WeakMap<object,number>();
const missedLiveUpdate=new WeakSet<Query>();
let writeClock=0,scopeToken=0;
const writeTokens=new Map<string,number>();
export const liveReadToken=(source:string)=>writeTokens.get(source)??scopeToken;
/** An envelope orders a source; an aggregate revision orders HTTP and live
 * results for the same entity. Unversioned data is accepted until a revision is known. */
export function preferEntityVersion<T>(incoming:T,current:T):T{
  if(!incoming||!current||typeof incoming!=="object"||typeof current!=="object")return incoming;
  const next=incoming as Record<string,unknown>,previous=current as Record<string,unknown>;
  if(typeof next.id!=="string"||next.id!==previous.id||typeof previous.version!=="string"||!/^\d+$/.test(previous.version))return incoming;
  if(typeof next.version!=="string"||!/^\d+$/.test(next.version))return current;
  return BigInt(previous.version)>BigInt(next.version)?current:incoming;
}
let queryClient:QueryClient|undefined;
let readingQuery:Query|undefined;
export function bindLiveQueries(client:QueryClient){
  queryClient=client;
  // Query dispatches fetch synchronously before invoking its queryFn. Capture
  // ownership at the beginning of the API read, before its first await.
  client.getQueryCache().subscribe(event=>{
    if(event.type==="updated"&&event.action.type==="fetch")readingQuery=event.query;
    if(event.type==="updated"&&event.action.type==="success"&&missedLiveUpdate.delete(event.query)&&event.query.isActive()){
      // A newer live model arrived in memory while this fetch was in flight
      // and cancelRefetch:false reused the in-flight read; replay from memory.
      const hidden=typeof document!=="undefined"&&document.hidden&&!event.query.meta?.liveWhileHidden;
      void Promise.resolve().then(()=>{
        if(!event.query.isActive())return;
        if(hidden){void client.invalidateQueries({predicate:query=>query===event.query,refetchType:"none"},{cancelRefetch:false});return}
        if(event.query.state.fetchStatus==="idle")void client.invalidateQueries({predicate:query=>query===event.query,refetchType:"active"},{cancelRefetch:false});
      });
    }
    if(event.type==="observerAdded"||event.type==="observerRemoved"||event.type==="observerOptionsUpdated"||(event.type==="updated"&&event.action.type==="success"))changed();
    if(event.type==="observerRemoved"&&!event.query.isActive()){
      // This source no longer receives snapshots. Re-entering the screen is
      // a new initial load, so don't serve the disconnected cache as current.
      for(const [source,queries] of owners){
        if(source==="/api/admin/context"||!queries.has(event.query)||active(source))continue;
        const cached=sources.get(source);
        if(cached)cached.needsRead=true;
        void client.invalidateQueries({predicate:query=>queries.has(query),refetchType:"none"});
      }
    }
    if(event.type==="removed"){
      if(readingQuery===event.query)readingQuery=undefined;
      missedLiveUpdate.delete(event.query);
      for(const [source,queries] of owners){queries.delete(event.query);if(!queries.size&&source!=="/api/admin/context"){owners.delete(source);sources.delete(source)}}
      changed();
    }
  });
}
/** Capture ownership before awaiting an initialization response with a canonical read URL. */
export function captureLiveReadOwner(){const query=readingQuery;return(source:string)=>track(source,query)}
function track(source:string,query=readingQuery){
  if(!sources.has(source)&&source.startsWith("/api/admin/")&&!shouldProjectRead(source))return;
  const queries=owners.get(source)??new Set<Query>();
  const added=query?.state.fetchStatus==="fetching"&&!queries.has(query);
  if(added)queries.add(query!);
  owners.set(source,queries);
  if(added)changed();
}
function stamp(payload:unknown,receivedAt:number){if(payload&&typeof payload==="object")receipts.set(payload,receivedAt)}
/** Reading the same live payload again must not restart its server clock. */
export function liveReceivedAt(payload:unknown,fallback:number){return payload&&typeof payload==="object"?receipts.get(payload)??fallback:fallback}
const listeners=new Set<()=>void>();
const connectedUIDs=new Set<string>();
export const onLiveSources=(listener:()=>void)=>{listeners.add(listener);return()=>{listeners.delete(listener)}};
const changed=()=>listeners.forEach(listener=>listener());
export function setLiveResponseConnection(uid:string,value:boolean){if(value)connectedUIDs.add(uid);else connectedUIDs.delete(uid)}
export function clearLiveResponses(){sources.clear();owners.clear();connectedUIDs.clear();writeTokens.clear();scopeToken=++writeClock;readingQuery=undefined;changed()}
export function clearLiveScope(prefix:string){for(const source of sources.keys())if(source.startsWith(prefix)){sources.delete(source);owners.delete(source);writeTokens.set(source,++writeClock)}changed()}
export function invalidateLiveResponses(prefix:string,maxAge=15000){let changed=false;const now=Date.now();for(const source of sources.values())if(source.source.startsWith(prefix)&&now-source.receivedAt>=maxAge&&!source.needsRead){source.needsRead=true;changed=true}return changed}
/** A partial write invalidates the raw responses owned by the affected queries.
 * Preserve the source and version so a queued snapshot cannot satisfy this read. */
export function invalidateLiveQueryResponses(queries:ReadonlySet<Query>){
  for(const [source,owned] of owners){
    if([...owned].some(query=>queries.has(query))){const cached=sources.get(source);if(cached)cached.needsRead=true;writeTokens.set(source,++writeClock)}
  }
}
/** A complete, confirmed API response satisfies the next memory read too. */
export function confirmLiveResponse<T>(source:string,payload:T):T{
  writeTokens.set(source,++writeClock);
  const previous=sources.get(source);
  if(!previous||previous.status!==200)return payload;
  const selected=preferEntityVersion(payload,previous.payload as T);
  if(selected!==payload){sources.set(source,{...previous,needsRead:false});return selected}
  const receivedAt=Date.now();stamp(payload,receivedAt);
  sources.set(source,{...previous,payload,receivedAt,needsRead:false});
  return payload;
}
const active=(source:string)=>!queryClient||source==="/api/admin/context"||[...(owners.get(source)??[])].some(query=>query.isActive());
export function liveSources(uid?:string){return [...sources.values()].filter(source=>(!uid||source.uid===uid)&&active(source.source))}
const localSource=(source:string)=>source.startsWith("/v1/")?source.replace("/v1/","/api/"):source;
export function markLiveSourcesUnavailable(uid:string,ids:ReadonlySet<string>){
  for(const cached of sources.values()){
    if(cached.uid===uid&&ids.has(cached.id))cached.needsRead=true;
  }
}
export function ownsLiveSource(query:Query, changedSources:ReadonlySet<string>){
  for(const source of changedSources){if(owners.get(localSource(source))?.has(query))return true}
  return false;
}
export function seedLiveResponse(uid:string,data:{id:string;source:string;version:string;payload:unknown;status:number}){
  rememberLiveResponse(localSource(data.source),new Headers({"X-Fudia-Live-UID":uid,"X-Fudia-Live-Source":data.id,"X-Fudia-Live-Version":data.version}),data.payload,data.status);
}
export function rememberLiveResponse(source:string,headers:Headers,payload:unknown,status=200,readToken?:number){
  if(readToken!==undefined&&readToken!==liveReadToken(source)){
    const current=sources.get(source);
    if(current&&!current.needsRead){const value=structuredClone(current.payload);stamp(value,current.receivedAt);return {payload:value,status:current.status}}
    return;
  }
  const uid=headers.get("X-Fudia-Live-UID"),id=headers.get("X-Fudia-Live-Source"),version=headers.get("X-Fudia-Live-Version");
  if(!uid||!id||!version||!/^\d+$/.test(version))return;
  const previous=sources.get(source);
  if(previous?.uid===uid&&status===200&&previous.status===200&&preferEntityVersion(payload,previous.payload)!==payload){
    const value=structuredClone(previous.payload);stamp(value,previous.receivedAt);
    return {payload:value,status:previous.status};
  }
  if(previous?.uid===uid&&BigInt(previous.version)>BigInt(version)){
    previous.needsRead=false;
    const value=structuredClone(previous.payload);stamp(value,previous.receivedAt);
    return {payload:value,status:previous.status};
  }
  const receivedAt=Date.now();stamp(payload,receivedAt);
  sources.set(source,{uid,id,version,source,payload,status,topics:[],receivedAt});changed();
}
export function readLiveResponse(source:string){
  track(source);
  const cached=sources.get(source);
  if(!cached||cached.needsRead||!connectedUIDs.has(cached.uid))return;
  const payload=structuredClone(cached.payload);stamp(payload,cached.receivedAt);
  return {payload,status:cached.status};
}
/** Keep a local write consistent with Query's optimistic value. A rollback
 * cannot replace a newer snapshot, another write or a different session. */
export function optimisticallyUpdateLiveResponse<T>(source:string,update:(payload:T)=>T){
  const previous=sources.get(source);
  if(!previous||previous.status!==200||previous.needsRead)return;
  const payload=update(structuredClone(previous.payload) as T);
  stamp(payload,previous.receivedAt);
  const optimistic={...previous,payload};
  sources.set(source,optimistic);
  return()=>{if(sources.get(source)===optimistic)sources.set(source,previous)};
}
export function shouldProjectRead(source:string){return source==="/api/admin/context"||Boolean(readingQuery?.state.fetchStatus==="fetching"&&readingQuery.meta?.live)}
export function applyLiveResponse(uid:string,id:string,data:Record<string,unknown>):string[]{
  const source=typeof data.source==="string"?localSource(data.source):"";
  const existing=sources.get(source);
  if(!existing||existing.uid!==uid||existing.id!==id)return [];
  const version=String(data.version??"0");
  if(!/^\d+$/.test(version)||(existing&&BigInt(version)<=BigInt(existing.version)))return [];
  let payload:unknown;try{payload=JSON.parse(String(data.payload??"null"))}catch{return []}
  if(Number(data.status||200)===200&&existing.status===200&&preferEntityVersion(payload,existing.payload)!==payload){
    sources.set(source,{...existing,version});return [];
  }
  const topics=Array.isArray(data.topics)?data.topics.filter((topic):topic is string=>typeof topic==="string"):[];
  const receivedAt=Date.now();stamp(payload,receivedAt);
  sources.set(source,{...existing,uid,id,source,version,payload,status:Number(data.status)||200,topics,receivedAt});
  for(const query of owners.get(source)??[]){if(query.state.fetchStatus==="fetching")missedLiveUpdate.add(query)}
  return topics;
}
export async function decodeLiveResponse(data:Record<string,unknown>){
  if(data.encoding!=="gzip-base64")return data;
  const bytes=Uint8Array.from(atob(String(data.payload)),value=>value.charCodeAt(0));
  const stream=new Blob([bytes]).stream().pipeThrough(new DecompressionStream("gzip"));
  const payload=await new Response(stream).text();
  if(payload.length>8*1024*1024)throw new Error("live_payload_too_large");
  return {...data,payload,encoding:"json"};
}
