// Browser verification with the real page/components and an isolated HTTP fixture.
import {build} from 'esbuild';
import {readFileSync,readdirSync,mkdirSync} from 'node:fs';
import {createServer} from 'node:http';
import {resolve} from 'node:path';
import {createRequire} from 'node:module';
import assert from 'node:assert/strict';

const root=process.cwd(),output=resolve(root,'.cache/reservation-availability-preview');
mkdirSync(output,{recursive:true});
const bundle=await build({bundle:true,write:false,outfile:'preview.js',platform:'browser',jsx:'automatic',alias:{'@':resolve(root,'src')},define:{'process.env.NODE_ENV':'"production"','process.env':'{}'},stdin:{resolveDir:root,loader:'tsx',contents:`
 import React from 'react';import {createRoot} from 'react-dom/client';
 import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
 import {ReservationsPage} from './src/modules/operations/reservations/presentation/reservations-page';
 import {FeedbackProvider} from './src/providers/feedback-provider';
 import {LiveUpdates} from './src/shared/live/live-updates';
 import {liveRefetchInterval} from './src/shared/live/live-state';
 createRoot(document.getElementById('root')).render(<QueryClientProvider client={new QueryClient({defaultOptions:{queries:{retry:false,refetchInterval:liveRefetchInterval}}})}><FeedbackProvider><LiveUpdates/><ReservationsPage/></FeedbackProvider></QueryClientProvider>);
 `},plugins:[{name:'qa-context',setup(builder){
 builder.onResolve({filter:/^@\/providers(?:\/.*)?$/},()=>({path:'providers',namespace:'qa'}));
 builder.onResolve({filter:/^@\/design-system$/},()=>({path:'design',namespace:'qa'}));
 builder.onLoad({filter:/.*/,namespace:'qa'},({path})=>({resolveDir:root,loader:'tsx',contents:path==='providers'?`
 export {useFeedback} from './src/providers/feedback-provider';
 export const useMoney=()=>value=>'S/ '+Number(value).toFixed(2);
 export const useSession=()=>({user:{id:'qa-user'},organization:{id:'qa-company'},location:{id:'qa-location',country:'PE',timezone:'America/Lima'},can:()=>true});
 `:['page-header','icons','icon-tile','summary-tiles','detail-view','tabs','skeleton','states','modal','dialog','confirm-dialog','form-field','form-controls','form-section','search-field','data-table','document-button'].map(name=>`export * from './src/design-system/${name}'`).join(';')}));
 }}]});
