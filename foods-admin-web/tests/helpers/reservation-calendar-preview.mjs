// Calendario y formulario reales con HTTP ilustrativo; no accede a datos del restaurante.
import {build} from "esbuild";
import {readFileSync,readdirSync,mkdirSync} from "node:fs";
import {createServer} from "node:http";
import {resolve} from "node:path";
import {createRequire} from "node:module";
import assert from "node:assert/strict";

const root=process.cwd(),output=resolve(root,".cache/reservation-calendar-preview");
mkdirSync(output,{recursive:true});
const bundle=await build({bundle:true,write:false,outfile:"preview.js",platform:"browser",jsx:"automatic",alias:{"@":resolve(root,"src")},define:{"process.env.NODE_ENV":'"production"',"process.env":'{}'},stdin:{resolveDir:root,loader:"tsx",contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {ReservationsPage} from './src/modules/operations/reservations/presentation/reservations-page';
 import {FeedbackProvider} from './src/providers/feedback-provider';
 import {LiveUpdates} from './src/shared/live/live-updates';
 import {liveRefetchInterval} from './src/shared/live/live-state';
 createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false,refetchInterval:liveRefetchInterval}}})}><FeedbackProvider><LiveUpdates/><ReservationsPage/></FeedbackProvider></QueryClientProvider>);
 `},plugins:[{name:"qa-context",setup(builder){
 builder.onResolve({filter:/^@\/providers(?:\/.*)?$/},()=>({path:"providers",namespace:"qa"}));
 builder.onResolve({filter:/^@\/design-system$/},()=>({path:"design",namespace:"qa"}));
 builder.onLoad({filter:/.*/,namespace:"qa"},({path})=>({resolveDir:root,loader:"tsx",contents:path==="providers"?`
 export {useFeedback} from './src/providers/feedback-provider';
 export const useMoney=()=>value=>'S/ '+Number(value).toFixed(2);
 export const useSession=()=>({user:{id:'qa-user'},organization:{id:'qa-company'},location:{id:'qa-location',country:'PE',timezone:new URLSearchParams(location.search).get('tz')||'America/Lima'},can:permission=>permission==='reservations.read'||!location.search.includes('readonly')});
 `:["page-header","icons","icon-tile","summary-tiles","detail-view","tabs","skeleton","states","modal","dialog","confirm-dialog","form-field","form-controls","form-section","search-field","data-table","document-button"].map(name=>`export * from './src/design-system/${name}'`).join(';')}));
 }}]});
const script=bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
const compiled=readdirSync(resolve(root,".next/static/css")).filter(file=>file.endsWith('.css')).map(file=>readFileSync(resolve(root,'.next/static/css',file),'utf8')).join('\n').replaceAll('.reservation-calendar','.previous-reservation-calendar');
const css=compiled+'\n'+bundle.outputFiles.find(file=>file.path.endsWith('.css')).text;
const calls=[],streams=new Set();
const server=createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/api/admin/events'){
  res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'});res.write('event: ready\ndata: {}\n\n');streams.add(res);req.on('close',()=>streams.delete(res));return;
 }
 if(url.pathname==='/api/admin/reservations'||url.pathname==='/api/admin/tables'){
  calls.push({method:req.method,url:url.pathname+url.search});res.setHeader('content-type','application/json');
  if(req.method==='POST'){let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{calls.at(-1).body=JSON.parse(body);res.end(JSON.stringify({id:'qa-reservation',...JSON.parse(body)}))});return;}
  const mode=req.headers['x-qa-mode'];
  if(mode==='loading')return;
  if(mode==='error'){res.statusCode=503;res.end(JSON.stringify({message:'No pudimos conectar con el servidor de prueba.'}));return;}
  res.end(JSON.stringify({items:[],total:0,page:1,pageSize:100,defaultToleranceMinutes:15,defaultDepositAmount:'0.00'}));return;
 }
 if(url.pathname==='/preview.js'){res.setHeader('content-type','text/javascript');res.end(script);return;}
 if(url.pathname.endsWith('.woff2')){res.setHeader('content-type','font/woff2');res.end(readFileSync(resolve(root,'.next/static/media',url.pathname.split('/').at(-1))));return;}
 res.setHeader('content-type','text/html; charset=utf-8');res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}main{max-width:1440px;margin:auto;padding:16px}</style></head><body><main id="root"></main><script src="/preview.js"></script></body></html>`);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin=`http://127.0.0.1:${server.address().port}`;
