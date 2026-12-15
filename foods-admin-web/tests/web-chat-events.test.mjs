import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
import {buildSync} from "esbuild";
import {NextRequest} from "next/server.js";
import {createHmac} from "node:crypto";

const require=createRequire(import.meta.url);
const read=file=>readFileSync(new URL(`../${file}`,import.meta.url),"utf8");
const qr="a".repeat(32);
const key="private-integration-key-at-least-32-chars";
const sign=value=>`${value}.${createHmac("sha256",key).update(value).digest("base64url")}`;
const visitor="v".repeat(43),capability="c".repeat(43);

function bff(){
  const compiled=buildSync({entryPoints:["src/modules/concierge-web/infrastructure/chat-bff.ts"],bundle:true,platform:"node",format:"cjs",write:false,external:["next/server"]}).outputFiles[0].text;
  const mod={exports:{}};
  new Function("require","module","exports",compiled)(require,mod,mod.exports);
  return mod.exports;
}
async function withKey(run){
  const before=process.env.FUDIA_CONCIERGE_API_KEY,originalFetch=globalThis.fetch;
  process.env.FUDIA_CONCIERGE_API_KEY=key;
  try{await run()}finally{globalThis.fetch=originalFetch;if(before===undefined)delete process.env.FUDIA_CONCIERGE_API_KEY;else process.env.FUDIA_CONCIERGE_API_KEY=before}
}
const events=(headers={})=>new NextRequest(`https://pedidos.example.com/api/public/chat/${qr}/events`,{headers});
const cookies=`fudia_chat_visitor=${sign(visitor)}; fudia_chat_${qr}=${sign(capability)}`;

test("chat en vivo: el BFF exige mismo origen y sesión sin consultar Concierge",async()=>{
  const {proxyChatEvents}=bff();
  await withKey(async()=>{
    let calls=0;globalThis.fetch=async()=>{calls++;return new Response("")};
    assert.equal((await proxyChatEvents(events({"sec-fetch-site":"same-origin",cookie:cookies}),"forged")).status,404);
    assert.equal((await proxyChatEvents(events({cookie:cookies}),qr)).status,403,"sin Fetch Metadata no hay canal");
    assert.equal((await proxyChatEvents(events({"sec-fetch-site":"cross-site",cookie:cookies}),qr)).status,403);
    assert.equal((await proxyChatEvents(events({"sec-fetch-site":"same-origin"}),qr)).status,410,"sin cookies la sesión venció");
    assert.equal((await proxyChatEvents(events({"sec-fetch-site":"same-origin",cookie:`fudia_chat_visitor=${sign(visitor)}; fudia_chat_${qr}=forged.mac`}),qr)).status,410);
    assert.equal(calls,0);
  });
});

test("chat en vivo: el BFF fija QR e identidad, devuelve el bootstrap de Firestore y sin credenciales en la URL",async()=>{
  const {proxyChatEvents}=bff();
  await withKey(async()=>{
    let forwarded,url,options;
    globalThis.fetch=async(target,init)=>{url=String(target);options=init;forwarded=JSON.parse(init.body);return Response.json({transport:"firestore",uid:"synthetic"})};
    const request=events({"sec-fetch-site":"same-origin",cookie:cookies});
    const response=await proxyChatEvents(request,qr);
    assert.equal(response.status,200);
    assert.equal(response.headers.get("content-type"),"application/json");
    assert.equal(response.headers.get("cache-control"),"no-store");
    assert.deepEqual(await response.json(),{transport:"firestore",uid:"synthetic"});
    assert.match(url,/\/internal\/web-chat\/events$/);
    assert.equal(options.method,"POST");
    assert.equal(options.headers["X-Fudia-Concierge-Key"],key);
    assert.deepEqual(forwarded,{qr,visitor,capability});
    assert.equal(options.signal.aborted,false,"el bootstrap tiene cancelación y un límite finito");
    assert.equal(options.headers["X-Fudia-Chat-Origin"],"https://pedidos.example.com");
    globalThis.fetch=async()=>Response.json({detail:"Tu sesión venció."},{status:410});
    assert.equal((await proxyChatEvents(events({"sec-fetch-site":"same-origin",cookie:cookies}),qr)).status,410);
    globalThis.fetch=async()=>{throw new Error("down")};
    assert.equal((await proxyChatEvents(events({"sec-fetch-site":"same-origin",cookie:cookies}),qr)).status,503);
  });
  const route=read("src/app/api/public/chat/[qr]/events/route.ts");
  assert.match(route,/export async function GET/);
  assert.match(route,/dynamic="force-dynamic"/);
});

