import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {detailComponents,exampleOrder} from "./helpers/order-detail-fixture.mjs";

const require=createRequire(import.meta.url);
const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

function compile(path,mocks={}){
  const exports={};
  const code=ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText;
  vm.runInNewContext(code,{exports,require:name=>name in mocks?mocks[name]:require(name)});
  return exports;
}

const serviceFlow=compile("src/modules/operations/orders/domain/service-flow.ts");
const actions=compile("src/modules/operations/orders/domain/order-actions.ts",{"./service-flow":serviceFlow});

test("Pedidos no muestra botón separado de Pedidos externos y pasa el origen externo en el canal",()=>{
  const manager=read("src/modules/operations/orders/presentation/orders-manager.tsx");
  assert.doesNotMatch(manager,/Pedidos externos|ExternalOrdersDialog/);
  assert.ok(manager.includes("decideExternalOrder"));
  assert.ok(manager.includes("externalProviderName={o.externalProviderName}"));

  const channel=read("src/modules/operations/orders/presentation/order-channel.tsx");
  assert.ok(channel.includes("vía {externalProviderName}"));
});

test("Detalle de pedido oculta Delivery Fudia y comisiones en delivery externo, y ofrece aceptar/rechazar si está pendiente",()=>{
  const detail=read("src/modules/operations/orders/presentation/order-detail-dialog.tsx");
  assert.ok(detail.includes('order.channel==="delivery"&&<OrderDispatchBlock key={order.id} order={order} money={money}/>'));
  const external=read("src/modules/operations/orders/presentation/external-order-dialog.tsx");
  assert.ok(external.includes("Aceptar y enviar a cocina"));
  assert.ok(external.includes("Motivo del rechazo"));
  assert.doesNotMatch(external,/Comisión|Impuesto de comisión|Neto informado|OrderDispatchBlock/);
  assert.doesNotMatch(detail,/externalPending|externalOrderId|externalProviderName|Rechazar pedido|repartidor/,"el detalle normal no conoce las plataformas externas");
  assert.doesNotMatch(detail,/Comisión|Impuesto de comisión|Neto informado/);

  const dispatchActions=read("src/modules/delivery/presentation/order-dispatch-actions.tsx");
  assert.ok(dispatchActions.includes("!order.externalOrderId"));
});

test("Acciones operativas: delivery externo pasa directo de listo a Entregar sin afectar delivery propio",()=>{
  assert.equal(actions.nextOrderAction({channel:"delivery",status:"nuevo",externalOrderId:"e1",externalPending:true}),null);
  assert.equal(actions.canCancelOrder({status:"nuevo",externalOrderId:"e1",externalPending:true}),false);
  assert.equal(actions.canCancelOrderItem({status:"confirmado",externalOrderId:"e1",items:[{id:"1",qty:1,unitPrice:23},{id:"2",qty:1,unitPrice:10}]},{id:"1",qty:1,unitPrice:23}),false);

  // Delivery externo aceptado, listo y pagado: entrega directa al repartidor externo (sin En camino).
  assert.deepEqual(
    JSON.parse(JSON.stringify(actions.nextOrderAction({channel:"delivery",status:"listo",remainingAmount:"0.00",externalOrderId:"e1",externalProviderName:"WariGoo"}))),
    {status:"entregado",label:"Entregar al repartidor",icon:"check"},
  );
  // Sin cobrar aún: no habilita entregar.
  assert.equal(actions.nextOrderAction({channel:"delivery",status:"listo",remainingAmount:"23.00",externalOrderId:"e1",externalProviderName:"WariGoo"}),null);
  assert.equal(actions.awaitingDispatchPayment({channel:"delivery",status:"listo",remainingAmount:"23.00",externalOrderId:"e1"}),true);

  // Delivery propio (sin externalOrderId): conserva «En camino» sin regresiones.
  assert.deepEqual(
    JSON.parse(JSON.stringify(actions.nextOrderAction({channel:"delivery",status:"listo",remainingAmount:"0.00"}))),
    {status:"en_camino",label:"En camino",icon:"truck"},
  );
});

const pendingOrder={...exampleOrder,id:"e1",channel:"delivery",status:"nuevo",tableId:"",tableName:"",customerName:"Ana Prueba",notes:"",total:"80.00",serviceItems:undefined,externalOrderId:"e1",externalPending:true,items:[{id:"1",productId:"p1",name:"Suspiro Limeño",qty:"2",unitPrice:"40.00",note:"Sin azúcar",itemType:"product"}]};

