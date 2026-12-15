import type {ChatInput,ChatMenu,ChatState,ChatTracking,ProductOptions} from "../domain/types";
import {clearLiveScope,liveReadToken,readLiveResponse,rememberLiveResponse} from "@/shared/live/live-responses";

async function call<T>(qr:string,operation:string,payload:unknown={}):Promise<T> {
  const source=`/api/public/chat/${encodeURIComponent(qr)}/${operation}`;
  if(["state","menu","tracking"].includes(operation)){const cached=readLiveResponse(source);if(cached){if(cached.status>=400)throw new Error((cached.payload as {message?:string}).message??"Tu sesión terminó.");return cached.payload as T}}
  const readToken=liveReadToken(source);
  const response=await fetch(source,{method:"POST",headers:{"Content-Type":"application/json"},body:JSON.stringify(payload),cache:"no-store"});
  const data=await response.json();
  if (!response.ok) throw new Error(data.message??"No pudimos cargar el chat.");
  const remembered=rememberLiveResponse(source,response.headers,data,response.status,readToken);
  const newer=readLiveResponse(source)??remembered;
  if(newer){if(newer.status>=400)throw new Error("Tu sesión terminó.");return newer.payload as T}return data as T;
}
export const openChat=async(qr:string,scan="")=>{
  const open=()=>call<{ready:boolean}>(qr,"session",scan?{scan}:{});
  // All restaurant chats share the HttpOnly visitor cookie. The first opens
  // must finish in order across tabs so each capability binds that same visitor.
  const ready=typeof navigator!=="undefined"&&navigator.locks
    ?await navigator.locks.request("fudia-web-chat-session",open):await open();
  clearLiveScope(`/api/public/chat/${encodeURIComponent(qr)}/`);return ready;
};
export const loadChat=(qr:string)=>call<ChatState>(qr,"state");
/** Estado y recorrido del pedido registrado en este chat; la sesión decide cuál es. */
export const loadChatTracking=(qr:string)=>call<ChatTracking>(qr,"tracking");
/** Explicitly opening a finished follow-up may refer to a new order in this chat. */
export const clearChatTracking=(qr:string)=>clearLiveScope(`/api/public/chat/${encodeURIComponent(qr)}/tracking`);
export const loadChatMenu=(qr:string)=>call<ChatMenu>(qr,"menu");
export const chatMenuEventsUrl=(qr:string)=>`/api/public/chat/${encodeURIComponent(qr)}/menu-events`;
export const loadProductOptions=(qr:string,productId:string)=>call<ProductOptions>(qr,"options",{productId});
export const sendChatInput=(qr:string,input:ChatInput)=>call<{accepted:boolean}>(qr,"messages",input);
export function newChatRequestId() {
  return Array.from(crypto.getRandomValues(new Uint8Array(18)),byte=>byte.toString(16).padStart(2,"0")).join("");
}