function hook(){
  const sources=[];
  const invalidations=[];const timers=[];const states=[];let cleanup;
  const client={invalidateQueries:(filters,options)=>invalidations.push({filters,options})};
  const exports={},stream={openLiveChannel:(url,options)=>{const source={url,closed:false,emit:type=>type==="ready"?options.onConnected(true):options.events[type]?.("{}"),disconnect:()=>options.onConnected(false)};sources.push(source);return()=>source.closed=true}};
  const globals={Math,Object,String,encodeURIComponent,setTimeout:(fn,ms)=>{timers.push({fn,ms});return timers.length},clearTimeout:()=>{}};
  const transpile=file=>ts.transpileModule(read(file),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS}}).outputText;
  vm.runInNewContext(transpile("src/modules/concierge-web/presentation/use-chat-events.ts"),{
    exports,...globals,
    require:name=>name==="@/shared/live/confirmed-queries"?{cacheConfirmedQuery:()=>{}}:name==="react"?{useState:value=>[value,next=>states.push(next)],useEffect:effect=>{cleanup=effect()}}:name==="@tanstack/react-query"?{useQueryClient:()=>client}:name==="@/shared/live/live-channel"?stream:name==="@/shared/live/live-state"?{usesFirestore:()=>false}:require(name),
  });
  return {exports,sources,invalidations,timers,states,cleanup:()=>cleanup?.()};
}

test("chat en vivo: una conexión por QR, aplica avisos y no relee al conectar o reconectar",()=>{
  const h=hook();
  h.exports.useChatEvents(qr,true);
  assert.equal(h.sources.length,1);
  assert.equal(h.sources[0].url,`/api/public/chat/${qr}/events`,"la URL no lleva credenciales");
  h.sources[0].emit("ready");
  assert.deepEqual(h.states,[true]);
  assert.equal(h.invalidations.length,0,"conectar no relee el estado");
  h.sources[0].emit("change");
  const chatQuery=key=>({queryKey:key});
  const refreshes=h.invalidations[0].filters.predicate;
  assert.equal(refreshes(chatQuery(["web-chat",qr])),true,"la conversación de este QR");
  assert.equal(refreshes(chatQuery(["web-chat-tracking",qr])),true,"y el seguimiento del pedido (solo se relee con su panel abierto)");
  assert.equal(refreshes(chatQuery(["web-chat",`${qr}-otro`])),false,"nunca el chat de otro QR");
  assert.equal(refreshes(chatQuery(["web-chat-menu",qr])),false,"la carta no cambia con los mensajes");
  assert.equal(h.invalidations[0].options.cancelRefetch,false);
  h.sources[0].emit("change");h.sources[0].emit("change");
  assert.equal(h.invalidations.length,3);
  h.sources[0].disconnect();h.sources[0].emit("ready");
  assert.equal(h.invalidations.length,3,"reconectar no relee el estado");
  h.cleanup();
  assert.equal(h.sources.every(source=>source.closed),true,"al desmontar o cambiar de QR no queda conexión abierta");
});

test("chat en vivo: sin sesión no abre canal y nunca programa sondeo",()=>{
  const h=hook();
  assert.equal(h.exports.useChatEvents(qr,false),false);
  assert.equal(h.sources.length,0);
  const chat=read("src/modules/concierge-web/presentation/restaurant-chat.tsx");
  assert.match(chat,/useChatEvents\(qr,session\.isSuccess&&!chatFailed,setConnectionError\)/);
  assert.match(chat,/refetchInterval:false/);
  assert.doesNotMatch(chat,/CHAT_LIVE_POLL|activeAt|usesFirestore/);
  assert.match(chat,/sendChatInput\(qr,input\)/,"enviar sigue siendo HTTP");
});

test("chat en vivo: un fallo inicial avisa sin leer datos ni reenviar mensajes",()=>{
  const h=hook(),failures=[];
  h.exports.useChatEvents(qr,true,failed=>failures.push(failed));
  h.sources[0].emit("unavailable");
  assert.deepEqual(failures,[true],"también avisa si nunca llegó a conectarse");
  assert.equal(h.invalidations.length,0);
  assert.equal(h.timers.length,0);
  h.sources[0].emit("ready");
  assert.deepEqual(failures,[true,false],"recuperar el canal retira el aviso");
  assert.equal(h.invalidations.length,0,"recuperar el canal no relee el chat");
  h.cleanup();
});
