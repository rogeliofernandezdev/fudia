import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read=p=>readFileSync(new URL(`../${p}`,import.meta.url),"utf8");

function fixture({age=1000,throttle=0,hidden=false}={}){
  let now=100_000,options,cleanup,visibility;
  const timers=[],calls=[],states=[];
  const query={meta:{liveThrottle:throttle},state:{dataUpdatedAt:now-age,isInvalidated:false}};
  const client={getQueryCache:()=>({find:()=>query}),invalidateQueries:(filters,opts)=>{calls.push({filters,opts});query.state.isInvalidated=true}};
  const document={hidden,addEventListener:(_,cb)=>visibility=cb,removeEventListener:()=>{visibility=undefined}};
  const live={usesFirestore:()=>false,LIVE_RESYNC_GRACE_MS:15000,liveThrottleWait:q=>Math.max(0,q.state.dataUpdatedAt+(q.meta.liveThrottle??0)-now)};
  const exports={};
  const js=ts.transpileModule(read("src/shared/live/use-query-events.ts"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText;
  vm.runInNewContext(js,{exports,document,EventSource:function(){},Date:{now:()=>now},setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length},clearTimeout:()=>{},require:name=>({
    react:{useState:v=>[v,x=>states.push(x)],useEffect:fn=>{cleanup=fn()}},
    "@tanstack/react-query":{useQueryClient:()=>client},"./live-channel":{openLiveChannel:(_url,o)=>{options=o;return ()=>states.push("closed")}},"./live-state":live,
  }[name])});
  exports.useQueryEvents("menu","qr","/events",true);
  return {calls,query,options,timers,document,states,advance:ms=>{now+=ms},resume:()=>visibility?.(),cleanup:()=>cleanup?.()};
}

test("avisos por enlace: conectar no duplica datos recientes; un cambio reutiliza la lectura en curso",()=>{
  const f=fixture();f.options.onConnected(true);assert.equal(f.calls.length,0);
  f.options.events.change();assert.equal(f.calls.length,1);assert.equal(f.calls[0].opts.cancelRefetch,false);
  f.cleanup();assert.ok(f.states.includes("closed"));assert.equal(f.states.at(-1),false,"el estado conectado también se limpia");
});

test("un dato antiguo tampoco se relee al conectar, desconectar o volver a una pestaña sin cambios",()=>{
  const f=fixture({age:60000});
  for(const connected of [true,false,true])f.options.onConnected(connected);
  f.resume();assert.equal(f.calls.length,0);f.cleanup();
});
test("avisos por enlace: oculta solo marca y al volver relee una vez",()=>{
  const f=fixture({hidden:true});for(let i=0;i<5;i++)f.options.events.change();
  assert.ok(f.calls.every(c=>c.filters.refetchType==="none"));
  f.document.hidden=false;f.resume();assert.equal(f.calls.filter(c=>c.filters.refetchType==="active").length,1);
});
test("carta: una ráfaga se agrupa; un enlace terminado no espera al throttle",()=>{
  const f=fixture({throttle:5000});for(let i=0;i<10;i++)f.options.events.change();
  assert.equal(f.calls.length,0);assert.equal(f.timers.length,1);assert.equal(f.timers[0].ms,4000);
  f.advance(4000);f.timers[0].fn();assert.equal(f.calls.length,1);
  f.query.state.dataUpdatedAt=104000;f.options.events.expired();assert.equal(f.calls.length,2);
  assert.ok(f.options.terminal.includes("expired"));
});
test("carta bajo demanda y motorizado sin sondeo oculto ni enlaces inválidos",()=>{
  const chat=read("src/modules/concierge-web/presentation/restaurant-chat.tsx");
  assert.match(chat,/enabled:session\.isSuccess&&showMenu/);
  const sending=chat.slice(chat.indexOf("const send=useMutation"),chat.indexOf("const state=chat.data"));
  assert.doesNotMatch(sending,/web-chat-menu/);
  const courier=read("src/modules/delivery-panel/presentation/courier-panel.tsx");
  assert.match(courier,/refetchIntervalInBackground:false/);assert.match(courier,/enabled:!finished&&!ended/);
  assert.match(courier,/refetchInterval:false/);
});
