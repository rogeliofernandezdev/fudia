import test from "node:test";
import assert from "node:assert/strict";
import {buildSync} from "esbuild";
import {QueryClient,QueryObserver} from "@tanstack/react-query";
import vm from "node:vm";

const code=buildSync({stdin:{contents:`export * from './src/modules/delivery-panel/infrastructure/panel-api';export * from './src/shared/live/live-responses';export * from './src/shared/live/confirmed-queries';`,resolveDir:process.cwd()},bundle:true,platform:"node",format:"cjs",write:false}).outputFiles[0].text;
const uid="a".repeat(64),id="aabbccdd-0000-4000-8000-000000000000",token="b".repeat(32);
const source=`/api/public/delivery-courier/${token}`,key=["delivery-courier",token];
function harness(){
 const compiled={exports:{}},requests=[];let stage="accepted",revision=1,hold;
 const view=()=>({courierName:"Luis",partnerName:"Central de prueba",order:{stage,orderCode:"PED-1"}});
 const fetch=async(url,init)=>{
  requests.push({url,method:init?.method??"GET"});
  if(init?.method==="POST"){stage="picked_up";revision++;return new Response('{"outcome":"picked_up"}')}
  const snapshot=view(),version=revision;
  if(hold){const wait=hold;hold=undefined;await wait}
  return new Response(JSON.stringify(snapshot),{headers:{"X-Fudia-Live-UID":uid,"X-Fudia-Live-Source":id,"X-Fudia-Live-Version":String(version)}});
 };
 vm.runInNewContext(code,{module:compiled,exports:compiled.exports,fetch,Headers,Response,structuredClone,Date});
 const api=compiled.exports,client=new QueryClient({defaultOptions:{queries:{retry:false,gcTime:Infinity}}});
 api.bindLiveQueries(client);api.setLiveResponseConnection(uid,true);
 const observer=new QueryObserver(client,{queryKey:key,queryFn:()=>api.loadCourierView(token)});
 const stop=observer.subscribe(()=>{});
 return {...api,client,requests,view,hold:p=>{hold=p},close(){stop();client.clear()}};
}

test("motorizado: una respuesta parcial relee una sola fuente y descarta su copia anterior en memoria",async()=>{
 const h=harness();
 try{
  await h.client.ensureQueryData({queryKey:key,queryFn:()=>h.loadCourierView(token)});
  assert.equal(h.client.getQueryData(key).order.stage,"accepted");
  const result=await h.sendCourierAction(token,"pickup");
  assert.equal(result.outcome,"picked_up");
  await h.refreshQueriesAfterWrite(h.client,[key]);
  assert.equal(h.client.getQueryData(key).order.stage,"picked_up");
  assert.equal(h.readLiveResponse(source).payload.order.stage,"picked_up");
  assert.equal(h.requests.filter(r=>r.method==="GET").length,2,"inicial y una relectura de respuesta parcial");
  assert.equal(h.requests.filter(r=>r.method==="POST").length,1);
 }finally{h.close()}
});

test("motorizado: una respuesta HTTP anterior no repone la copia invalidada por una escritura",async()=>{
 const h=harness();let release;
 try{
  await h.client.ensureQueryData({queryKey:key,queryFn:()=>h.loadCourierView(token)});
  h.invalidateLiveQueryResponses(new Set(h.client.getQueryCache().findAll({queryKey:key})));
  h.hold(new Promise(done=>{release=done}));
  const old=h.loadCourierView(token);
  const confirmed={...h.view(),order:{stage:"picked_up",orderCode:"PED-1"}};
  h.cacheConfirmedQuery(h.client,key,source,confirmed);
  release();
  assert.equal((await old).order.stage,"picked_up");
  assert.equal(h.readLiveResponse(source).payload.order.stage,"picked_up");
  assert.equal(h.client.getQueryData(key).order.stage,"picked_up");
 }finally{release?.();h.close()}
});
