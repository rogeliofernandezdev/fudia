// Isolated browser regression for SalonManager; no business API or database.
// node tests/helpers/salon-date-preview.mjs
import {build} from 'esbuild';
import {readFileSync,readdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {chromium} from '@playwright/test';
const root=process.cwd();
const bundle=await build({bundle:true,write:false,outfile:'preview.js',platform:'browser',jsx:'automatic',alias:{'@':resolve(root,'src')},define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},stdin:{resolveDir:root,loader:'tsx',contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {SalonManager} from './src/modules/operations/salon/presentation/salon-manager';
 import {LiveUpdates} from './src/shared/live/live-updates';
 import {liveRefetchInterval} from './src/shared/live/live-state';
 createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false,refetchInterval:liveRefetchInterval}}})}><LiveUpdates/><SalonManager/></QueryClientProvider>);
 `},plugins:[{name:'qa-context',setup(builder){
 builder.onResolve({filter:/^@\/providers(?:\/.*)?$/},()=>({path:'providers',namespace:'qa'}));
 builder.onResolve({filter:/^@\/design-system$/},()=>({path:'design',namespace:'qa'}));
 builder.onResolve({filter:/^next\/navigation$/},()=>({path:'navigation',namespace:'qa'}));
 builder.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'qa'}));
 builder.onResolve({filter:/\/(comanda-view|order-detail-dialog)$/},()=>({path:'dialogs',namespace:'qa'}));
 builder.onLoad({filter:/.*/,namespace:'qa'},({path})=>({resolveDir:root,loader:'tsx',contents:{
  providers:`export const useFeedback=()=>({notify:()=>{}});export const useMoney=()=>value=>'S/ '+Number(value).toFixed(2);export const useSession=()=>({user:{id:'qa-user'},organization:{id:'qa-company'},location:{id:'qa-location',country:'PE',timezone:'America/Lima'},can:()=>true});`,
  navigation:`export const useRouter=()=>({replace:()=>{}});export const usePathname=()=>'/dining-room';`,
  link:`export default function Link({children,...props}){return <a {...props}>{children}</a>}`,
  dialogs:`export const ComandaView=()=>null;export const OrderDetailContent=()=>null;export const OrderDetailSkeleton=()=>null;export const orderDetailTitleId='order-detail';`,
  design:['page-header','icons','icon-tile','skeleton','states','modal','dialog','confirm-dialog','form-controls','search-field'].map(name=>`export * from './src/design-system/${name}'`).join(';'),
 }[path]}));
 }}]});
const script=bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
const css=readdirSync(resolve(root,'.next/static/css')).filter(file=>file.endsWith('.css')).map(file=>readFileSync(resolve(root,'.next/static/css',file),'utf8')).join('\n')+'\n'+bundle.outputFiles.find(file=>file.path.endsWith('.css')).text;
const streams=new Set();let floorCalls=0,startsAt='2030-12-07T18:00:00+00';
const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/api/admin/events'){
  res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'});res.write('event: ready\ndata: {}\n\n');streams.add(res);req.on('close',()=>streams.delete(res));return;
 }
 if(path==='/api/admin/orders/floor'){
  floorCalls++;res.setHeader('content-type','application/json');res.end(JSON.stringify({items:[
   {id:'table-1',name:'01',zone:'Salón',seats:4,order:null,reservation:{id:'qa-reservation',customerName:'Ana Pérez',startsAt,endsAt:'2030-12-07T19:30:00+00',toleranceMinutes:15,status:'confirmed'}},
   {id:'table-2',name:'02',zone:'Salón',seats:4,order:null},
  ]}));return;
 }
 if(path==='/preview.js'){res.setHeader('content-type','text/javascript');res.end(script);return;}
 if(path.endsWith('.woff2')){res.setHeader('content-type','font/woff2');res.end(readFileSync(resolve(root,'.next/static/media',path.split('/').at(-1))));return;}
 if(path.startsWith('/api/')){res.statusCode=404;res.end('{}');return;}
 res.setHeader('content-type','text/html; charset=utf-8');res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}main{max-width:1440px;margin:auto;padding:16px}</style></head><body><main id="root"></main><script src="/preview.js"></script></body></html>`);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin=`http://127.0.0.1:${server.address().port}`;
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
 const desktop=await browser.newContext({viewport:{width:1440,height:900},timezoneId:'America/Lima'});
 const separate=await browser.newContext({viewport:{width:390,height:844},timezoneId:'Asia/Tokyo'});
 const pages=[],errors=[];
 for(const context of [desktop,desktop,desktop,separate]){
  const page=await context.newPage();pages.push(page);page.on('pageerror',error=>errors.push(error.message));
  await page.clock.setFixedTime(new Date('2030-12-07T17:59:00Z'));
  const requests=[];page.on('request',request=>{if(request.url().includes('/api/admin/'))requests.push(request.url())});
  await page.goto(origin);
  const reserved=page.getByRole('button',{name:/reserva de Ana Pérez/});await reserved.waitFor();
  assert.equal(await reserved.isDisabled(),true);
  assert.match(await reserved.getAttribute('aria-label'),/espera hasta las 1:15 p\. m\./);
  assert.equal(await page.getByRole('button',{name:'Mesa 02, libre',exact:true}).isEnabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.waitForTimeout(300);
  assert.equal(requests.filter(url=>url.endsWith('/orders/floor')).length,1,'una lectura por pestaña, sin duplicado al conectar SSE');
  assert.equal(requests.filter(url=>url.endsWith('/events')).length,1,'un canal en vivo por pestaña');
 }
 assert.equal(floorCalls,4,'cuatro cargas independientes');
 startsAt='invalida';
 await pages[3].reload();await pages[3].getByRole('button',{name:/espera hasta las —/}).waitFor();
 assert.equal(await pages[3].getByRole('button',{name:/reserva de Ana Pérez/}).isDisabled(),true);
 assert.deepEqual(errors,[]);
 console.log('OK: tres pestañas + contexto aislado, 1440/390 px, zona Lima/Tokio, sin errores, una lectura y un SSE por pestaña; fecha inválida conserva reserva.');
}catch(error){console.error(error);process.exitCode=1}
finally{if(browser)await browser.close();for(const stream of streams)stream.end();await new Promise(done=>server.close(done))}
