// Invoked by the opt-in Go test. Real API/session/authorization/PostgreSQL and
// Firebase SDK; only unrelated shell features and the visual fixture host vary.
import assert from "node:assert/strict";
import {spawn} from "node:child_process";
import {randomBytes} from "node:crypto";
import {build} from "esbuild";
import {createServer} from "node:http";
import {readFileSync,readdirSync,existsSync,mkdirSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {chromium,expect} from "@playwright/test";

const seed=JSON.parse(process.env.FUDIA_CROSS_DEVICE_SEED??"null");
const cloud=process.env.FUDIA_ACCEPTANCE_CLOUD==='1212';
assert.ok(cloud?seed?.apiUrl==='https://fudia-acceptance-api-1212-64178523363.us-central1.run.app':seed?.apiUrl.startsWith("http://127.0.0.1:"),"only the isolated API may be tested");
const root=process.cwd(),artifacts=resolve(".cache/cross-device-firestore");mkdirSync(artifacts,{recursive:true});
const emulated=process.env.FUDIA_FIREBASE_EMULATOR==='1';
const bundle=await build({stdin:{resolveDir:root,loader:"tsx",contents:`
import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {OrdersManager} from './src/modules/operations/orders/presentation/orders-manager';
import {POSPage} from './src/modules/operations/pos/presentation/pos-page';
import {createPayment} from './src/modules/operations/pos/infrastructure/pos-api';
import {SessionProvider} from './src/providers/session-context';
import {LiveUpdates} from './src/shared/live/live-updates';import {liveRefetchInterval,isLiveConnected} from './src/shared/live/live-state';
import {bindLiveQueries} from './src/shared/live/live-responses';
import {getApps} from 'firebase/app';import {getAuth,deleteUser} from 'firebase/auth';
const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:20000,refetchOnWindowFocus:false,refetchOnReconnect:false,refetchInterval:liveRefetchInterval}}});bindLiveQueries(client);
const root=createRoot(document.getElementById('root'));
const mount=view=>root.render(<QueryClientProvider client={client}><SessionProvider><LiveUpdates/>{view==='pos'?<POSPage/>:<OrdersManager initialOrderId="${seed.orderId}"/>}</SessionProvider></QueryClientProvider>);
window.crossDevice={client,remote:new Set(),showPOS:()=>mount('pos'),pay:(id,key)=>createPayment(id,{method:'cash',amount:'40',reference:'Aceptación aislada',shiftId:'${seed.shiftId}'},key),connected:isLiveConnected,cleanup:async()=>{await Promise.all(getApps().map(app=>getAuth(app).currentUser).filter(Boolean).map(user=>deleteUser(user)));root.unmount();}};
mount(location.pathname==='/pos'?'pos':'orders');
`},bundle:true,write:false,outdir:resolve(root,".cache/cross-device-bundle"),jsx:"automatic",alias:{"@":resolve(root,"src")},define:{"process.env.NODE_ENV":'"development"',"process.env.NEXT_PUBLIC_LIVE_TRANSPORT":'"firestore"'},plugins:[{name:"unrelated-ui-boundaries",setup(b){
 const modules={
  providers:`export {useSession} from './src/providers/session-context';export const useMoney=()=>value=>'S/ '+Number(value||0).toFixed(2);export const useFeedback=()=>({notify:value=>{window.crossDevice.feedback=value}});export const useSettings=()=>({currency:'PEN',currencySymbol:'S/',currencyPosition:'before'});export const useCurrency=()=>({symbol:'S/',position:'before'});`,
  design:['page-header','icons','icon-tile','skeleton','states','modal','dialog','confirm-dialog','form-controls','form-field','form-section','search-field','tabs','detail-view','data-table','radio-check','summary-tiles'].map(name=>`export * from './src/design-system/${name}'`).join(';'),
  delivery:`export const OrderDispatchBlock=()=>null;export const OrderDispatchActions=()=>null;`,
  menu:`export * from './src/modules/menu/products/infrastructure/note-shortcuts-api';export * from './src/modules/menu/products/domain/note-shortcuts';`,
  fiscal:`export * from './src/modules/einvoicing/domain/fiscal';export * from './src/modules/einvoicing/presentation/checkout-fiscal-section';export const FiscalStatus=()=>null;export const useCheckoutOptions=()=>({isFetchedAfterMount:true,data:{enabled:false}});`,
  payments:`export const PayCollectionRegistration=()=>null;`,
  receipt:`export const PaymentTicketDialog=()=>null;`,
  navigation:`const router={replace:()=>{}};export const useRouter=()=>router;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);`,
  link:`import React from 'react';export default function Link({children,...props}){return <a {...props}>{children}</a>}`,
  dynamic:`export default function dynamic(){return ()=>null}`,
 };
 if(emulated){
  b.onResolve({filter:/^firebase\/(auth|firestore)$/},args=>args.pluginData?.realFirebase?undefined:({path:args.path,namespace:'firebase-emulator'}));
  b.onLoad({filter:/.*/,namespace:'firebase-emulator'},({path})=>({loader:'js',resolveDir:root,pluginData:{realFirebase:true},contents:path==='firebase/auth'?`export * from 'firebase/auth';import * as sdk from 'firebase/auth';export const initializeAuth=(...args)=>{const auth=sdk.initializeAuth(...args);sdk.connectAuthEmulator(auth,'http://127.0.0.1:19099',{disableWarnings:true});return auth};`:`export * from 'firebase/firestore';import * as sdk from 'firebase/firestore';export const initializeFirestore=(...args)=>{const db=sdk.initializeFirestore(...args);sdk.connectFirestoreEmulator(db,'127.0.0.1',18080);return db};export const onSnapshot=(...args)=>{const ticket={path:args[0].path};window.crossDevice.remote.add(ticket);const stop=sdk.onSnapshot(...args);return()=>{window.crossDevice.remote.delete(ticket);stop()}};`}));
 }
 if(!emulated){
  b.onResolve({filter:/^firebase\/firestore$/},args=>args.pluginData?.realFirebase?undefined:({path:args.path,namespace:'firebase-cloud-proof'}));
  b.onLoad({filter:/.*/,namespace:'firebase-cloud-proof'},()=>({loader:'js',resolveDir:root,pluginData:{realFirebase:true},contents:`export * from 'firebase/firestore';import * as sdk from 'firebase/firestore';export const onSnapshot=(...args)=>{const ticket={path:args[0].path};window.crossDevice.remote.add(ticket);const callbacks=args.map((value,index)=>typeof value==='function'?index:0).filter(Boolean);const next=args[callbacks[0]],failed=args[callbacks[1]];args[callbacks[0]]=snapshot=>{(window.crossDevice.sdkEvents??=[]).push({kind:'snapshot',exists:snapshot.exists(),cache:snapshot.metadata.fromCache});next(snapshot)};args[callbacks[1]]=error=>{(window.crossDevice.sdkEvents??=[]).push({kind:'error',code:error.code,message:error.message});failed(error)};const stop=sdk.onSnapshot(...args);return()=>{window.crossDevice.remote.delete(ticket);stop()}};`}));
 }
 b.onResolve({filter:/^@\/modules\/einvoicing$/},()=>({path:'fiscal',namespace:'fixture'}));
 b.onResolve({filter:/^@\/modules\/payment-devices$/},()=>({path:'payments',namespace:'fixture'}));
 b.onResolve({filter:/^@\/modules\/sales$/},()=>({path:'receipt',namespace:'fixture'}));
 for(const [filter,path]of [[/^@\/providers(?:\/.*)?$/,"providers"],[/^@\/design-system$/,"design"],[/^@\/modules\/delivery$/,"delivery"],[/^@\/modules\/menu$/,"menu"],[/^next\/navigation$/,"navigation"],[/^next\/link$/,"link"],[/^next\/dynamic$/,"dynamic"]])b.onResolve({filter},()=>({path,namespace:"fixture"}));
 b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({loader:"tsx",resolveDir:root,contents:modules[path]}));
}}],logLevel:"warning"});
const script=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text;
const css=readdirSync(resolve(root,".next/static/css")).filter(f=>f.endsWith(".css")).map(f=>readFileSync(resolve(root,".next/static/css",f),"utf8")).join("\n")+"\n"+(bundle.outputFiles.find(f=>f.path.endsWith(".css"))?.text??"");
const requests=[],errors=[],firebaseTraffic=[];let cutPaymentResponse=true;const windowStarted=Date.now();
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,"http://localhost");
  if(url.pathname==="/fixture.js"){res.setHeader("Content-Type","text/javascript");res.end(script);return}
  if(url.pathname.endsWith(".woff2")){const file=resolve(root,".next/static/media",url.pathname.split("/").at(-1));if(existsSync(file)){res.end(readFileSync(file));return}}
  if(url.pathname.startsWith("/api/")){
   const role=req.headers.cookie?.includes(seed.cashierCookie)?"cashier":req.headers.cookie?.includes(seed.adminCookie)?"payer":"waiter";
   const record={role,method:req.method,path:url.pathname};requests.push(record);
   assert.ok(requests.length<=1200,"HTTP request limit");
   assert.ok(requests.filter(r=>!["GET","HEAD"].includes(r.method)).length<=200,"write command limit");
   const headers=new Headers();for(const [name,value]of Object.entries(req.headers))if(!["host","connection","content-length","accept-encoding"].includes(name)&&value)headers.set(name,Array.isArray(value)?value.join(","):value);
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const response=await fetch(seed.apiUrl+url.pathname.replace("/api/","/v1/")+url.search,{method:req.method,headers,body:chunks.length?Buffer.concat(chunks):undefined});
   record.status=response.status;
   if(!response.ok)record.error=(await response.clone().text()).slice(0,500);
   res.statusCode=response.status;
   response.headers.forEach((value,name)=>{if(!["content-encoding","content-length","transfer-encoding"].includes(name))res.setHeader(name,value)});
   const payload=Buffer.from(await response.arrayBuffer());
   if(cutPaymentResponse&&req.method==='POST'&&url.pathname==='/api/admin/payments'&&response.ok){
    cutPaymentResponse=false;record.cutAfterCommit=true;res.setHeader('Content-Length',String(payload.length+100));res.flushHeaders();res.write(payload.subarray(0,12));setTimeout(()=>res.destroy(),10);return;
   }
   res.end(payload);return;
  }
  res.setHeader("Content-Type","text/html; charset=utf-8");res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}main{padding:16px}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>`);
 }catch(error){errors.push(String(error));res.statusCode=500;res.end('{"message":"Fallo del host de prueba"}')}
});
await new Promise(done=>server.listen(0,"127.0.0.1",done));const origin=`http://127.0.0.1:${server.address().port}`;
let browser,cashier,waiter,payer,sameUser,chatChild,chatResult;
if(cloud){
 const chatSeed={apiUrl:'https://fudia-acceptance-chat-1212-64178523363.us-central1.run.app',bound:{qr:seed.chatQr,visitor:randomBytes(32).toString('base64url'),scan:'acceptance1212'}};
 chatChild=spawn(process.execPath,['tests/helpers/chat-redis-channel-browser.mjs'],{env:{...process.env,FUDIA_CHAT_CHANNEL_SEED:JSON.stringify(chatSeed)},stdio:['ignore','pipe','pipe']});
 let chatOutput='';chatChild.stdout.on('data',chunk=>chatOutput+=chunk);chatChild.stderr.on('data',chunk=>chatOutput+=chunk);
 chatResult=new Promise(resolve=>chatChild.on('exit',code=>{console.log(chatOutput);resolve({code,output:chatOutput})}));
}
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
 const pages={};
 for(const [role,cookie,width]of [["cashier",seed.cashierCookie,1440],["waiter",seed.waiterCookie,390]]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:"reduce"});
  await context.addCookies([{name:"foods_session",value:cookie.slice("foods_session=".length),url:origin,httpOnly:true,sameSite:"Lax"}]);
  const page=await context.newPage();pages[role]=page;
  if(role==="cashier")cashier=page;else waiter=page;
  page.on("pageerror",error=>errors.push(`${role}: ${error.message}`));
  page.on("response",response=>{const url=new URL(response.url());if(url.hostname==="firestore.googleapis.com"||url.hostname==="identitytoolkit.googleapis.com"||(emulated&&['18080','19099'].includes(url.port)))firebaseTraffic.push({role,host:url.hostname,port:url.port,path:url.pathname,status:response.status()})});
  await page.goto(origin+"/orders");
  await expect(page.getByRole("dialog").locator(".order-detail-line").filter({hasText:"Plato inicial de prueba"})).toBeVisible({timeout:45000});
  await page.waitForFunction(()=>window.crossDevice?.connected(),{},{timeout:45000});
 }
 cashier=pages.cashier;waiter=pages.waiter;
 const modal=cashier.getByRole("dialog");const title=await modal.getByRole("heading").first().textContent();
 await expect(modal.locator(".modal-summary-total")).toContainText("40.00");
 assert.equal(await cashier.evaluate(()=>document.hidden),false,"the cashier must remain visible to receive the update");
 await cashier.screenshot({path:resolve(artifacts,"cashier-before.png")});
 const before=requests.filter(r=>r.role==="cashier"&&r.path===`/api/admin/orders/${seed.orderId}`&&r.method==="GET").length;
 if(emulated){const response=await fetch(seed.apiUrl+'/test/hold-projections',{method:'POST',headers:{'X-Fudia-Acceptance':'loopback'}});assert.equal(response.status,204)}
 await waiter.getByRole("dialog").getByRole("button",{name:"Agregar productos",exact:true}).click();
 await waiter.getByRole("button",{name:`Agregar ${seed.newProduct}`,exact:true}).click();
 await waiter.getByRole("button",{name:/Ver comanda:/}).click();
 const sent=waiter.waitForResponse(response=>response.url().endsWith("/items")&&response.request().method()==="POST");
 const started=Date.now();await waiter.getByRole("button",{name:"Agregar y enviar a cocina",exact:true}).click();
 const confirmed=await sent;assert.equal(confirmed.status(),200);
 if(emulated){
  await cashier.waitForTimeout(250);await expect(modal.locator('.modal-summary-total')).toContainText('40.00');
  const response=await fetch(seed.apiUrl+'/test/repair-projections',{method:'POST',headers:{'X-Fudia-Acceptance':'loopback'}});assert.equal(response.status,200);const recovery=await response.json();assert.ok(recovery.detectedAgeSeconds>=179&&recovery.requeued);
  console.log(JSON.stringify({projectionLagDetected:true,ageInjectedSeconds:180,recovery:'same Scheduler requeue method',screenRecoveryReads:0}));
 }
 await expect(modal.locator(".order-detail-line").filter({hasText:seed.newProduct})).toBeVisible({timeout:45000});
 await expect(modal.locator(".modal-summary-total")).toContainText("48.00");
 const elapsed=Date.now()-started;
 const after=requests.filter(r=>r.role==="cashier"&&r.path===`/api/admin/orders/${seed.orderId}`&&r.method==="GET").length;
 assert.equal(after,before,"Firestore updates the cashier without another detail GET");
 assert.equal(await modal.getByRole("heading").first().textContent(),title,"the same modal remains open");
 assert.equal(requests.filter(r=>r.method==="POST"&&r.path.endsWith("/items")).length,1,"one confirmed write");
 assert.ok(firebaseTraffic.some(r=>r.role==="cashier"&&(emulated?r.port==='18080':r.host==="firestore.googleapis.com")&&r.status===200),"the cashier received real Firestore SDK traffic");
 assert.deepEqual(errors,[]);
 await cashier.screenshot({path:resolve(artifacts,"cashier-after.png")});await waiter.screenshot({path:resolve(artifacts,"waiter-after.png")});
 // Actual SQL payments, two independent application sessions and real SDK.
 // The proxy cuts one body only after the API has committed its payment.
 const payerContext=await browser.newContext({viewport:{width:390,height:900}});
 await payerContext.addCookies([{name:'foods_session',value:seed.adminCookie.slice('foods_session='.length),url:origin,httpOnly:true,sameSite:'Lax'}]);
 payer=await payerContext.newPage();payer.on('pageerror',error=>errors.push('payer: '+error.message));
 await payer.goto(origin+'/pos');await cashier.evaluate(()=>window.crossDevice.showPOS());
 const waitTotal=(page,total)=>page.waitForFunction(total=>window.crossDevice.client.getQueriesData({queryKey:['pos-orders']}).some(([,data])=>data?.total===total),total,{timeout:45000});
 await Promise.all([waitTotal(cashier,20),waitTotal(payer,20)]);
 await cashier.getByLabel('Filas').selectOption('20');
 await expect(cashier.locator('.standard-pagination')).toContainText('Mostrando 1–20 de 20');
 sameUser=await payerContext.newPage();sameUser.on('pageerror',error=>errors.push('same-user: '+error.message));
 await sameUser.goto(origin+'/pos');await waitTotal(sameUser,20);
 await sameUser.waitForFunction(()=>window.crossDevice.connected());
 const first=seed.paymentOrders.at(-1);
 await cashier.getByRole('button',{name:'Ver detalle de '+first.code,exact:true}).filter({visible:true}).click();
 await expect(cashier.getByRole('dialog')).toContainText('40.00');
 await cashier.evaluate(()=>window.paidDetailNode=document.querySelector('[role="dialog"]'));
 await Promise.all([cashier,payer].map(page=>page.waitForFunction(()=>window.crossDevice.connected())));
 await cashier.waitForTimeout(500);
 const listenerCounts=await Promise.all([cashier,payer,sameUser].map(page=>page.evaluate(()=>window.crossDevice.remote.size)));
 const identityListeners=listenerCounts[1]+listenerCounts[2];
 if(emulated||cloud){assert.ok(identityListeners>0);assert.equal(listenerCounts.slice(1).filter(count=>count>0).length,1,'una sola pestaña mantiene SDK remoto por identidad')}
 const viewerGets=requests.filter(r=>r.role==='cashier'&&r.method==='GET').length;
 await cashier.context().setOffline(true);
 const operation=await payer.evaluate(()=>crypto.randomUUID());
 const lost=await payer.evaluate(async([id,key])=>{try{await window.crossDevice.pay(id,key);return false}catch{return true}},[first.id,operation]);
 assert.equal(lost&&requests.some(r=>r.cutAfterCommit),true,'la primera respuesta se perdió después del COMMIT');
 const recovered=await payer.evaluate(async([id,key])=>{const results=await Promise.all([window.crossDevice.pay(id,key),window.crossDevice.pay(id,key)]);return results.map(result=>result.id)},[first.id,operation]);
 assert.equal(recovered[0],recovered[1],'doble reintento recupera el mismo pago');
 assert.equal(await cashier.evaluate(()=>window.crossDevice.client.getQueriesData({queryKey:['pos-orders']})[0][1].total),20,'el cajero desconectado conserva el último dato confirmado');
 await cashier.context().setOffline(false);
 await Promise.all([waitTotal(cashier,19),waitTotal(payer,19),waitTotal(sameUser,19)]);
 await expect(cashier.getByRole('button',{name:'Ver detalle de '+first.code,exact:true})).toHaveCount(0);
 await expect(cashier.locator('.standard-pagination')).toContainText('de 19');
 await cashier.waitForFunction(id=>window.crossDevice.client.getQueryData(['pos-order',id])?.remainingAmount==='0.00',first.id);
 assert.equal(await cashier.evaluate(()=>window.paidDetailNode===document.querySelector('[role="dialog"]')),true,'salir del filtro no borra el detalle oficial');
 await cashier.getByRole('button',{name:'Cerrar detalle',exact:true}).click();
 const cashierListListeners=listenerCounts[0]-1;
 if(emulated||cloud)await expect.poll(()=>cashier.evaluate(()=>window.crossDevice.remote.size)).toBe(cashierListListeners);
 let remaining=19;const paymentLatencies=[],paymentRenderLatencies=[];
 for(const order of seed.paymentOrders.slice(0,-1)){
  const buttonLabel='Ver detalle de '+order.code;
  await expect(cashier.getByRole('button',{name:buttonLabel,exact:true}).filter({visible:true})).toBeVisible();
  const paymentStarted=Date.now();
  const rendered=cashier.waitForFunction(label=>{
   const pending=[...document.querySelectorAll('button[aria-label]')].some(button=>button.getAttribute('aria-label')===label);
   return pending?false:Date.now();
  },buttonLabel,{timeout:45_000});
  await payer.evaluate(async id=>window.crossDevice.pay(id,crypto.randomUUID()),order.id);
  remaining--;
  await Promise.all([waitTotal(cashier,remaining),waitTotal(payer,remaining),waitTotal(sameUser,remaining)]);
  paymentLatencies.push(Date.now()-paymentStarted);
  const renderTime=await rendered;
  paymentRenderLatencies.push(await renderTime.jsonValue()-paymentStarted);
  await renderTime.dispose();
  if(emulated||cloud){const current=await Promise.all([cashier,payer,sameUser].map(page=>page.evaluate(()=>window.crossDevice.remote.size)));assert.equal(current[0],cashierListListeners);assert.equal(current[1]+current[2],identityListeners,'veinte pagos no añaden listeners por pedido');assert.equal(current.slice(1).filter(count=>count>0).length,1)}
 }
 await expect(cashier.getByText('No hay cobros pendientes',{exact:true})).toBeVisible();
 assert.equal(requests.filter(r=>r.role==='cashier'&&r.method==='GET').length,viewerGets,'pago, filtro, contador y detalle llegan sin GET del observador');
 assert.deepEqual(errors,[]);
 for(let n=0;n<3;n++){await cashier.context().setOffline(true);await cashier.waitForTimeout(100);await cashier.context().setOffline(false);await cashier.waitForTimeout(100)}
 await cashier.waitForFunction(()=>window.crossDevice.connected());
 assert.equal(requests.filter(r=>r.role==='cashier'&&r.method==='GET').length,viewerGets,'la oscilación de red tampoco relee pantallas');
 if(emulated||cloud){const current=await Promise.all([payer,sameUser].map(page=>page.evaluate(()=>window.crossDevice.remote.size)));assert.equal(current.reduce((sum,value)=>sum+value,0),identityListeners);assert.equal(current.filter(count=>count>0).length,1,'ambas pestañas comparten un único cliente Firebase')};
 if(cloud){const chat=await chatResult;console.log(chat.output);assert.equal(chat.code,0,'chat cloud con Redis/Tasks/Firestore');await cashier.waitForTimeout(Math.max(0,150000-(Date.now()-windowStarted)));assert.equal(requests.filter(r=>r.role==='cashier'&&r.method==='GET').length,viewerGets,'ventana cloud de 150 segundos sin polling');console.log(JSON.stringify({cloudWindowMs:Date.now()-windowStarted,httpRequests:requests.length,writeCommands:requests.filter(r=>!["GET","HEAD"].includes(r.method)).length,sessions:3,pages:4}))}
 paymentLatencies.sort((a,b)=>a-b);console.log(JSON.stringify({paymentCommandToObserverMs:{samples:paymentLatencies.length,p50:paymentLatencies[Math.ceil(paymentLatencies.length*.5)-1],p95:paymentLatencies[Math.ceil(paymentLatencies.length*.95)-1]}}));
 console.log(JSON.stringify({payments:20,observers:3,sameIdentityTabs:2,remaining:0,listenerCounts,viewerReadsOnPayments:0,filterRemovalKeepsDetail:true,lostResponseReplay:true,offlinePaymentRecovered:true,networkCycles:3}));
 paymentRenderLatencies.sort((a,b)=>a-b);
 const paymentCommandToRenderMs={samples:paymentRenderLatencies.length,p50:paymentRenderLatencies[Math.ceil(paymentRenderLatencies.length*.5)-1],p95:paymentRenderLatencies[Math.ceil(paymentRenderLatencies.length*.95)-1],max:paymentRenderLatencies.at(-1)};
 console.log(JSON.stringify({paymentCommandToRenderMs}));
 const report={passed:true,paymentCommandToRenderMs,users:["cashier","waiter"],viewports:[1440,390],sameModal:true,initialTotal:"40.00",finalTotal:"48.00",elapsedMs:elapsed,cashierDetailGetsBefore:before,cashierDetailGetsAfter:after,requests,firebaseTraffic,errors,transport:emulated?"real Firestore/Auth emulators; local production dispatcher/projector; isolated PostgreSQL; synthetic IAM":cloud?"Cloud Run API + Cloud Tasks + Firestore SDK + isolated PostgreSQL":"real Firestore; local production dispatcher/projector; isolated PostgreSQL"};
 writeFileSync(resolve(artifacts,"result.json"),JSON.stringify(report,null,2));
 console.log(JSON.stringify({passed:true,elapsedMs:elapsed,total:"40.00 -> 48.00",cashierDetailGets:`${before} -> ${after}`,transport:emulated?'Firestore/Auth emulators':'cloud Firestore',sameModal:true,artifacts}));
}catch(error){
 const diagnostic={error:String(error),requests,firebaseTraffic,errors};
 if(cashier){diagnostic.sdkEvents=await cashier.evaluate(()=>window.crossDevice.sdkEvents??[]).catch(()=>[]);diagnostic.cashierText=await cashier.locator("body").innerText().catch(()=>"");await cashier.screenshot({path:resolve(artifacts,"cashier-failure.png")}).catch(()=>{})}
 if(waiter)diagnostic.waiterText=await waiter.locator("body").innerText().catch(()=>"");
 writeFileSync(resolve(artifacts,"failure.json"),JSON.stringify(diagnostic,null,2));console.error(JSON.stringify(diagnostic));throw error;
}finally{
 for(const page of [sameUser,cashier,waiter,payer])if(page)await page.evaluate(()=>window.crossDevice?.cleanup()).catch(error=>console.error("Test identity cleanup:",error.message));
 chatChild?.kill();await browser?.close();await new Promise(done=>server.close(done));
}
