// Real components and browser HTTP traffic, with isolated illustrative APIs.
// No credentials, external integrations or restaurant data are used.
import assert from "node:assert/strict";
import {build} from "esbuild";
import {createServer} from "node:http";
import {readFile,mkdir,writeFile} from "node:fs/promises";
import {resolve} from "node:path";
import {chromium} from "@playwright/test";

const root=process.cwd(),out=resolve(root,".cache/query-load-browser");
await mkdir(out,{recursive:true});
const built=await build({bundle:true,write:false,outfile:"qa.js",format:"iife",jsx:"automatic",define:{"process.env.NODE_ENV":'"production"'},stdin:{loader:"tsx",resolveDir:root,contents:`
import React from 'react';import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {RestaurantChat} from './src/modules/concierge-web/presentation/restaurant-chat';
import {CourierPanel} from './src/modules/delivery-panel/presentation/courier-panel';
import {FeedbackProvider} from './src/providers/feedback-provider';
const client=new QueryClient({defaultOptions:{queries:{retry:false}}});
createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><FeedbackProvider>{location.pathname==='/courier'?<CourierPanel token={'b'.repeat(32)}/>:<RestaurantChat qr={'a'.repeat(32)}/>}</FeedbackProvider></QueryClientProvider>);
`},plugins:[{name:"qa-facades",setup(b){
 b.onResolve({filter:/^next\/(image|link)$/},args=>({path:args.path,namespace:"qa"}));
 b.onResolve({filter:/^@\/providers$/},()=>({path:"providers",namespace:"qa"}));
 b.onResolve({filter:/^@\/design-system$/},()=>({path:"design",namespace:"qa"}));
 b.onLoad({filter:/.*/,namespace:"qa"},args=>({loader:"tsx",resolveDir:root,contents:args.path==='next/image'?"import React from 'react';export default function Image({unoptimized,...p}){return <img {...p}/>}":args.path==='next/link'?"import React from 'react';export default function Link(p){return <a {...p}/>}":args.path==='providers'?"export {useFeedback} from './src/providers/feedback-provider'":
 ['page-header','modal','skeleton','states','icons','icon-tile','confirm-dialog','form-controls'].map(name=>`export * from './src/design-system/${name}';`).join('\n')+"\nexport function RouteMap(){return null}"}));
 }}],logLevel:"warning"});
const script=built.outputFiles.find(f=>f.path.endsWith('.js')).text;
const css=(await Promise.all(['src/styles/variables.css','src/styles/globals.css','src/design-system/styles/modal.css',
 'src/design-system/styles/skeleton.css','src/design-system/styles/icon-tile.css',
 'src/modules/concierge-web/presentation/restaurant-chat.css','src/modules/delivery-panel/presentation/partner-panel.css',
 'src/modules/delivery-panel/presentation/dispatch-workspace.css'].map(p=>readFile(resolve(root,p),'utf8')))).join('\n').replace(/^@import[^;]+;/gm,'');