const require=createRequire(import.meta.url),{chromium}=require(process.env.FOODS_PLAYWRIGHT_PATH||'playwright');
let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
 for(const width of process.argv.includes('--remaining')?[]:[1440,390]){
  const context=await browser.newContext({viewport:{width,height:844},timezoneId:'Asia/Tokyo',reducedMotion:'reduce'});
  const page=await context.newPage(),errors=[];page.setDefaultTimeout(15000);page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});page.on('console',message=>{if(message.type()==='error')console.error(message.text())});
  await page.clock.setFixedTime(new Date('2030-12-07T17:30:00Z'));
  const start=calls.length;await page.goto(origin);await page.getByRole('tab',{name:'Semana',exact:true}).waitFor();
  const grid=page.getByRole('table',{name:width===1440?'Reservas de la semana por hora':'Reservas del día por hora'});
  await grid.waitFor();assert.equal(await grid.getByRole('rowheader').count(),24);
  assert.equal(await grid.getByRole('rowheader',{name:'00:00',exact:true}).count(),1);
  assert.equal(await grid.getByRole('rowheader',{name:'23:00',exact:true}).count(),1);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  assert.ok(await grid.evaluate(el=>el.scrollTop>0),'empieza cerca de la hora local');
  assert.equal(await page.getByRole('button',{name:'Nueva reserva',exact:true}).count(),0);
  const available=grid.locator('.reservation-calendar-create:enabled').first();
  const unavailable=grid.locator('.reservation-calendar-create:disabled').first();
  assert.equal(await available.textContent(),'','las horas libres no repiten texto ni icono');
  assert.equal(await available.evaluate(el=>getComputedStyle(el.parentElement).backgroundColor),'rgb(255, 255, 255)');
  assert.notEqual(await unavailable.evaluate(el=>getComputedStyle(el.parentElement).backgroundColor),'rgb(255, 255, 255)');
  assert.equal(await unavailable.textContent(),'','las horas bloqueadas se reconocen por el gris');
  assert.ok(await available.evaluate(el=>el.getBoundingClientRect().height>=44&&el.getBoundingClientRect().width>=44));
  await unavailable.dispatchEvent('click');assert.equal(await page.getByRole('dialog').count(),0,'una hora bloqueada nunca abre el formulario');
  await page.screenshot({path:resolve(output,`week-${width}.png`)});
  const selected=grid.getByRole('button',{name:/Registrar reserva el .*7 de diciembre de 2030 a las 13:00/});
  assert.equal(await grid.getByRole('button',{name:/Registrar reserva el .*7 de diciembre de 2030 a las 12:00/}).count(),0);
  await selected.click();const dialog=page.getByRole('dialog',{name:'Nueva reserva'});await dialog.waitFor();
  assert.equal(await dialog.locator('input[name=date]').inputValue(),'2030-12-07');
  assert.equal(await dialog.locator('input[name=time]').inputValue(),'13:00');
  assert.equal(calls.slice(start).filter(call=>call.method==='GET'&&call.url.startsWith('/api/admin/reservations')).length,1,'una lectura del período, sin duplicar al conectar SSE');
  assert.equal(calls.slice(start).filter(call=>call.url.startsWith('/api/admin/tables')).length,1,'un catálogo al abrir el formulario');
  await page.screenshot({path:resolve(output,`form-${width}.png`)});
  await dialog.locator('input[name=customerName]').fill('Ana de prueba');await dialog.getByRole('button',{name:'Guardar',exact:true}).click();
  await page.getByText('Reserva guardada',{exact:true}).waitFor();
  const saved=calls.slice(start).find(call=>call.method==='POST').body;assert.equal(saved.startsAt,'2030-12-07T18:00:00.000Z','envío en zona del local aunque el navegador esté en Tokio');
  assert.equal(saved.customerName,'Ana de prueba');
  assert.deepEqual(errors,[]);await context.close();console.log(`${width}px: 24 horas, precarga, guardado y red correctos`);
 }
 const page=await browser.newPage({viewport:{width:390,height:844}});await page.clock.setFixedTime(new Date('2030-12-07T17:30:00Z'));await page.goto(origin);
 const start=calls.length;
 await page.getByRole('group',{name:'Día de la semana'}).getByRole('button',{name:/8 de diciembre/}).click();
 const mobile=page.locator('.reservation-calendar-mobile-agenda');await mobile.getByRole('button',{name:/8 de diciembre de 2030 a las 15:00/}).click();
 assert.equal(await page.locator('input[name=date]').inputValue(),'2030-12-08');assert.equal(await page.locator('input[name=time]').inputValue(),'15:00');
 assert.equal(calls.slice(start).filter(call=>call.url.startsWith('/api/admin/reservations')).length,0,'cambiar día móvil usa el lote cargado');
 await page.getByRole('button',{name:'Cancelar',exact:true}).click();
 await page.getByRole('tab',{name:'Mes',exact:true}).click();await page.locator('.reservation-calendar-month').waitFor();
 const monthStart=calls.length;await page.getByRole('button',{name:'domingo, 8 de diciembre de 2030, 0 reservas, ver horarios',exact:true}).click();
 assert.equal(await page.getByRole('dialog').count(),0,'el mes pide elegir hora antes de abrir el formulario');
 await page.locator('.reservation-calendar-month-agenda').getByRole('button',{name:/8 de diciembre de 2030 a las 16:00/}).click();
 assert.equal(await page.locator('input[name=date]').inputValue(),'2030-12-08');assert.equal(await page.locator('input[name=time]').inputValue(),'16:00');
 assert.equal(calls.slice(monthStart).filter(call=>call.url.startsWith('/api/admin/reservations')).length,0);
 await page.close();
 for(const mode of ['readonly','error','loading']){
  const page=await browser.newPage({viewport:{width:390,height:844},extraHTTPHeaders:{'x-qa-mode':mode}});await page.goto(origin+'/?'+mode);
  if(mode==='readonly'){await page.getByRole('table',{name:'Reservas del día por hora'}).waitFor();assert.equal(await page.getByRole('button',{name:/Registrar reserva/}).count(),0);}
  if(mode==='error')await page.getByRole('button',{name:'Reintentar',exact:true}).waitFor();
  if(mode==='loading')await page.getByRole('status',{name:'Cargando calendario de reservas'}).waitFor();
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await page.screenshot({path:resolve(output,`${mode}-390.png`)});await page.close();
 }
 console.log('Móvil/mes: selección sin reconsultas; lectura, error y skeleton correctos');
}finally{await browser?.close();for(const stream of streams)stream.end();await new Promise(done=>server.close(done));}
