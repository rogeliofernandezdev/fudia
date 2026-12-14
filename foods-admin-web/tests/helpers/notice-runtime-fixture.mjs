import {build} from "esbuild";
import {createServer} from "node:http";
import {readFileSync} from "node:fs";
import {resolve} from "node:path";

export const noticeCases=[
 ["personnel_approval","Horas pendientes de revisión","general"],
 ["table_order","Mesa Terraza envió un pedido","general"],
 ["counter_order","Venta de mostrador registrada",null],
 ["delivery_order","Pedido de delivery de Ana","general"],
 ["pickup_order","Pedido para recojo de Ana","general"],
 ["order_ready","Mesa Terraza · listo para entregar","general"],
 ["bill_requested","Mesa Terraza pidió la cuenta","general"],
 ["assistance_requested","Mesa Terraza solicita atención","general"],
 ["stale_account","Revisar cuenta de Mesa Terraza",null],
 ["delivery_unassigned","Ninguna central aceptó el delivery","alert"],
 ["delivery_pickup_delayed","El repartidor demora en recoger","alert"],
 ["reservation_no_show","Reserva de Ana sin asistencia","general"],
 ["pay_detected","Pago recibido por Yape","yape"],
 ["pay_detected","Pago recibido por Plin","plin"],
];
const uid="a".repeat(64),noticeId="aabbccdd-0000-4000-8000-000000000000",payId="aabbccdd-0000-4000-8000-000000000001";

