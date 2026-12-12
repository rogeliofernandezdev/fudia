import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {createServer} from "node:http";
import {chromium} from "@playwright/test";

test("bootstrap 401/403 cierra el canal y no entra en un bucle de reautorización",{skip:process.env.FUDIA_LIVE_AUTH_BROWSER!=="1",timeout:90000},async()=>{
 const fake=`export const initializeApp=()=>{window.sdkStarts++;throw new Error('unauthorized SDK start')};export const deleteApp=async()=>{};export const getAuth=()=>({});export const initializeAuth=()=>({});export const inMemoryPersistence={};export const signInWithCustomToken=async()=>{};export const signOut=async()=>{};export const getFirestore=()=>({});export const initializeFirestore=()=>({});export const memoryLocalCache=()=>({});export const terminate=async()=>{};export const doc=()=>({});export const onSnapshot=()=>()=>{};`;
 const bundle=await build({stdin:{resolveDir:process.cwd(),contents:`import {openFirestoreChannel} from './src/shared/live/firestore-channel';import {liveAccessError} from './src/shared/live/live-state';window.sdkStarts=0;window.access=()=>liveAccessError('/api/admin/events');window.start=()=>{window.stop=openFirestoreChannel('/api/admin/events',{events:{},onConnected:value=>window.connected=value})};window.ready=true;`},bundle:true,platform:'browser',format:'iife',write:false,plugins:[{name:'firebase-boundary',setup(b){b.onResolve({filter:/^firebase\//},args=>({path:args.path,namespace:'fake'}));b.onLoad({filter:/.*/,namespace:'fake'},()=>({contents:fake,loader:'js'}))}}]});
 let code=401,requests=0;
 const server=createServer((req,res)=>{
  if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(bundle.outputFiles[0].text);return}
  if(req.url==='/api/admin/events'){requests++;res.writeHead(code,{'Content-Type':'application/json'});res.end('{"code":"unauthenticated"}');return}
  res.setHeader('Content-Type','text/html');res.end('<script src="/fixture.js"></script>');
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const status of [401,403]){
   code=status;requests=0;const page=await browser.newPage();
   try{
    await page.goto(`http://127.0.0.1:${server.address().port}`);await page.waitForFunction(()=>window.ready);await page.clock.install();await page.evaluate(()=>window.start());
    await page.waitForFunction(expected=>window.access()===expected,status===401?'expired':'forbidden');
    await page.clock.fastForward(600000);
    assert.equal(requests,1,'una autorización definitiva no se reintenta por reloj ni reconexión');
    assert.equal(await page.evaluate(()=>window.sdkStarts),0);
    await page.evaluate(()=>window.stop());
    console.log(JSON.stringify({status,bootstrapRequests:1,retries:0,sdkClients:0}));
   }finally{await page.close()}
  }
 }finally{await browser?.close();await new Promise(done=>server.close(done))}
});