const streams=new Map();let courierEnded=false;
const state={context:{organizationName:"Restaurante de prueba",locationName:"Local principal",name:"Mesa 1",serviceType:"table"},messages:[],cart:{items:[],total:"0.00"},orderSummary:{currencySymbol:"S/",subtotal:"0.00",total:"0.00",deliveryFee:"0.00",fulfillment:"table"},confirmationRef:null,mode:"table",customerName:"",pending:false,failed:false,active:true};
const dish={productId:"dish",name:"Lomo saltado",description:"Con arroz",price:"20.00",imageUrl:null,categoryName:"Fondos",status:"available",isCombo:false,hasModifiers:false,remaining:null};
const courier={courierName:"Luis",partnerName:"Central de prueba",order:{token:"",stage:"accepted",orderCode:"PED-PRUEBA",orderStatus:"preparando",paymentConfirmed:false,organizationName:"Restaurante de prueba",locationName:"Local principal",locationAddress:"",locationLatitude:null,locationLongitude:null,customerName:"Ana",customerPhone:"",address:"Dirección de prueba",reference:"",latitude:null,longitude:null,distanceKm:null,notes:"",items:[{quantity:1,name:"Lomo saltado"}],currencySymbol:"S/",subtotal:"20.00",deliveryFee:"5.00",total:"25.00",expiresInSeconds:0,createdAt:new Date().toISOString(),courierName:"Luis",courierToken:"",pickupWaitSeconds:0,pickupAlert:"",pickupAlertAcknowledged:false,failAvailableInSeconds:0}};
const server=createServer(async(req,res)=>{
 const url=new URL(req.url,"http://localhost");
 if(url.pathname.endsWith('/events')||url.pathname.endsWith('/menu-events')){
   const kind=url.pathname.includes('menu-events')?'menu':url.pathname.includes('delivery-courier')?'courier':'chat';
   res.writeHead(200,{'content-type':'text/event-stream','cache-control':'no-cache'});res.write('event: ready\ndata: {}\n\n');
   if(!streams.has(kind))streams.set(kind,new Set());streams.get(kind).add(res);
   req.on('close',()=>streams.get(kind).delete(res));return;
 }
 if(url.pathname.startsWith('/api/')){
   res.setHeader('content-type','application/json');
   const op=url.pathname.split('/').at(-1);
   if(url.pathname.includes('delivery-courier')){if(courierEnded){res.statusCode=404;res.end(JSON.stringify({code:"delivery_courier_not_found",message:"El enlace ya no es válido."}));return}res.end(JSON.stringify(courier));return}
   if(op==='session'){res.end('{"ready":true}');return}
   if(op==='state'){res.end(JSON.stringify(state));return}
   if(op==='menu'){res.end(JSON.stringify({restaurantLogoUrl:null,currencySymbol:"S/",items:[dish]}));return}
   if(op==='messages'){for await(const chunk of req){void chunk}res.end('{"accepted":true}');return}
   res.statusCode=404;res.end('{}');return;
 }
 if(url.pathname==='/qa.js'){res.setHeader('content-type','text/javascript');res.end(script);return}
 res.setHeader('content-type','text/html; charset=utf-8');res.end(`<!doctype html><html lang="es"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}</style><div id="root"></div><script src="/qa.js"></script></html>`);
});
await new Promise(done=>server.listen(0,'127.0.0.1',done));
const base=`http://127.0.0.1:${server.address().port}`;
const browser=await chromium.launch({headless:true});
const requests=[],errors=[];
const context=await browser.newContext({viewport:{width:390,height:844}});
const page=await context.newPage();page.on('pageerror',e=>errors.push(e.message));
page.on('request',r=>{if(r.url().includes('/api/'))requests.push({path:new URL(r.url()).pathname,at:Date.now()})});
const count=op=>requests.filter(r=>r.path.endsWith('/'+op)).length;
const signal=kind=>{for(const res of streams.get(kind)??[])res.write('event: change\ndata: {}\n\n')};
const visibility=hidden=>page.evaluate(value=>{Object.defineProperty(document,'hidden',{configurable:true,get:()=>value});document.dispatchEvent(new Event('visibilitychange'))},hidden);
try{
 await page.goto(base+'/chat');await page.getByRole('button',{name:'Carta',exact:true}).waitFor();await page.waitForTimeout(400);
 assert.equal(count('menu'),0,'opening the chat loaded the whole menu');
 assert.equal(count('state'),1,'connecting the chat duplicated the initial state read');
 await page.getByRole('button',{name:'Carta',exact:true}).click();await page.getByRole('button',{name:'Agregar Lomo saltado',exact:true}).waitFor();await page.waitForTimeout(300);
 assert.equal(count('menu'),1,'menu stream duplicated the first read');
 await page.getByRole('button',{name:'Agregar Lomo saltado',exact:true}).click();await page.waitForTimeout(300);assert.equal(count('menu'),1,'adding to cart reloaded the menu');
 await page.getByRole('button',{name:'Ocultar carta'}).click();signal('menu');await page.waitForTimeout(5500);assert.equal(count('menu'),1,'closed menu fetched on an event');
 await page.getByRole('button',{name:'Carta',exact:true}).click();await page.waitForTimeout(400);assert.equal(count('menu'),2,'reopening stale menu did not fetch once');
 const stateBeforeHidden=count('state');await visibility(true);for(let i=0;i<6;i++){signal('menu');signal('chat')}await page.waitForTimeout(400);assert.equal(count('menu'),2,'hidden tab fetched menu');assert.equal(count('state'),stateBeforeHidden,'hidden chat read on an event');
 await visibility(false);await page.waitForTimeout(400);assert.equal(count('menu'),3,'returning did not fetch once');assert.equal(count('state'),stateBeforeHidden+1,'chat resume did not fetch once');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.screenshot({path:resolve(out,'chat-390.png'),fullPage:true});
 await page.goto(base+'/courier');await page.getByText('Lomo saltado',{exact:true}).waitFor();await page.waitForTimeout(400);
 const courierPath='/api/public/delivery-courier/'+'b'.repeat(32);const courierReads=()=>requests.filter(r=>r.path===courierPath).length;
 assert.equal(courierReads(),1,'connecting courier duplicated its first read');
 await page.waitForTimeout(5500);assert.equal(courierReads(),1,'courier kept its five-second poll with live channel');
 await visibility(true);signal('courier');await page.waitForTimeout(300);assert.equal(courierReads(),1,'courier read while hidden');
 await visibility(false);await page.waitForTimeout(400);assert.equal(courierReads(),2,'courier resume did not read once');
 courierEnded=true;signal('courier');await page.getByText('Este enlace ya no está disponible',{exact:true}).waitFor();const final=courierReads();
 await page.waitForTimeout(5500);assert.equal(courierReads(),final,'terminal link kept polling');assert.equal(streams.get('courier')?.size??0,0,'terminal link kept its stream');
 assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=innerWidth),true);
 await page.screenshot({path:resolve(out,'courier-390.png'),fullPage:true});
 assert.deepEqual(errors,[]);
 await writeFile(resolve(out,'network-results.json'),JSON.stringify({requests,errors,menuReads:count('menu'),courierReads:final},null,2));
 console.log(JSON.stringify({passed:true,menuReads:count('menu'),courierReads:final,output:out}));
}finally{await browser.close();for(const clients of streams.values())for(const res of clients)res.end();await new Promise(done=>server.close(done))}
