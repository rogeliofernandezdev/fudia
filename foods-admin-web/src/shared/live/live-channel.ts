import type {LiveChannelOptions} from "./live-channel-options";

/** Excepción del chatbot en gcp-dev autorizada el 2026-12-15
 * (foods-infrastructure/docs/16_CHAT_VM.md): SSE directo a la VM.
 * Los demás módulos conservan Firestore sin respaldo ni sondeo. */
export function openLiveChannel(url:string,options:LiveChannelOptions):()=>void{
  let closed=false;
  let dispose:(()=>void)|undefined;
  const chatbot=/^\/api\/public\/chat\/[a-f0-9]{32}\/(?:menu-)?events$/.test(url);
  void (chatbot?import("@/modules/concierge-web/infrastructure/chat-live-channel").then(module=>module.openChatLiveChannel):import("./firestore-channel").then(module=>module.openFirestoreChannel)).then(open=>{
    if(!closed)dispose=open(url,options);
  }).catch(()=>{if(!closed)options.onConnected(false)});
  return()=>{closed=true;dispose?.()};
}
