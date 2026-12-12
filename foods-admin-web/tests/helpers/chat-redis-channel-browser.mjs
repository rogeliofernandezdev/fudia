// Invoked only by the isolated Python integration test. Private capability and
// integration key stay in this loopback BFF, never in the browser bundle/logs.
import assert from 'node:assert/strict';
import {build} from 'esbuild';
import {createServer} from 'node:http';
import {readFileSync,readdirSync,existsSync} from 'node:fs';
import {resolve} from 'node:path';
import {chromium,expect} from '@playwright/test';

const seed=JSON.parse(process.env.FUDIA_CHAT_CHANNEL_SEED??'null');
const cloud=process.env.FUDIA_ACCEPTANCE_CLOUD==='1212';
assert.ok(cloud?seed?.apiUrl==='https://fudia-acceptance-chat-1212-64178523363.us-central1.run.app':seed?.apiUrl.startsWith('http://127.0.0.1:'));
if(cloud){seed.key=process.env.FUDIA_CONCIERGE_API_KEY;assert.ok(seed.key);const response=await fetch(seed.apiUrl+'/internal/web-chat/session',{method:'POST',headers:{'Content-Type':'application/json','X-Fudia-Concierge-Key':seed.key},body:JSON.stringify(seed.bound)});assert.equal(response.status,200);const opened=await response.json();seed.bound.capability=opened.capability;assert.ok(seed.bound.capability)}
const root=process.cwd(),qr=seed.bound.qr;
const bundle=await build({stdin:{resolveDir:root,loader:'tsx',contents:`
import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {RestaurantChat} from './src/modules/concierge-web/presentation/restaurant-chat';
import {bindLiveQueries,readLiveResponse} from './src/shared/live/live-responses';import {getApps} from 'firebase/app';
const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:20000,refetchOnWindowFocus:false,refetchOnReconnect:false}}});bindLiveQueries(client);
const root=createRoot(document.getElementById('root'));window.chatProof={client,ready:()=>Boolean(readLiveResponse('/api/public/chat/${qr}/state')),apps:()=>getApps().length,close:()=>root.unmount()};
root.render(<QueryClientProvider client={client}><RestaurantChat qr="${qr}"/></QueryClientProvider>);
`},bundle:true,write:false,platform:'browser',format:'iife',outdir:resolve(root,'.cache/chat-redis-channel'),jsx:'automatic',alias:{'@':resolve(root,'src')},define:{'process.env':'{}','process.env.NODE_ENV':'"development"'},plugins:[{name:'chat-boundaries',setup(b){
 if(!cloud){b.onResolve({filter:/^firebase\/(auth|firestore)$/},args=>args.pluginData?.realFirebase?undefined:({path:args.path,namespace:'emulator'}));
 b.onLoad({filter:/.*/,namespace:'emulator'},({path})=>({loader:'js',resolveDir:root,pluginData:{realFirebase:true},contents:path==='firebase/auth'?`export * from 'firebase/auth';import * as sdk from 'firebase/auth';export const initializeAuth=(...args)=>{const auth=sdk.initializeAuth(...args);sdk.connectAuthEmulator(auth,'http://127.0.0.1:19099',{disableWarnings:true});return auth};`:`export * from 'firebase/firestore';import * as sdk from 'firebase/firestore';export const initializeFirestore=(...args)=>{const db=sdk.initializeFirestore(...args);sdk.connectFirestoreEmulator(db,'127.0.0.1',18080);return db};`}));
 }
 const modules={design:['page-header','icons','icon-tile','skeleton','states','modal','dialog','form-controls','form-field','tooltip'].map(name=>`export * from './src/design-system/${name}'`).join(';')+';export const RouteMap=()=>null;',image:`import React from 'react';export default function Image({src,alt,width,height}){return <img src={src} alt={alt} width={width} height={height}/>} `};
 for(const [filter,path]of [[/^@\/design-system$/,'design'],[/^next\/image$/,'image']])b.onResolve({filter},()=>({path,namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'tsx',resolveDir:root,contents:modules[path]}));
 }}]});
