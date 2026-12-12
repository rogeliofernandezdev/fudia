import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url);
const read=file=>readFileSync(new URL(`../${file}`,import.meta.url),"utf8");
function compile(file,imports={},globals={}){
  const exports={};
  vm.runInNewContext(ts.transpileModule(read(file),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:name=>imports[name]??require(name),process:{env:{NEXT_PUBLIC_LIVE_TRANSPORT:"sse"}},setTimeout,clearTimeout,JSON,Set,Boolean,Math,...globals});
  return exports;
}
const query=(meta,data)=>({meta,state:{data}});

test("compatibilidad SSE: sin canal consulta con su intervalo; con canal baja al respaldo de 60 s",()=>{
  const live=compile("src/shared/live/live-state.ts");
  const kitchen=query({live:["kitchen","orders"],poll:10000});
  assert.equal(live.liveRefetchInterval(kitchen),10000);
  live.setLiveConnected(true);
  assert.equal(live.liveRefetchInterval(kitchen),live.LIVE_FALLBACK_MS);
  assert.equal(live.liveRefetchInterval(query({poll:10000})),10000,"sin temas no hay aviso que la reemplace");
  assert.equal(live.liveRefetchInterval(query({live:["pay"],poll:90000})),90000,"un intervalo mayor que el respaldo se conserva");
  assert.equal(live.liveRefetchInterval(query(undefined)),false,"las consultas sin meta no se vuelven periódicas");
  const detail=query({live:["orders"],poll:q=>q.state.data?.completedAt?false:10000},{completedAt:"2026-11-20"});
  assert.equal(live.liveRefetchInterval(detail),false,"un pedido completado deja de consultarse");
  live.setLiveConnected(false);
  assert.equal(live.liveRefetchInterval(query({live:["orders"],poll:q=>q.state.data?.completedAt?false:10000},{})),10000);
});

test("Firestore no activa polling de datos, ni conectado ni durante una desconexión",()=>{
  const live=compile("src/shared/live/live-state.ts",{},{process:{env:{NEXT_PUBLIC_LIVE_TRANSPORT:"firestore"}}});
  for(const connected of [false,true,false]){
    live.setLiveConnected(connected);
    for(const meta of [{live:["orders"],poll:10000},{live:["pay"],poll:90000},{poll:1000},{live:["cash"],poll:()=>1000},undefined])assert.equal(live.liveRefetchInterval(query(meta)),false);
  }
});

test("Firestore conecta y reconecta sin releer pantallas; sus DTO siguen actualizando las consultas",()=>{
 const live=compile("src/shared/live/live-state.ts",{},{process:{env:{NEXT_PUBLIC_LIVE_TRANSPORT:"firestore"}}});
 const calls=[];let options;
 const {LiveUpdates}=compile("src/shared/live/live-updates.tsx",{
  react:{useEffect:effect=>effect()},"@tanstack/react-query":{useQueryClient:()=>({invalidateQueries:(...args)=>calls.push(args)})},
  "@/providers/session-context":{useSession:()=>({organization:{id:"org"},location:{id:"local"}})},"./live-state":live,
  "./live-channel":{openEventStream:(_url,value)=>{options=value;return()=>{}}},
 });
 LiveUpdates();for(const value of [true,false,true,false])options.onConnected(value);
 assert.equal(calls.length,0,"los cambios de conexión no son avisos de negocio");
 options.events.change(JSON.stringify({topics:["orders"]}));assert.equal(calls.length,1);
 assert.equal(calls[0][0].predicate(query({live:["orders"]})),true);
});

