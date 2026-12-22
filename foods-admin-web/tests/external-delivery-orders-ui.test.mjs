import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
import React from "react";
import {renderToStaticMarkup} from "react-dom/server";
import {detailComponents,exampleOrder,renderDetail} from "./helpers/order-detail-fixture.mjs";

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
  assert.ok(detail.includes('order.channel==="delivery"&&!order.externalOrderId&&<OrderDispatchBlock key={order.id} order={order} money={money}/>'));
  const external=read("src/modules/operations/orders/presentation/external-order-dialog.tsx");
  assert.ok(external.includes("Aceptar y enviar a cocina"));
  assert.ok(external.includes("Motivo del rechazo"));
  assert.doesNotMatch(external,/Comisión|Impuesto de comisión|Neto informado/);
  assert.doesNotMatch(detail,/externalPending|Rechazar pedido|Aceptar y enviar a cocina/,"el detalle normal no conoce la etapa por aceptar");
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

test("El modal de pedido externo sirve para cualquier plataforma y solo deja aceptar o rechazar",()=>{
  const {ExternalOrderContent}=detailComponents();
  const render=props=>renderToStaticMarkup(React.createElement(ExternalOrderContent,{order:pendingOrder,canManage:true,busy:false,close:()=>{},decide:async()=>{},...props}));
  for(const externalProviderName of ["WariGoo","Superfood","Musuq Delivery"]){
    assert.ok(render({order:{...pendingOrder,externalProviderName}}).includes(`Delivery · vía ${externalProviderName}`));
  }
  const html=render();
  for(const text of ["Ana Prueba","Suspiro Limeño","Sin azúcar","S/ 40.00 c/u","Total del pedido","S/ 80.00","Rechazar","Aceptar y enviar a cocina"])assert.ok(html.includes(text),text);
  assert.doesNotMatch(html,/Seguimiento|Cobrar saldo|Saldo pendiente|Cancelar plato/);
  assert.doesNotMatch(render({canManage:false}),/Aceptar y enviar a cocina|Rechazar/);
});

test("Al aceptarse, el pedido externo pasa al detalle normal de Fudia",()=>{
  const {isPendingExternalOrder}=detailComponents();
  assert.equal(isPendingExternalOrder(pendingOrder),true);
  assert.equal(isPendingExternalOrder({...pendingOrder,externalPending:false}),false);
  assert.equal(isPendingExternalOrder(exampleOrder),false);
  assert.equal(isPendingExternalOrder(undefined),false);
  const manager=read("src/modules/operations/orders/presentation/orders-manager.tsx");
  assert.match(manager,/isPendingExternalOrder\(detail\.data\)\?<ExternalOrderContent[\s\S]*:<OrderDetailContent/);
});

test("Entregado en un pedido externo significa entregado al repartidor, no al cliente",()=>{
  const delivered={...pendingOrder,externalPending:false,externalProviderName:"WariGoo",status:"entregado",completedAt:"2026-12-22T13:00:00-05:00",paidAmount:"80",remainingAmount:"0"};
  assert.match(renderDetail({order:delivered}),/Entregado al repartidor/);
  assert.doesNotMatch(renderDetail({order:{...delivered,externalOrderId:undefined,externalProviderName:undefined}}),/Entregado al repartidor/);
});
