import test from "node:test";
import assert from "node:assert/strict";
import {buildSync} from "esbuild";
import {QueryClient} from "@tanstack/react-query";
import vm from "node:vm";

const code=buildSync({stdin:{contents:'export * from "./src/modules/operations/orders/infrastructure/order-cache";export * from "./src/shared/live/live-responses";export * from "./src/shared/api/client";',resolveDir:process.cwd()},bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0].text;
const source="/api/admin/orders/order-1",uid="a".repeat(64),id="aabbccdd-0000-4000-8000-000000000000";
const previous={id:"order-1",items:[{id:"first",name:"Caldo"}],total:"18"};
const confirmed={...previous,items:[...previous.items,{id:"second",name:"Chicha"}],total:"30"};
function harness(){
 const compiled={exports:{}};const requests=[];
 vm.runInNewContext(code,{module:compiled,exports:compiled.exports,Headers,URLSearchParams,structuredClone,Date,process:{env:{}},fetch:async path=>{requests.push(path);throw new Error("Unexpected API read")}});
 const live=compiled.exports;
 live.rememberLiveResponse(source,new Headers({"X-Fudia-Live-UID":uid,"X-Fudia-Live-Source":id,"X-Fudia-Live-Version":"1"}),previous);
 live.setLiveResponseConnection(uid,true);
 const client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:Infinity}}});
 client.setQueryData(["order",previous.id],previous);
 return {...live,client,requests};
}

test("el pedido confirmado sigue completo tras invalidar sin esperar la publicación de Firestore",async()=>{
 const h=harness(),key=["order",previous.id];
 try{
  await h.cacheConfirmedOrder(h.client,confirmed);
  await h.client.invalidateQueries({queryKey:key});
  const order=await h.client.fetchQuery({queryKey:key,queryFn:()=>h.apiFetch("orders/order-1")});
  assert.equal(order.items[1].name,"Chicha");assert.equal(order.total,"30");assert.equal(h.requests.length,0);
  assert.equal(h.applyLiveResponse(uid,id,{source,version:"1",payload:JSON.stringify(previous),topics:["orders"]}).length,0);
  assert.equal(h.readLiveResponse(source).payload.items.length,2,"la copia inicial no deshace el envío");
  h.applyLiveResponse(uid,id,{source,version:"2",payload:JSON.stringify({...confirmed,status:"preparando"}),topics:["kitchen"]});
  assert.equal((await h.apiFetch("orders/order-1")).status,"preparando","los siguientes cambios externos siguen llegando");
 }finally{h.client.clear()}
});

test("una lectura pendiente anterior al envío no repone los productos viejos",async()=>{
 const h=harness(),key=["order",previous.id];let resolve;
 try{
  const pending=h.client.fetchQuery({queryKey:key,queryFn:()=>new Promise(done=>{resolve=done})}).catch(()=>{});
  await h.cacheConfirmedOrder(h.client,confirmed);
  resolve(previous);await pending;
  assert.equal(h.client.getQueryData(key).items.length,2);assert.equal(h.readLiveResponse(source).payload.total,"30");
 }finally{h.client.clear()}
});

test("sin fuente Firestore también se guarda la respuesta confirmada en TanStack Query",async()=>{
 const h=harness();
 try{
  h.clearLiveResponses();await h.cacheConfirmedOrder(h.client,confirmed);
  assert.equal(h.client.getQueryData(["order",previous.id]).total,"30");assert.equal(h.readLiveResponse(source),undefined);
 }finally{h.client.clear()}
});

test("Firestore v9 antes de respuesta API v8 conserva v9 en Query y memoria",()=>{
 const h=harness(),newer={...confirmed,version:"9007199254740999",total:"45"};
 try{
  h.applyLiveResponse(uid,id,{source,version:"2",status:200,payload:JSON.stringify(newer),topics:["orders"]});
  h.cacheConfirmedOrder(h.client,{...confirmed,version:"9007199254740998"});
  assert.equal(h.client.getQueryData(["order",previous.id]).total,"45");
  assert.equal(h.readLiveResponse(source).payload.version,newer.version);
  assert.equal(h.requests.length,0);
 }finally{h.client.clear()}
});

test("una proyección previa a la escritura no revierte la respuesta confirmada aunque su sobre tenga revisión nueva",()=>{
 const h=harness(),key=["order",previous.id];
 try{
  h.cacheConfirmedOrder(h.client,{...confirmed,version:"9"});
  const topics=h.applyLiveResponse(uid,id,{source,version:"3",status:200,payload:JSON.stringify({...previous,version:"8"}),topics:["orders"]});
  assert.equal(topics.length,0);
  assert.equal(h.readLiveResponse(source).payload.total,"30");
  assert.equal(h.client.getQueryData(key).version,"9");
  h.applyLiveResponse(uid,id,{source,version:"4",status:200,payload:JSON.stringify({...confirmed,version:"10",total:"60"}),topics:["orders"]});
  assert.equal(h.readLiveResponse(source).payload.total,"60");
 }finally{h.client.clear()}
});

test("comanda actualiza la fila presente sin releer una página cuya pertenencia y contadores no cambiaron",async()=>{
 const h=harness(),key=["orders","","","",1,10,false],path="/api/admin/orders?q=&page=1&pageSize=10";
 try{
  const other={id:"other",total:"12"},list={items:[previous,other],total:2,channelCounts:{salon:2},channelOptions:[],statusOptions:[]};
  h.client.setQueryData(key,list);h.rememberLiveResponse(path,new Headers({"X-Fudia-Live-UID":uid,"X-Fudia-Live-Source":id,"X-Fudia-Live-Version":"1"}),list);
  const before=h.client.getQueryData(key).items[1];
  const preserved=h.cacheConfirmedOrder(h.client,{...confirmed,paidAmount:"0.00",paymentStatus:"pending"});
  assert.ok(preserved.some(candidate=>JSON.stringify(candidate)===JSON.stringify(key)));
  assert.equal(h.client.getQueryData(key).items[0].total,"30");
  assert.equal(h.client.getQueryData(key).items[1],before,"conserva referencias de otras filas");
  assert.equal((await h.apiFetch("orders?q=&page=1&pageSize=10")).items[0].total,"30");
  assert.equal(h.requests.length,0);
  assert.equal(h.client.getQueryData(key).total,2);
 }finally{h.client.clear()}
});

test("si cambia el estado o la prioridad no inventa filtros, contadores ni posición de página",()=>{
 const h=harness(),key=["orders","","","",1,10,false],attention=["orders","","","",1,10,true];
 try{
  const list={items:[{...previous,status:"listo"}],total:1};
  h.client.setQueryData(key,list);h.client.setQueryData(attention,list);
  const preserved=h.cacheConfirmedOrder(h.client,{...confirmed,status:"preparando"});
  assert.equal(preserved.length,1,"solo el detalle está completo; las páginas requieren la lectura puntual");
  assert.equal(h.client.getQueryData(key).items[0].status,"listo");
  assert.equal(h.client.getQueryData(attention).items[0].status,"listo");
 }finally{h.client.clear()}
});