test("en vivo: un aviso refresca solo las consultas de sus temas, también los temas según el estado",()=>{
  const live=compile("src/shared/live/live-state.ts");
  const topics=new Set(["availability"]);
  assert.equal(live.matchesLiveTopics(query({live:["availability","catalog"]}),topics),true);
  assert.equal(live.matchesLiveTopics(query({live:["orders"]}),topics),false);
  assert.equal(live.matchesLiveTopics(query(undefined),topics),false);
  const catalog=meta=>query({live:q=>(q.state.data?.pages?.length??1)>1?["catalog"]:["availability","catalog"]},meta);
  assert.equal(live.matchesLiveTopics(catalog({pages:[1]}),topics),true);
  assert.equal(live.matchesLiveTopics(catalog({pages:[1,2]}),topics),false,"con varias páginas la disponibilidad no recarga toda la carta");
  assert.equal(live.matchesLiveTopics(query({live:["orders"]})),true,"sin temas, cualquier consulta en vivo");
});

test("en vivo: abre el canal del local, invalida por tema y reintenta sin canal",()=>{
  const live=compile("src/shared/live/live-state.ts");
  const sources=[];
  class FakeEventSource{
    static CONNECTING=0;static OPEN=1;static CLOSED=2;
    constructor(url){this.url=url;this.readyState=0;this.listeners={};this.closed=false;sources.push(this)}
    addEventListener(type,handler){this.listeners[type]=handler}
    close(){this.closed=true;this.readyState=2}
    emit(type,data){this.listeners[type]?.({data})}
  }
  const invalidations=[];
  const client={invalidateQueries:(filters,options)=>{invalidations.push({filters,options})}};
  let cleanup;const timers=[];
  const globals={EventSource:FakeEventSource,setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length},clearTimeout:()=>{},Object,String};
  const stream=compile("src/shared/live/event-stream.ts",{},globals);
  const {LiveUpdates}=compile("src/shared/live/live-updates.tsx",{
    react:{useEffect:effect=>{cleanup=effect()}},
    "@tanstack/react-query":{useQueryClient:()=>client},
    "@/providers/session-context":{useSession:()=>({organization:{id:"org"},location:{id:"loc"}})},
    "./live-state":live,
    "./live-channel":stream,
  },globals);
  assert.equal(LiveUpdates(),null);
  assert.equal(sources.length,1);assert.equal(sources[0].url,"/api/admin/events");
  sources[0].emit("ready","{}");
  assert.equal(live.isLiveConnected(),true);
  assert.equal(invalidations.length,1,"al conectar se refrescan las consultas en vivo");
  assert.equal(invalidations[0].options.cancelRefetch,false,"no cancela una lectura en curso");
  sources[0].emit("change",'{"topics":["kitchen"]}');
  const predicate=invalidations[1].filters.predicate;
  assert.equal(predicate(query({live:["kitchen","orders"]})),true);
  assert.equal(predicate(query({live:["cash"]})),false);
  sources[0].emit("change","no-json");
  assert.equal(invalidations.length,2,"un evento ilegible no rompe el canal");
  // 503 sin canal: EventSource queda cerrado y se reintenta con espera creciente y aleatoria.
  sources[0].readyState=2;sources[0].onerror();
  assert.equal(live.isLiveConnected(),false);
  assert.ok(timers.at(-1).ms>=3750&&timers.at(-1).ms<=6250);
  timers.at(-1).fn();
  assert.equal(sources.length,2);
  sources[1].readyState=2;sources[1].onerror();
  assert.ok(timers.at(-1).ms>=7500&&timers.at(-1).ms<=12500);
  cleanup();
  assert.equal(sources[1].closed,true);
  assert.equal(live.isLiveConnected(),false);
});

