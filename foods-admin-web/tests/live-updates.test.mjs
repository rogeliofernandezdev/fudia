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
  vm.runInNewContext(ts.transpileModule(read(file),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:name=>imports[name]??(name==="./live-responses"?{ownsLiveSource:()=>true}:name==="@/shared/session/expire-session"?{expireBrowserSession:()=>{}}:require(name)),process:{env:{NEXT_PUBLIC_LIVE_TRANSPORT:"sse"}},setTimeout,clearTimeout,JSON,Set,Boolean,Math,...globals});
  return exports;
}
const query=(meta,data)=>({meta,state:{data}});

test("ninguna configuración, incluida la antigua SSE, habilita polling de datos",()=>{
  for(const value of [undefined,"sse","firestore"]){
    const live=compile("src/shared/live/live-state.ts",{},{process:{env:{NEXT_PUBLIC_LIVE_TRANSPORT:value}}});
    for(const connected of [false,true,false]){
      live.setLiveConnected(connected);
      for(const meta of [{live:["orders"]},{poll:1000},{live:["cash"],poll:()=>1000},undefined])assert.equal(live.liveRefetchInterval(query(meta)),false);
    }
  }
});

test("el canal siempre elige Firestore, incluso sin variable o con una antigua configuración SSE",async()=>{
  for(const value of [undefined,"sse","firestore"]){
    let opens=0,closes=0;
    const channel=compile("src/shared/live/live-channel.ts",{"./firestore-channel":{openFirestoreChannel:(url)=>{assert.equal(url,"/events");opens++;return()=>closes++}}},{process:{env:{NEXT_PUBLIC_LIVE_TRANSPORT:value}},EventSource:class{constructor(){throw new Error("SSE prohibido")}}});
    const close=channel.openLiveChannel("/events",{onConnected:()=>{},events:{}});
    await new Promise(setImmediate);assert.equal(opens,1);close();assert.equal(closes,1);
  }
});

test("un fallo de Firestore informa desconexión y nunca abre SSE",async()=>{
  const states=[];
  const channel=compile("src/shared/live/live-channel.ts",{}, {EventSource:class{constructor(){throw new Error("SSE prohibido")}}});
  const close=channel.openLiveChannel("/events",{onConnected:value=>states.push(value),events:{}});
  await new Promise(setImmediate);assert.deepEqual(states,[false]);close();
});

test("Firestore no activa polling de datos, ni conectado ni durante una desconexión",()=>{
  const live=compile("src/shared/live/live-state.ts",{},{process:{env:{NEXT_PUBLIC_LIVE_TRANSPORT:"firestore"}}});
  for(const connected of [false,true,false]){
    live.setLiveConnected(connected);
    for(const meta of [{live:["orders"]},{live:["pay"],poll:90000},{poll:1000},{live:["cash"],poll:()=>1000},undefined])assert.equal(live.liveRefetchInterval(query(meta)),false);
  }
});

test("un fallo inicial del bootstrap avisa a todos los consumidores sin consultar datos",async()=>{
 const failures=[],requests=[],packets=[];
 const channel=compile("src/shared/live/firestore-channel.ts",{
  "firebase/app":{},"firebase/auth":{},"firebase/firestore":{},
  "./live-state":{setLiveAccessError:()=>{}},
  "./live-responses":{liveSources:()=>[],onLiveSources:()=>()=>{},setLiveResponseConnection:()=>{}},
 },{crypto:{randomUUID:()=>"test-tab"},navigator:{},window:{addEventListener:()=>{},removeEventListener:()=>{}},document:{hidden:false,addEventListener:()=>{},removeEventListener:()=>{}},AbortController,AbortSignal,Response,
  BroadcastChannel:class{postMessage(packet){packets.push(packet)}close(){}},
  setInterval:()=>1,clearInterval:()=>{},setTimeout:()=>1,clearTimeout:()=>{},
  fetch:async url=>{requests.push(url);return Response.json({message:"No disponible"},{status:503})},
 });
 const first=channel.openFirestoreChannel("/api/public/chat/test/events",{events:{unavailable:()=>failures.push("first")},onConnected:()=>{}});
 const second=channel.openFirestoreChannel("/api/public/chat/test/events",{events:{unavailable:()=>failures.push("second")},onConnected:()=>{}});
 await new Promise(setImmediate);
 assert.deepEqual(failures,["first","second"]);
 assert.deepEqual(requests,["/api/public/chat/test/events"],"solo se solicita el acceso tecnico, nunca el estado o los mensajes");
 assert.ok(packets.some(packet=>packet.kind==="ready"&&packet.connected===false),"también avisa a las pestañas seguidoras");
 first();second();
});

