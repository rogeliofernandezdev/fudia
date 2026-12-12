import type {LiveChannelOptions} from "./live-channel-options";

/** Firestore es el único canal. Ninguna variable ni fallo activa SSE. */
export function openLiveChannel(url:string,options:LiveChannelOptions):()=>void{
  let closed=false;
  let dispose:(()=>void)|undefined;
  void import("./firestore-channel").then(module=>{
    if(!closed)dispose=module.openFirestoreChannel(url,options);
  }).catch(()=>{if(!closed)options.onConnected(false)});
  return()=>{closed=true;dispose?.()};
}
