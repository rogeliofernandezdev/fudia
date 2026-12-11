import {openEventStream as openSSE,type EventStreamOptions} from "./event-stream";

/** Runtime stays compatible with local/AWS SSE during the controlled cutover. */
export function openEventStream(url:string,options:EventStreamOptions):()=>void{
  if(process.env.NEXT_PUBLIC_LIVE_TRANSPORT!=="firestore")return openSSE(url,options);
  let closed=false;
  let dispose:(()=>void)|undefined;
  void import("./firestore-channel").then(module=>{
    if(!closed)dispose=module.openFirestoreChannel(url,options);
  }).catch(()=>{if(!closed)options.onConnected(false)});
  return()=>{closed=true;dispose?.()};
}
