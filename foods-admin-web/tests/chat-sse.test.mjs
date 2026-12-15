import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read=path=>readFileSync(`src/modules/concierge-web/infrastructure/${path}.ts`,"utf8");
function compile(source,imports={},globals={}){
 const exports={};
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{target:ts.ScriptTarget.ES2022,module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:name=>{if(!(name in imports))throw new Error(`Unexpected import ${name}`);return imports[name]},AbortController,AbortSignal,TextDecoder,URL,ReadableStream,Response,queueMicrotask,setTimeout,clearTimeout,...globals});
 return exports;
}
const protocol=compile(read("sse-protocol"));
const settle=async()=>{for(let i=0;i<8;i++)await new Promise(setImmediate)};

test("el decodificador conserva UTF-8 fragmentado, comentarios y campos SSE sin eventos falsos",async()=>{
 const text=": keepalive\r\nevent: model\r\nid: 12-0\r\ndata: línea uno\r\ndata: ñandú\r\n\r\n";
 const bytes=new TextEncoder().encode(text),packets=[];let chunks=0;
 const body=new ReadableStream({start(controller){for(const byte of bytes)controller.enqueue(Uint8Array.of(byte));controller.close()}});
 await protocol.readSSE(body,packet=>packets.push(packet),()=>chunks++,new AbortController().signal);
 assert.equal(packets.length,1);assert.deepEqual(JSON.parse(JSON.stringify(packets[0])),{event:"model",id:"12-0",data:"línea uno\nñandú"});assert.equal(chunks,bytes.length);
});

function fixture(){
 const uid="a".repeat(64),qr="b".repeat(32),url=`/api/public/chat/${qr}/events`,requests=[],streams=[],listeners=new Set(),sources=[],applied=[],connections=[];
 const doc=new EventTarget();doc.hidden=false;
 const timers=new Map();let sequence=0;
 const set=(callback,delay)=>{timers.set(++sequence,{callback,delay});return sequence};
 const live={liveSources:()=>sources,onLiveSources:listener=>{listeners.add(listener);return()=>listeners.delete(listener)},setLiveResponseConnection:(_,value)=>connections.push(value),applyLiveResponse:(_,id,model)=>{applied.push({id,model});return model.topics??[]}};
 const fetch=async(target,options={})=>{
  requests.push({url:String(target),options});
  if(String(target)===url)return Response.json({transport:"sse",uid,ticket:"one-use",controlToken:"opaque-control",endpoint:"https://34.55.195.18/api/chat/live/events",controlEndpoint:"https://34.55.195.18/api/chat/live/subscriptions",backgroundTimeoutMs:60_000});
  if(String(target).endsWith("/subscriptions"))return new Response(null,{status:204});
  if(String(target).endsWith("/events")&&String(target).startsWith("https:")){
   let controller;const stream=new ReadableStream({start(value){controller=value}});streams.push(controller);
   options.signal.addEventListener("abort",()=>{try{controller.error(new Error("aborted"))}catch{}},{once:true});
   return new Response(stream,{headers:{"Content-Type":"text/event-stream"}});
  }
  throw new Error("No se permiten lecturas periódicas de negocio");
 };
 const channel=compile(read("chat-live-channel"),{"./sse-protocol":protocol,"@/shared/live/live-responses":live,"@/shared/live/live-state":{setLiveAccessError:()=>{}}},{document:doc,Element:class{},fetch,setTimeout:set,clearTimeout:id=>timers.delete(id)});
 const push=(name,data={},id="")=>streams.at(-1).enqueue(new TextEncoder().encode(`event: ${name}\n${id?`id: ${id}\n`:""}data: ${JSON.stringify(data)}\n\n`));
 const tick=async(delay)=>{for(const [id,timer]of [...timers])if(timer.delay===delay){timers.delete(id);timer.callback()}await settle()};
 return {channel,uid,qr,url,requests,streams,listeners,sources,applied,connections,doc,timers,push,tick};
}

