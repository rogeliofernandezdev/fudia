import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium,expect} from '@playwright/test';

const uid='a'.repeat(64),id='aabbccdd-0000-4000-8000-000000000000';
async function fixture(){
 const sdk=`export const initializeApp=()=>{window.starts++;return {}};export const deleteApp=async()=>{};export const getAuth=()=>({});export const initializeAuth=()=>({});export const inMemoryPersistence={};export const signInWithCustomToken=async()=>{};export const signOut=async()=>{window.stops++};export const getFirestore=()=>({});export const initializeFirestore=()=>({});export const memoryLocalCache=()=>({});export const terminate=async()=>{};export const doc=()=>({});export const onSnapshot=(_,options,callback,error)=>{window.snapshot=callback;window.fail=error;queueMicrotask(()=>callback({exists:()=>true,data:()=>({source:'/v1/admin/service/salon',version:'1',status:200,topics:[],payload:'{}'}),metadata:{fromCache:false}}));return()=>{window.snapshot=undefined;window.fail=undefined}};`;
 const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
import {openFirestoreChannel} from './src/shared/live/firestore-channel';
import {rememberLiveResponse,readLiveResponse} from './src/shared/live/live-responses';
import {liveAccessError} from './src/shared/live/live-state';
window.starts=0;window.stops=0;window.states=[];window.access=()=>liveAccessError('/api/admin/events');
window.start=()=>{rememberLiveResponse('/api/admin/service/salon',new Headers({'X-Fudia-Live-UID':'${uid}','X-Fudia-Live-Source':'${id}','X-Fudia-Live-Version':'1'}),{tables:[]});window.stop=openFirestoreChannel('/api/admin/events',{events:{change:()=>{window.value=readLiveResponse('/api/admin/service/salon')?.payload}},onConnected:value=>{window.connected=value;window.states.push(value)}})};
window.emit=()=>window.snapshot({exists:()=>true,metadata:{fromCache:false},data:()=>({source:'/v1/admin/service/salon',version:'2',status:200,topics:['service'],payload:JSON.stringify({tables:[{name:'Terraza',occupied:true}]})})});window.ready=true;
`},bundle:true,platform:'browser',format:'iife',write:false,plugins:[{name:'sdk-boundary',setup(b){b.onResolve({filter:/^firebase\//},args=>({path:args.path,namespace:'sdk'}));b.onLoad({filter:/.*/,namespace:'sdk'},()=>({contents:sdk,loader:'js'}))}}]});
 const requests=[];let status=200;
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].text);return}
  if(req.url==='/api/admin/events'){requests.push(req.url);res.writeHead(status,{'Content-Type':'application/json'});res.end(JSON.stringify({uid,token:'synthetic',config:{},renewAfterMs:240000}));return}
  if(req.url?.startsWith('/api/'))requests.push(req.url);
  res.setHeader('Content-Type','text/html');res.end('<script src="/fixture.js"></script>');
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));
 const browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
 const page=await browser.newPage(),errors=[];page.on('pageerror',error=>errors.push(error.message));
 await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.ready);
 await page.clock.install();await page.evaluate(()=>{Math.random=()=>0;window.start()});await page.waitForFunction(()=>window.connected);
 return {page,requests,errors,status:value=>{status=value},close:async()=>{await page.evaluate(()=>window.stop());await browser.close();await new Promise(done=>server.close(done))}};
}
const options={skip:process.env.FUDIA_LIVE_BROWSER!=='1',timeout:60000};

test('Salón sigue recibiendo DTO durante un fallo temporal de renovación y reintenta sin reiniciar el cliente',options,async()=>{
 const f=await fixture();
 try{
  f.status(503);await f.page.clock.runFor(240000);await expect.poll(()=>f.requests.length).toBe(2);
  await f.page.clock.runFor(100);
  assert.equal(await f.page.evaluate(()=>window.connected),true);
  assert.equal(await f.page.evaluate(()=>window.stops),0);
  await f.page.evaluate(()=>window.emit());await f.page.clock.runFor(250);
  await f.page.waitForFunction(()=>window.value?.tables[0]?.occupied===true);
  f.status(200);await f.page.clock.runFor(1000);await expect.poll(()=>f.requests.length).toBe(3);
  assert.deepEqual(await f.page.evaluate(()=>({starts:window.starts,stops:window.stops,states:window.states})),{starts:1,stops:0,states:[true]});
  assert.ok(f.requests.every(url=>url==='/api/admin/events'),'solo acceso técnico, cero GET de pantalla');
  assert.deepEqual(f.errors,[]);
 }finally{await f.close()}
});

test('la recuperación de un error del listener empieza en un segundo y volver online adelanta el reintento pendiente',options,async()=>{
 const f=await fixture();
 try{
  await f.page.clock.pauseAt(await f.page.evaluate(()=>Date.now()+250));
  await f.page.evaluate(()=>window.fail(new Error('synthetic listener failure')));
  await expect.poll(()=>f.page.evaluate(()=>window.connected===false&&window.stops===1)).toBe(true);
  await f.page.clock.runFor(999);assert.equal(f.requests.length,1);
  await f.page.clock.runFor(1);await expect.poll(()=>f.requests.length).toBe(2);await f.page.waitForFunction(()=>window.connected&&window.starts===2);
  await f.page.evaluate(()=>window.fail(new Error('synthetic second interruption')));await f.page.waitForFunction(()=>window.stops===2);
  await f.page.evaluate(()=>window.dispatchEvent(new Event('online')));
  await expect.poll(()=>f.requests.length).toBe(3);await f.page.waitForFunction(()=>window.connected&&window.starts===3);
  await f.page.clock.runFor(1500);assert.equal(f.requests.length,3,'no queda otro reintento duplicado');
  assert.deepEqual(f.errors,[]);
 }finally{await f.close()}
});

test('un fallo sostenido espacia los reintentos y desmontar cancela la renovación pendiente',options,async()=>{
 const f=await fixture();
 try{
  f.status(503);await f.page.clock.runFor(240000);await expect.poll(()=>f.requests.length).toBe(2);await f.page.clock.runFor(100);
  for(const [delay,count] of [[1000,3],[2000,4],[4000,5]]){
   await f.page.clock.runFor(delay);await expect.poll(()=>f.requests.length).toBe(count);await f.page.clock.runFor(100);
  }
  assert.equal(await f.page.evaluate(()=>window.starts),1);assert.equal(await f.page.evaluate(()=>window.connected),true);
  await f.page.evaluate(()=>window.stop());await f.page.clock.runFor(120000);
  assert.equal(f.requests.length,5);assert.deepEqual(f.errors,[]);
 }finally{await f.close()}
});

test('renovación rechazada por sesión o permisos cierra el canal y detiene los reintentos',options,async()=>{
 for(const status of [401,403,410]){
  const f=await fixture();
  try{
   f.status(status);await f.page.clock.runFor(240000);await f.page.waitForFunction(()=>window.stops===1);
   assert.equal(await f.page.evaluate(()=>window.connected),false);
   assert.equal(await f.page.evaluate(()=>window.access()),status===403?'forbidden':'expired');
   await f.page.evaluate(()=>window.dispatchEvent(new Event('online')));await f.page.clock.runFor(600000);
   assert.equal(f.requests.length,2);assert.deepEqual(f.errors,[]);
  }finally{await f.close()}
 }
});