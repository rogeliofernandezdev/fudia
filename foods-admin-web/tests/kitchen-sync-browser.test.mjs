import test from "node:test";
import assert from "node:assert/strict";
import {build} from "esbuild";
import {createServer} from "node:http";
import {readFileSync,readdirSync} from "node:fs";
import {resolve} from "node:path";
import {chromium,expect} from "@playwright/test";

// Actual board, Query and live-response cache; isolated API and event delivery.
async function fixture(){
 const root=process.cwd(),uid="a".repeat(64),id="aabbccdd-0000-4000-8000-000000000000";
 const bundle=await build({stdin:{resolveDir:root,loader:"tsx",contents:`
import React from 'react';import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {KitchenBoard} from './src/modules/operations/kitchen/presentation/kitchen-board';
import {LiveUpdates} from './src/shared/live/live-updates';
import {liveRefetchInterval} from './src/shared/live/live-state';
import {bindLiveQueries,setLiveResponseConnection,applyLiveResponse} from './src/shared/live/live-responses';
const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:20000,refetchOnWindowFocus:false,refetchInterval:liveRefetchInterval}}});
bindLiveQueries(client);setLiveResponseConnection('${uid}',true);
window.kitchenFixture={deliver:data=>{const topics=applyLiveResponse('${uid}','${id}',data);window.kitchenFixture.live.events.change(JSON.stringify({topics}))}};
createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><LiveUpdates/><KitchenBoard/></QueryClientProvider>);
`},bundle:true,write:false,outdir:resolve(root,".cache/kitchen-sync"),jsx:"automatic",alias:{"@":resolve(root,"src")},define:{"process.env.NODE_ENV":'"development"',"process.env.NEXT_PUBLIC_LIVE_TRANSPORT":'"firestore"'},plugins:[{name:"boundaries",setup(b){
 const modules={
  providers:`export const useSession=()=>({organization:{id:'restaurant'},location:{id:'location',country:'PE'},can:()=>true});export const useFeedback=()=>({notify:value=>{window.kitchenFixture.feedback=value}});`,
  design:['page-header','icons','skeleton','states','form-controls','form-section','tabs'].map(name=>`export * from './src/design-system/${name}'`).join(';'),
  channel:`export const openLiveChannel=(_url,options)=>{window.kitchenFixture.live=options;queueMicrotask(()=>options.onConnected(true));return()=>{}};`,
  link:`import React from 'react';export default function Link({children,...props}){return <a {...props}>{children}</a>}`,
 };
 for(const [filter,path]of [[/^@\/providers(?:\/.*)?$/,"providers"],[/^@\/design-system$/,"design"],[/live-channel$/,"channel"],[/^next\/link$/,"link"]])b.onResolve({filter},()=>({path,namespace:"fixture"}));
 b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({loader:"tsx",resolveDir:root,contents:modules[path]}));
 }}],logLevel:"warning"});
 const script=bundle.outputFiles.find(file=>file.path.endsWith(".js")).text;
 const css=readdirSync(resolve(root,".next/static/css")).filter(file=>file.endsWith(".css")).map(file=>readFileSync(resolve(root,".next/static/css",file),"utf8")).join("\n")+(bundle.outputFiles.find(file=>file.path.endsWith(".css"))?.text??"");
 let status="confirmado",version=1,failNext=false;
 const requests=[],unexpected=[];
 const dto=()=>({items:[{id:"ticket",orderId:"order",roundNumber:1,code:"PED-PRUEBA",channel:"salon",status,tableName:"Mesa de prueba",customerName:"",notes:"",createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),targetMinutes:15,items:[{id:"plate",productId:"product",name:"Lomo saltado",qty:"1",unitPrice:"25",note:"",status,prepMinutes:15,...(status!=="confirmado"?{preparingSince:new Date().toISOString()}:{})}]}],counts:{confirmado:0,preparando:0,listo:0,[status]:1},channelOptions:[],serverTime:new Date().toISOString()});
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,"http://localhost");
  if(url.pathname==="/fixture.js"){res.setHeader("Content-Type","text/javascript");res.end(script);return}
  if(url.pathname.endsWith(".woff2")){res.end(readFileSync(resolve(root,".next/static/media",url.pathname.split("/").at(-1))));return}
  if(url.pathname.startsWith("/api/")){
   requests.push({method:req.method,path:url.pathname,query:url.search});res.setHeader("Content-Type","application/json");
   if(req.method==="PATCH"){
    let raw="";for await(const chunk of req)raw+=chunk;
    if(failNext){failNext=false;res.writeHead(503);res.end(JSON.stringify({message:"Fallo de prueba"}));return}
    status=JSON.parse(raw).status;version++;res.writeHead(204);res.end();return;
   }
   if(url.pathname==="/api/admin/kitchen/tickets"){
    res.setHeader("X-Fudia-Live-UID",uid);res.setHeader("X-Fudia-Live-Source",id);res.setHeader("X-Fudia-Live-Version",String(version));res.end(JSON.stringify(dto()));return;
   }
   unexpected.push(url.pathname);res.writeHead(404);res.end('{}');return;
  }
  res.setHeader("Content-Type","text/html; charset=utf-8");res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}main{container:admin-main / inline-size;padding:16px}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>`);
 });
 await new Promise(done=>server.listen(0,"127.0.0.1",done));
 return {origin:`http://127.0.0.1:${server.address().port}`,requests,unexpected,fail(){failNext=true},packet:()=>({source:"/v1/admin/kitchen/tickets?destination=kitchen",version:String(version),status:200,topics:["kitchen","orders"],payload:JSON.stringify(dto())}),reset(){status="confirmado";version=1;requests.length=0;unexpected.length=0},close:()=>new Promise(done=>server.close(done))};
}

