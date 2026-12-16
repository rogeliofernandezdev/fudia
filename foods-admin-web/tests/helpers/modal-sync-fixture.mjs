// Real pages and dialogs, synthetic HTTP/Firestore DTOs; no business writes.
import {build} from "esbuild";
import {createServer} from "node:http";
import {readFileSync,readdirSync,existsSync} from "node:fs";
import {resolve} from "node:path";
import {cashReportFixture} from "./cash-report-fixture.mjs";
import {exampleOrder} from "./order-detail-fixture.mjs";

const uid="a".repeat(64);
export async function modalSyncFixture({checkout=false}={}){
 const root=process.cwd();
 const bundle=await build({stdin:{resolveDir:root,loader:"tsx",contents:`
import React from 'react';import {createRoot} from 'react-dom/client';import {QueryClient,QueryClientProvider} from '@tanstack/react-query';
import {CustomersManager} from './src/modules/customers/presentation/customers-manager';
import {CashPage} from './src/modules/operations/cash/presentation/cash-page';
import {SalesPage} from './src/modules/sales/presentation/sales-page';
import {POSPage} from './src/modules/operations/pos/presentation/pos-page';
import {PurchasesPage} from './src/modules/supply/purchases/presentation/purchases-page';
import {PayNotificationsPanel} from './src/modules/payment-devices/presentation/pay-notifications-panel';
import {PartnerPanel} from './src/modules/delivery-panel/presentation/partner-panel';
import {WhatsAppChannelEditor} from './src/modules/platform/presentation/whatsapp-channel-editor';
import {LiveUpdates} from './src/shared/live/live-updates';import {liveRefetchInterval} from './src/shared/live/live-state';
import {bindLiveQueries,applyLiveResponse,setLiveResponseConnection} from './src/shared/live/live-responses';
import {refreshQueriesAfterWrite} from './src/shared/live/confirmed-queries';
const client=new QueryClient({defaultOptions:{queries:{retry:false,staleTime:20000,refetchOnWindowFocus:false,refetchOnReconnect:false,refetchInterval:liveRefetchInterval}}});bindLiveQueries(client);setLiveResponseConnection('${uid}',true);
window.modalFixture={client,sinks:new Set(),refresh:keys=>refreshQueriesAfterWrite(client,keys),deliver:packets=>{
 const topics=new Set(),sources=new Set();
 for(const packet of packets){
  const affected=applyLiveResponse('${uid}',packet.id,packet.data);
  if(affected.length){sources.add(packet.data.source);affected.forEach(topic=>topics.add(topic))}
 }
 window.modalFixture.live.events.change(JSON.stringify({topics:[...topics],sources:[...sources]}));
}};
const page=location.pathname;const body=page==='/partner'?<PartnerPanel/>:page==='/whatsapp'?<WhatsAppChannelEditor initial={{countryCode:'PE',displayName:'Canal inicial',provider:'WHATSMEOW',phoneNumber:'',active:false}} countries={[{code:'PE',name:'Perú',defaultCurrency:'PEN',callingCode:'+51'}]} usedCountries={[]} providers={[{value:'WHATSMEOW',label:'WhatsApp vinculado'}]} pending={false} onClose={()=>{}} onSave={draft=>window.modalFixture.saved=draft}/>: page==='/customers'?<CustomersManager/>:page==='/cash'?<CashPage/>:page==='/sales'?<SalesPage/>:page==='/pos'?<POSPage/>:page==='/purchases'?<PurchasesPage/>:<PayNotificationsPanel dateTime={value=>value}/>;
createRoot(document.getElementById('root')).render(<QueryClientProvider client={client}><LiveUpdates/>{body}</QueryClientProvider>);
`},bundle:true,write:false,outdir:resolve(root,".cache/modal-sync"),jsx:"automatic",alias:{"@":resolve(root,"src")},define:{"process.env.NODE_ENV":'"development"'},plugins:[{name:"test-boundaries",setup(b){
 const modules={
  providers:`export const useMoney=()=>value=>'S/ '+Number(value||0).toFixed(2);export const useSession=()=>({user:{id:'cashier'},organization:{id:'restaurant'},location:{id:'location',country:'PE',timezone:'America/Lima'},modules:{},can:()=>true});export const useFeedback=()=>({notify:value=>{window.modalFixture.feedback=value}});export const useSettings=()=>({currency:'PEN',currencySymbol:'S/',currencyPosition:'before'});export const useCurrency=()=>({symbol:'S/',position:'before'});`,
  design:['page-header','icons','icon-tile','skeleton','states','modal','dialog','confirm-dialog','form-controls','form-field','form-section','search-field','tabs','detail-view','data-table','remote-modal-skeleton','summary-tiles','stat-card','tooltip','radio-check'].map(name=>`export * from './src/design-system/${name}'`).join(';')+';export const RouteMap=()=>null;',
  fiscal:`export * from './src/modules/einvoicing/domain/fiscal';export * from './src/modules/einvoicing/presentation/checkout-fiscal-section';export const FiscalStatus=()=>null;export const useCheckoutOptions=()=>({isFetchedAfterMount:true,data:{enabled:false}});export const FiscalPrintDialog=()=>null;`,
  pos:`export * from './src/modules/operations/pos/infrastructure/pos-api';export {RefundDialog} from './src/modules/operations/pos/presentation/pos-dialogs';`,
  orders:`export {OrderChannel} from './src/modules/operations/orders/presentation/order-channel';export {lineServiceState} from './src/modules/operations/orders/presentation/order-meta';`,
  payments:`export {PayNotificationsPanel} from './src/modules/payment-devices/presentation/pay-notifications-panel';export const usePayCollection=()=>({open:null});export const PayCollectionRegistration=()=>null;`,
  attendance:`export const PersonnelPanel=()=>null;`,expenses:`export const ExpensesPanel=()=>null;`,
  map:`export const LocationMap=()=>null;`,
  link:`import React from 'react';export default function Link({children,...props}){return <a {...props}>{children}</a>}`,
  navigation:`const router={replace:()=>{},push:()=>{}};export const useRouter=()=>router;export const usePathname=()=>location.pathname;export const useSearchParams=()=>new URLSearchParams(location.search);`,
  dynamic:`import React,{Suspense,lazy} from 'react';export default function dynamic(loader){const Component=lazy(()=>loader().then(defaultExport=>({default:defaultExport})));return props=><Suspense fallback={null}><Component {...props}/></Suspense>}`,
  channel:`export const openLiveChannel=(_url,options)=>{window.modalFixture.sinks.add(options);window.modalFixture.live={onConnected:value=>{for(const sink of window.modalFixture.sinks)sink.onConnected(value)},events:{change:value=>{for(const sink of window.modalFixture.sinks)sink.events.change?.(value)}}};queueMicrotask(()=>options.onConnected(true));return()=>window.modalFixture.sinks.delete(options)};`,
 };
 const mappings=[[/^@\/providers(?:\/.*)?$/,"providers"],[/^@\/design-system$/,"design"],[/^@\/design-system\/location-map$/,"map"],[/^@\/modules\/einvoicing$/,"fiscal"],[/^@\/modules\/operations\/pos$/,"pos"],[/^@\/modules\/operations\/orders$/,"orders"],[/^@\/modules\/payment-devices$/,"payments"],[/^@\/modules\/attendance$/,"attendance"],[/^@\/modules\/expenses\/presentation\/expenses-page$/,"expenses"],[/pay-collection-context$/,"payments"],[/^next\/link$/,"link"],[/^next\/navigation$/,"navigation"],[/^next\/dynamic$/,"dynamic"],[/live-channel$/,"channel"]];
 for(const [filter,path]of mappings)b.onResolve({filter},()=>({path,namespace:"fixture"}));
 b.onLoad({filter:/.*/,namespace:"fixture"},({path})=>({loader:"tsx",resolveDir:root,contents:modules[path]}));
 }}],logLevel:"warning"});
 const script=bundle.outputFiles.find(f=>f.path.endsWith(".js")).text;
 const css=readdirSync(resolve(root,".next/static/css")).filter(f=>f.endsWith(".css")).map(f=>readFileSync(resolve(root,".next/static/css",f),"utf8")).join("\n")+"\n"+(bundle.outputFiles.find(f=>f.path.endsWith(".css"))?.text??"");
 let customer,shift,order,payment,receipt,purchase,checkoutPaid=false,version=0;const models=new Map(),requests=[],unhandled=[];
 function reset(){
  models.clear();requests.length=0;unhandled.length=0;checkoutPaid=false;
  partnerName='Central sintética';partnerOrders=[];pairing={provider:'WHATSMEOW',countryCode:'PE',sessionRef:linkRef,state:'pairing',phoneNumber:'',qrCode:'synthetic-private-qr',expiresAt:new Date(Date.now()+600000).toISOString(),revision:1};
  customer={id:"customer",code:"",customerType:"person",displayName:"Ana Prado",documentType:"DNI",documentNumber:"12345678",phone:"999123456",email:"",preferredChannel:"none",preferences:"",notes:"",marketingConsent:false,vipOverride:false,visitCount:1,totalSpent:"30",lastPurchaseAt:null,active:true,segment:"new",addresses:[]};
  shift={...cashReportFixture().shift,status:"open",closedAt:null,closingExpectedAmount:null,closingCountedAmount:null,varianceAmount:null,closingNote:"",openedById:"cashier",expectedAmount:"450.00"};
  order={...structuredClone(exampleOrder),id:"order",status:"entregado",billClosedAt:"2026-12-11T12:00:00Z",paidAmount:"10",remainingAmount:"20",serviceItems:exampleOrder.serviceItems.map(item=>({...item,status:"entregado",statusLabel:"Entregado"}))};
  if(checkout)order={...order,total:"14.00",paidAmount:"0.00",remainingAmount:"14.00",items:[
   {id:"potato-first",productId:"potato",name:"Papa a la huancaína",qty:"1.00",unitPrice:"5.00",note:""},
   {id:"drink",productId:"drink",name:"Chicha morada",qty:"1.00",unitPrice:"4.00",note:""},
   {id:"potato-second",productId:"potato",name:"Papa a la huancaína",qty:"1.00",unitPrice:"5.00",note:""},
  ]};
  payment={id:"detected",deviceId:"phone",deviceName:"Teléfono de prueba",provider:"yape",eventKey:"fixture",senderName:"Rosa Torres",amount:"10",currency:"PEN",occurredAt:new Date().toISOString(),status:"detected",createdAt:new Date().toISOString()};
  receipt={id:"receipt",code:"",purchaseOrderId:"purchase",number:"",supplierName:"Proveedor de prueba",notes:"",createdByName:"Ana",createdAt:new Date().toISOString(),itemCount:1,items:[{id:"receipt-line",purchaseOrderItemId:"line",inventoryItemId:"ingredient",itemName:"Arroz",quantity:"10",presentationType:"unit",presentationName:"Kilogramo",unitsPerPresentation:"1",stockQuantity:"10",unitCost:"4",returnedQuantity:"0",returnableQuantity:"10"}]};
  purchase={id:"purchase",number:"",supplierId:"supplier",supplierName:"Proveedor de prueba",status:"partially_received",total:"80",notes:"",expectedAt:null,itemCount:1,createdAt:new Date().toISOString(),updatedAt:new Date().toISOString(),approvedAt:new Date().toISOString(),receivedAt:null,cancelledAt:null,items:[{id:"line",inventoryItemId:"ingredient",itemName:"Arroz",sku:"",unit:"kg",unitName:"Kilogramo",presentationType:"unit",presentationName:"Kilogramo",unitsPerPresentation:"1",quantity:"20",receivedQuantity:"10",pendingQuantity:"10",stockQuantity:"20",unitCost:"4",lineTotal:"80"}],history:[{id:"receipt",kind:"receipt",code:"",reason:"",notes:"",createdByName:"Ana",createdAt:new Date().toISOString(),itemCount:1}]};
 }
 const linkRef='871e4e24-d031-42fc-82bc-1b7961dcf2cc';
 const linkSource='/api/platform/whatsapp-link-sessions/'+linkRef;
 let partnerName='Central sintética';
 let partnerOrders=[];
 let pairing={provider:'WHATSMEOW',countryCode:'PE',sessionRef:linkRef,state:'pairing',phoneNumber:'',qrCode:'synthetic-private-qr',expiresAt:new Date(Date.now()+600000).toISOString(),revision:1};
 reset();
 function dto(source){
  const path=new URL(source,"http://localhost").pathname;
  if(path==='/api/delivery-partner/panel')return {partnerName,active:true,orders:partnerOrders,failedDeliveries:[]};
  if(path==='/api/delivery-partner/session')return {operator:{name:'Operador sintético',email:'operador@example.invalid',mustChangePassword:false},partner:{name:partnerName,active:true}};
  if(path==='/api/platform/whatsapp-channels/link'||path===linkSource)return pairing;
  if(path==="/api/admin/customers")return {items:[customer],total:1,channelOptions:[],segmentOptions:[],customerTypeOptions:[],documentTypeOptions:[{value:"DNI",label:"DNI"}]};
  if(path==="/api/admin/customers/customer")return customer;
  if(path==="/api/admin/cash-registers")return {items:[{id:"register",code:"",name:"Caja principal",active:true,blindClose:false,openShift:shift}]};
  if(path==="/api/admin/cash-shifts/shift")return shift;
  if(path.endsWith("/tips"))return {available:"0",recipients:[],report:{cashCollected:"0",otherCollected:"0",direct:"0",cashPaidOut:"0",otherPaidOut:"0",pending:"0",receipts:[],payouts:[]}};
  if(path.endsWith("/report"))return {...cashReportFixture(1),persisted:false,shift};
  if(path==="/api/admin/pos/access")return {shift:{id:shift.id,cashRegisterName:shift.cashRegisterName,openedByName:shift.openedByName},canChooseShift:false};
  if(path==="/api/admin/pos/orders")return {items:[{...order,billClosed:true,paymentStatus:"partial",paidAt:new Date().toISOString(),paymentMethods:[],itemsText:"Caldo y chicha"}],total:1,amountTotal:"10",channelOptions:[{value:"salon",label:"Salón"}]};
  if(path==="/api/admin/pos/orders/order")return {order,paidAmount:order.paidAmount,remainingAmount:order.remainingAmount,paymentStatus:Number(order.remainingAmount)===0?"paid":"partial",payments:[],payableItems:checkout?order.items.map(item=>({orderItemId:item.id,name:item.name,qty:item.qty,unitPrice:item.unitPrice,remainingQty:checkoutPaid&&item.id==="potato-first"?"0.00":item.qty})):[]};
  if(path==="/api/admin/payment-methods/operational")return {items:[{code:"yape",name:"Yape",affectsCash:false},{code:"cash",name:"Efectivo",affectsCash:true}]};
  if(path==="/api/admin/pay-notifications")return {items:[payment],total:1};
  if(path==="/api/admin/pay-notifications/detected")return payment;
  if(path==="/api/admin/purchase-orders")return {items:[purchase],total:1,page:1,pageSize:10};
  if(path==="/api/admin/purchase-orders/purchase")return purchase;
  if(path==="/api/admin/purchase-receipts/receipt")return receipt;
  if(path==="/api/admin/suppliers")return {items:[{id:"supplier",name:"Proveedor de prueba",active:true}],total:1};
  if(path==="/api/admin/purchase-inventory-items"||path==="/api/admin/cash-users/options"||path.endsWith("/users"))return {items:[],total:0};
 }
 const server=createServer(async(req,res)=>{
  const url=new URL(req.url,"http://localhost");
  if(url.pathname==="/fixture.js"){res.setHeader("Content-Type","text/javascript");res.end(script);return}
  const asset=resolve(root,url.pathname.endsWith(".woff2")?`.next/static/media/${url.pathname.split("/").at(-1)}`:`public/${url.pathname}`);
  if((url.pathname.endsWith(".woff2")||url.pathname.startsWith("/brands/"))&&existsSync(asset)){res.end(readFileSync(asset));return}
  if(url.pathname.startsWith("/api/")){
   const source=url.pathname+url.search;requests.push({method:req.method,source});res.setHeader("Content-Type","application/json");
   if(req.method==="PATCH"&&url.pathname==="/api/admin/customers/customer"){let raw="";for await(const chunk of req)raw+=chunk;customer={...customer,...JSON.parse(raw)};res.end(JSON.stringify(customer));return}
   const body=dto(source);
   if(body!==undefined){
    if(req.headers["x-fudia-live"]==="1"){
     const canonical=source==="/api/platform/whatsapp-channels/link"?linkSource:source;
     if(canonical!==source)res.setHeader("X-Fudia-Live-Canonical-Source",canonical.replace("/api/","/v1/"));
     const model=models.get(canonical)??{id:`00000000-0000-4000-8000-${String(models.size+1).padStart(12,"0")}`};model.version=++version;models.set(canonical,model);
     res.setHeader("X-Fudia-Live-UID",uid);res.setHeader("X-Fudia-Live-Source",model.id);res.setHeader("X-Fudia-Live-Version",String(model.version));
    }
    res.end(JSON.stringify(body));return;
   }
   unhandled.push(source);res.statusCode=404;res.end(JSON.stringify({message:`Ruta de prueba no prevista: ${source}`}));return;
  }
  res.setHeader("Content-Type","text/html; charset=utf-8");res.end(`<!doctype html><html lang="es"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><style>${css}main{padding:16px}</style></head><body><main id="root"></main><script src="/fixture.js"></script></body></html>`);
 });
 await new Promise(done=>server.listen(0,"127.0.0.1",done));
 return {origin:`http://127.0.0.1:${server.address().port}`,requests,unhandled,reset,close:()=>new Promise(done=>server.close(done)),change(kind){
  const topics={customer:["customers"],cash:["cash"],order:["payments","orders"],checkout:["payments","orders"],payment:["pay"],purchase:["purchases"],purchaseAgain:["purchases"],partner:["delivery-partner"],qr:["whatsapp-link"],linked:["whatsapp-link"]}[kind];
  if(kind==='partner')partnerName='Central actualizada por Firestore';
  if(kind==='partner-order')partnerOrders=[{token:'b'.repeat(32),stage:'offer',orderCode:'PED-PRUEBA',orderStatus:'listo',paymentConfirmed:true,organizationName:'Restaurante de prueba',locationName:'Local de prueba',locationAddress:'',locationLatitude:null,locationLongitude:null,customerName:'Cliente de prueba',customerPhone:'',address:'Dirección de prueba',reference:'',latitude:null,longitude:null,distanceKm:null,notes:'',items:[{name:'Lomo saltado',quantity:1}],currencySymbol:'S/',subtotal:'25',deliveryFee:'5',total:'30',expiresInSeconds:300,createdAt:new Date().toISOString(),courierName:'',courierToken:'',pickupWaitSeconds:0,pickupAlert:'',pickupAlertAcknowledged:false,failAvailableInSeconds:0}];
  if(kind==='qr')pairing={...pairing,qrCode:'updated-private-qr',revision:2};
  if(kind==='linked')pairing={...pairing,state:'connected',phoneNumber:'+51999999999',qrCode:'',expiresAt:'',revision:3};
  if(kind==="customer")customer={...customer,displayName:customer.displayName==="Ana actualizada"?"Ana actualizada otra vez":"Ana actualizada"};
  if(kind==="cash")shift={...shift,expectedAmount:"470.00",incomeAmount:"450.00"};
  if(kind==="order")order={...order,paidAmount:"20",remainingAmount:"10"};
  if(kind==="checkout"){checkoutPaid=true;order={...order,paidAmount:"5.00",remainingAmount:"9.00"};}
  if(kind==="payment")payment={...payment,status:"associated"};
  if(kind==="purchase"){receipt={...receipt,items:receipt.items.map(item=>({...item,returnedQuantity:"2",returnableQuantity:"8"}))};purchase={...purchase,updatedAt:new Date().toISOString(),items:purchase.items.map(item=>({...item,receivedQuantity:"12",pendingQuantity:"8"}))};}
  if(kind==="purchaseAgain")receipt={...receipt,items:receipt.items.map(item=>({...item,returnedQuantity:"4",returnableQuantity:"6"}))};
  return [...models].map(([source,model])=>({id:model.id,data:{source:source.replace("/api/","/v1/"),version:String(++version),status:200,topics,payload:JSON.stringify(dto(source))}}));
 }};
}
