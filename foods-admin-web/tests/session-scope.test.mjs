import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
import {liveResponseStub} from "./helpers/live-response-stub.mjs";

const require=createRequire(import.meta.url);
const read=file=>readFileSync(new URL(`../${file}`,import.meta.url),"utf8");
function compile(file,imports={},globals={}){
  const exports={};
  vm.runInNewContext(ts.transpileModule(read(file),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:name=>imports[name]??(name.endsWith("live-responses")?{...liveResponseStub,bindLiveQueries:()=>{}}:require(name)),Set,Date,Math,...globals});
  return exports;
}

function fakeChannels(){
  const open=[];
  class FakeBroadcastChannel{
    constructor(name){this.name=name;this.closed=false;open.push(this)}
    postMessage(data){for(const channel of open)if(channel!==this&&!channel.closed&&channel.name===this.name)channel.onmessage?.({data})}
    close(){this.closed=true}
  }
  return FakeBroadcastChannel;
}

test("sesión: el cambio de local de otra pestaña llega como context-changed y el propio se ignora",()=>{
  const BroadcastChannel=fakeChannels();
  const crypto={randomUUID:()=>"tab-a"};
  const tabA=compile("src/shared/session/session-events.ts",{},{BroadcastChannel,globalThis:{crypto}});
  const tabB=compile("src/shared/session/session-events.ts",{},{BroadcastChannel,globalThis:{crypto:{randomUUID:()=>"tab-b"}}});
  const seenA=[];const seenB=[];
  const stopA=tabA.listenForSessionChange(event=>seenA.push(event));
  const stopB=tabB.listenForSessionChange(event=>seenB.push(event));
  tabA.broadcastSessionChange("context-changed");
  assert.deepEqual(seenB,["context-changed"],"la otra pestaña recibe el aviso");
  assert.deepEqual(seenA,[],"la pestaña que cambió no se recarga por su propio aviso");
  new BroadcastChannel("fudia-session").postMessage({event:"other",source:"x"});
  assert.deepEqual(seenB,["context-changed"],"un aviso desconocido se descarta");
  assert.equal(tabA.isContextChangeExpected(),false);
  tabA.expectContextChange();
  assert.equal(tabA.isContextChangeExpected(),true);
  stopA();stopB();
});

test("sesión: un 403 refresca el contexto una sola vez y no se reintenta",()=>{
  const caches=[];const invalidations=[];let options;
  class QueryCache{constructor(config){caches.push(config)}}
  class MutationCache{constructor(config){caches.push(config)}}
  class QueryClient{constructor(config){options=config.defaultOptions}invalidateQueries(filters){invalidations.push(filters)}clear(){}}
  class ApiClientError extends Error{constructor(message,code,status){super(message);this.code=code;this.status=status}}
  const isPermissionError=error=>error instanceof ApiClientError&&error.status===403;
  const isUnauthorizedApiError=error=>error instanceof ApiClientError&&error.status===401;
  let expiredCalls=0;
  let now=1_000_000;
  const {Providers}=compile("src/providers/providers.tsx",{
    "@tanstack/react-query":{QueryCache,MutationCache,QueryClient,QueryClientProvider:"QueryClientProvider"},
    react:{useState:init=>[init()],useEffect:()=>{}},
    "./feedback-provider":{FeedbackProvider:"FeedbackProvider"},
    "@/shared/session/session-events":{expectContextChange:()=>{},listenForSessionChange:()=>()=>{}},
    "@/shared/session/expire-session":{expireBrowserSession:()=>{expiredCalls++}},
    "@/design-system/tooltip-layer":{TooltipLayer:"TooltipLayer"},
    "@/design-system/number-input-behavior":{NumberInputBehavior:"NumberInputBehavior"},
    "@/modules/payment-devices":{PayCollectionProvider:"PayCollectionProvider"},
    "@/shared/live/live-state":{liveRefetchInterval:()=>false},
    "@/shared/api/client":{isPermissionError,isUnauthorizedApiError},
  },{Date:{now:()=>now}});
  Providers({children:null});
  const [queryCache,mutationCache]=caches;
  const forbidden=new ApiClientError("Falta «Ver inventario»","forbidden",403);
  const unauthorized=new ApiClientError("Inicia sesión para continuar.","unauthorized",401);
  queryCache.onError(new ApiClientError("caído","unknown_error",500));
  assert.equal(invalidations.length,0,"otros errores no tocan la sesión");
  queryCache.onError(unauthorized);
  assert.equal(expiredCalls,1,"un 401 dispara la salida al login");
  assert.equal(options.queries.retry(0,unauthorized),false,"un 401 no se reintenta");
  queryCache.onError(forbidden);
  mutationCache.onError(forbidden);
  assert.equal(invalidations.length,1,"varias pantallas con 403 refrescan el contexto una sola vez");
  assert.equal(JSON.stringify(invalidations[0].queryKey),'["session-context"]');
  now+=15_000;
  mutationCache.onError(forbidden);
  assert.equal(invalidations.length,2,"pasado el lapso, un 403 nuevo vuelve a refrescar");
  assert.equal(options.queries.retry(0,forbidden),false,"un 403 no se reintenta");
  assert.equal(options.queries.retry(0,new Error("red")),true);
  assert.equal(options.queries.retry(1,new Error("red")),false);
});

