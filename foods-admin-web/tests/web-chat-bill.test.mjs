import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";

const require=createRequire(import.meta.url);
const tracking={};
vm.runInNewContext(ts.transpileModule(readFileSync("src/modules/concierge-web/domain/tracking.ts","utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:tracking});
const source=readFileSync("src/modules/concierge-web/presentation/restaurant-chat.tsx","utf8");
const compiled=ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX,esModuleInterop:true}}).outputText;
function render(overrides={}){
 const state={context:{organizationName:"Restaurante de prueba",locationName:"Local principal",name:"Mesa 1"},messages:[],cart:{items:[],total:"0.00"},mode:"table",pending:false,failed:false,active:true,...overrides};
 const queries=[{isSuccess:true},{data:state},{data:{items:[],currencySymbol:"S/"}}];
 const exports={};
 vm.runInNewContext(compiled,{exports,require:name=>{
  if(name==="../domain/tracking")return tracking;
  if(name==="@/shared/live/confirmed-queries")return {refreshQueriesAfterWrite:()=>{}};
  if(name==="@/shared/live/live-state")return {usesFirestore:()=>false};
  if(name.endsWith("reservation-card"))return {ReservationCard:()=>null};
  if(name.endsWith(".css")||name.endsWith("order-tracking"))return {};
  if(name==="@/shared/format/plain-text")return {plainText:value=>String(value??"").replace(/<[^>]*>/g,"").trim()};
  if(name==="@/shared/live/use-query-events")return {useQueryEvents:()=>false};
  if(name.includes("chat-api"))return {chatMenuEventsUrl:()=>"/menu-events"};
  if(name.endsWith("use-chat-events"))return {useChatEvents:()=>false,CHAT_LIVE_POLL:{pending:5000,idle:30000}};
  if(name==="@tanstack/react-query")return {useQuery:()=>queries.shift(),useQueryClient:()=>({getQueryState:()=>undefined}),useMutation:()=>({isPending:false,mutate:()=>{}})};
  if(name==="@/design-system"||name==="@/design-system/dialog")return new Proxy({},{get:()=>({children})=>React.createElement("div",null,children)});
  if(name==="next/image")return {default:()=>null};
  return require(name);
 }});
 return renderToStaticMarkup(React.createElement(exports.RestaurantChat,{qr:"a".repeat(32)}));
}

test("Pedir cuenta solo aparece con autorización vigente de entrega del backend",()=>{
 assert.doesNotMatch(render(),/Pedir cuenta/);
 assert.doesNotMatch(render({canRequestBill:false}),/Pedir cuenta/);
 assert.match(render({canRequestBill:true}),/Pedir cuenta/);
 for(const mode of ["counter","delivery"])assert.doesNotMatch(render({canRequestBill:true,mode}),/Pedir cuenta/);
 assert.doesNotMatch(render({canRequestBill:true,active:false}),/Pedir cuenta/);
 assert.doesNotMatch(render({canRequestBill:true,pending:true}),/Pedir cuenta/);
 assert.doesNotMatch(render({canRequestBill:true,cart:{items:[{productId:"p1",name:"Lomo",quantity:1}],total:"25.00"}}),/Pedir cuenta/);
});

test("Seguir pedido aparece solo cuando el chat tiene un pedido registrado para seguir",()=>{
 assert.doesNotMatch(render({mode:"delivery"}),/Seguir pedido/);
 assert.doesNotMatch(render({mode:"delivery",trackable:false}),/Seguir pedido/);
 assert.match(render({mode:"delivery",trackable:true}),/Seguir pedido/);
 assert.match(render({mode:"delivery",orderSummary:{fulfillment:"delivery"}}),/Compartir ubicación/);
 for(const fulfillment of [null,"pickup"])assert.doesNotMatch(render({mode:"delivery",orderSummary:{fulfillment}}),/Compartir ubicación/,"solo delivery solicita ubicación");
 assert.doesNotMatch(render({mode:"delivery",trackable:true,orderSummary:{fulfillment:"delivery"}}),/Compartir ubicación/,"la entrega del pedido registrado ya está fija");
});

test("el QR del local ofrece tres modalidades sin atención de mesa",()=>{
 const html=render({context:{organizationName:"Restaurante de prueba",locationName:"Local principal",name:"Delivery",serviceType:"delivery"},mode:"delivery",orderSummary:{fulfillment:null}});
 assert.match(html,/aria-label="Servicios del local"/);
 for(const label of ["Delivery","Reserva","Pedido en local"])assert.ok(html.includes(`>${label}</strong>`),label);
 assert.match(html,/acércate a caja para pagar/);
 assert.doesNotMatch(html,/Pedir cuenta|Compartir ubicación|aria-label="Acciones del chat"/);
});

