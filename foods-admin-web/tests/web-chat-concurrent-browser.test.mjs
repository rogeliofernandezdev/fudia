import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {build} from "esbuild";
import {chromium} from "@playwright/test";

test("dos restaurantes abiertos a la vez conservan la identidad del visitante entre pestañas",{skip:process.env.FUDIA_LIVE_BROWSER!=="1",timeout:30000},async()=>{
 const output=await build({stdin:{contents:`import {openChat} from './src/modules/concierge-web/infrastructure/chat-api';window.openChat=openChat;`,resolveDir:process.cwd()},bundle:true,format:"iife",platform:"browser",write:false});
 const sessions=new Map();let sequence=0;
 const server=createServer((request,response)=>{
  if(request.url==="/fixture.js"){response.setHeader("Content-Type","text/javascript");response.end(output.outputFiles[0].text);return}
  if(request.url?.endsWith("/session")){
   const visitor=request.headers.cookie?.match(/(?:^|;\s*)visitor=([^;]+)/)?.[1]??`visitor-${++sequence}`;
   sessions.set(request.url,visitor);
   // The first BFF response establishes a shared HttpOnly browser identity.
   setTimeout(()=>{response.setHeader("Set-Cookie",`visitor=${visitor}; Path=/api/public/chat; HttpOnly; SameSite=Lax`);response.setHeader("Content-Type","application/json");response.end('{"ready":true}')},80);return;
  }
  response.setHeader("Content-Type","text/html");response.end('<script src="/fixture.js"></script>');
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 let browser;
 try{
  browser=await chromium.launch({headless:true});const context=await browser.newContext();
  const first=await context.newPage(),second=await context.newPage();
  const origin=`http://127.0.0.1:${server.address().port}`;
  await Promise.all([first.goto(origin),second.goto(origin)]);
  await Promise.all([first.evaluate(()=>window.openChat("a".repeat(32))),second.evaluate(()=>window.openChat("b".repeat(32)))]);
  const cookie=(await context.cookies()).find(cookie=>cookie.name==="visitor");
  assert.equal(sessions.size,2);
  for(const boundVisitor of sessions.values())assert.equal(boundVisitor,cookie.value,"ambos chats siguen vinculados a la cookie final del navegador");
 }finally{await browser?.close();await new Promise(resolve=>server.close(resolve))}
});