const script=bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
const css=readdirSync(resolve(root,'.next/static/css')).filter(file=>file.endsWith('.css')).map(file=>readFileSync(resolve(root,'.next/static/css',file),'utf8')).join('\n')+(bundle.outputFiles.find(file=>file.path.endsWith('.css'))?.text??'');
const requests=[],errors=[];
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,'http://localhost');
  if(url.pathname==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(script);return}
  const asset=resolve(root,url.pathname.endsWith('.woff2')?`.next/static/media/${url.pathname.split('/').at(-1)}`:`public/${url.pathname}`);
  if((url.pathname.endsWith('.woff2')||url.pathname.startsWith('/brands/'))&&existsSync(asset)){res.end(readFileSync(asset));return}
  if(url.pathname.startsWith(`/api/public/chat/${qr}/`)){
   const operation=url.pathname.split('/').at(-1);requests.push(operation);
   let raw='';for await(const part of req)raw+=part;
   const data={...(raw?JSON.parse(raw):{}),...seed.bound};
   const response=await fetch(seed.apiUrl+'/internal/web-chat/'+operation,{method:'POST',headers:{'Content-Type':'application/json','X-Fudia-Concierge-Key':seed.key,'X-Fudia-Live-Sources':req.headers['x-fudia-live-sources']??''},body:JSON.stringify(data)});
   res.statusCode=response.status;res.setHeader('Content-Type','application/json');
   response.headers.forEach((value,name)=>{if(name.startsWith('x-fudia-live-'))res.setHeader(name,value)});
   if(operation==='session'&&response.ok){res.end('{"ready":true}');return}
   res.end(Buffer.from(await response.arrayBuffer()));return;
  }
  res.setHeader('Content-Type','text/html');res.end(`<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/fixture.js"></script></html>`);
 }catch(error){errors.push(String(error));res.writeHead(500);res.end('{}')}
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));let browser;
const control=async operation=>{
 const response=await fetch(seed.apiUrl+'/test/'+operation,{method:'POST',headers:{'X-Fudia-Concierge-Key':seed.key}});
 assert.equal(response.status,200,await response.text().then(text=>response.ok?'':text));
 return response;
};
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
 const context=await browser.newContext({viewport:{width:390,height:900}}),page=await context.newPage();
 page.on('pageerror',error=>errors.push(error.message));
 await page.goto(`http://127.0.0.1:${server.address().port}`);await expect(page.getByRole('log',{name:'Conversación'})).toBeVisible({timeout:30000});
 await page.waitForFunction(()=>window.chatProof?.ready(),{},{timeout:45000});
 const reads=()=>requests.filter(operation=>['state','menu','tracking'].includes(operation)).length;
 const initial=reads();console.log(JSON.stringify({initialOperations:requests}));assert.equal(initial,1);
 if(cloud){
  await expect(page.getByRole('log')).toContainText('bienven',{ignoreCase:true,timeout:45000});
  const before=reads();await context.setOffline(true);await page.waitForTimeout(500);await context.setOffline(false);await page.waitForTimeout(1500);
  assert.equal(reads(),before,'la reconexión cloud no relee el chat');
  const transcript=await page.evaluate(qr=>window.chatProof.client.getQueryData(['web-chat',qr])?.messages,qr);assert.ok(transcript?.length);
  await page.reload();await expect(page.getByRole('log')).toContainText(transcript.at(-1).text.split('\n')[0],{timeout:30000});
  const restored=await page.evaluate(qr=>window.chatProof.client.getQueryData(['web-chat',qr])?.messages,qr);
  const stable=messages=>messages.map(({id,role,text})=>({id,role,text}));
  assert.deepEqual(stable(restored),stable(transcript),'la recarga conserva el historial completo sin duplicar mensajes');
  assert.equal(reads(),before+1);assert.deepEqual(errors,[]);await page.evaluate(()=>window.chatProof.close());await page.waitForFunction(()=>window.chatProof.apps()===0);
  console.log(JSON.stringify({cloudChat:true,passed:true,realRedis:true,realCloudTasks:true,realFirestore:true,historyRecoveredOnReload:true,readsOnReconnect:0,remainingFirebaseApps:0}));
 }else{
 await context.setOffline(true);await control('miss');
 await context.setOffline(false);await page.waitForFunction(()=>window.chatProof.ready(),{},{timeout:45000});
 assert.equal(reads(),initial,'reconectar no consulta el estado HTTP');
 assert.equal(await page.getByRole('log').innerText().then(text=>text.includes(seed.expected[0])),false,'la proyección retenida no inventa los hitos');
 await control('publish');
 for(const text of seed.expected)await expect(page.getByRole('log')).toContainText(text,{timeout:30000});
 const data=await page.evaluate(qr=>window.chatProof.client.getQueryData(['web-chat',qr]),qr);
 for(const text of seed.expected)assert.equal(data.messages.filter(message=>message.text===text).length,1);
 assert.equal(reads(),initial,'los tres hitos llegan por Firestore sin GET/POST adicional de estado');
 await page.reload();await expect(page.getByRole('log')).toContainText(seed.expected.at(-1),{timeout:30000});
 const reloaded=await page.evaluate(qr=>window.chatProof.client.getQueryData(['web-chat',qr]),qr);
 for(const text of seed.expected)assert.equal(reloaded.messages.filter(message=>message.text===text).length,1,'el historial Redis recuperado tampoco duplica después de recargar');
 assert.equal(reads(),initial+1,'la recarga explícita hace una carga inicial');
 assert.deepEqual(errors,[]);await page.evaluate(()=>window.chatProof.close());
 await page.waitForFunction(()=>window.chatProof.apps()===0);
 console.log(JSON.stringify({passed:true,redis:true,workerRestart:true,lostOutboundAck:true,milestones:3,duplicateBubbles:0,readsOnReconnect:0,readsOnProjectionRecovery:0,historyRecoveredOnReload:true,remainingFirebaseApps:0,transport:'real Redis/API/React/SDK + Firestore/Auth emulators; Tasks/IAM simulated'}));
 }
}catch(error){console.error(String(error));throw error}
finally{await browser?.close();await new Promise(done=>server.close(done))}