test("Carta y Mi pedido aparecen en delivery o pedido en local, no en reserva",()=>{
 const base={context:{organizationName:"Restaurante de prueba",locationName:"Local principal",name:"Delivery",serviceType:"delivery"},mode:"delivery"};
 const reservationFlow=render({...base,orderSummary:{fulfillment:null},messages:[{id:"m1",role:"user",text:"Reservar",createdAt:1700000000,status:"sent"}]});
 assert.doesNotMatch(reservationFlow,/>Carta<\/button>|>Mi pedido<\/button>|aria-label="Acciones del chat"/);
 const withPreview=render({...base,orderSummary:{fulfillment:null},reservationPreview:{confirmationRef:"ref-1",autoConfirm:false,details:{}}});
 assert.match(withPreview,/>Mi reserva<\/button>/);
 assert.doesNotMatch(withPreview,/>Carta<\/button>|>Mi pedido<\/button>/);
 for(const fulfillment of ["delivery","pickup"]){
  const html=render({...base,orderSummary:{fulfillment}});
  assert.match(html,/>Carta<\/button>/,fulfillment);
  assert.match(html,/>Mi pedido<\/button>/,fulfillment);
 }
 for(const mode of ["table","counter"]){
  const html=render({mode});
  assert.match(html,/>Carta<\/button>/,mode);
  assert.match(html,/>Mi pedido<\/button>/,mode);
 }
});

test("Mi pedido no prepara confirmación automáticamente al abrirse; solo ofrece Confirmar cuando está listo",()=>{
 const item={productId:"p1",name:"Arroz con leche",quantity:1,unitPrice:"12.00",lineTotal:"12.00",note:"miel",modifiers:[],selections:[]};
 const ready=render({mode:"delivery",orderSummary:{subtotal:"12.00",deliveryFee:"5.00",total:"17.00",currencySymbol:"S/",fulfillment:"delivery"},cart:{items:[item],total:"12.00"},confirmationRef:"conf-1"});
 assert.match(ready,/>Confirmar pedido<\/button>/);
 assert.match(ready,/Una vez enviado, cualquier cambio o cancelación se coordina con el personal del local\./);
 assert.doesNotMatch(ready,/Completa los datos solicitados/);
 const withPhone=render({context:{organizationName:"La Rosa Chorrillana",locationName:"sede central",locationPhone:"014445555",name:"Delivery",serviceType:"delivery"},mode:"delivery",orderSummary:{subtotal:"12.00",deliveryFee:"5.00",total:"17.00",currencySymbol:"S/",fulfillment:"delivery"},cart:{items:[item],total:"12.00"},confirmationRef:"conf-1"});
 assert.match(withPhone,/Una vez enviado, cualquier cambio o cancelación se coordina con el local al 014445555\./);
 const draft=render({mode:"delivery",orderSummary:{subtotal:"12.00",deliveryFee:"5.00",total:"17.00",currencySymbol:"S/",fulfillment:"delivery"},cart:{items:[item],total:"12.00"},confirmationRef:null});
 assert.doesNotMatch(draft,/cualquier cambio o cancelación se coordina/);
});

test("Llamar mozo está siempre disponible en QR de mesa y cambia a Mozo avisado mientras está pendiente",()=>{
 const tableFresh=render({mode:"table"});
 assert.match(tableFresh,/Llamar mozo<\/button>/,"disponible antes de hacer pedido");
 assert.doesNotMatch(tableFresh,/Mozo avisado/);
 const tableNotified=render({mode:"table",handoffPending:true});
 assert.match(tableNotified,/class="is-notified"[^>]*disabled=""[^>]*>.*Mozo avisado<\/button>/);
 assert.doesNotMatch(tableNotified,/Llamar mozo<\/button>/);
 for(const mode of ["counter","delivery"]){
  assert.doesNotMatch(render({mode}),/Llamar mozo|Mozo avisado/,`no aparece en ${mode}`);
 }
});

test("Recomendaciones del chef aparecen bajo la bienvenida en QR de mesa cuando existen platos destacados disponibles",()=>{
 const welcome={id:"w1",role:"assistant",text:"Bienvenido a Restaurante de prueba.",createdAt:1700000000,status:"sent"};
 const dish={productId:"p1",name:"Arroz con mariscos",description:"<p>Salteado al wok con mariscos frescos.</p>",price:"38.00",imageUrl:null,categoryName:"Fondos",status:"available",isCombo:false,hasModifiers:false,recommended:true,remaining:null};
 const soldOut={...dish,productId:"p2",name:"Ceviche agotado",status:"sold_out"};
 const withChef=render({mode:"table",messages:[welcome],recommendedItems:[dish,soldOut],orderSummary:{subtotal:"0.00",deliveryFee:"0.00",total:"0.00",currencySymbol:"S/",fulfillment:"table"}});
 assert.match(withChef,/Recomendaciones del chef/);
 assert.match(withChef,/Arroz con mariscos/);
 assert.match(withChef,/Salteado al wok con mariscos frescos\./);
 assert.match(withChef,/S\/ 38\.00/);
 assert.match(withChef,/Ver carta/);
 assert.doesNotMatch(withChef,/Ceviche agotado/,"no recomienda platos agotados");
 assert.doesNotMatch(render({mode:"table",messages:[welcome],recommendedItems:[]}),/Recomendaciones del chef/,"sin destacados no muestra bloque vacío");
 assert.doesNotMatch(render({mode:"delivery",messages:[welcome],recommendedItems:[dish]}),/Recomendaciones del chef/,"solo aplica a QR de mesa");
});
