// Real managers, detail and comanda with an isolated HTTP API. No restaurant writes.
import {build} from "esbuild";
import {createServer} from "node:http";
import {readFileSync,readdirSync} from "node:fs";
import {resolve} from "node:path";
import {exampleOrder} from "./order-detail-fixture.mjs";

const uid="a".repeat(64),sourceId="aabbccdd-0000-4000-8000-000000000000",floorId="aabbccdd-0000-4000-8000-000000000001";
const product={productId:"product-new",name:"Lomo saltado de prueba",description:"",allergens:[],price:"25",categoryId:null,imageUrl:null,status:"available",remaining:null,serviceDestination:"kitchen"};
export async function orderConsumptionFixture({initialStock=null,initiallyFree=false}={}){
 const root=process.cwd();
 const bundle=await build({stdin:{resolveDir:root,loader:"tsx",contents:`
import React,{useState} from 'react';import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {SalonManager} from './src/modules/operations/salon/presentation/salon-manager';
import {OrdersManager} from './src/modules/operations/orders/presentation/orders-manager';
import {LiveUpdates} from './src/shared/live/live-updates';
import {liveRefetchInterval} from './src/shared/live/live-state';
import {bindLiveQueries,applyLiveResponse,setLiveResponseConnection} from './src/shared/live/live-responses';
const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:20000,refetchOnWindowFocus:false,refetchInterval:liveRefetchInterval}}});
bindLiveQueries(client);setLiveResponseConnection('${uid}',true);
window.orderFixture={client,deliver:data=>{const topics=applyLiveResponse('${uid}',data.source==="/v1/admin/orders/floor"?'${floorId}':'${sourceId}',data);window.orderFixture.live.events.change(JSON.stringify({topics,sources:[data.source]}))}};
function Fixture(){
 const [visible,setVisible]=useState(true);
 window.orderFixture.setVisible=setVisible;
 return <QueryClientProvider client={client}><LiveUpdates/>{visible&&(location.pathname==='/salon'?<SalonManager/>:<OrdersManager/>)}</QueryClientProvider>;
}
createRoot(document.getElementById('root')).render(<Fixture/>);
`},bundle:true,write:false,outdir:resolve(root,".cache/order-consumption"),jsx:"automatic",alias:{"@":resolve(root,"src")},define:{"process.env.NODE_ENV":'"development"',"process.env.NEXT_PUBLIC_LIVE_TRANSPORT":'"firestore"'},plugins:[{name:"fixture-boundaries",setup(b){
 const modules={
  providers:`const cashier=new URLSearchParams(location.search).get('role')==='cashier';export const useMoney=()=>value=>'S/ '+Number(value||0).toFixed(2);export const useSession=()=>({user:{id:cashier?'preview-cashier':'preview-waiter'},organization:{id:'restaurant'},location:{id:'location',country:'PE',timezone:'America/Lima'},can:permission=>cashier?permission==='orders.read':true});export const useFeedback=()=>({notify:value=>{window.orderFixture.feedback=value}});export const useSettings=()=>({currencySymbol:'S/'});`,
  design:['page-header','icons','icon-tile','skeleton','states','modal','dialog','confirm-dialog','form-controls','form-field','form-section','search-field','tabs','detail-view','data-table'].map(name=>`export * from './src/design-system/${name}'`).join(';'),
  delivery:`export const OrderDispatchBlock=()=>null;export const OrderDispatchActions=()=>null;`,
  menu:`export * from './src/modules/menu/products/infrastructure/note-shortcuts-api';export * from './src/modules/menu/products/domain/note-shortcuts';`,
  navigation:`const router={replace:()=>{}};export const useRouter=()=>router;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);`,
  link:`import React,{useState} from 'react';export default function Link({children,...props}){return <a {...props}>{children}</a>}`,
  dynamic:`export default function dynamic(){return ()=>null}`,
  channel:`export const openLiveChannel=(_url,options)=>{window.orderFixture.live=options;queueMicrotask(()=>options.onConnected(true));return()=>{}};`,
 };
 for(const [filter,path]of [[/^@\/providers(?:\/.*)?$/,"providers"],[/^@\/design-system$/,"design"],[/^@\/modules\/delivery$/,"delivery"],[/^@\/modules\/menu$/,"menu"],[/^next\/navigation$/,"navigation"],[/^next\/link$/,"link"],[/^next\/dynamic$/,"dynamic"],[/live-channel$/,"channel"]])b.onResolve({filter},()=>({path,namespace:"fixture"}));
 b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({loader:"tsx",resolveDir:root,contents:modules[path]}));
 }}],logLevel:"warning"});
 const script=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text;
 const css=readdirSync(resolve(root,".next/static/css")).filter(f=>f.endsWith(".css")).map(f=>readFileSync(resolve(root,".next/static/css",f),"utf8")).join("\n")+"\n"+(bundle.outputFiles.find(f=>f.path.endsWith(".css"))?.text??"");
 let order={...structuredClone(exampleOrder),version:"1"},version=1,failNext=false;
 const requests=[];
 let stock=initialStock,occupied=!initiallyFree;
 const stockPayload=()=>({items:[{...product,remaining:stock,status:stock===0?"sold_out":stock===null?"available":"low"}],total:1});
 const floor=()=>({items:[{id:order.tableId,name:order.tableName,zone:"Salón",seats:4,order:occupied?order:null}]});
 const packet=()=>({source:`/v1/admin/orders/${order.id}`,version:String(++version),status:200,topics:["orders","kitchen"],payload:JSON.stringify(order)});
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,"http://localhost");
  if(url.pathname==="/fixture.js"){res.setHeader("Content-Type","text/javascript");res.end(script);return}
  if(url.pathname.endsWith(".woff2")){res.end(readFileSync(resolve(root,".next/static/media",url.pathname.split("/").at(-1))));return}
  if(url.pathname.startsWith("/api/")){
   const recorded={method:req.method,path:url.pathname,query:url.search};requests.push(recorded);
   res.setHeader("Content-Type","application/json");
   if(url.pathname===`/api/admin/orders/${order.id}/status`&&req.method==="PATCH"){
    let raw="";for await(const chunk of req)raw+=chunk;
    const status=JSON.parse(raw).status;
    order={...order,version:String(Number(order.version)+1),status,serviceItems:order.serviceItems.map(item=>({...item,status}))};
    res.end(JSON.stringify(order));return;
   }
   if(url.pathname===`/api/admin/orders/${order.id}/bill/close`&&req.method==="POST"){
    order={...order,version:String(Number(order.version)+1),billClosedAt:new Date().toISOString(),accountState:"awaiting_payment"};
    res.end(JSON.stringify(order));return;
   }
   if(url.pathname===`/api/admin/orders/${order.id}/items`&&req.method==="POST"){
    let raw="";for await(const chunk of req)raw+=chunk;
    const input=JSON.parse(raw);
    recorded.requestKey=input.requestKey;
    if(failNext){failNext=false;res.writeHead(503);res.end(JSON.stringify({message:"Fallo de prueba al enviar a cocina"}));return}
    if(stock!==null){stock-=input.items.reduce((sum,item)=>sum+Number(item.qty),0);version++;}
    const items=input.items.map((item,index)=>({...item,id:`new-${order.items.length+index}`,name:product.name,qty:String(item.qty),unitPrice:product.price,itemType:"product"}));
    const total=String(Number(order.total)+items.reduce((sum,item)=>sum+Number(item.qty)*Number(item.unitPrice),0));
    order={...order,version:String(Number(order.version)+1),items:[...order.items,...items],subtotal:total,total,remainingAmount:total,updatedAt:new Date().toISOString(),serviceItems:[...order.serviceItems,...items.map(item=>({id:`service-${item.id}`,orderItemId:item.id,productId:item.productId,name:item.name,qty:item.qty,destination:"kitchen",destinationLabel:"Cocina",status:"pendiente",statusLabel:"Pendiente"}))]};
    res.end(JSON.stringify(order));return;
   }
   if(url.pathname===`/api/admin/orders/${order.id}`){
    if(req.method==='PATCH'){
     let raw='';for await(const chunk of req)raw+=chunk;
     const input=JSON.parse(raw),items=input.items.map((item,index)=>({...item,id:item.id??`edited-${index}`,name:product.name,qty:String(item.qty),unitPrice:String(item.unitPrice)}));
     const total=String(items.reduce((sum,item)=>sum+Number(item.qty)*Number(item.unitPrice),0));
     order={...order,version:String(Number(order.version)+1),items,subtotal:total,total,remainingAmount:total};
    }
    res.setHeader("X-Fudia-Live-UID",uid);res.setHeader("X-Fudia-Live-Source",sourceId);res.setHeader("X-Fudia-Live-Version",String(version));res.end(JSON.stringify(order));return;
   }
   if(url.pathname==="/api/admin/orders/floor"){
    if(initiallyFree){res.setHeader("X-Fudia-Live-UID",uid);res.setHeader("X-Fudia-Live-Source",floorId);res.setHeader("X-Fudia-Live-Version",String(version))}
    res.end(JSON.stringify(floor()));return
   }
   if(url.pathname==="/api/admin/orders"){res.end(JSON.stringify({items:[order],total:1,channelOptions:[{value:"salon",label:"Salón"}],channelCounts:{salon:1}}));return}
   if(url.pathname==="/api/admin/product-availability"){if(initialStock!==null){res.setHeader("X-Fudia-Live-UID",uid);res.setHeader("X-Fudia-Live-Source",sourceId);res.setHeader("X-Fudia-Live-Version",String(version));}res.end(JSON.stringify(stockPayload()));return}
   if(url.pathname==="/api/admin/categories"||url.pathname==="/api/admin/note-shortcuts"){res.end('{"items":[],"total":0}');return}
   res.writeHead(404);res.end(JSON.stringify({message:`Ruta no prevista: ${url.pathname}`}));return;
  }
  res.setHeader("Content-Type","text/html; charset=utf-8");res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}main{padding:16px}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>`);
 });
 await new Promise(done=>server.listen(0,"127.0.0.1",done));
 const stockPackets=value=>{stock=value;version++;return [...new Set(requests.filter(r=>r.path==="/api/admin/product-availability").map(r=>r.path+r.query))].map(source=>({source,version:String(version),status:200,topics:["inventory","availability"],payload:JSON.stringify(stockPayload())}));};
 const setOccupied=value=>{occupied=value;return {source:"/v1/admin/orders/floor",version:String(++version),status:200,topics:["orders","salon"],payload:JSON.stringify(floor())}};
 return {stockPackets,setOccupied,origin:`http://127.0.0.1:${server.address().port}`,requests,packet,editable(){order={...order,status:'nuevo',items:[],serviceItems:[]}},ready(){order={...order,version:String(Number(order.version)+1),status:"listo",serviceItems:order.serviceItems.map(item=>({...item,status:"listo"}))};return packet()},fail(){failNext=true},external(){order={...order,version:String(Number(order.version)+1),notes:"Cambio de otro mozo"};return packet()},reset(){order={...structuredClone(exampleOrder),version:"1"};version=1;stock=initialStock;failNext=false;requests.length=0},close:()=>new Promise(done=>server.close(done))};
}