const script=bundle.outputFiles.find(file=>file.path.endsWith('.js')).text;
const compiled=readdirSync(resolve(root,'.next/static/css')).filter(file=>file.endsWith('.css')).map(file=>readFileSync(resolve(root,'.next/static/css',file),'utf8')).join('\n');
const css=compiled+'\n'+bundle.outputFiles.find(file=>file.path.endsWith('.css')).text;
const calls=[],streams=new Set();let availabilityMode='normal';
const reservation={id:'qa-reservation',customerName:'Ana Pérez',customerPhone:'999999999',startsAt:'2030-12-07T18:00:00+00',guests:2,durationMinutes:60,toleranceMinutes:15,tableId:'table-1',tableName:'Mesa 1',tableSeats:4,status:'confirmed',canEdit:true,depositAmount:'0.00',depositStatus:'none',depositMethodName:'',depositDocument:'',expired:false,notes:'',createdAt:'2030-12-06T15:00:00Z'};
const server=createServer((req,res)=>{
 const url=new URL(req.url,'http://localhost');
 if(url.pathname==='/api/admin/events'){
  res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'});res.write('event: ready\ndata: {}\n\n');streams.add(res);req.on('close',()=>streams.delete(res));return;
 }
 if(url.pathname.startsWith('/api/admin/')){
  calls.push({method:req.method,url:url.pathname+url.search});res.setHeader('content-type','application/json');
  if(url.pathname==='/api/admin/reservations/availability'){
   if(availabilityMode==='error'){res.statusCode=503;res.end(JSON.stringify({message:'No pudimos comprobar las mesas.'}));return;}
   const start=Date.parse(url.searchParams.get('startsAt')),end=start+Number(url.searchParams.get('durationMinutes'))*60000;
   const conflict=start<Date.parse('2030-12-08T14:00:00Z')&&end>Date.parse('2030-12-08T13:00:00Z');
   res.end(JSON.stringify({items:availabilityMode==='empty'?[]:[{id:'table-1',name:'Mesa 1',seats:4,available:!conflict&&Number(url.searchParams.get('guests'))<=4}]}));return;
  }
  if(req.method==='POST'){
   let body='';req.on('data',chunk=>body+=chunk);req.on('end',()=>{calls.at(-1).body=JSON.parse(body);res.end(JSON.stringify({...reservation,...JSON.parse(body)}))});return;
  }
  res.end(JSON.stringify({items:[reservation],total:1,page:1,pageSize:1,defaultToleranceMinutes:15,defaultDepositAmount:'0.00'}));return;
 }
 if(url.pathname==='/preview.js'){res.setHeader('content-type','text/javascript');res.end(script);return;}
 if(url.pathname.endsWith('.woff2')){res.setHeader('content-type','font/woff2');res.end(readFileSync(resolve(root,'.next/static/media',url.pathname.split('/').at(-1))));return;}
 res.setHeader('content-type','text/html; charset=utf-8');res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}main{max-width:1440px;margin:auto;padding:16px}</style></head><body><main id="root"></main><script src="/preview.js"></script></body></html>`);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const origin=`http://127.0.0.1:${server.address().port}`;
const require=createRequire(import.meta.url),{chromium}=require(process.env.FOODS_PLAYWRIGHT_PATH||'@playwright/test');let browser;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
 for(const width of process.argv.includes('--clock-only')?[]:[1440,390]){
  availabilityMode='normal';
  const context=await browser.newContext({viewport:{width,height:844},timezoneId:'Asia/Tokyo',reducedMotion:'reduce'});
  const page=await context.newPage(),errors=[];page.on('pageerror',error=>{errors.push(error.message);console.error(error.message)});
  await page.clock.setFixedTime(new Date('2030-12-07T17:59:58Z'));
  const initial=calls.length;await page.goto(origin);
  const grid=page.getByRole('table',{name:width===1440?'Reservas de la semana por hora':'Reservas del día por hora'});
  await grid.waitFor();assert.equal(await grid.getByText(/^Tolerancia:/).count(),0);
  await page.clock.setFixedTime(new Date('2030-12-07T18:00:00Z'));await grid.getByText('Tolerancia: 15:00',{exact:true}).waitFor();
  const afterLoad=calls.length;await page.clock.setFixedTime(new Date('2030-12-07T18:00:01Z'));await grid.getByText('Tolerancia: 14:59',{exact:true}).waitFor();
  assert.equal(calls.length,afterLoad,'el reloj no hace peticiones');
  await grid.getByRole('button',{name:/Ana Pérez/}).click();
  await page.getByRole('dialog',{name:'Detalle de reserva'}).getByText('Tolerancia: 14:59',{exact:false}).waitFor();
  await page.screenshot({path:resolve(output,`countdown-${width}.png`)});
  await page.getByRole('button',{name:'Cerrar',exact:true}).click();
  await grid.getByRole('button',{name:/Registrar reserva el .*7 de diciembre de 2030 a las 14:00/}).click();
  const dialog=page.getByRole('dialog',{name:'Nueva reserva'});await dialog.waitFor();
  await dialog.locator('select[name=tableId] option[value="table-1"]').waitFor({state:'attached'});
  assert.equal(calls.slice(initial).filter(call=>call.url.startsWith('/api/admin/tables')).length,0,'sin catálogo duplicado');
  assert.equal(calls.slice(initial).filter(call=>call.url.includes('/availability')).length,1,'un batch al abrir');
  const hours=dialog.getByRole('combobox',{name:'Horas',exact:true}),minutes=dialog.getByRole('combobox',{name:'Minutos',exact:true});
  const chooseTime=async value=>{const [hour,minute]=value.split(':');await hours.selectOption(hour);await minutes.selectOption(minute)};
  assert.equal(await dialog.locator('input[name=date]').getAttribute('min'),'2030-12-07','mínimo del local aunque el navegador esté en Tokio');
  assert.equal(await hours.locator('option[value="12"]').isDisabled(),true);
  await hours.selectOption('13');
  assert.equal(await minutes.inputValue(),'05','al elegir la hora actual propone el primer minuto futuro');
  assert.equal(await minutes.locator('option[value="00"]').isDisabled(),true);
  assert.equal(await minutes.locator('option[value="05"]').isEnabled(),true);
  await chooseTime('14:00');
  await dialog.locator('input[name=date]').fill('2030-12-06');
  await dialog.getByText('Elige hoy o una fecha futura.',{exact:true}).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Guardar',exact:true}).isDisabled(),true);
  assert.equal(await hours.locator('option:not([value=""]):enabled').count(),0,'ninguna hora para un día pasado');
  await dialog.locator('input[name=date]').fill('2030-12-07');
  for(const control of [hours,minutes]){const box=await control.boundingBox();assert.ok(box.width>=44&&box.height>=44,'controles táctiles de al menos 44 px')}
  await dialog.locator('input[name=customerName]').fill('Cliente de prueba');
  await dialog.locator('select[name=tableId]').selectOption('table-1');
  const beforeChange=calls.length;
  await dialog.locator('input[name=date]').fill('2030-12-08');await chooseTime('08:30');
  await dialog.locator('input[name=durationMinutes]').fill('60');
  assert.equal(await dialog.getByRole('button',{name:'Guardar',exact:true}).isDisabled(),true,'no guarda con disponibilidad vieja');
  await dialog.getByText('La mesa no está disponible en ese horario. Elige otra mesa o cambia la hora.',{exact:true}).waitFor();
  assert.equal(await dialog.locator('select[name=tableId]').inputValue(),'table-1','la mesa seleccionada se conserva al quedar ocupada');
  assert.equal(calls.slice(beforeChange).filter(call=>call.url.includes('/availability')).length,1,'agrupa cambios');
  await dialog.getByText('La mesa no está disponible en ese horario. Elige otra mesa o cambia la hora.',{exact:true}).scrollIntoViewIfNeeded();
  await page.screenshot({path:resolve(output,`conflict-${width}.png`)});
  assert.equal(await dialog.locator('option[value="table-1"]').evaluate(option=>option.disabled),true);
  assert.equal(await dialog.getByRole('button',{name:'Guardar',exact:true}).isDisabled(),true);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
  await chooseTime('09:00');
  await page.waitForFunction(()=>!document.querySelector('select[name=tableId] option[value="table-1"]').disabled);
  assert.equal(await dialog.getByRole('button',{name:'Guardar',exact:true}).isEnabled(),true);
  await page.screenshot({path:resolve(output,`available-${width}.png`)});
  if(width===390){
   availabilityMode='error';await chooseTime('09:05');
   await dialog.getByRole('button',{name:'Reintentar',exact:true}).waitFor();
   assert.equal(await dialog.getByRole('button',{name:'Guardar',exact:true}).isDisabled(),true);
   availabilityMode='empty';await dialog.getByRole('button',{name:'Reintentar',exact:true}).click();
   await dialog.getByText('No hay mesas activas en este local.',{exact:true}).waitFor();
   assert.equal(await dialog.getByRole('button',{name:'Guardar',exact:true}).isDisabled(),true);
   availabilityMode='normal';await chooseTime('09:00');
   await page.waitForFunction(()=>!document.querySelector('select[name=tableId] option[value="table-1"]').disabled);
  }
  await dialog.getByRole('button',{name:'Guardar',exact:true}).click();await page.getByText('Reserva guardada',{exact:true}).waitFor();
  const saved=calls.slice(initial).find(call=>call.method==='POST');assert.equal(saved.body.startsAt,'2030-12-08T14:00:00.000Z');assert.equal(saved.body.durationMinutes,60);
  assert.deepEqual(errors,[]);await context.close();console.log(`${width}px: tolerancia desde inicio, 08:30 bloqueada, 09:00 permitida, guardado y red correctos`);
 }
 for(const width of process.argv.includes('--form-only')?[]:[1440,390]){
  const context=await browser.newContext({viewport:{width,height:844},timezoneId:'Asia/Tokyo',reducedMotion:'reduce'});
  const page=await context.newPage();
  await page.clock.setFixedTime(new Date('2030-12-07T18:59:00Z'));
  await page.goto(origin);
  const grid=page.getByRole('table',{name:width===1440?'Reservas de la semana por hora':'Reservas del día por hora'});
  await grid.getByRole('button',{name:/Registrar reserva el .*7 de diciembre de 2030 a las 14:00/}).click();
  const dialog=page.getByRole('dialog',{name:'Nueva reserva'});
  await dialog.locator('select[name=tableId] option[value="table-1"]').waitFor({state:'attached'});
  const beforeExpiry=calls.filter(call=>call.url.includes('/availability')).length;
  await page.clock.setFixedTime(new Date('2030-12-07T19:00:00Z'));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  await dialog.getByText('Elige una hora futura para la reserva.',{exact:true}).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Guardar',exact:true}).isDisabled(),true,'el reloj bloquea una selección vencida sin cambiar el formulario');
  assert.equal(await dialog.getByRole('combobox',{name:'Minutos',exact:true}).locator('option[value="00"]').isDisabled(),true);
  assert.equal(calls.filter(call=>call.url.includes('/availability')).length,beforeExpiry,'vencer la hora no consulta disponibilidad');
  await dialog.locator('input[name=date]').scrollIntoViewIfNeeded();
  await page.screenshot({path:resolve(output,`time-picker-${width}.png`)});
  await page.clock.setFixedTime(new Date('2030-12-08T05:00:00Z'));
  await page.evaluate(()=>document.dispatchEvent(new Event('visibilitychange')));
  assert.equal(await dialog.locator('input[name=date]').getAttribute('min'),'2030-12-08','la fecha mínima avanza a medianoche del local');
  await dialog.getByText('Elige hoy o una fecha futura.',{exact:true}).waitFor();
  assert.equal(await dialog.getByRole('button',{name:'Guardar',exact:true}).isDisabled(),true);
  await page.screenshot({path:resolve(output,`expired-${width}.png`)});
  await context.close();console.log(`${width}px: el reloj bloquea la hora vencida y actualiza la fecha mínima al cambiar de día`);
 }
}catch(error){console.error(error);throw error}
finally{await browser?.close();for(const stream of streams)stream.end();server.closeAllConnections();await new Promise(done=>server.close(done));}