test("en vivo: layout, BFF y QueryClient conectan el canal sin plazo de 40 s",()=>{
  assert.match(read("src/app/(admin)/layout.tsx"),/<LiveUpdates\/>/);
  assert.match(read("src/providers/providers.tsx"),/refetchInterval:liveRefetchInterval/);
  const route=read("src/app/api/admin/events/route.ts");
  assert.ok(route.includes("signal:request.signal"),"cerrar la pestaña corta también la conexión con el API");
  assert.ok(!route.includes("AbortSignal.timeout"),"el flujo no se corta por tiempo");
  assert.ok(route.includes('headers.set("cookie",cookie)'));
  assert.ok(route.includes('"Content-Type":json?"application/json":"text/event-stream"'));
  for(const [file,topics] of [
    ["src/modules/operations/pos/presentation/pos-page.tsx",'["orders","payments"]'],
    ["src/modules/operations/cash/presentation/cash-page.tsx",'["cash","payments"]'],
    ["src/modules/notifications/application/use-notices.ts",'["notices"]'],
    ["src/modules/dashboard/presentation/dashboard-view.tsx",'["orders","payments","cash","availability","reservations"]'],
  ]){
    const source=read(file);
    assert.ok(source.includes(`meta:{live:${topics}`),`${file} declara sus temas`);
    assert.doesNotMatch(source,/refetchInterval:\d/,`${file} no fija un intervalo propio`);
  }
});

test("en vivo: inventario, Kardex, compras, delivery y accesos escuchan los temas de 000159",()=>{
  const state=read("src/shared/live/live-state.ts");
  for(const topic of ["inventory","purchases","access"])assert.ok(state.includes(`"${topic}"`),`LiveTopic incluye ${topic}`);
  assert.match(read("src/modules/supply/inventory/presentation/inventory-page.tsx"),/listInventory\([^)]*\),meta:\{live:\["inventory"\]\}/,"el stock se refresca con movimientos confirmados");
  assert.match(read("src/modules/supply/inventory/presentation/kardex-page.tsx"),/meta:\{live:\["inventory"\]\}/,"el Kardex relee sus movimientos persistidos");
  const purchases=read("src/modules/supply/purchases/presentation/purchases-page.tsx");
  assert.ok((purchases.match(/meta:\{live:\["purchases"\]\}/g)??[]).length>=8,"listados, resúmenes, orden y recepción de compras");
  assert.match(purchases,/queryKey:\["purchase-receipt",receiptId\][\s\S]{0,180}meta:\{live:\["purchases"\]\}/);
  assert.match(read("src/modules/delivery/presentation/failed-deliveries.tsx"),/meta:\{live:\["delivery"\]\}/);
  const fees=read("src/modules/delivery/presentation/delivery-fees-panel.tsx");
  assert.match(fees,/meta:\{live:\["delivery"\]\}/);
  assert.match(fees,/remote!==base&&!save\.isPending/,"un cambio ajeno se avisa sin reemplazar el borrador");
  assert.match(fees,/Otra persona cambió las tarifas/);
  const session=read("src/providers/session-context.tsx");
  assert.match(session,/meta:\{live:\["access"\],poll:30000\}/,"permisos revocados llegan por aviso; 30 s queda de respaldo");
  assert.doesNotMatch(session,/refetchInterval:30000/);
  for(const file of ["src/modules/supply/inventory/presentation/kardex-page.tsx","src/modules/supply/purchases/presentation/purchases-page.tsx","src/modules/delivery/presentation/delivery-fees-panel.tsx"]){
    assert.doesNotMatch(read(file),/setQueryData\([^)]*(stock|movements)/,`${file} no inventa stock ni movimientos en el cliente`);
  }
});

