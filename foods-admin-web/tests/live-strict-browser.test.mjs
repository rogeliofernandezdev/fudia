import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {createServer} from "node:http";
import {chromium} from "@playwright/test";

test("Strict Mode y veinte cambios conservan un solo listener; desmontar elimina cliente y callbacks",{skip:process.env.FUDIA_LIVE_STRICT_BROWSER!=="1",timeout:90000},async()=>{
 const uid='a'.repeat(64),id='aabbccdd-0000-4000-8000-000000000000';
 const fake=`export const initializeApp=()=>{const app={};window.apps.add(app);return app};export const deleteApp=async app=>window.apps.delete(app);export const getAuth=()=>({});export const initializeAuth=()=>({});export const inMemoryPersistence={};export const signInWithCustomToken=async()=>{};export const signOut=async()=>{};export const getFirestore=()=>({});export const initializeFirestore=()=>({});export const memoryLocalCache=()=>({});export const terminate=async()=>{};export const doc=(_,a,b,c,id)=>id;export function onSnapshot(id,options,callback){window.callbacks.add(callback);window.maxListeners=Math.max(window.maxListeners,window.callbacks.size);queueMicrotask(()=>callback({exists:()=>true,data:()=>({source:'/v1/admin/notices',version:'1',status:200,topics:[],payload:'{}'}),metadata:{fromCache:false}}));return()=>window.callbacks.delete(callback)}`;
 const bundle=await build({stdin:{resolveDir:process.cwd(),loader:'tsx',contents:`
import React,{StrictMode,useEffect} from 'react';import {createRoot} from 'react-dom/client';
import {openFirestoreChannel} from './src/shared/live/firestore-channel';
import {rememberLiveResponse,readLiveResponse,clearLiveResponses} from './src/shared/live/live-responses';
window.apps=new Set();window.callbacks=new Set();window.maxListeners=0;window.values=[];window.closedCallbacks=0;
const root=createRoot(document.getElementById('root'));let effects=0;
function Consumer({render}){useEffect(()=>{effects++;let active=true;const stop=openFirestoreChannel('/api/admin/events',{events:{change:()=>{if(!active)window.closedCallbacks++;const data=readLiveResponse('/api/admin/notices')?.payload;if(data)window.values.push(data.total)}},onConnected:value=>{if(!active)window.closedCallbacks++;window.connected=value}});return()=>{active=false;stop()}},[]);return <span>{render}</span>}
window.render=render=>root.render(<StrictMode><Consumer render={render}/></StrictMode>);
window.begin=()=>{rememberLiveResponse('/api/admin/notices',new Headers({'X-Fudia-Live-UID':'${uid}','X-Fudia-Live-Source':'${id}','X-Fudia-Live-Version':'1'}),{total:0});window.render(0)};
window.emit=total=>{for(const callback of window.callbacks)callback({exists:()=>true,metadata:{fromCache:false},data:()=>({source:'/v1/admin/notices',version:String(total+1),status:200,topics:['notices'],payload:JSON.stringify({total})})})};
window.finish=()=>{root.unmount();clearLiveResponses()};window.stats=()=>({effects,apps:window.apps.size,listeners:window.callbacks.size,maxListeners:window.maxListeners,closedCallbacks:window.closedCallbacks,values:window.values,remaining:readLiveResponse('/api/admin/notices')});window.ready=true;
`},bundle:true,platform:'browser',format:'iife',write:false,define:{'process.env.NODE_ENV':'"development"'},plugins:[{name:'firebase-boundary',setup(b){b.onResolve({filter:/^firebase\//},args=>({path:args.path,namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:fake,loader:'js'}))}}]});
 let bootstraps=0,dataReads=0;
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].text);return}
  if(req.url==='/api/admin/events'){bootstraps++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({uid,token:'synthetic',config:{},renewAfterMs:240000}));return}
  if(req.url?.startsWith('/api/'))dataReads++;
  res.setHeader('Content-Type','text/html');res.end('<div id="root"></div><script src="/fixture.js"></script>');
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
  await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.ready);await page.evaluate(()=>window.begin());
  await page.waitForFunction(()=>window.connected&&window.callbacks.size===1);
  assert.equal((await page.evaluate(()=>window.stats())).effects,2,'se ejecutó el montaje doble de Strict Mode');
  for(let n=1;n<=20;n++){
   await page.evaluate(n=>{window.render(n);window.emit(n)},n);
   await page.waitForFunction(n=>window.values.at(-1)===n,n);
  }
  const active=await page.evaluate(()=>window.stats());
  assert.equal(active.apps,1);assert.equal(active.listeners,1);assert.equal(active.maxListeners,1);
  assert.deepEqual(active.values,Array.from({length:20},(_,i)=>i+1),'veinte cambios distintos aplicados');
  await page.evaluate(()=>window.finish());await page.waitForFunction(()=>window.apps.size===0&&window.callbacks.size===0);
  const final=await page.evaluate(()=>window.stats());assert.equal(final.closedCallbacks,0);assert.equal(final.remaining,undefined);
  assert.equal(dataReads,0);assert.deepEqual(errors,[]);
  console.log(JSON.stringify({strictEffects:active.effects,changes:20,maxListeners:active.maxListeners,remainingApps:final.apps,remainingListeners:final.listeners,dataReads,bootstraps}));
 }finally{await browser?.close();await new Promise(done=>server.close(done))}
});
