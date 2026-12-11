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
 vm.runInNewContext(code,{module:compiled,exports:compiled.exports,Headers,structuredClone,Date,process:{env:{}},fetch:async path=>{requests.push(path);throw new Error("Unexpected API read")}});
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