test("Firestore conecta y reconecta sin releer pantallas; sus DTO siguen actualizando las consultas",()=>{
 const live=compile("src/shared/live/live-state.ts",{},{process:{env:{NEXT_PUBLIC_LIVE_TRANSPORT:"firestore"}}});
 const calls=[];let options;
 const {LiveUpdates}=compile("src/shared/live/live-updates.tsx",{
  react:{useEffect:effect=>effect()},"@tanstack/react-query":{useQueryClient:()=>({invalidateQueries:(...args)=>calls.push(args)})},
  "@/providers/session-context":{useSession:()=>({organization:{id:"org"},location:{id:"local"}})},"./live-state":live,
  "@/shared/session/expire-session":{expireBrowserSession:()=>{}},
  "./live-channel":{openLiveChannel:(_url,value)=>{options=value;return()=>{}}},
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

test("en vivo: un canal por local, aplica sus temas y no relee al reconectar",()=>{
 const live=compile("src/shared/live/live-state.ts"),calls=[];let options,cleanup,closed=false;
 const {LiveUpdates}=compile("src/shared/live/live-updates.tsx",{
 react:{useEffect:effect=>{cleanup=effect()}},"@tanstack/react-query":{useQueryClient:()=>({invalidateQueries:(filters,opts)=>calls.push({filters,opts})})},
 "@/providers/session-context":{useSession:()=>({organization:{id:"org"},location:{id:"loc"}})},"./live-state":live,
 "./live-channel":{openLiveChannel:(url,value)=>{assert.equal(url,"/api/admin/events");options=value;return()=>closed=true}},
 });
 LiveUpdates();for(const connected of [true,false,true])options.onConnected(connected);assert.equal(calls.length,0);
 options.events.change(JSON.stringify({topics:["kitchen"]}));assert.equal(calls.length,1);assert.equal(calls[0].opts.cancelRefetch,false);
 assert.equal(calls[0].filters.predicate(query({live:["kitchen","orders"]})),true);assert.equal(calls[0].filters.predicate(query({live:["cash"]})),false);
 options.events.change("no-json");assert.equal(calls.length,1);cleanup();assert.equal(closed,true);assert.equal(live.isLiveConnected(),false);
});

test("en vivo: layout, BFF y QueryClient conectan el canal sin plazo de 40 s",()=>{
  assert.match(read("src/app/(admin)/layout.tsx"),/<LiveUpdates\/>/);
  assert.match(read("src/providers/providers.tsx"),/refetchInterval:liveRefetchInterval/);
  const route=read("src/app/api/admin/events/route.ts");
  assert.ok(route.includes("signal:request.signal"),"cerrar la pestaña corta también la conexión con el API");
  assert.ok(!route.includes("AbortSignal.timeout"),"el flujo no se corta por tiempo");
  assert.ok(route.includes('headers.set("cookie",cookie)'));
  assert.ok(route.includes('"Content-Type":"application/json"'));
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
  assert.match(read("src/modules/supply/inventory/presentation/inventory-page.tsx"),/listInventory\([^)]*\),meta:\{live:\["inventory","catalog"\]\}/,"el listado refleja cambios de stock y de área");
  assert.match(read("src/modules/supply/inventory/presentation/inventory-item-detail-dialog.tsx"),/queryKey:\["inventory-item",itemId\][\s\S]*?meta:\{live:\["inventory","catalog"\]\}/,"el detalle en vivo observa el artículo por ID");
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
  assert.match(session,/meta:\{live:\["access"\]\}/,"permisos revocados llegan exclusivamente por Firestore");
  assert.doesNotMatch(session,/refetchInterval:30000/);
  for(const file of ["src/modules/supply/inventory/presentation/kardex-page.tsx","src/modules/supply/purchases/presentation/purchases-page.tsx","src/modules/delivery/presentation/delivery-fees-panel.tsx"]){
    assert.doesNotMatch(read(file),/setQueryData\([^)]*(stock|movements)/,`${file} no inventa stock ni movimientos en el cliente`);
  }
});

test("en vivo: mesas y pedidos se sincronizan sin conexiones por fila (FE-06)",()=>{
  const salon=read("src/modules/operations/salon/presentation/salon-manager.tsx");
  assert.match(salon,/queryKey:\["salon-floor"\][\s\S]{0,200}meta:\{live:\["orders","kitchen","payments","salon","reservations"\]\}/,"el plano escucha mesas, pedidos y reservas");
  const orders=read("src/modules/operations/orders/presentation/orders-manager.tsx");
  assert.equal((orders.match(/meta:\{live:\["orders","kitchen","payments","delivery"(?:,"catalog")?\]/g)??[]).length,2,"listado y detalle de pedidos; el catálogo también afecta la prioridad");
  const pos=read("src/modules/operations/pos/presentation/pos-page.tsx");
  assert.match(pos,/getPOSOrder\(detailId!\),\s*enabled:Boolean\(detailId\),[\s\S]{0,200}meta:\{live:\["orders","payments","kitchen"\]/,"el detalle abierto refleja cobros y platos de otros");
  const payment=pos.slice(pos.indexOf("const paymentOrder=useQuery"),pos.indexOf("const paymentOrder=useQuery")+400);
  assert.match(payment,/meta:\{live:\["orders","payments","kitchen"\]/,"el diálogo de cobro mantiene el mismo recurso actualizado");
  assert.match(read("src/modules/operations/reservations/presentation/reservations-page.tsx"),/meta:\{live:\["reservations"\],liveThrottle:1000\}/,"lista y calendario agrupan los avisos del mismo canal");
  for(const file of ["salon/presentation/salon-manager.tsx","orders/presentation/orders-manager.tsx","pos/presentation/pos-page.tsx"]){
    assert.doesNotMatch(read(`src/modules/operations/${file}`),/new EventSource/,`${file} usa el canal único del layout`);
  }
});

test("en vivo: peticiones mínimas — al conectar no relee lo recién cargado y agrupa los avisos de consultas pesadas",()=>{
  const live=compile("src/shared/live/live-state.ts");
  const now=Date.now();
  const at=(age,meta={live:["orders"]},hash="q")=>({meta,queryHash:hash,queryKey:[hash],state:{dataUpdatedAt:age===undefined?0:now-age}});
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
  const stream={openLiveChannel:(url,options)=>{const source=new FakeEventSource(url);source.emit=(type,data)=>type==="ready"?options.onConnected(true):options.events[type]?.(data);return()=>source.close()}};
  const {LiveUpdates}=compile("src/shared/live/live-updates.tsx",{
    react:{useEffect:effect=>{effect()}},
    "@tanstack/react-query":{useQueryClient:()=>client},
    "@/providers/session-context":{useSession:()=>({organization:{id:"org"},location:{id:"loc"}})},
    "./live-state":live,"./live-channel":stream,
  },globals);
  LiveUpdates();
  sources[0].emit("ready","{}");
  assert.deepEqual(refetched,[],"al conectar no se relee, tampoco un dato antiguo");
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
  const stream={openLiveChannel:(url,options)=>{const source=new FakeEventSource(url);source.emit=(type,data)=>type==="ready"?options.onConnected(true):options.events[type]?.(data);return()=>source.close()}};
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

test("un DTO no refresca otras consultas aunque compartan tema",()=>{
 const live=compile("src/shared/live/live-state.ts"),filters=[];
 let options;
 const {LiveUpdates}=compile("src/shared/live/live-updates.tsx",{
  react:{useEffect:effect=>effect()},
  "@tanstack/react-query":{useQueryClient:()=>({invalidateQueries:filter=>filters.push(filter)})},
  "@/providers/session-context":{useSession:()=>({organization:{id:"org"},location:{id:"local"}})},
  "./live-state":live,
  "./live-responses":{ownsLiveSource:(query,sources)=>sources.has(query.source)},
  "./live-channel":{openLiveChannel:(_url,value)=>{options=value;return()=>{}}},
 });
 LiveUpdates();
 const floor="/v1/admin/orders/floor",order="/v1/admin/orders/detail";
 options.events.change(JSON.stringify({topics:["orders"],sources:[floor]}));
 assert.equal(filters.length,1);
 assert.equal(filters[0].predicate({...query({live:["orders"]}),source:floor}),true);
 assert.equal(filters[0].predicate({...query({live:["orders"]}),source:order}),false);
});

test("una fuente recién registrada en la misma pestaña no dispara renovación inmediata de /events",async()=>{
 const uid="b".repeat(64);
 const firstId="11111111-1111-4111-8111-111111111111";
 const secondId="22222222-2222-4222-8222-222222222222";
 let notifySources=()=>{};
 const registered=[{uid,id:firstId,source:"/api/admin/kitchen/tickets?destination=kitchen",receivedAt:Date.now()}];
 const bootstraps=[],timers=[],subscribed=[];
 const channel=compile("src/shared/live/firestore-channel.ts",{
  "firebase/app":{initializeApp:()=>({}),deleteApp:async()=>{}},
  "firebase/auth":{getAuth:()=>({}),initializeAuth:()=>({}),inMemoryPersistence:{},signInWithCustomToken:async()=>{},signOut:async()=>{}},
  "firebase/firestore":{doc:(_db,_c,_u,_q,id)=>id,getFirestore:()=>({}),initializeFirestore:()=>({}),memoryLocalCache:()=>({}),onSnapshot:(id,_o,cb)=>{subscribed.push(id);cb({exists:()=>true,metadata:{fromCache:false},data:()=>({source:"/v1/admin/kitchen/tickets",version:"1",status:200,topics:[],payload:"{}"})});return()=>{}},terminate:async()=>{}},
  "./live-state":{setLiveAccessError:()=>{}},
  "./live-responses":{applyLiveResponse:()=>[],decodeLiveResponse:async d=>d,liveSources:()=>registered,markLiveSourcesUnavailable:()=>{},onLiveSources:fn=>{notifySources=fn;return()=>{}},seedLiveResponse:()=>{},setLiveResponseConnection:()=>{}},
 },{crypto:{randomUUID:()=>"tab-1"},navigator:{},window:{addEventListener:()=>{},removeEventListener:()=>{}},document:{hidden:false,addEventListener:()=>{},removeEventListener:()=>{}},AbortController,AbortSignal,Response,Date,
  setInterval:()=>1,clearInterval:()=>{},setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length},clearTimeout:()=>{},
  fetch:async url=>{bootstraps.push(url);return Response.json({uid,token:"tok",config:{},renewAfterMs:240000})},
 });
 const close=channel.openFirestoreChannel("/api/admin/events",{events:{},onConnected:()=>{}});
 await new Promise(resolve=>setTimeout(resolve,10));
 assert.equal(bootstraps.length,1);
 assert.deepEqual(subscribed,[firstId]);
 const beforeTimers=timers.length;
 registered.push({uid,id:secondId,source:"/api/admin/orders/1",receivedAt:Date.now()});
 notifySources();
 assert.deepEqual(subscribed,[firstId,secondId],"se suscribe de inmediato a la fuente nueva");
 assert.equal(timers.slice(beforeTimers).some(timer=>timer.ms===100),false,"no adelanta /events para una fuente recién registrada");
 close();
});