test("en vivo: mesas y pedidos se sincronizan sin conexiones por fila (FE-06)",()=>{
  const salon=read("src/modules/operations/salon/presentation/salon-manager.tsx");
  assert.match(salon,/queryKey:\["salon-floor"\][\s\S]{0,200}meta:\{live:\["orders","kitchen","payments","salon","reservations"\],poll:10000\}/,"el plano escucha mesas, pedidos y reservas");
  const orders=read("src/modules/operations/orders/presentation/orders-manager.tsx");
  assert.equal((orders.match(/meta:\{live:\["orders","kitchen","payments","delivery"(?:,"catalog")?\]/g)??[]).length,2,"listado y detalle de pedidos; el catálogo también afecta la prioridad");
  const pos=read("src/modules/operations/pos/presentation/pos-page.tsx");
  assert.match(pos,/getPOSOrder\(detailId!\),\s*enabled:Boolean\(detailId\),[\s\S]{0,200}meta:\{live:\["orders","payments","kitchen"\],poll:/,"el detalle abierto refleja cobros y platos de otros");
  const payment=pos.slice(pos.indexOf("const paymentOrder=useQuery"),pos.indexOf("const paymentOrder=useQuery")+400);
  assert.match(payment,/meta:\{live:\["orders","payments","kitchen"\]/,"el diálogo de cobro mantiene el mismo recurso actualizado");
  assert.match(read("src/modules/operations/reservations/presentation/reservations-page.tsx"),/meta:\{live:\["reservations"\],poll:30000,liveThrottle:1000\}/,"lista y calendario agrupan los avisos del mismo canal");
  for(const file of ["salon/presentation/salon-manager.tsx","orders/presentation/orders-manager.tsx","pos/presentation/pos-page.tsx"]){
    assert.doesNotMatch(read(`src/modules/operations/${file}`),/new EventSource/,`${file} usa el canal único del layout`);
  }
});

test("en vivo: peticiones mínimas — al conectar no relee lo recién cargado y agrupa los avisos de consultas pesadas",()=>{
  const live=compile("src/shared/live/live-state.ts");
  const now=Date.now();
  const at=(age,meta={live:["orders"]},hash="q")=>({meta,queryHash:hash,queryKey:[hash],state:{dataUpdatedAt:age===undefined?0:now-age}});
  assert.equal(live.needsLiveResync(at(2000),now),false,"un dato de 2 s no se pide dos veces al abrir la página");
  assert.equal(live.needsLiveResync(at(live.LIVE_RESYNC_GRACE_MS),now),true);
  assert.equal(live.needsLiveResync(at(undefined),now),true,"sin dato se lee");
  const heavy={live:["orders"],liveThrottle:15000};
  assert.equal(live.liveThrottleWait(at(5000,heavy),now),10000);
  assert.equal(live.liveThrottleWait(at(20000,heavy),now),0);
  assert.equal(live.liveThrottleWait(at(1000),now),0,"sin liveThrottle relee al momento");

  const sources=[];
  class FakeEventSource{constructor(url){this.url=url;this.readyState=0;this.listeners={};sources.push(this)}addEventListener(type,handler){this.listeners[type]=handler}close(){this.readyState=2}emit(type,data){this.listeners[type]?.({data})}}
  const queries=[at(2000,{live:["orders"]},"fresh"),at(60000,{live:["orders"]},"old"),at(3000,heavy,"dashboard")];
  const refetched=[];
  const client={invalidateQueries:(filters)=>{if(filters.predicate)queries.filter(filters.predicate).forEach(q=>refetched.push(q.queryHash));else refetched.push(filters.queryKey[0])}};
  const timers=[];
  const globals={EventSource:FakeEventSource,setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length},clearTimeout:()=>{},Object,String,Map};
  const stream=compile("src/shared/live/event-stream.ts",{},globals);
  const {LiveUpdates}=compile("src/shared/live/live-updates.tsx",{
    react:{useEffect:effect=>{effect()}},
    "@tanstack/react-query":{useQueryClient:()=>client},
    "@/providers/session-context":{useSession:()=>({organization:{id:"org"},location:{id:"loc"}})},
    "./live-state":live,"./live-channel":stream,
  },globals);
  LiveUpdates();
  sources[0].emit("ready","{}");
  assert.deepEqual(refetched,["old"],"al conectar solo se relee lo que tiene más de 15 s");
  refetched.length=0;
  const before=timers.length;
  sources[0].emit("change",'{"topics":["orders"]}');
  sources[0].emit("change",'{"topics":["orders"]}');
  sources[0].emit("change",'{"topics":["orders"]}');
  assert.deepEqual(refetched,["fresh","old","fresh","old","fresh","old"],"las consultas livianas se releen al momento");
  const pending=timers.slice(before);
  assert.equal(pending.length,1,"tres avisos dejan una sola relectura pendiente del resumen");
  assert.ok(pending[0].ms>0&&pending[0].ms<=12000,"espera lo que le falta al dato de 3 s para cumplir 15 s");
  pending[0].fn();
  assert.deepEqual(refetched.slice(-1),["dashboard"]);
});

test("en vivo: con la pestaña oculta los avisos solo marcan (salvo las alertas con sonido) y al volver se relee una vez",()=>{
  const live=compile("src/shared/live/live-state.ts");
  const now=Date.now();
  const sources=[];
  class FakeEventSource{constructor(url){this.url=url;this.readyState=0;this.listeners={};sources.push(this)}addEventListener(type,handler){this.listeners[type]=handler}close(){this.readyState=2}emit(type,data){this.listeners[type]?.({data})}}
  const doc={hidden:false,listeners:{},addEventListener(type,fn){this.listeners[type]=fn},removeEventListener(type){delete this.listeners[type]}};
  const queries=[{meta:{live:["orders"],liveThrottle:15000},queryHash:"dashboard",queryKey:["dashboard"],state:{dataUpdatedAt:now-1000,isInvalidated:false}},{meta:{live:["orders"]},queryHash:"orders",queryKey:["orders"],state:{dataUpdatedAt:now-60000,isInvalidated:false}},{meta:{live:["notices","orders"],liveWhileHidden:true},queryHash:"bell",queryKey:["bell"],state:{dataUpdatedAt:now-60000,isInvalidated:false}}];
  const calls=[];
  const client={invalidateQueries:filters=>{const hit=filters.predicate?queries.filter(filters.predicate):queries.filter(q=>q.queryKey[0]===filters.queryKey[0]);if((filters.refetchType??"active")==="none")hit.forEach(q=>{q.state.isInvalidated=true});calls.push({type:filters.refetchType??"active",hit:hit.map(q=>q.queryHash)})}};
  const timers=[];
  const globals={EventSource:FakeEventSource,document:doc,setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length},clearTimeout:()=>{},Object,String,Map};
  const stream=compile("src/shared/live/event-stream.ts",{},globals);
  let cleanup;
  const {LiveUpdates}=compile("src/shared/live/live-updates.tsx",{
    react:{useEffect:effect=>{cleanup=effect()}},
    "@tanstack/react-query":{useQueryClient:()=>client},
    "@/providers/session-context":{useSession:()=>({organization:{id:"org"},location:{id:"loc"}})},
    "./live-state":live,"./live-channel":stream,
  },globals);
  LiveUpdates();
  sources[0].emit("ready","{}");
  calls.length=0;
  doc.hidden=true;
  const before=timers.length;
  sources[0].emit("change",'{"topics":["orders"]}');
  sources[0].emit("change",'{"topics":["orders"]}');
  assert.deepEqual(calls.map(call=>call.type),["none","active","none","active"]);
  assert.deepEqual(calls[0].hit,["dashboard","orders"],"oculta: las pantallas solo se marcan como desactualizadas");
  assert.deepEqual(calls[1].hit,["bell"],"la campana se relee aunque la pestaña esté oculta: el pedido nuevo suena");
  assert.equal(timers.length,before,"oculta no deja relecturas programadas");
  calls.length=0;
  doc.listeners.visibilitychange();
  assert.equal(calls.length,0,"seguir oculta no relee");
  doc.hidden=false;
  doc.listeners.visibilitychange();
  assert.deepEqual(calls,[{type:"active",hit:["dashboard","orders"]}],"al volver, una sola relectura de lo marcado");
  cleanup();
  assert.equal(doc.listeners.visibilitychange,undefined,"al cerrar sesión se quita el oyente");
});