test("conversación y carta comparten un stream directo con autorización y limpieza completa",async()=>{
 const f=fixture(),changes=[];
 const close=f.channel.openChatLiveChannel(f.url,{events:{change:()=>changes.push("chat")},onConnected:()=>{}});
 const menu=f.channel.openChatLiveChannel(f.url.replace("/events","/menu-events"),{events:{change:()=>changes.push("menu")},onConnected:()=>{}});
 await settle();assert.equal(f.requests.length,2);assert.equal(f.streams.length,1);
 assert.equal(f.requests[1].options.headers.Authorization,"Bearer one-use");assert.equal(f.requests[1].options.credentials,"omit");
 assert.ok(!f.requests.some(request=>request.url.includes("one-use")));
 f.push("ready");await settle();
 const source=f.url.replace("/events","/state");
 f.push("snapshot",{id:"state-id",source,version:"2",payload:'{"pending":false}',topics:["chat"]});await settle();
 assert.equal(f.applied.length,0,"el snapshot espera la inscripción de la lectura inicial");
 f.sources.push({uid:f.uid,id:"state-id",source});for(const listener of f.listeners)listener();await settle();
 assert.equal(f.applied.length,1);assert.deepEqual(changes,["chat"]);
 await f.tick(100);assert.equal(f.requests.length,3);assert.ok(f.requests[2].url.endsWith("/subscriptions"));
 f.streams[0].enqueue(new TextEncoder().encode(": keepalive\n\n"));await settle();assert.equal(f.requests.length,3,"los heartbeats no consultan HTTP");
 close();assert.equal(f.requests[1].options.signal.aborted,false);menu();await settle();
 assert.equal(f.requests[1].options.signal.aborted,true);assert.equal(f.listeners.size,0);assert.equal(f.timers.size,0);
});

test("ocultar suspende sin sondeo y volver reconecta con el cursor, sin releer negocios",async()=>{
 const f=fixture();const close=f.channel.openChatLiveChannel(f.url,{events:{},onConnected:()=>{}});
 await settle();f.push("ready");f.push("cursor",{},f.uid+":123-0");await settle();
 f.doc.hidden=true;f.doc.dispatchEvent(new Event("visibilitychange"));await settle();await f.tick(60_000);
 assert.equal(f.requests.filter(request=>request.url===f.url).length,1);assert.equal(f.requests[1].options.signal.aborted,true);
 f.doc.hidden=false;f.doc.dispatchEvent(new Event("visibilitychange"));await settle();
 assert.equal(f.streams.length,2);assert.equal(f.requests.at(-1).options.headers["Last-Event-ID"],f.uid+":123-0");
 assert.ok(f.requests.every(request=>request.url.endsWith("/events")||request.url.endsWith("/subscriptions")));close();await settle();
});

test("una sesión vencida termina definitivamente y Strict Mode no abre conexiones descartadas",async()=>{
 const f=fixture(),expired=[];const cancelled=f.channel.openChatLiveChannel(f.url,{events:{},onConnected:()=>{}});cancelled();await settle();assert.equal(f.requests.length,0);
 const close=f.channel.openChatLiveChannel(f.url,{events:{expired:()=>expired.push(true)},onConnected:()=>{}});await settle();f.push("expired");await settle();
 f.doc.dispatchEvent(new Event("visibilitychange"));await settle();assert.equal(f.streams.length,1);assert.equal(expired.length,1);close();await settle();assert.equal(f.timers.size,0);
});

test("un corte con la pestaña oculta no muestra alerta y volver reconecta de inmediato",async()=>{
 const f=fixture(),unavailable=[];
 const close=f.channel.openChatLiveChannel(f.url,{events:{unavailable:()=>unavailable.push(true)},onConnected:()=>{}});
 await settle();f.push("ready");await settle();
 f.doc.hidden=true;f.streams[0].error(new Error("mobile-sleep"));await settle();
 assert.equal(unavailable.length,0,"con la pestaña oculta no se anuncia error de conexión");
 f.doc.hidden=false;f.doc.dispatchEvent(new Event("visibilitychange"));await settle();
 assert.equal(f.streams.length,2,"al volver al frente reconecta inmediatamente sin esperar backoff");
 close();await settle();
});