test("Cocina confirma transiciones con una lectura sin esperar Firestore ni sondear",{skip:process.env.FUDIA_KITCHEN_SYNC_BROWSER!=="1",timeout:120000},async()=>{
 const h=await fixture();let browser;
 try{
  browser=await chromium.launch({headless:true,executablePath:process.env.FOODS_BROWSER_PATH});
  for(const width of [1440,390]){
   h.reset();const page=await browser.newPage({viewport:{width,height:900}}),errors=[];page.on("pageerror",error=>errors.push(error.stack));
   try{
    await page.goto(h.origin);
    const lane=status=>page.locator(`.kitchen-lane[data-status="${status}"]`);
    await expect(lane("confirmado").locator("article")).toHaveCount(1);
    await page.getByRole("button",{name:"Iniciar",exact:true}).click();
    // No live snapshot is delivered: an old raw DTO must not satisfy the refresh.
    await expect(lane("preparando").locator("article")).toHaveCount(1);
    assert.equal(h.requests.filter(r=>r.method==="GET").length,2,"initial load + one authoritative read");
    if(width===390)await page.getByRole("tab",{name:/Preparando/}).click();
    h.fail();await page.getByRole("button",{name:"Marcar listo",exact:true}).click();
    await expect.poll(()=>page.evaluate(()=>window.kitchenFixture.feedback?.title)).toBe("No se pudo actualizar la comanda");
    await expect(lane("preparando").locator("article")).toHaveCount(1);
    assert.equal(h.requests.filter(r=>r.method==="GET").length,2,"a failed write does not refetch");
    await page.getByRole("button",{name:"Marcar plato listo: Lomo saltado"}).click();
    await expect(lane("listo").locator("article")).toHaveCount(1);
    await expect.poll(()=>h.requests.filter(r=>r.method==="GET").length).toBe(3);
    await page.evaluate(packet=>window.kitchenFixture.deliver(packet),h.packet());
    await page.clock.install();await page.clock.fastForward(300000);
    assert.equal(h.requests.filter(r=>r.method==="GET").length,3,"late duplicate DTO and five minutes produce no extra reads");
    assert.deepEqual(h.unexpected,[]);assert.deepEqual(errors,[]);
   }catch(error){console.log({width,body:await page.locator('body').innerText(),requests:h.requests,errors});throw error}
   finally{await page.close()}
  }
 }finally{await browser?.close();await h.close()}
});
