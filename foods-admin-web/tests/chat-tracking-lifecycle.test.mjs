import test from "node:test";
import assert from "node:assert/strict";
import {buildSync} from "esbuild";
import {QueryClient,QueryObserver} from "@tanstack/react-query";
import vm from "node:vm";

const code=buildSync({stdin:{contents:`export * from './src/modules/concierge-web/infrastructure/chat-api';export * from './src/modules/concierge-web/domain/tracking';export * from './src/shared/live/live-responses';`,resolveDir:process.cwd()},bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0].text;

test("seguimiento terminal deja de anunciar su fuente, conserva la tarjeta y puede abrir un pedido nuevo por acción explícita",async()=>{
 const compiled={exports:{}},uid="a".repeat(64),id="aabbccdd-0000-4000-8000-000000000000",qr="b".repeat(32),key=["web-chat-tracking",qr];
 let calls=0,status="preparando",orderCode="PED-1",revision=1;
 vm.runInNewContext(code,{module:compiled,exports:compiled.exports,Headers,structuredClone,Date,fetch:async()=>{
  calls++;return new Response(JSON.stringify({available:true,code:orderCode,status,channel:"delivery",delivery:null}),{headers:{"X-Fudia-Live-UID":uid,"X-Fudia-Live-Source":id,"X-Fudia-Live-Version":String(revision)}});
 }});
 const api=compiled.exports,client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:Infinity}}});
 api.bindLiveQueries(client);api.setLiveResponseConnection(uid,true);
 const options={queryKey:key,queryFn:()=>api.loadChatTracking(qr),enabled:query=>!api.trackingFinished(query.state.data)};
 let observer=new QueryObserver(client,options),stop=observer.subscribe(()=>{});
 const announced=[];const unlisten=api.onLiveSources(()=>announced.push(api.liveSources(uid).length));
 try{
  await client.ensureQueryData(options);assert.equal(api.liveSources(uid).length,1);
  api.applyLiveResponse(uid,id,{source:`/api/public/chat/${qr}/tracking`,version:"2",status:200,topics:["orders"],payload:JSON.stringify({available:true,code:"PED-1",status:"entregado",channel:"delivery",delivery:null})});
  await client.invalidateQueries({queryKey:key,exact:true});
  assert.equal(client.getQueryData(key).status,"entregado","la tarjeta final sigue disponible");
  assert.equal(api.liveSources(uid).length,0,"el gestor recibe cero consumidores de seguimiento");
  assert.equal(announced.at(-1),0,"la limpieza se anuncia inmediatamente, sin esperar un intervalo");
  await client.invalidateQueries({queryKey:key,exact:true});assert.equal(calls,1,"los mensajes siguientes no consultan un pedido finalizado");
  stop();
  // A user explicitly opens tracking again, after another order in this chat.
  api.clearChatTracking(qr);client.removeQueries({queryKey:key,exact:true});status="preparando";orderCode="PED-2";revision=3;
  observer=new QueryObserver(client,options);stop=observer.subscribe(()=>{});
  await client.ensureQueryData(options);
  assert.equal(client.getQueryData(key).code,"PED-2");assert.equal(calls,2,"una carga puntual al abrir el pedido nuevo");
  stop();assert.equal(api.liveSources(uid).length,0);
 }finally{stop();unlisten();client.clear()}
});

test("el seguimiento no se activa sobre estados finales o sin pedido disponible",()=>{
 const compiled={exports:{}};vm.runInNewContext(code,{module:compiled,exports:compiled.exports});
 const finished=compiled.exports.trackingFinished;
 assert.equal(finished(undefined),false,"se permite obtener el estado inicial");
 assert.equal(finished({available:false}),true);
 for(const status of ['entregado','cancelado'])assert.equal(finished({available:true,status}),true);
 assert.equal(finished({available:true,status:'preparando'}),false);
});
