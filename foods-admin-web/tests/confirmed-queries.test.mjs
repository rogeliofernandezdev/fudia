import test from "node:test";
import assert from "node:assert/strict";
import vm from "node:vm";
import {buildSync} from "esbuild";
import {QueryClient,QueryObserver} from "@tanstack/react-query";

const code=buildSync({stdin:{contents:'export * from "./src/shared/live/confirmed-queries";export * from "./src/shared/live/live-responses";export * from "./src/shared/api/client";',resolveDir:process.cwd()},bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0].text;
const source="/api/admin/cash-shifts/shift",uid="a".repeat(64),id="aabbccdd-0000-4000-8000-000000000000",key=["cash-shift","shift"];
function harness(){
 const compiledModule={exports:{}},requests=[],document={hidden:false};let data={id:"shift",expectedAmount:"10"},version=0,nextResponse;
 const response=(payload,revision)=>new Response(JSON.stringify(payload),{headers:{"X-Fudia-Live-UID":uid,"X-Fudia-Live-Source":id,"X-Fudia-Live-Version":String(revision)}});
 vm.runInNewContext(code,{module:compiledModule,exports:compiledModule.exports,Headers,Response,structuredClone,Date,document,process:{env:{NEXT_PUBLIC_LIVE_TRANSPORT:"firestore"}},fetch:async path=>{requests.push(path);const revision=++version;if(nextResponse){const result=nextResponse;nextResponse=undefined;return result}return response(data,revision)}});
 const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:20000,gcTime:Infinity}}}),h=compiledModule.exports;
 h.bindLiveQueries(client);h.setLiveResponseConnection(uid,true);
 const options={queryKey:key,queryFn:()=>h.apiFetch("cash-shifts/shift"),meta:{live:["cash"]}};
 let stop;
 return {...h,client,document,requests,response,async mount(){await client.fetchQuery(options);const observer=new QueryObserver(client,options);stop=observer.subscribe(()=>{});return observer},change(payload){data=payload},defer(){let done;nextResponse=new Promise(resolve=>{done=resolve});return done},close(){stop?.();client.clear();h.clearLiveResponses()}};
}

test("una escritura parcial relee una sola vez por consulta y no reutiliza la copia Firestore",async()=>{
 const h=harness();try{
  await h.mount();h.change({id:"shift",expectedAmount:"30"});
  await h.refreshQueriesAfterWrite(h.client,[["cash-shift"],key]);
  assert.equal(h.requests.length,2,"carga inicial y una sola relectura");
  assert.equal(h.client.getQueryData(key).expectedAmount,"30");assert.equal(h.readLiveResponse(source).payload.expectedAmount,"30");
 }finally{h.close()}
});

test("una respuesta completa actualiza ambas cachés y excluye el detalle de las relecturas",async()=>{
 const h=harness();try{
  await h.mount();h.cacheConfirmedQuery(h.client,key,source,{id:"shift",expectedAmount:"30"});
  await h.refreshQueriesAfterWrite(h.client,[["cash-shift"]],[key]);
  assert.equal(h.requests.length,1);assert.equal(h.client.getQueryData(key).expectedAmount,"30");assert.equal(h.readLiveResponse(source).payload.expectedAmount,"30");
 }finally{h.close()}
});

test("una lectura HTTP anterior no repone la copia vieja después de confirmar una escritura",async()=>{
 const h=harness();try{
  await h.mount();h.invalidateLiveResponses(source,0);const done=h.defer();
  const pending=h.client.refetchQueries({queryKey:key});
  h.cacheConfirmedQuery(h.client,key,source,{id:"shift",expectedAmount:"30"});
  done(h.response({id:"shift",expectedAmount:"10"},99));await pending;await new Promise(resolve=>setTimeout(resolve,0));
  assert.equal(h.client.getQueryData(key).expectedAmount,"30");assert.equal(h.readLiveResponse(source).payload.expectedAmount,"30");
 }finally{h.close()}
});

test("una escritura terminada con la pestaña oculta solo marca; volver consulta una vez",async()=>{
 const h=harness();try{
  await h.mount();h.document.hidden=true;h.change({id:"shift",expectedAmount:"30"});
  await h.refreshQueriesAfterWrite(h.client,[["cash-shift"]]);assert.equal(h.requests.length,1);assert.equal(h.readLiveResponse(source),undefined);
  h.document.hidden=false;await h.client.invalidateQueries({queryKey:key});
  assert.equal(h.requests.length,2);assert.equal(h.client.getQueryData(key).expectedAmount,"30");
 }finally{h.close()}
});

test("reabrir un detalle con datos en memoria anuncia su suscripción sin esperar el sondeo",async()=>{
 const h=harness();try{
  await h.mount();let announced=0;const unlisten=h.onLiveSources(()=>{announced++});
  const observer=new QueryObserver(h.client,{queryKey:key,queryFn:()=>h.apiFetch("cash-shifts/shift"),meta:{live:["cash"]}});
  const stop=observer.subscribe(()=>{});assert.ok(announced>0);assert.equal(h.requests.length,1);stop();unlisten();
 }finally{h.close()}
});

test("dos actualizaciones en vivo consecutivas en el mismo turno no dejan la vista congelada en la primera",async()=>{
 const h=harness();try{
  await h.mount();
  assert.equal(h.requests.length,1);
  // Evento 1 (ej. respuesta enviada pero pending:true) inicia lectura desde memoria;
  // Evento 2 (pending:false) llega antes de que resuelva el microtask mientras cancelRefetch:false reutiliza el fetch.
  h.applyLiveResponse(uid,id,{source,version:"2",status:200,payload:JSON.stringify({id:"shift",expectedAmount:"20",pending:true}),topics:["cash"]});
  void h.client.invalidateQueries({queryKey:key,refetchType:"active"},{cancelRefetch:false});
  h.applyLiveResponse(uid,id,{source,version:"3",status:200,payload:JSON.stringify({id:"shift",expectedAmount:"30",pending:false}),topics:["cash"]});
  void h.client.invalidateQueries({queryKey:key,refetchType:"active"},{cancelRefetch:false});
  await new Promise(resolve=>setTimeout(resolve,10));
  assert.equal(h.requests.length,1,"se reproduce desde memoria sin lecturas HTTP adicionales");
  assert.equal(h.client.getQueryData(key).pending,false,"no queda colgado en pending:true");
  assert.equal(h.client.getQueryData(key).expectedAmount,"30");
 }finally{h.close()}
});

test("una vista que se cierra invalida ambas cachés y lee solo al reabrir",async()=>{
 const h=harness();try{
  const previous=await h.mount();h.change({id:"shift",expectedAmount:"30"});
  await h.refreshQueriesAfterWrite(h.client,[["cash-shift"]],[],[["cash-shift"]]);
  assert.equal(h.requests.length,1,"cerrar no inicia una lectura que será cancelada");
  assert.equal(h.readLiveResponse(source),undefined,"la copia anterior tampoco puede satisfacer la siguiente apertura");
  previous.destroy();
  const reopened=new QueryObserver(h.client,{queryKey:key,queryFn:()=>h.apiFetch("cash-shifts/shift"),meta:{live:["cash"]}});
  let stop;
  await new Promise(resolve=>{stop=reopened.subscribe(result=>{if(result.data?.expectedAmount==="30"&&!result.isFetching)resolve()})});
  assert.equal(h.requests.length,2,"una sola lectura autoritativa en la nueva apertura");
  assert.equal(h.client.getQueryData(key).expectedAmount,"30");stop();
 }finally{h.close()}
});