test("sesión: el cambio de local avisa a las demás pestañas y el contexto detecta un local ajeno",()=>{
  const switcher=read("src/modules/context/presentation/context-switcher.tsx");
  assert.ok(switcher.includes('broadcastSessionChange("context-changed")'),"cambiar de local avisa a las otras pestañas");
  assert.ok(switcher.indexOf("expectContextChange()")<switcher.indexOf("queryClient.clear()"),"la pestaña que cambia no se recarga dos veces");
  const providers=read("src/providers/providers.tsx");
  assert.match(providers,/event==="context-changed"/,"las otras pestañas descartan la caché del local anterior");
  const session=read("src/providers/session-context.tsx");
  assert.match(session,/previous===scope\|\|isContextChangeExpected\(\)/,"un contexto distinto al anterior recarga una sola vez");
  assert.match(session,/client\.clear\(\);\s*window\.location\.reload\(\)/);
});

test("sesión: tras recargar por un cambio de local en otra pestaña se explica el motivo una vez (FE-12)",()=>{
  const store=new Map();
  const sessionStorage={getItem:key=>store.has(key)?store.get(key):null,setItem:(key,value)=>store.set(key,String(value)),removeItem:key=>store.delete(key)};
  const events=compile("src/shared/session/session-events.ts",{},{sessionStorage,globalThis:{}});
  assert.equal(events.takeContextReload(),false,"una carga normal no avisa");
  events.rememberContextReload();
  assert.equal(events.takeContextReload(),true);
  assert.equal(events.takeContextReload(),false,"el aviso sale una sola vez");
  const blocked=compile("src/shared/session/session-events.ts",{},{sessionStorage:{getItem(){throw new Error("blocked")},setItem(){throw new Error("blocked")},removeItem(){}},globalThis:{}});
  blocked.rememberContextReload();
  assert.equal(blocked.takeContextReload(),false,"sin almacenamiento solo se omite el aviso");
  for(const file of ["src/providers/providers.tsx","src/providers/session-context.tsx"]){
    assert.match(read(file),/rememberContextReload\(\);[\s\S]{0,40}window\.location\.reload\(\)/,`${file} recuerda el motivo antes de recargar`);
  }
  const switcher=read("src/modules/context/presentation/context-switcher.tsx");
  assert.match(switcher,/if\(!locationName\|\|!takeContextReload\(\)\)return;/);
  assert.match(switcher,/notify\(\{tone:"info",title:"Cambio de local aplicado",message:`Otra pestaña cambió el local\. Ahora operas en/);
});

test("sesión: tras cerrar sesión y volver a ingresar sin recargar, un 401 posterior vuelve a expulsar al login",async()=>{
  const redirects=[];const broadcasts=[];const fetches=[];let cleared=0;
  const exp=compile("src/shared/session/expire-session.ts",{
    "./session-events":{broadcastSessionChange:event=>broadcasts.push(event)},
    "@/shared/live/live-responses":{clearLiveResponses:()=>{cleared++}},
  },{
    window:{location:{replace:url=>redirects.push(url)}},
    fetch:async(url,init)=>{fetches.push({url,method:init?.method});return {status:204}},
  });
  let observed=false;
  const unsub=exp.subscribeSessionExpiration(()=>{observed=exp.isSessionExpiring()});

  // 1. Cierre manual en curso: suprime 401 intermedios mientras navega al login.
  exp.beginSignOut();
  assert.equal(exp.isSessionExpiring(),false);
  exp.expireBrowserSession();
  assert.equal(fetches.length,0,"durante el cierre manual no se duplica la expulsión");

  // 2. El usuario vuelve a iniciar sesión en la misma pestaña SPA: el guard se restablece.
  exp.resetSessionExpiration();
  exp.expireBrowserSession();
  assert.equal(exp.isSessionExpiring(),true,"marca la sesión como expirando de inmediato");
  assert.equal(observed,true,"notifica al proveedor de sesión para ocultar errores 401");
  await new Promise(resolve=>setTimeout(resolve,0));
  assert.deepEqual(fetches,[{url:"/api/session?scope=local",method:"DELETE"}]);
  assert.deepEqual(broadcasts,["signed-out"]);
  assert.deepEqual(redirects,["/login"]);
  assert.ok(cleared>=2);

  // Un segundo 401 simultáneo no duplica redirecciones ni llamadas DELETE.
  exp.expireBrowserSession();
  assert.equal(fetches.length,1);
  unsub();

  // Contratos clave en login, contexto y canal en vivo.
  assert.ok(read("src/modules/auth/presentation/login-form.tsx").includes("resetSessionExpiration()"));
  assert.ok(read("src/shared/session/session-api.ts").includes("resetSessionExpiration"));
  assert.ok(read("src/providers/session-context.tsx").includes("subscribeSessionExpiration"));
  assert.ok(read("src/shared/live/live-updates.tsx").includes("expireBrowserSession"));
  assert.ok(read("src/shared/live/firestore-channel.ts").includes("events.expired"));
});
