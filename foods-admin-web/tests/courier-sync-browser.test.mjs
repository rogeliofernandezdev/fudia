import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {createServer} from "node:http";
import {readFileSync,readdirSync} from "node:fs";
import {resolve} from "node:path";
import {chromium,expect} from "@playwright/test";

// Real courier screen, Query and live cache. All business data/transport are
// loopback fixtures: this does not send deliveries, payments or external messages.
test("motorizado actualiza sus botones tras respuesta parcial con una lectura y cierra el canal al entregar",{skip:process.env.FUDIA_COURIER_SYNC_BROWSER!=="1",timeout:180000},async()=>{
 const root=process.cwd(),token="b".repeat(32),uid="a".repeat(64),id="aabbccdd-0000-4000-8000-000000000000";
 const base=`/api/public/delivery-courier/${token}`;
 const bundle=await build({stdin:{resolveDir:root,loader:"tsx",contents:`
import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {CourierPanel} from './src/modules/delivery-panel/presentation/courier-panel';
import {bindLiveQueries,setLiveResponseConnection} from './src/shared/live/live-responses';
const client=new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false,refetchOnReconnect:false}}});bindLiveQueries(client);setLiveResponseConnection('${uid}',true);
window.courierFixture={closed:0};createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><CourierPanel token="${token}"/></QueryClientProvider>);
`},bundle:true,write:false,outdir:resolve(root,".cache/courier-sync"),jsx:"automatic",alias:{"@":resolve(root,"src")},define:{"process.env":'{}',"process.env.NODE_ENV":'"development"'},plugins:[{name:"courier-fixture",setup(b){
 const modules={
  providers:`export const useFeedback=()=>({notify:value=>window.courierFixture.feedback=value});`,
  design:['page-header','icons','icon-tile','skeleton','states','modal','dialog','confirm-dialog','form-controls','form-field','tooltip'].map(n=>`export * from './src/design-system/${n}'`).join(';')+';export const RouteMap=()=>null;',
  channel:`export const openLiveChannel=(_url,options)=>{window.courierFixture.live=options;queueMicrotask(()=>options.onConnected(true));return()=>{window.courierFixture.closed++}};`,
 };
 for(const [filter,path]of [[/^@\/providers(?:\/.*)?$/,'providers'],[/^@\/design-system$/,'design'],[/live-channel$/,'channel']])b.onResolve({filter},()=>({path,namespace:'fixture'}));
 b.onLoad({filter:/.*/,namespace:'fixture'},({path})=>({loader:'tsx',resolveDir:root,contents:modules[path]}));
 }}]});
 const script=bundle.outputFiles.find(f=>f.path.endsWith('.js')).text;
 const css=readdirSync(resolve(root,'.next/static/css')).filter(n=>n.endsWith('.css')).map(n=>readFileSync(resolve(root,'.next/static/css',n),'utf8')).join('\n')+(bundle.outputFiles.find(f=>f.path.endsWith('.css'))?.text??'');
 let stage='accepted',revision=1;const requests=[];
 const data=()=>({courierName:'Luis de prueba',partnerName:'Central de prueba',order:{token:'',stage,orderCode:'PED-PRUEBA',orderStatus:stage==='accepted'?'listo':'en_camino',paymentConfirmed:true,organizationName:'Restaurante de prueba',locationName:'Local de prueba',locationAddress:'',locationLatitude:null,locationLongitude:null,customerName:'Cliente de prueba',customerPhone:'',address:'Dirección de prueba',reference:'',latitude:null,longitude:null,distanceKm:null,notes:'',items:[{name:'Lomo saltado',quantity:1}],currencySymbol:'S/',subtotal:'25',deliveryFee:'5',total:'30',expiresInSeconds:0,createdAt:new Date().toISOString(),courierName:'Luis de prueba',courierToken:'',pickupWaitSeconds:0,pickupAlert:'',pickupAlertAcknowledged:false,failAvailableInSeconds:0}});
 const server=createServer(async(req,res)=>{
  if(req.url==='/fixture.js'){res.setHeader('Content-Type','text/javascript');res.end(script);return}
  if(req.url?.startsWith('/api/')){
   requests.push({method:req.method,path:req.url});res.setHeader('Content-Type','application/json');
   if(req.url===base+'/actions'&&req.method==='POST'){
    let raw='';for await(const part of req)raw+=part;
    const action=JSON.parse(raw).action;stage=action==='deliver'?'delivered':'picked_up';revision++;
    res.end(JSON.stringify({outcome:stage}));return;
   }
   if(req.url===base){res.setHeader('X-Fudia-Live-UID',uid);res.setHeader('X-Fudia-Live-Source',id);res.setHeader('X-Fudia-Live-Version',String(revision));res.end(JSON.stringify(data()));return}
   res.writeHead(404);res.end('{}');return;
  }
  res.setHeader('Content-Type','text/html');res.end(`<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/fixture.js"></script></html>`);
 });
 await new Promise(done=>server.listen(0,'127.0.0.1',done));let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const width of [390,1440]){
   stage='accepted';revision=1;requests.length=0;
   const page=await browser.newPage({viewport:{width,height:900}}),errors=[];
   page.setDefaultTimeout(10000);
   page.on('pageerror',error=>errors.push(error.message));
   try{
    await page.goto(`http://127.0.0.1:${server.address().port}`);
    await page.getByRole('button',{name:'Recogí el pedido',exact:true}).click();
    await expect(page.getByRole('button',{name:'Entregado',exact:true})).toBeVisible();
    assert.equal(requests.filter(r=>r.method==='GET').length,2,'carga inicial y una lectura por resultado parcial');
    assert.equal(requests.filter(r=>r.method==='POST').length,1);
    await page.clock.install();await page.clock.fastForward(600000);
    assert.equal(requests.filter(r=>r.method==='GET').length,2,'sin lecturas periódicas');
    await page.getByRole('button',{name:'Entregado',exact:true}).click();
    await page.getByRole('button',{name:'Confirmar entrega',exact:true}).click();
    await expect(page.getByRole('status').filter({hasText:'Entrega registrada'})).toBeVisible();
    await expect.poll(()=>page.evaluate(()=>window.courierFixture.closed)).toBe(1);
    assert.equal(requests.filter(r=>r.method==='GET').length,2,'una entrega terminal no vuelve a consultar el enlace');
    assert.deepEqual(errors,[]);assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth>innerWidth),false);
    console.log(JSON.stringify({width,initialReads:1,partialResponseReads:1,periodicReads:0,terminalReads:0,closedListeners:1}));
   }catch(error){console.log(JSON.stringify({width,body:await page.locator('body').innerText(),requests,errors}));throw error}
   finally{await page.close()}
  }
 }finally{await browser?.close();await new Promise(done=>server.close(done))}
});
