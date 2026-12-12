// Invoked by the opt-in Go test. Real API/session/authorization/PostgreSQL and
// Firebase SDK; only unrelated shell features and the visual fixture host vary.
import assert from "node:assert/strict";
import {build} from "esbuild";
import {createServer} from "node:http";
import {readFileSync,readdirSync,existsSync,mkdirSync,writeFileSync} from "node:fs";
import {resolve} from "node:path";
import {chromium,expect} from "@playwright/test";

const seed=JSON.parse(process.env.FUDIA_CROSS_DEVICE_SEED??"null");
assert.ok(seed?.apiUrl.startsWith("http://127.0.0.1:"),"only the isolated API may be tested");
const root=process.cwd(),artifacts=resolve(".cache/cross-device-firestore");mkdirSync(artifacts,{recursive:true});
const bundle=await build({stdin:{resolveDir:root,loader:"tsx",contents:`
import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {OrdersManager} from './src/modules/operations/orders/presentation/orders-manager';
import {SessionProvider} from './src/providers/session-context';
import {LiveUpdates} from './src/shared/live/live-updates';import {liveRefetchInterval,isLiveConnected} from './src/shared/live/live-state';
import {bindLiveQueries} from './src/shared/live/live-responses';
import {getApps} from 'firebase/app';import {getAuth,deleteUser} from 'firebase/auth';
const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:20000,refetchOnWindowFocus:false,refetchInterval:liveRefetchInterval}}});bindLiveQueries(client);
const root=createRoot(document.getElementById('root'));
window.crossDevice={connected:isLiveConnected,cleanup:async()=>{await Promise.all(getApps().map(app=>getAuth(app).currentUser).filter(Boolean).map(user=>deleteUser(user)));root.unmount();}};
root.render(<QueryClientProvider client={client}><SessionProvider><LiveUpdates/><OrdersManager initialOrderId="${seed.orderId}"/></SessionProvider></QueryClientProvider>);
`},bundle:true,write:false,outdir:resolve(root,".cache/cross-device-bundle"),jsx:"automatic",alias:{"@":resolve(root,"src")},define:{"process.env.NODE_ENV":'"development"',"process.env.NEXT_PUBLIC_LIVE_TRANSPORT":'"firestore"'},plugins:[{name:"unrelated-ui-boundaries",setup(b){
 const modules={
  providers:`export {useSession} from './src/providers/session-context';export const useMoney=()=>value=>'S/ '+Number(value||0).toFixed(2);export const useFeedback=()=>({notify:value=>{window.crossDevice.feedback=value}});export const useSettings=()=>({currency:'PEN',currencySymbol:'S/',currencyPosition:'before'});`,
  design:['page-header','icons','icon-tile','skeleton','states','modal','dialog','confirm-dialog','form-controls','form-field','form-section','search-field','tabs','detail-view','data-table'].map(name=>`export * from './src/design-system/${name}'`).join(';'),
  delivery:`export const OrderDispatchBlock=()=>null;export const OrderDispatchActions=()=>null;`,
  menu:`export * from './src/modules/menu/products/infrastructure/note-shortcuts-api';export * from './src/modules/menu/products/domain/note-shortcuts';`,
  navigation:`const router={replace:()=>{}};export const useRouter=()=>router;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);`,
  link:`import React from 'react';export default function Link({children,...props}){return <a {...props}>{children}</a>}`,
  dynamic:`export default function dynamic(){return ()=>null}`,
 };
 for(const [filter,path]of [[/^@\/providers(?:\/.*)?$/,"providers"],[/^@\/design-system$/,"design"],[/^@\/modules\/delivery$/,"delivery"],[/^@\/modules\/menu$/,"menu"],[/^next\/navigation$/,"navigation"],[/^next\/link$/,"link"],[/^next\/dynamic$/,"dynamic"]])b.onResolve({filter},()=>({path,namespace:"fixture"}));
 b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({loader:"tsx",resolveDir:root,contents:modules[path]}));
}}],logLevel:"warning"});
const script=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text;
const css=readdirSync(resolve(root,".next/static/css")).filter(f=>f.endsWith(".css")).map(f=>readFileSync(resolve(root,".next/static/css",f),"utf8")).join("\n")+"\n"+(bundle.outputFiles.find(f=>f.path.endsWith(".css"))?.text??"");
const requests=[],errors=[],firebaseTraffic=[];
const server=createServer(async(req,res)=>{
 try{
  const url=new URL(req.url,"http://localhost");
  if(url.pathname==="/fixture.js"){res.setHeader("Content-Type","text/javascript");res.end(script);return}
  if(url.pathname.endsWith(".woff2")){const file=resolve(root,".next/static/media",url.pathname.split("/").at(-1));if(existsSync(file)){res.end(readFileSync(file));return}}
  if(url.pathname.startsWith("/api/")){
   const role=req.headers.cookie?.includes(seed.cashierCookie)?"cashier":"waiter";
   const record={role,method:req.method,path:url.pathname};requests.push(record);
   const headers=new Headers();for(const [name,value]of Object.entries(req.headers))if(!["host","connection","content-length","accept-encoding"].includes(name)&&value)headers.set(name,Array.isArray(value)?value.join(","):value);
   const chunks=[];for await(const chunk of req)chunks.push(chunk);
   const response=await fetch(seed.apiUrl+url.pathname.replace("/api/","/v1/")+url.search,{method:req.method,headers,body:chunks.length?Buffer.concat(chunks):undefined});
   record.status=response.status;
   if(!response.ok)record.error=(await response.clone().text()).slice(0,500);
   res.statusCode=response.status;
   response.headers.forEach((value,name)=>{if(!["content-encoding","content-length","transfer-encoding"].includes(name))res.setHeader(name,value)});
   res.end(Buffer.from(await response.arrayBuffer()));return;
  }
  res.setHeader("Content-Type","text/html; charset=utf-8");res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}main{padding:16px}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>`);
 }catch(error){errors.push(String(error));res.statusCode=500;res.end('{"message":"Fallo del host de prueba"}')}
});
await new Promise(done=>server.listen(0,"127.0.0.1",done));const origin=`http://127.0.0.1:${server.address().port}`;
let browser,cashier,waiter;
try{
 browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
 const pages={};
 for(const [role,cookie,width]of [["cashier",seed.cashierCookie,1440],["waiter",seed.waiterCookie,390]]){
  const context=await browser.newContext({viewport:{width,height:900},reducedMotion:"reduce"});
  await context.addCookies([{name:"foods_session",value:cookie.slice("foods_session=".length),url:origin,httpOnly:true,sameSite:"Lax"}]);
  const page=await context.newPage();pages[role]=page;
  if(role==="cashier")cashier=page;else waiter=page;
  page.on("pageerror",error=>errors.push(`${role}: ${error.message}`));
  page.on("response",response=>{const url=new URL(response.url());if(url.hostname==="firestore.googleapis.com"||url.hostname==="identitytoolkit.googleapis.com")firebaseTraffic.push({role,host:url.hostname,path:url.pathname,status:response.status()})});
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
 await waiter.getByRole("dialog").getByRole("button",{name:"Agregar productos",exact:true}).click();
 await waiter.getByRole("button",{name:`Agregar ${seed.newProduct}`,exact:true}).click();
 await waiter.getByRole("button",{name:/Ver comanda:/}).click();
 const sent=waiter.waitForResponse(response=>response.url().endsWith("/items")&&response.request().method()==="POST");
 const started=Date.now();await waiter.getByRole("button",{name:"Agregar y enviar a cocina",exact:true}).click();
 const confirmed=await sent;assert.equal(confirmed.status(),200);
 await expect(modal.locator(".order-detail-line").filter({hasText:seed.newProduct})).toBeVisible({timeout:45000});
 await expect(modal.locator(".modal-summary-total")).toContainText("48.00");
 const elapsed=Date.now()-started;
 const after=requests.filter(r=>r.role==="cashier"&&r.path===`/api/admin/orders/${seed.orderId}`&&r.method==="GET").length;
 assert.equal(after,before,"Firestore updates the cashier without another detail GET");
 assert.equal(await modal.getByRole("heading").first().textContent(),title,"the same modal remains open");
 assert.equal(requests.filter(r=>r.method==="POST"&&r.path.endsWith("/items")).length,1,"one confirmed write");
 assert.ok(firebaseTraffic.some(r=>r.role==="cashier"&&r.host==="firestore.googleapis.com"&&r.status===200),"the cashier received real Firestore traffic");
 assert.deepEqual(errors,[]);
 await cashier.screenshot({path:resolve(artifacts,"cashier-after.png")});await waiter.screenshot({path:resolve(artifacts,"waiter-after.png")});
 const report={passed:true,users:["cashier","waiter"],viewports:[1440,390],sameModal:true,initialTotal:"40.00",finalTotal:"48.00",elapsedMs:elapsed,cashierDetailGetsBefore:before,cashierDetailGetsAfter:after,requests,firebaseTraffic,errors,transport:"real Firestore; local production dispatcher/projector; isolated PostgreSQL"};
 writeFileSync(resolve(artifacts,"result.json"),JSON.stringify(report,null,2));
 console.log(JSON.stringify({passed:true,elapsedMs:elapsed,total:"40.00 -> 48.00",cashierDetailGets:`${before} -> ${after}`,realFirestore:true,sameModal:true,artifacts}));
}catch(error){
 const diagnostic={error:String(error),requests,firebaseTraffic,errors};
 if(cashier){diagnostic.cashierText=await cashier.locator("body").innerText().catch(()=>"");await cashier.screenshot({path:resolve(artifacts,"cashier-failure.png")}).catch(()=>{})}
 if(waiter)diagnostic.waiterText=await waiter.locator("body").innerText().catch(()=>"");
 writeFileSync(resolve(artifacts,"failure.json"),JSON.stringify(diagnostic,null,2));console.error(JSON.stringify(diagnostic));throw error;
}finally{
 for(const page of [cashier,waiter])if(page)await page.evaluate(()=>window.crossDevice?.cleanup()).catch(error=>console.error("Test identity cleanup:",error.message));
 await browser?.close();await new Promise(done=>server.close(done));
}
