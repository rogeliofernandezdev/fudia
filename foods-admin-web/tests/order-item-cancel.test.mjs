import test from "node:test";
import assert from "node:assert/strict";
import {detailComponents,exampleOrder,renderDetail} from "./helpers/order-detail-fixture.mjs";

const {canCancelOrderItem}=detailComponents();

const twoItemsOrder={
  ...exampleOrder,
  status:"preparando",
  subtotal:"38",
  deliveryFee:"0",
  total:"38",
  paidAmount:"0",
  remainingAmount:"38",
  items:[
    {id:"item-prep",productId:"p-1",name:"Lomo Saltado",qty:"1",unitPrice:"20",note:""},
    {id:"item-wait",productId:"p-2",name:"Arroz con Mariscos",qty:"1",unitPrice:"18",note:""},
  ],
  serviceItems:[
    {id:"s-1",orderItemId:"item-prep",name:"Lomo Saltado",destination:"kitchen",destinationLabel:"Cocina",status:"preparando",statusLabel:"Preparando"},
    {id:"s-2",orderItemId:"item-wait",name:"Arroz con Mariscos",destination:"kitchen",destinationLabel:"Cocina",status:"confirmado",statusLabel:"Por preparar"},
  ],
};

test("canCancelOrderItem permite cancelar platos no iniciados y bloquea iniciados, último plato, cuenta cerrada o pagos en exceso",()=>{
  assert.equal(canCancelOrderItem(twoItemsOrder,twoItemsOrder.items[1]),true,"plato confirmado sí es cancelable aunque otro esté preparando");
  assert.equal(canCancelOrderItem(twoItemsOrder,twoItemsOrder.items[0]),false,"plato en preparación no se puede cancelar");

  const directReady={
    ...twoItemsOrder,
    serviceItems:[
      twoItemsOrder.serviceItems[0],
      {id:"s-2",orderItemId:"item-wait",name:"Inca Kola",destination:"direct",destinationLabel:"Entrega directa",status:"listo",statusLabel:"Por entregar"},
    ],
  };
  assert.equal(canCancelOrderItem(directReady,directReady.items[1]),true,"entrega directa sin entregar es cancelable");

  const delivered={
    ...twoItemsOrder,
    serviceItems:[
      twoItemsOrder.serviceItems[0],
      {...twoItemsOrder.serviceItems[1],status:"entregado",statusLabel:"Entregado"},
    ],
  };
  assert.equal(canCancelOrderItem(delivered,delivered.items[1]),false,"plato entregado no se cancela");

  assert.equal(canCancelOrderItem({...twoItemsOrder,items:[twoItemsOrder.items[1]]},twoItemsOrder.items[1]),false,"único plato pide cancelar pedido completo");
  assert.equal(canCancelOrderItem({...twoItemsOrder,billClosedAt:"2026-12-18T12:00:00Z"},twoItemsOrder.items[1]),false,"cuenta cerrada no permite cancelar platos");
  assert.equal(canCancelOrderItem({...twoItemsOrder,discountTotal:"5.00"},twoItemsOrder.items[1]),false,"con descuento activo exige anular beneficio primero");
  assert.equal(canCancelOrderItem({...twoItemsOrder,paidAmount:"25.00"},twoItemsOrder.items[1]),false,"pago registrado mayor al nuevo total bloquea");
  assert.equal(canCancelOrderItem({...twoItemsOrder,paidAmount:"15.00"},twoItemsOrder.items[1]),true,"pago parcial menor al nuevo total sí permite");
});

test("OrderDetailContent muestra Cancelar plato solo en líneas cancelables para el mozo asignado",()=>{
  const html=renderDetail({order:twoItemsOrder,variant:"table",userId:"preview-waiter"});
  assert.match(html,/aria-label="Cancelar Arroz con Mariscos"/);
  assert.doesNotMatch(html,/aria-label="Cancelar Lomo Saltado"/,"no ofrece cancelar el plato ya en preparación");

  const otherWaiter=renderDetail({order:twoItemsOrder,variant:"table",userId:"otro-mozo"});
  assert.doesNotMatch(otherWaiter,/Cancelar plato/,"otro mozo solo puede consultar la mesa");

  const singleItem=renderDetail({order:{...twoItemsOrder,items:[twoItemsOrder.items[1]],serviceItems:[twoItemsOrder.serviceItems[1]]},variant:"table",userId:"preview-waiter"});
  assert.doesNotMatch(singleItem,/Cancelar plato/,"con un solo producto se cancela el pedido desde el pie");
});