export async function noticeRuntimeFixture({firestore=false}={}){
 const root=process.cwd();
 const output=await build({stdin:{loader:"tsx",resolveDir:root,contents:`
import React from 'react';import {createRoot} from 'react-dom/client';
import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {NotificationBell} from './src/modules/notifications/presentation/notification-bell';
import {PayNoticeLayer} from './src/modules/payment-devices/presentation/pay-notice-layer';
import {PayCollectionProvider} from './src/modules/payment-devices/presentation/pay-collection-context';
import {LiveUpdates} from './src/shared/live/live-updates';
import {bindLiveQueries,applyLiveResponse,setLiveResponseConnection} from './src/shared/live/live-responses';
import {unlockAudio} from './src/shared/audio';
window.noticeFixture={snapshots:new Map()};
const client=new QueryClient({defaultOptions:{queries:{retry:false,refetchOnWindowFocus:false}}});
bindLiveQueries(client);setLiveResponseConnection('${uid}',true);
window.noticeFixture.deliver=${firestore?`async packets=>{await Promise.all(packets.map(packet=>window.noticeFixture.snapshots.get(packet.id)?.({exists:()=>true,metadata:{fromCache:false},data:()=>packet.data})))}`:`packets=>{const topics=new Set();for(const packet of packets)applyLiveResponse('${uid}',packet.id,packet.data).forEach(topic=>topics.add(topic));window.noticeFixture.live?.events.change(JSON.stringify({topics:[...topics]}))}`};
window.noticeFixture.refetch=()=>client.invalidateQueries({queryKey:['staff-notices']});
window.noticeFixture.observe=()=>{window.noticeFixture.counts=[];const button=document.querySelector('.notification-trigger');window.noticeFixture.counts.push(button.getAttribute('aria-label'));new MutationObserver(()=>window.noticeFixture.counts.push(button.getAttribute('aria-label'))).observe(button,{attributes:true,attributeFilter:['aria-label']})};
createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><PayCollectionProvider><LiveUpdates/><button id='unlock-audio' onClick={unlockAudio}>Habilitar audio de prueba</button><header style={{height:64,display:'flex',justifyContent:'flex-end'}}><NotificationBell/></header><PayNoticeLayer/></PayCollectionProvider></QueryClientProvider>);
`},bundle:true,write:false,outdir:resolve(root,".cache/notice-runtime"),jsx:"automatic",alias:{"@":resolve(root,"src")},define:{"process.env.NODE_ENV":'"development"',"process.env.NEXT_PUBLIC_LIVE_TRANSPORT":'"firestore"'},plugins:[{name:"test-boundaries",setup(b){
 const modules={
  providers:`export const useMoney=()=>value=>'S/ '+Number(value||0).toFixed(2);export const useSession=()=>({user:{id:'cashier'},organization:{id:'restaurant'},location:{id:'location',country:'PE',timezone:'America/Lima'},can:()=>true});export const useFeedback=()=>({notify:()=>{}});`,
  design:`export {Button,IconButton,Select,Pagination,Status,Tag} from './src/design-system/page-header';export {ConfirmDialog} from './src/design-system/confirm-dialog';export {EmptyState,ErrorState} from './src/design-system/states';export {SearchField} from './src/design-system/search-field';export {Skeleton,TableSkeleton} from './src/design-system/skeleton';export {Modal,ModalBody,ModalFooter} from './src/design-system/modal';export {FormDisclosure} from './src/design-system/form-controls';export {Icon} from './src/design-system/icons';export {IconTile} from './src/design-system/icon-tile';export {SummaryTiles} from './src/design-system/summary-tiles';export {FormField} from './src/design-system/form-field';export {FormSection} from './src/design-system/form-section';`,
  payments:`export {PayProviderTag} from './src/modules/payment-devices/presentation/pay-status-tag';export {usePayLeader} from './src/modules/payment-devices/presentation/use-pay-leader';export {PayNotificationOpener} from './src/modules/payment-devices/presentation/pay-notification-opener';`,
  navigation:`export const useRouter=()=>({push:route=>{window.noticeFixture.route=route}});`,
  link:`import React from 'react';export default function Link({children,...props}){return <a {...props}>{children}</a>}`,
  channel:`export const openLiveChannel=(_url,options)=>{window.noticeFixture.live=options;queueMicrotask(()=>options.onConnected(true));return()=>{}};`,
  wake:`export const usePayDeviceWake=()=>null;`,
  api:`import {apiFetch} from './src/shared/api/client';export const listPayNotifications=()=>apiFetch('pay-notifications?status=detected');export const getPayNotification=id=>apiFetch('pay-notifications/'+id);export const payCollectionAccess=async()=>({allowed:false});export const paySalesMethods=async()=>({items:[]});export const searchPayOrders=async()=>({items:[]});export const payOrderDetail=async()=>({});export const listPayNotificationPage=async()=>({items:[]});export const associatePayNotification=async()=>{throw new Error('Test-only: no payments')};export const dismissPayNotification=async()=>{throw new Error('Test-only: no payments')};`,
  firebase:`export const initializeApp=()=>({});export const deleteApp=async()=>{};export const getAuth=()=>({});export const initializeAuth=()=>({});export const inMemoryPersistence={};export const signInWithCustomToken=async()=>{};export const signOut=async()=>{};export const getFirestore=()=>({});export const initializeFirestore=()=>({});export const memoryLocalCache=()=>({});export const terminate=async()=>{};export const doc=(_,a,b,c,id)=>id;export const onSnapshot=(id,options,callback)=>{window.noticeFixture.snapshots.set(id,callback);queueMicrotask(()=>callback({exists:()=>false,metadata:{fromCache:false}}));return()=>window.noticeFixture.snapshots.delete(id)};`,
 };
 for(const [filter,path]of [[/^@\/providers(?:\/session-context)?$/,"providers"],[/^@\/design-system$/,"design"],[/^@\/modules\/payment-devices$/,"payments"],[/^next\/navigation$/,"navigation"],[/^next\/link$/,"link"],...(firestore?[[/^firebase\//,"firebase"]]:[[/live-channel$/,"channel"]]),[/use-pay-device-wake$/,"wake"],[/pay-devices-api$/,"api"]])b.onResolve({filter},()=>({path,namespace:"fixture"}));
 b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({loader:"tsx",resolveDir:root,contents:modules[path]}));
 }}],logLevel:"warning"});
 const script=output.outputFiles.find(f=>f.path.endsWith(".js")).text,css=output.outputFiles.find(f=>f.path.endsWith(".css"))?.text??"";
 let sequence=3,version=1,failNext=false;
 const feed={items:Array.from({length:3},(_,i)=>({id:`seed-${i}`,kind:"counter_order",title:`Aviso inicial ${i+1}`,detail:"Prueba local",createdAt:new Date(Date.now()-60000-i*1000).toISOString(),read:false})),unread:3};
 const payments=[];const requests=[];
 const refresh=()=>{feed.unread=feed.items.filter(n=>!n.read).length};
 const packets=()=>{version++;return [{id:noticeId,data:{source:"/v1/admin/notices",version:String(version),payload:JSON.stringify(feed),status:200,topics:["notices"]}},{id:payId,data:{source:"/v1/admin/pay-notifications?status=detected",version:String(version),payload:JSON.stringify({items:payments,total:payments.length}),status:200,topics:["pay"]}}]};
 const server=createServer((request,response)=>{
  const url=new URL(request.url,"http://localhost");
  if(url.pathname.startsWith("/api/"))requests.push({method:request.method,path:url.pathname});
  if(url.pathname==="/bundle.js"){response.setHeader("Content-Type","text/javascript");response.end(script);return}
  if(firestore&&url.pathname==="/api/admin/events"){response.setHeader("Content-Type","application/json");response.end(JSON.stringify({uid,token:"synthetic",config:{},renewAfterMs:240000}));return}
  if(url.pathname==="/api/admin/notices"&&request.method==="GET"){
   response.setHeader("Content-Type","application/json");response.setHeader("X-Fudia-Live-UID",uid);response.setHeader("X-Fudia-Live-Source",noticeId);response.setHeader("X-Fudia-Live-Version",String(version));response.end(JSON.stringify(feed));return;
  }
  if(url.pathname==="/api/admin/pay-notifications"){
   response.setHeader("Content-Type","application/json");response.setHeader("X-Fudia-Live-UID",uid);response.setHeader("X-Fudia-Live-Source",payId);response.setHeader("X-Fudia-Live-Version",String(version));response.end(JSON.stringify({items:payments,total:payments.length}));return;
  }
  if(url.pathname.startsWith("/api/admin/notices/")&&request.method==="POST"){
   const failed=failNext;failNext=false;
   setTimeout(()=>{if(failed){response.writeHead(503,{"Content-Type":"application/json"});response.end('{"message":"Fallo sintético de escritura"}');return}const id=url.pathname.split("/")[4];feed.items.forEach(n=>{if(id==="read"||n.id===id)n.read=true});refresh();response.writeHead(204);response.end()},400);return;
  }
  if(url.pathname.startsWith("/brands/")){response.setHeader("Content-Type","image/png");response.end(readFileSync(resolve(root,"public",url.pathname.slice(1))));return}
  response.setHeader("Content-Type","text/html; charset=utf-8");response.end(`<!doctype html><html lang="es"><head><meta name="viewport" content="width=device-width,initial-scale=1"><title>Prueba local de avisos</title><style>${css}:root{--size-44:44px;--size-64:64px;--size-380:380px;--space-6:24px;--space-3:12px;--space-4:16px;--space-8:32px;--size-70:70px;--surface:white;--ink-950:#222;--line:#ddd;--radius-card:16px;--size-320:320px;--size-24:24px;--size-96:96px;--z-toast:900;--z-popover:800}body{font-family:Arial;margin:16px}#unlock-audio{position:fixed;bottom:16px;left:16px;z-index:2000}.notification-list{padding:0}.notification-toast,.pay-notice{padding:12px}.notification-live{position:absolute;clip:rect(0,0,0,0)}button{min-height:44px}</style></head><body><div id="root"></div><script src="/bundle.js"></script></body></html>`);
 });
 await new Promise(resolve=>server.listen(0,"127.0.0.1",resolve));
 return {origin:`http://127.0.0.1:${server.address().port}`,requests,packets,fail(){failNext=true},emit(kind,title,provider){
  const id=`notice-${++sequence}`;const notice={id,kind,title,detail:"Prueba local de avisos",createdAt:new Date().toISOString(),read:false};
  if(provider){const paymentId=`payment-${sequence}`;notice.payNotificationId=paymentId;payments.unshift({id:paymentId,deviceId:"test-device",deviceName:"Equipo de prueba",provider,eventKey:paymentId,senderName:"Persona de prueba",amount:"10.50",currency:"PEN",occurredAt:new Date().toISOString(),status:"detected",createdAt:new Date().toISOString()})}
  feed.items.unshift(notice);refresh();return {id,packets:packets(),unread:feed.unread};
 },close:()=>new Promise(resolve=>server.close(resolve))};
}

/** Record only this test page's real Web Audio render, leaving the normal
 * destination connected. No microphone/system-wide audio is captured. */
export function captureBrowserAudio(){
 const Native=window.AudioContext;
 window.noticeAudio={chunks:[],recording:false,rate:0,contexts:[]};
 window.AudioContext=class extends Native{
  constructor(...args){
   super(...args);const state=window.noticeAudio;state.rate=this.sampleRate;state.contexts.push(this);
   const processor=this.createScriptProcessor(2048,1,1);
   processor.onaudioprocess=event=>{if(state.recording)state.chunks.push(Array.from(event.inputBuffer.getChannelData(0)))};
   processor.connect(this.destination);
   const createGain=this.createGain.bind(this);
   this.createGain=()=>{const gain=createGain(),connect=gain.connect.bind(gain);gain.connect=(destination,...rest)=>{if(destination===this.destination)connect(processor);return connect(destination,...rest)};return gain};
  }
 };
}
