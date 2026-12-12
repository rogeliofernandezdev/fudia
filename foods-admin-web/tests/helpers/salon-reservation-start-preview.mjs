// Isolated browser regression for SalonManager; no business API or database.
// node tests/helpers/salon-reservation-start-preview.mjs
import {build} from 'esbuild';
import {readFileSync,readdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import assert from 'node:assert/strict';
import {chromium,expect} from '@playwright/test';
const root=process.cwd();
const bundle=await build({bundle:true,write:false,outfile:'preview.js',platform:'browser',jsx:'automatic',alias:{'@':resolve(root,'src')},define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},stdin:{resolveDir:root,loader:'tsx',contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {useQuery,QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {SalonManager} from './src/modules/operations/salon/presentation/salon-manager';
 import {ReservationCalendar} from './src/modules/operations/reservations/presentation/reservation-calendar';
 import {apiFetch} from './src/shared/api/client';
 function CalendarPreview(){
  const list=useQuery({queryKey:['qa-reservations'],queryFn:()=>apiFetch('reservations'),meta:{live:['reservations']}});
  return <ReservationCalendar items={list.data?.items??[]} clock={{observedAt:list.data?.observedAt,receivedAt:list.dataUpdatedAt}} mode="day" anchor="2030-12-07" timeZone="America/Lima" country="PE" loading={list.isLoading} fetching={list.isFetching} filtered={false} onRetry={()=>list.refetch()} onMode={()=>{}} onAnchor={()=>{}} onOpen={()=>{}}/>;
 }
 import {LiveUpdates} from './src/shared/live/live-updates';
 import {liveRefetchInterval} from './src/shared/live/live-state';
 import {bindLiveQueries,applyLiveResponse,setLiveResponseConnection} from './src/shared/live/live-responses';
 const client=new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false,refetchInterval:liveRefetchInterval}}});bindLiveQueries(client);setLiveResponseConnection('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',true);
 window.deliverSalon=packets=>{for(const packet of packets)applyLiveResponse('aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa',packet.id,packet.data);window.salonLive.events.change(JSON.stringify({topics:['reservations']}))};
 createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><LiveUpdates/><SalonManager/><CalendarPreview/></QueryClientProvider>);
 `},plugins:[{name:'qa-context',setup(builder){
 builder.onResolve({filter:/^@\/providers(?:\/.*)?$/},()=>({path:'providers',namespace:'qa'}));
 builder.onResolve({filter:/^@\/design-system$/},()=>({path:'design',namespace:'qa'}));
 builder.onResolve({filter:/live-channel$/},()=>({path:'channel',namespace:'qa'}));
 builder.onResolve({filter:/^next\/navigation$/},()=>({path:'navigation',namespace:'qa'}));
 builder.onResolve({filter:/^next\/link$/},()=>({path:'link',namespace:'qa'}));
 builder.onResolve({filter:/\/(comanda-view|order-detail-dialog)$/},()=>({path:'dialogs',namespace:'qa'}));
 builder.onLoad({filter:/.*/,namespace:'qa'},({path})=>({resolveDir:root,loader:'tsx',contents:{
  channel:`export const openLiveChannel=(_url,options)=>{window.salonLive=options;queueMicrotask(()=>options.onConnected(true));return()=>{}};`,
  providers:`export const useFeedback=()=>({notify:()=>{}});export const useMoney=()=>value=>'S/ '+Number(value).toFixed(2);export const useSession=()=>({user:{id:'qa-user'},organization:{id:'qa-company'},location:{id:'qa-location',country:'PE',timezone:'America/Lima'},can:()=>true});`,
  navigation:`export const useRouter=()=>({replace:()=>{}});export const usePathname=()=>'/dining-room';`,
  link:`export default function Link({children,...props}){return <a {...props}>{children}</a>}`,
  dialogs:`export const ComandaView=()=>null;export const OrderDetailContent=()=>null;export const OrderDetailSkeleton=()=>null;export const orderDetailTitleId='order-detail';`,
  design:['page-header','icons','icon-tile','skeleton','states','modal','dialog','confirm-dialog','form-controls','search-field','tabs'].map(name=>`export * from './src/design-system/${name}'`).join(';'),
 }[path]}));
 }}]});
const script=bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
const css=readdirSync(resolve(root,'.next/static/css')).filter(file=>file.endsWith('.css')).map(file=>readFileSync(resolve(root,'.next/static/css',file),'utf8')).join('\n')+'\n'+bundle.outputFiles.find(file=>file.path.endsWith('.css')).text;
let floorCalls=0,cancelled=false,version=1;
const models=new Map();
const initial=Date.parse('2030-12-08T03:09:55Z'),start=Date.parse('2030-12-08T03:10:00Z'),end=start+60000;
let now=initial;
function dto(path){
 if(path.endsWith('/floor')){const reserved=!cancelled&&now>=start&&now<end;return {observedAt:new Date(now).toISOString(),items:[8,9].map(id=>({id:'table-'+id,name:String(id),zone:'Salón',seats:4,order:null,...(reserved?{reservation:{id:'reservation-'+id,customerName:id===8?'Ana Pérez':'Rosa Quispe',startsAt:new Date(start).toISOString(),endsAt:new Date(start+90*60000).toISOString(),toleranceMinutes:1,status:'confirmed'}}:{})}))}}
 return {observedAt:new Date(now).toISOString(),items:[{id:'calendar-8',customerName:'Ana Pérez',tableName:'Mesa 8',guests:2,startsAt:new Date(start).toISOString(),durationMinutes:90,toleranceMinutes:1,status:cancelled?'cancelled':'pending',canEdit:true}]};
}
async function deliver(page){await page.evaluate(packets=>window.deliverSalon(packets),[...models].map(([source,id])=>({id,data:{source:source.replace('/api/','/v1/'),version:String(++version),status:200,topics:['reservations'],payload:JSON.stringify(dto(source))}})))}
const server=createServer((req,res)=>{
 const path=new URL(req.url,'http://localhost').pathname;
 if(path==='/api/admin/reservations'||path==='/api/admin/orders/floor'){
  const id=path.endsWith('/floor')?'00000000-0000-4000-8000-000000000001':'00000000-0000-4000-8000-000000000002';models.set(path,id);
  if(path.endsWith('/floor'))floorCalls++;
  res.setHeader('content-type','application/json');res.setHeader('X-Fudia-Live-UID','aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa');res.setHeader('X-Fudia-Live-Source',id);res.setHeader('X-Fudia-Live-Version',String(++version));res.end(JSON.stringify(dto(path)));return;
 }
 if(path==='/preview.js'){res.setHeader('content-type','text/javascript');res.end(script);return;}
 if(path.endsWith('.woff2')){res.setHeader('content-type','font/woff2');res.end(readFileSync(resolve(root,'.next/static/media',path.split('/').at(-1))));return;}
 if(path.startsWith('/api/')){res.statusCode=404;res.end('{}');return;}
 res.setHeader('content-type','text/html; charset=utf-8');res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}main{max-width:1440px;margin:auto;padding:16px}</style></head><body><main id="root"></main><script src="/preview.js"></script></body></html>`);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin=`http://127.0.0.1:${server.address().port}`;
