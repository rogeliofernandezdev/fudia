/**
 * Avisos entre pestañas del mismo navegador. `context-changed`: otra pestaña
 * cambió la empresa o el local de la sesión (la cookie es compartida), así que
 * lo que esta pestaña tiene en pantalla y en caché pertenece al local anterior.
 */
export type SessionEvent="signed-in"|"signed-out"|"context-changed";

const channelName="fudia-session";
const events:ReadonlySet<string>=new Set<SessionEvent>(["signed-in","signed-out","context-changed"]);
let sourceId="";
let contextChangeExpected=false;

function currentSource():string{
  if(!sourceId)sourceId=globalThis.crypto?.randomUUID?.()??`${Date.now()}-${Math.random()}`;
  return sourceId;
}

export function broadcastSessionChange(event:SessionEvent):void{
  if(typeof BroadcastChannel==="undefined")return;
  const channel=new BroadcastChannel(channelName);
  channel.postMessage({event,source:currentSource()});
  channel.close();
}

export function listenForSessionChange(handler:(event:SessionEvent)=>void):()=>void{
  if(typeof BroadcastChannel==="undefined")return()=>{};
  const channel=new BroadcastChannel(channelName);
  channel.onmessage=message=>{
    const data=message.data as {event?:string;source?:string};
    if(data.source===currentSource())return;
    if(data.event&&events.has(data.event))handler(data.event as SessionEvent);
  };
  return()=>channel.close();
}

/**
 * Esta pestaña va a cambiar de local por su cuenta y ya navega a la pantalla
 * correcta: el contexto nuevo que detecte no debe provocar otra recarga.
 */
export function expectContextChange():void{contextChangeExpected=true}

const reloadKey="fudia-context-reloaded";

/**
 * La pestaña se recarga porque otra cambió el local: tras recargar se explica el
 * motivo una vez, en lugar de una recarga sin aviso. Sin almacenamiento no pasa nada.
 */
export function rememberContextReload():void{
  try{sessionStorage.setItem(reloadKey,"1")}catch{/* Sin almacenamiento solo se omite el aviso. */}
}
export function takeContextReload():boolean{
  try{
    const reloaded=sessionStorage.getItem(reloadKey)==="1";
    if(reloaded)sessionStorage.removeItem(reloadKey);
    return reloaded;
  }catch{return false}
}
export function isContextChangeExpected():boolean{return contextChangeExpected}
