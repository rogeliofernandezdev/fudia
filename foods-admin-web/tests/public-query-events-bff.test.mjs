import test from "node:test";
import assert from "node:assert/strict";
import {buildSync} from "esbuild";
import {createRequire} from "node:module";
import {createHmac} from "node:crypto";
import {NextRequest} from "next/server.js";

const require=createRequire(import.meta.url);
function compile(file){const mod={exports:{}};const code=buildSync({entryPoints:[file],bundle:true,platform:"node",format:"cjs",write:false,external:["next/server"]}).outputFiles[0].text;new Function("require","module","exports",code)(require,mod,mod.exports);return mod.exports}

test("repartidor: BFF valida enlace, devuelve bootstrap JSON y aborta sin reenviar cookies",async()=>{
  const route=compile("src/app/api/public/delivery-courier/[token]/events/route.ts"),original=globalThis.fetch;
  const token="b".repeat(32),request=new NextRequest(`http://localhost/api/public/delivery-courier/${token}/events`,{headers:{cookie:"private-session=hidden"}});
  try{
    let calls=0;globalThis.fetch=async(url,init)=>{calls++;assert.ok(String(url).endsWith(`/${token}/events`));assert.equal(init.signal,request.signal);assert.equal(init.headers.cookie,undefined);return Response.json({transport:"firestore",uid:"synthetic"})};
    assert.equal((await route.GET(request,{params:Promise.resolve({token:"invalid"})})).status,404);assert.equal(calls,0);
    const response=await route.GET(request,{params:Promise.resolve({token})});assert.equal(response.headers.get("content-type"),"application/json");assert.equal((await response.json()).transport,"firestore");
    globalThis.fetch=async()=>Response.json({code:"delivery_courier_not_found"},{status:404});assert.equal((await route.GET(request,{params:Promise.resolve({token})})).status,404);
  }finally{globalThis.fetch=original}
});

test("carta: los avisos exigen origen y cookies válidas; solo se envía el QR al backend",async()=>{
  const {proxyChatEvents}=compile("src/modules/concierge-web/infrastructure/chat-bff.ts"),original=globalThis.fetch,before=process.env.FUDIA_CONCIERGE_API_KEY;
  const key="query-load-tests-private-key-at-least-32",qr="a".repeat(32);
  const sign=v=>`${v}.${createHmac("sha256",key).update(v).digest("base64url")}`;
  const headers={"sec-fetch-site":"same-origin",cookie:`fudia_chat_visitor=${sign("v".repeat(43))}; fudia_chat_${qr}=${sign("c".repeat(43))}`};
  process.env.FUDIA_CONCIERGE_API_KEY=key;
  try{
    let calls=0;globalThis.fetch=async(url,init)=>{calls++;assert.ok(String(url).endsWith("/internal/web-chat/events"));assert.equal(init.headers.cookie,undefined);assert.equal(init.headers["X-Fudia-Concierge-Key"],key);return Response.json({transport:"firestore",uid:"synthetic"})};
    const url=`https://app.example/api/public/chat/${qr}/menu-events`;
    assert.equal((await proxyChatEvents(new NextRequest(url),qr)).status,403);
    assert.equal((await proxyChatEvents(new NextRequest(url,{headers:{"sec-fetch-site":"same-origin"}}),qr,"menu")).status,410);assert.equal(calls,0);
    const response=await proxyChatEvents(new NextRequest(url,{headers}),qr,"menu");assert.equal(response.status,200);assert.equal((await response.json()).transport,"firestore");assert.equal(calls,1);
  }finally{globalThis.fetch=original;if(before===undefined)delete process.env.FUDIA_CONCIERGE_API_KEY;else process.env.FUDIA_CONCIERGE_API_KEY=before}
});