const {QueryClient,QueryClientProvider}=require("@tanstack/react-query");
function renderExternal(order=pendingOrder,{permissions=["orders.manage","cash.manage"],...props}={}){
  const {ExternalOrderContent}=detailComponents({permissions,cashCollection:true}),noop=()=>{};
  return renderToStaticMarkup(React.createElement(QueryClientProvider,{client:new QueryClient()},React.createElement(ExternalOrderContent,{order,canManage:permissions.includes("orders.manage"),busy:false,close:noop,decide:async()=>{},advance:noop,cancel:noop,...props})));
}
const accepted=(status,paid)=>({...pendingOrder,id:"o1",externalPending:false,externalProviderName:"WariGoo",status,paidAmount:String(paid),remainingAmount:String(80-paid),serviceItems:[{id:"s1",orderItemId:"1",name:"Suspiro Limeño",destination:"cocina",destinationLabel:"Cocina",status,statusLabel:status}]});

test("Por aceptar: el modal sirve para cualquier plataforma y solo deja aceptar o rechazar",()=>{
  for(const externalProviderName of ["WariGoo","Superfood","Musuq Delivery"]){
    assert.ok(renderExternal({...pendingOrder,externalProviderName}).includes(`Delivery · vía ${externalProviderName}`));
  }
  const html=renderExternal();
  for(const text of ["Ana Prueba","Suspiro Limeño","Sin azúcar","S/ 40.00 c/u","Total del pedido","S/ 80.00","Rechazar","Aceptar y enviar a cocina"])assert.ok(html.includes(text),text);
  assert.match(html,/Productos/);
  assert.doesNotMatch(html,/Seguimiento|Cobrar saldo|Saldo pendiente|Cancelar plato/);
  assert.match(renderExternal({...pendingOrder,externalProviderName:"Superfood"}),/<h2 id="order-detail-title">Pedido de Superfood<\/h2>/);
  assert.equal(html.match(/Ana Prueba/g).length,1,"el cliente solo sale en su tarjeta");
  assert.doesNotMatch(renderExternal(pendingOrder,{permissions:[]}),/Aceptar y enviar a cocina|Rechazar/);
});

test("Aceptado: el mismo modal sigue cocina, cobro en caja y entrega al repartidor",()=>{
  const cooking=renderExternal(accepted("confirmado",0));
  for(const text of ["Seguimiento","vía WariGoo","Saldo pendiente","Cancelar pedido"])assert.ok(cooking.includes(text),text);
  assert.doesNotMatch(cooking,/Rechazar|Aceptar y enviar|Cancelar plato|Cobrar saldo|Entregar al repartidor/,"se cobra cuando cocina termina");
  const unpaid=renderExternal(accepted("listo",0));
  assert.match(unpaid,/Falta cobrar en caja/);
  assert.match(unpaid,/Cobrar saldo/);
  assert.doesNotMatch(unpaid,/Entregar al repartidor/);
  const ready=renderExternal(accepted("listo",80));
  assert.match(ready,/Entregar al repartidor/);
  assert.doesNotMatch(ready,/Cobrar saldo|En camino/);
  const handed=renderExternal({...accepted("entregado",80),completedAt:"2026-12-22T13:00:00-05:00"});
  assert.match(handed,/Entregado al repartidor/);
  assert.doesNotMatch(handed,/Entregar al repartidor|Cobrar saldo/);
});

test("Solo los pedidos de plataformas externas abren su modal; los propios usan el normal",()=>{
  const {isExternalOrder}=detailComponents();
  assert.equal(isExternalOrder(pendingOrder),true);
  assert.equal(isExternalOrder(accepted("listo",80)),true);
  assert.equal(isExternalOrder({...exampleOrder,channel:"delivery"}),false);
  assert.equal(isExternalOrder(undefined),false);
  const manager=read("src/modules/operations/orders/presentation/orders-manager.tsx");
  assert.match(manager,/isExternalOrder\(detail\.data\)\?<ExternalOrderContent[\s\S]*:<OrderDetailContent/);
});

test("Pagado en la app: no se cobra; caja registra el pago con su comprobante y luego se entrega",()=>{
  const prepaid=(status,paid)=>({...accepted(status,paid),externalPrepaid:true});
  assert.match(renderExternal({...pendingOrder,externalPrepaid:true,externalProviderName:"Superfood"}),/Pagado en Superfood/);
  const ready=renderExternal(prepaid("listo",0));
  for(const text of ["Pagado en WariGoo","Emitir comprobante","El cliente ya pagó en la app"])assert.ok(ready.includes(text),text);
  assert.doesNotMatch(ready,/Cobrar saldo|Saldo pendiente|Falta cobrar|Entregar al repartidor/);
  assert.doesNotMatch(renderExternal(prepaid("preparando",0)),/Emitir comprobante/,"el comprobante espera a que cocina termine");
  const registered=renderExternal(prepaid("listo",80));
  assert.match(registered,/Entregar al repartidor/);
  assert.doesNotMatch(registered,/Emitir comprobante/);
});