let browser;
async function flush(page){for(let i=0;i<10;i++){await page.clock.runFor(1);await page.waitForTimeout(20)}}
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
 for(const width of [1440,390])for(const skew of (process.argv.includes('--clock-skew')?[240000,-240000]:[0])){
  now=initial;cancelled=false;const baseline=floorCalls;
  const context=await browser.newContext({viewport:{width,height:844},timezoneId:'Asia/Tokyo'});
  const page=await context.newPage(),errors=[],requests=[];
  page.on('pageerror',error=>errors.push(error.message));page.on('request',request=>{if(request.url().includes('/api/'))requests.push(request.url())});
  await page.clock.install({time:new Date(initial+skew)});await page.clock.pauseAt(new Date(initial+skew));
  const loaded=page.waitForResponse(response=>response.url().endsWith('/orders/floor'));await page.goto(origin);await loaded;await flush(page);await page.getByRole('button',{name:'Mesa 8, libre',exact:true}).waitFor();

  const calendar=page.locator('.reservation-calendar-event').filter({hasText:'Ana Pérez'});await calendar.waitFor();assert.doesNotMatch(await calendar.innerText(),/Tolerancia:/,'el calendario no adelanta el inicio');
  await page.waitForTimeout(200);assert.equal(floorCalls-baseline,1,'una carga inicial sin duplicado al conectar Firestore');
  now=start-1;await page.clock.runFor(3990);assert.equal(floorCalls-baseline,1);
  now=start+1000;await page.clock.runFor(2000);await deliver(page);await flush(page);
  const reserved=page.getByRole('button',{name:/Mesa 8, reserva de Ana Pérez/});await reserved.waitFor();
  assert.equal(await reserved.isDisabled(),true);assert.equal(floorCalls-baseline,1,'el DTO actualiza dos reservas sin GET');
  assert.match(await reserved.locator('.salon-table-countdown').textContent(),/^0:5[0-9]$/);
  assert.match(await calendar.innerText(),/Tolerancia: 0:5[0-9]/,'calendario y Salón usan la misma hora');
  const before=await reserved.locator('.salon-table-countdown').textContent();now+=5000;await page.clock.runFor(5000);assert.notEqual(await reserved.locator('.salon-table-countdown').textContent(),before);assert.equal(floorCalls-baseline,1,'contador local sin red');
  now=end+1000;await page.clock.runFor(55000);await deliver(page);await flush(page);await page.getByRole('button',{name:'Mesa 8, libre',exact:true}).waitFor();
  await page.waitForTimeout(200);assert.equal(floorCalls-baseline,1,'el vencimiento llega por DTO');
  assert.equal(await page.getByRole('button',{name:'Mesa 9, libre',exact:true}).isEnabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.equal(requests.filter(url=>url.endsWith('/events')).length,0);assert.deepEqual(errors,[]);
  await context.close();console.log(width+'px, desfase '+skew+'ms: 22:09 → 22:10, dos mesas bloqueadas, contador y fin; 1 lectura inicial, DTO Firestore sin GET.');
 }
 const skew=240000;now=initial;cancelled=false;
 const page=await browser.newPage({viewport:{width:390,height:844}});
 await page.clock.install({time:new Date(initial+skew)});await page.clock.pauseAt(new Date(initial+skew));
 const loaded=page.waitForResponse(response=>response.url().endsWith('/orders/floor'));await page.goto(origin);await loaded;await flush(page);await page.getByRole('button',{name:'Mesa 8, libre',exact:true}).waitFor();await page.waitForTimeout(200);
 const baseline=floorCalls;
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>true});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'hidden'});document.dispatchEvent(new Event('visibilitychange'))});
 now=start+1000;await page.clock.runFor(5990);await deliver(page);assert.equal(floorCalls,baseline,'sin consultas con la pestaña oculta');
 await page.evaluate(()=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>false});Object.defineProperty(document,'visibilityState',{configurable:true,get:()=>'visible'});document.dispatchEvent(new Event('visibilitychange'))});
 await flush(page);await page.getByRole('button',{name:/Mesa 8, reserva de Ana Pérez/}).waitFor();await page.waitForTimeout(200);assert.equal(floorCalls,baseline,'se aplica el DTO al volver sin GET');await page.close();
 now=initial;cancelled=false;
 const cancelPage=await browser.newPage();await cancelPage.clock.install({time:new Date(initial)});await cancelPage.clock.pauseAt(new Date(initial));
 const cancelLoaded=cancelPage.waitForResponse(response=>response.url().endsWith('/orders/floor'));await cancelPage.goto(origin);await cancelLoaded;await flush(cancelPage);await cancelPage.getByRole('button',{name:'Mesa 8, libre',exact:true}).waitFor();await cancelPage.waitForTimeout(200);
 const beforeCancel=floorCalls;cancelled=true;await deliver(cancelPage);
 await expect.poll(async()=>floorCalls).toBe(beforeCancel);
 await flush(cancelPage);now=start+1000;await cancelPage.clock.runFor(5990);await cancelPage.waitForTimeout(200);assert.equal(floorCalls,beforeCancel,'cancelar por Firestore no arma una lectura por horario');await cancelPage.close();
 console.log('Pestaña oculta, retorno y cancelación por Firestore: sin consultas duplicadas.');
}catch(error){console.error(error);process.exitCode=1}
finally{if(browser)await browser.close();await new Promise(done=>server.close(done))}
