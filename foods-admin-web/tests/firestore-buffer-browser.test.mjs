import test from 'node:test';
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {chromium} from '@playwright/test';

test('un DTO pendiente al desconectarse espera el canal y se aplica una sola vez desde memoria', {skip:process.env.FUDIA_FIRESTORE_BUFFER_BROWSER!=='1',timeout:60000},async()=>{
 const uid='a'.repeat(64),id='aabbccdd-0000-4000-8000-000000000000';
 const sdk=`export const initializeApp=()=>({});export const deleteApp=async()=>{};export const getAuth=()=>({});export const initializeAuth=()=>({});export const inMemoryPersistence={};export const signInWithCustomToken=async()=>{};export const signOut=async()=>{};export const getFirestore=()=>({});export const initializeFirestore=()=>({});export const memoryLocalCache=()=>({});export const terminate=async()=>{};export const doc=()=>({});export const onSnapshot=(_,options,callback)=>{window.snapshot=callback;queueMicrotask(()=>callback({exists:()=>false,metadata:{fromCache:false}}));return()=>{window.snapshot=undefined}};`;
 const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`
import {openFirestoreChannel} from './src/shared/live/firestore-channel';import {rememberLiveResponse,readLiveResponse} from './src/shared/live/live-responses';
window.events=0;window.start=()=>{rememberLiveResponse('/api/admin/notices',new Headers({'X-Fudia-Live-UID':'${uid}','X-Fudia-Live-Source':'${id}','X-Fudia-Live-Version':'1'}),{total:0});window.stop=openFirestoreChannel('/api/admin/events',{events:{change:()=>{window.events++;window.value=readLiveResponse('/api/admin/notices')?.payload}},onConnected:value=>window.connected=value})};
window.emit=fromCache=>window.snapshot({exists:()=>true,metadata:{fromCache},data:()=>({source:'/v1/admin/notices',version:'2',status:200,topics:['notices'],payload:JSON.stringify({total:42})})});window.ready=true;
`},bundle:true,platform:'browser',format:'iife',write:false,plugins:[{name:'sdk-boundary',setup(b){b.onResolve({filter:/^firebase\//},args=>({path:args.path,namespace:'sdk'}));b.onLoad({filter:/.*/,namespace:'sdk'},()=>({contents:sdk,loader:'js'}))}}]});
 let dataReads=0,bootstraps=0;
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].text);return}
  if(req.url==='/api/admin/events'){bootstraps++;res.setHeader('Content-Type','application/json');res.end(JSON.stringify({uid,token:'synthetic',config:{},renewAfterMs:240000}));return}
  if(req.url?.startsWith('/api/'))dataReads++;
  res.setHeader('Content-Type','text/html');res.end('<script src="/fixture.js"></script>');
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});const page=await browser.newPage();
  await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.ready);await page.evaluate(()=>window.start());await page.waitForFunction(()=>window.connected);
  await page.clock.install();await page.evaluate(()=>window.emit(false));await page.evaluate(()=>window.emit(true));
  assert.equal(await page.evaluate(()=>window.connected),false);
  await page.clock.fastForward(500);assert.equal(await page.evaluate(()=>window.events),0,'el aviso no dispara una consulta con memoria desconectada');
  await page.evaluate(()=>window.emit(false));await page.clock.fastForward(500);
  assert.equal(await page.evaluate(()=>window.events),1);assert.equal(await page.evaluate(()=>window.value.total),42);
  await page.evaluate(()=>window.stop());await page.clock.fastForward(1000);
  assert.equal(await page.evaluate(()=>window.events),1);assert.equal(dataReads,0);assert.equal(bootstraps,1);
 }finally{await browser?.close();await new Promise(done=>server.close(done))}
});
