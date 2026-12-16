import test from "node:test";
import assert from "node:assert/strict";
import {createServer} from "node:http";
import {build} from "esbuild";
import {chromium} from "@playwright/test";

test("cinco pestañas comparten un cliente, reciben el contenido y recuperan al cerrar la principal",{skip:process.env.FUDIA_LIVE_BROWSER!=="1",timeout:180000},async()=>{
 const fake=`export const initializeApp=()=>({});export const deleteApp=async()=>{};export const getAuth=()=>({});export const initializeAuth=()=>({});export const inMemoryPersistence={};export const signInWithCustomToken=async()=>{};export const signOut=async()=>{};export const getFirestore=()=>({});export const initializeFirestore=()=>({});export const memoryLocalCache=()=>({});export const terminate=async()=>{};export const doc=(_,a,b,c,id)=>id;export function onSnapshot(id,options,callback){window.subscriptions??=new Map();window.subscriptions.set(id,callback);queueMicrotask(()=>callback({exists:()=>true,data:()=>({source:'/v1/admin/notices',version:'1',status:200,topics:[],payload:'{}'}),metadata:{fromCache:false}}));return()=>window.subscriptions.delete(id)}`;
 const output=await build({stdin:{contents:`import {openFirestoreChannel} from "./src/shared/live/firestore-channel";import {rememberLiveResponse,readLiveResponse} from "./src/shared/live/live-responses";
 window.start=()=>{rememberLiveResponse('/api/admin/notices',new Headers({'X-Fudia-Live-UID':'${"a".repeat(64)}','X-Fudia-Live-Source':'aabbccdd-0000-4000-8000-000000000000','X-Fudia-Live-Version':'1'}),{items:[]});window.stop=openFirestoreChannel('/api/admin/events',{events:{change:()=>{window.value=readLiveResponse('/api/admin/notices')?.payload}},onConnected:value=>window.connected=value})};
 window.emit=data=>{for(const callback of window.subscriptions?.values()??[])callback({exists:()=>true,data:()=>data,metadata:{fromCache:false}})};window.ready=true;`,resolveDir:process.cwd()},bundle:true,format:"iife",platform:"browser",write:false,plugins:[{name:"test-firebase-transport",setup(build){build.onResolve({filter:/^firebase\//},args=>({path:args.path,namespace:"fake"}));build.onLoad({filter:/.*/,namespace:"fake"},()=>({contents:fake,loader:"js"}))}}]});
 console.log("broker fixture compiled");
 let bootstraps=0,apiReads=0;
 const server=createServer((request,response)=>{
   if(request.url==="/fixture.js"){response.setHeader("Content-Type","text/javascript");response.end(output.outputFiles[0].text);return}
   if(request.url==="/api/admin/events"){bootstraps++;response.setHeader("Content-Type","application/json");response.end(JSON.stringify({uid:"a".repeat(64),token:"synthetic",config:{},renewAfterMs:240000}));return}
   if(request.url?.startsWith("/api/"))apiReads++;
   response.setHeader("Content-Type","text/html");response.end('<script src="/fixture.js"></script>');
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));const origin=`http://127.0.0.1:${server.address().port}`;
 const browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
 try{
   console.log("broker browser ready");
   const context=await browser.newContext();const pages=[];
   for(let i=0;i<5;i++){const page=await context.newPage();await page.goto(origin);await page.waitForFunction(()=>window.ready);await page.evaluate(()=>window.start());pages.push(page)}
   await Promise.all(pages.map(page=>page.waitForFunction(()=>window.connected)));
   console.log("broker five subscribers ready");
   const leaders=await Promise.all(pages.map(page=>page.evaluate(()=>window.subscriptions?.size??0)));assert.equal(leaders.filter(Boolean).length,1);assert.equal(bootstraps,1);
   let leader=pages[leaders.findIndex(Boolean)];const message={source:"/v1/admin/notices",version:2,status:200,topics:["notices"],payload:JSON.stringify({items:[{body:"Mesa Terraza: pedido listo"}]})};
   await leader.evaluate(data=>window.emit(data),message);
   await Promise.all(pages.map(page=>page.waitForFunction(()=>window.value?.items?.[0]?.body==="Mesa Terraza: pedido listo")));
   console.log("broker DTO received by all tabs");
   const late=await context.newPage();await late.goto(origin);await late.waitForFunction(()=>window.ready);await late.evaluate(()=>window.start());await late.waitForFunction(()=>window.value?.items?.[0]?.body==="Mesa Terraza: pedido listo");pages.push(late);
   await leader.close();pages.splice(pages.indexOf(leader),1);
   await Promise.all(pages.map(page=>page.waitForFunction(()=>window.connected)));
   const deadline=Date.now()+10000;
   while(Date.now()<deadline){if((await Promise.all(pages.map(page=>page.evaluate(()=>window.subscriptions?.size??0)))).some(Boolean))break;await new Promise(resolve=>setTimeout(resolve,100))}
   const replacement=await Promise.all(pages.map(page=>page.evaluate(()=>window.subscriptions?.size??0)));assert.equal(replacement.filter(Boolean).length,1);leader=pages[replacement.findIndex(Boolean)];assert.equal(bootstraps,2);
   await leader.evaluate(data=>window.emit(data),{...message,version:3,payload:JSON.stringify({items:[{body:"Pedido entregado"}]})});
   await Promise.all(pages.map(page=>page.waitForFunction(()=>window.value?.items?.[0]?.body==="Pedido entregado")));assert.equal(apiReads,0);
 }finally{await browser.close();await new Promise(resolve=>server.close(resolve))}
});
