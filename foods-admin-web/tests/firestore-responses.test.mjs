import test from "node:test";
import assert from "node:assert/strict";
import {buildSync} from "esbuild";
import vm from "node:vm";
import {gzipSync} from "node:zlib";

function harness(){
 const code=buildSync({stdin:{contents:'export * from "./src/shared/live/live-responses"; export * from "./src/shared/api/client";',resolveDir:process.cwd()},bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0].text;
 const compiled={exports:{}};const requests=[];
 vm.runInNewContext(code,{module:compiled,exports:compiled.exports,Headers,Blob,Response,DecompressionStream,atob,structuredClone,Date,BigInt,Set,Map,WeakMap,process:{env:{NEXT_PUBLIC_LIVE_TRANSPORT:"firestore"}},fetch:async(url)=>{requests.push(url);return new Response(JSON.stringify({items:[]}),{status:200})}});
 return {...compiled.exports,requests};
}
const uid="a".repeat(64),other="b".repeat(64),id="aabbccdd-0000-4000-8000-000000000000",source="/api/admin/notices";
const initial={items:[],unread:0};
const headers=()=>new Headers({"X-Fudia-Live-UID":uid,"X-Fudia-Live-Source":id,"X-Fudia-Live-Version":"9007199254740993"});
const update=(version="9007199254740994")=>({source:"/v1/admin/notices",version,payload:JSON.stringify({items:[{title:"Pedido listo",body:"Mesa Terraza: pedido PED-12 listo para recoger"}],unread:1}),status:200,topics:["notices"]});

test("el mensaje completo actualiza la consulta sin llamadas a la API; descarta revisiones atrasadas",async()=>{
 const h=harness();h.rememberLiveResponse(source,headers(),initial);h.setLiveResponseConnection(uid,true);
 assert.deepEqual(Array.from(h.applyLiveResponse(uid,id,update())),["notices"]);
 const result=await h.apiFetch("notices");assert.equal(result.items[0].body,"Mesa Terraza: pedido PED-12 listo para recoger");assert.equal(h.requests.length,0);
 assert.equal(h.applyLiveResponse(uid,id,update("9007199254740993")).length,0);
 assert.equal((await h.apiFetch("notices")).unread,1);assert.equal(h.requests.length,0);
});
test("no mezcla empresa, local, usuario ni fuente; cerrar sesión elimina el contenido",async()=>{
 const h=harness();h.rememberLiveResponse(source,headers(),initial);h.setLiveResponseConnection(uid,true);
 assert.equal(h.applyLiveResponse(other,id,update()).length,0);assert.equal(h.applyLiveResponse(uid,"another",update()).length,0);
 h.clearLiveResponses();assert.equal(h.readLiveResponse(source),undefined);await h.apiFetch("notices");assert.equal(h.requests.length,1);
});
test("una copia en memoria conserva el reloj del servidor y los permisos revocados son errores explícitos",async()=>{
 const h=harness();const snapshot={observedAt:"2030-12-01T00:00:00Z"};h.rememberLiveResponse(source,headers(),snapshot);h.setLiveResponseConnection(uid,true);
 const first=h.readLiveResponse(source).payload,received=h.liveReceivedAt(first,0);
 await new Promise(resolve=>setTimeout(resolve,10));assert.equal(h.liveReceivedAt(h.readLiveResponse(source).payload,0),received);
 h.applyLiveResponse(uid,id,{...update(),status:403,payload:JSON.stringify({code:"forbidden",message:"Necesitas el permiso «Ver pedidos»."})});
 await assert.rejects(h.apiFetch("notices"),error=>error.status===403&&error.code==="forbidden");assert.equal(h.requests.length,0);
});
test("las fuentes sin sondeo siguen suscritas mientras su consulta esté montada",()=>{
 const h=harness();let observers=1;const query={isActive:()=>observers>0,state:{fetchStatus:"fetching"},meta:{live:["notices"]}};
 h.bindLiveQueries({getQueryCache:()=>({subscribe:listener=>listener({type:"updated",action:{type:"fetch"},query})})});h.readLiveResponse(source);h.rememberLiveResponse(source,headers(),initial);
 assert.equal(h.liveSources(uid).length,1);observers=0;assert.equal(h.liveSources(uid).length,0);
});
test("una lectura HTTP atrasada no sustituye el contenido que ya llegó por Firestore",()=>{
 const h=harness();h.rememberLiveResponse(source,headers(),initial);h.applyLiveResponse(uid,id,update());
 const selected=h.rememberLiveResponse(source,headers(),initial);
 assert.equal(selected.payload.items[0].body,"Mesa Terraza: pedido PED-12 listo para recoger");
});
test("un snapshot grande conserva todo el contenido al descomprimirlo en memoria",async()=>{
 const h=harness(),payload=JSON.stringify({items:[{body:"Pedido listo · ".repeat(90000)}]});
 h.rememberLiveResponse(source,headers(),initial);h.setLiveResponseConnection(uid,true);
 const data=await h.decodeLiveResponse({...update(),encoding:"gzip-base64",payload:gzipSync(payload).toString("base64")});
 h.applyLiveResponse(uid,id,data);assert.equal(JSON.stringify(h.readLiveResponse(source).payload),payload);assert.equal(h.requests.length,0);
});
test("al volver de una suspensión conserva la versión y exige una sola lectura nueva",()=>{
 const h=harness();h.rememberLiveResponse(source,headers(),initial);h.setLiveResponseConnection(uid,true);
 h.invalidateLiveResponses("/api/admin",0);assert.equal(h.readLiveResponse(source),undefined);
 h.applyLiveResponse(uid,id,update());assert.equal(h.readLiveResponse(source),undefined,"el aviso en cola no sustituye la revalidación al volver");
 h.rememberLiveResponse(source,headers(),initial);assert.equal(h.readLiveResponse(source).payload.unread,1);
});

test("una lectura optimista no rebota al refetch de memoria ni modifica el reloj o la revisión",async()=>{
 const h=harness(),feed={items:[{id:"notice",read:false}],unread:1};
 h.rememberLiveResponse(source,headers(),feed);h.setLiveResponseConnection(uid,true);
 const received=h.liveReceivedAt(h.readLiveResponse(source).payload,0);
 const rollback=h.optimisticallyUpdateLiveResponse(source,data=>({...data,unread:0,items:data.items.map(item=>({...item,read:true}))}));
 assert.equal((await h.apiFetch("notices")).unread,0);
 h.applyLiveResponse(uid,id,{...update("9007199254740993"),payload:JSON.stringify(feed)});
 assert.equal((await h.apiFetch("notices")).unread,0,"la copia inicial no deshace el leído");
 assert.equal(h.liveReceivedAt(h.readLiveResponse(source).payload,0),received);
 rollback();assert.equal((await h.apiFetch("notices")).unread,1);assert.equal(h.requests.length,0);
});

test("fallar una escritura no revierte un aviso nuevo, otra lectura o una sesión distinta",()=>{
 const h=harness();h.rememberLiveResponse(source,headers(),initial);h.setLiveResponseConnection(uid,true);
 const first=h.optimisticallyUpdateLiveResponse(source,()=>({items:[],unread:2}));
 const second=h.optimisticallyUpdateLiveResponse(source,()=>({items:[],unread:1}));
 first();assert.equal(h.readLiveResponse(source).payload.unread,1);
 h.applyLiveResponse(uid,id,update());second();
 assert.equal(h.readLiveResponse(source).payload.items[0].title,"Pedido listo");
 const old=h.optimisticallyUpdateLiveResponse(source,data=>({...data,unread:0}));
 h.clearLiveResponses();h.rememberLiveResponse(source,new Headers({"X-Fudia-Live-UID":other,"X-Fudia-Live-Source":id,"X-Fudia-Live-Version":"1"}),{unread:8});h.setLiveResponseConnection(other,true);
 old();assert.equal(h.readLiveResponse(source).payload.unread,8);
});
