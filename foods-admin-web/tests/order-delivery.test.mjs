import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {renderDetail,exampleOrder,detailComponents} from "./helpers/order-detail-fixture.mjs";

const {nextOrderAction,canCancelOrder,canManageOrderService,canChargeAccount,canCloseAccount,canAddConsumption,orderStatus}=detailComponents();
const read=path=>readFileSync(new URL("../src/"+path,import.meta.url),"utf8");
const ready={...exampleOrder,status:"listo",serviceItems:exampleOrder.serviceItems.map(i=>({...i,status:"listo"}))};
const served={...exampleOrder,status:"entregado",serviceItems:exampleOrder.serviceItems.map(i=>({...i,status:"entregado"}))};

test("el detalle muestra los números de operación de pagos completos y parciales",()=>{
 for(const variant of ["order","table"]){
  for(const remainingAmount of ["0","10"]){
   const html=renderDetail({variant,order:{...served,paidAmount:remainingAmount==="0"?"30":"20",remainingAmount,paymentReferences:[{methodName:"Tarjeta",reference:"356723774"},{methodName:"Yape",reference:"000123456"}]}});
   assert.match(html,/Número de operación/);
   assert.match(html,/356723774/);
   assert.match(html,/000123456/);
   assert.match(html,/Tarjeta/);
   assert.match(html,/Yape/);
  }
 }
});

test("sin número registrado el detalle no inventa información de operación",()=>{
 for(const paymentReferences of [undefined,[],[{methodName:"Efectivo",reference:"   "}]]){
  assert.doesNotMatch(renderDetail({order:{...served,paidAmount:"30",remainingAmount:"0",paymentReferences}}),/Número de operación/);
 }
});

test("entrega no depende del pago ni requiere una segunda transición",()=>{
 for(const p of ["pending","partial","paid"]){
  assert.equal(nextOrderAction({...ready,paymentStatus:p}).status,"entregado");
  assert.equal(nextOrderAction({...served,paymentStatus:p}),null);
 }
});
test("cocina prepara y delivery despacha",()=>{
 for(const status of ["confirmado","preparando","cancelado"])assert.equal(nextOrderAction({...ready,status}),null);
 assert.equal(nextOrderAction({...ready,channel:"delivery",remainingAmount:"0"}).status,"en_camino");
 // Comanda guardada (pedido nuevo o ronda del bot «Sin enviar»): Enviar comanda, aunque la mesa ya esté en cocina.
 assert.equal(nextOrderAction({...ready,status:"nuevo"}).label,"Enviar comanda");
 assert.equal(nextOrderAction({...ready,status:"confirmado",serviceItems:[{status:"confirmado"},{status:"nuevo"}]}).label,"Enviar comanda");
 assert.equal(nextOrderAction({...ready,status:"confirmado",serviceItems:[{status:"confirmado"}]}),null);
 assert.match(read("modules/operations/orders/presentation/orders-manager.tsx"),/v\.status==="confirmado"\?sendOrder\(v\.id,intents\.keyFor\(`send:\$\{v\.id\}`\)\)/,"Pedidos envía con POST /send");
 assert.match(read("modules/operations/salon/presentation/salon-manager.tsx"),/v\.status==="confirmado"\?sendSalonOrder\(v\.id,intents\.keyFor\(`send:\$\{v\.id\}`\)\)/,"Salón envía con POST /send");
 assert.match(read("modules/operations/orders/infrastructure/orders-api.ts"),/orders\/\$\{id\}\/send`,\{method:"POST",headers:idempotencyHeader\(operationKey\)\}/);
 assert.equal(nextOrderAction({...ready,channel:"delivery",status:"en_camino",remainingAmount:"0"}).status,"entregado");
});
test("fuera del salón primero se cobra y luego se entrega",()=>{
 // Con saldo, «Entregar» no acompaña a «Cobrar saldo»; al quedar pagado aparece como acción principal.
 // Un pedido QR sin mesa sigue esta regla; con mesa es cuenta de mesa (2026-12-02).
 for(const channel of ["mostrador","recojo","whatsapp"]){
  assert.equal(nextOrderAction({...ready,channel,tableId:"",tableName:"",remainingAmount:"30"}),null);
  assert.equal(nextOrderAction({...ready,channel,tableId:"",tableName:"",remainingAmount:"0"}).label,"Entregar");
 }
 assert.equal(nextOrderAction({...ready,channel:"delivery",status:"en_camino",remainingAmount:"12"}),null);
 assert.equal(nextOrderAction({...ready,channel:"delivery",remainingAmount:"12"}),null,"todo delivery se cobra en caja antes de salir (2026-11-25)");
 assert.equal(nextOrderAction({...ready,remainingAmount:"30"}).label,"Confirmar entrega","el salón entrega antes de cerrar la cuenta");
});
test("un pedido QR con mesa sigue la cuenta de mesa: entrega, cuenta y cobro al final",()=>{
 const qr={...ready,channel:"whatsapp",tableId:"mesa-2",tableName:"Mesa 2",remainingAmount:"30"};
 assert.equal(nextOrderAction(qr).label,"Confirmar entrega","el mozo entrega antes del cobro");
 const delivered={...served,channel:"whatsapp",tableId:"mesa-2",tableName:"Mesa 2",remainingAmount:"30",billClosedAt:undefined,completedAt:undefined};
 assert.equal(canCloseAccount(delivered),true,"entregado todo, el mozo cierra la cuenta");
 assert.equal(canChargeAccount(delivered),false,"sin cuenta cerrada no se cobra");
 assert.equal(canChargeAccount({...delivered,billClosedAt:"2026-12-02T10:00:00Z"}),true,"con la cuenta cerrada, Caja cobra");
});
test("delivery Fudia: el repartidor recoge y entrega, caja solo cobra",()=>{
 for(const deliveryDispatchStatus of ["searching","unassigned","accepted","picked_up","delivered"]){
  for(const status of ["listo","en_camino"]){
   for(const remainingAmount of ["0","12"])assert.equal(nextOrderAction({...ready,channel:"delivery",status,remainingAmount,deliveryDispatchStatus}),null);
  }
 }
 // Solo el delivery propio conserva el avance manual del restaurante; sin central requiere resolver el reparto.
 for(const deliveryDispatchStatus of [undefined,"own","cancelled"]){
  assert.equal(nextOrderAction({...ready,channel:"delivery",remainingAmount:"0",deliveryDispatchStatus}).status,"en_camino");
  assert.equal(nextOrderAction({...ready,channel:"delivery",status:"en_camino",remainingAmount:"0",deliveryDispatchStatus}).status,"entregado");
 }
});
test("cobro requiere entrega y cierre efectivo",()=>{
 assert.equal(canChargeAccount(ready),false);
 assert.equal(canChargeAccount(served),false);
 assert.equal(canChargeAccount({...served,billClosedAt:"2026-10-11"}),true);
 assert.equal(canChargeAccount({...served,billClosedAt:"2026-10-11",completedAt:"2026-10-11"}),false);
});
test("cierre exige todas las preparaciones entregadas",()=>{
 assert.equal(canCloseAccount(ready),false);
 assert.equal(canCloseAccount(served),true);
 assert.equal(canCloseAccount({...served,billClosedAt:"2026-10-11"}),false);
 assert.equal(canCloseAccount({...served,serviceItems:[{status:"listo"}]}),false);
});
test("el cajero tiene un enlace de cobro solo con saldo y permiso",()=>{
 const closed={...served,billClosedAt:"2026-10-11",remainingAmount:"30"};
 assert.match(renderDetail({order:closed,permissions:["cash.manage"]}),/Cobrar saldo/);
 assert.doesNotMatch(renderDetail({order:closed,permissions:[]}),/Cobrar saldo/);
 assert.doesNotMatch(renderDetail({order:{...closed,remainingAmount:"0"},permissions:["cash.manage"]}),/Cobrar saldo/);
});

test("el colaborador cobra desde Mesa y Pedidos usando el mismo modal de POS sin cash.manage",()=>{
 const closed={...served,billClosedAt:"2026-10-11",remainingAmount:"30"};
 const qrClosed={...closed,channel:"whatsapp",tableId:"table-1",tableName:"Mesa 1"};
 for(const variant of ["table","order"]){
  const html=renderDetail({order:closed,variant,permissions:["orders.read"],userId:closed.waiterId,cashCollection:true});
  assert.match(html,/Cobrar saldo/);
  assert.ok(html.includes(`href="/pos?orderId=${closed.id}"`));
  const qrHtml=renderDetail({order:qrClosed,variant,permissions:["orders.read"],userId:qrClosed.waiterId,cashCollection:true});
  assert.match(qrHtml,/Cobrar saldo/);
  assert.doesNotMatch(renderDetail({order:qrClosed,variant,permissions:["orders.read"],userId:"other",cashCollection:true}),/Cobrar saldo/);
  assert.doesNotMatch(renderDetail({order:{...qrClosed,waiterId:undefined},variant,permissions:["orders.read"],cashCollection:true}),/Cobrar saldo/);
  assert.doesNotMatch(renderDetail({order:closed,variant,permissions:["orders.read"],userId:"other",cashCollection:true}),/Cobrar saldo/);
  assert.doesNotMatch(renderDetail({order:{...closed,waiterId:undefined},variant,permissions:["orders.read"],cashCollection:true}),/Cobrar saldo/);
  assert.doesNotMatch(renderDetail({order:{...closed,channel:"recojo"},variant,permissions:["orders.read"],cashCollection:true}),/Cobrar saldo/);
  assert.doesNotMatch(renderDetail({order:closed,variant,permissions:["orders.read"],cashCollection:false}),/Cobrar saldo/);
 }
});

test("la autorización temporal no permite cobrar cuentas abiertas, pendientes de entrega o pagadas",()=>{
 const closed={...served,billClosedAt:"2026-10-11",remainingAmount:"30"};
 for(const order of [served,ready,{...closed,remainingAmount:"0"},{...closed,completedAt:"2026-10-11"},{...closed,serviceItems:[{status:"listo"}]}]){
  assert.doesNotMatch(renderDetail({order,variant:"table",permissions:[],cashCollection:true}),/Cobrar saldo/);
 }
});
test("mozos ajenos no administran entrega ni cobro",()=>{
 assert.equal(canManageOrderService(ready,"preview-waiter"),true);
 assert.equal(canManageOrderService(ready,"other"),false);
 assert.doesNotMatch(renderDetail({order:ready,userId:"other"}),/Confirmar entrega|Agregar productos|Cobrar saldo/);
});
test("Delivery Fudia en proceso de entrega no se cancela; el delivery propio no cambia",()=>{
 const unpaid={...ready,channel:"delivery",paidAmount:"0",serviceItems:ready.serviceItems.map(i=>({...i,destination:"direct"}))};
 assert.equal(canCancelOrder(unpaid),true,"sin central sigue la regla de siempre");
 assert.equal(canCancelOrder({...unpaid,deliveryDispatchStatus:"own"}),true,"delivery propio");
 assert.equal(canCancelOrder({...unpaid,deliveryDispatchStatus:"searching"}),true,"aún sin central asignada");
 for(const dispatch of ["accepted","picked_up","delivered"])assert.equal(canCancelOrder({...unpaid,deliveryDispatchStatus:dispatch}),false,dispatch);
 assert.equal(canCancelOrder({...unpaid,status:"confirmado",deliveryDispatchStatus:"accepted",serviceItems:[]}),true,"antes de estar listo rige la regla de preparación");
});
test("un pago existente impide cancelar",()=>{
 assert.equal(canCancelOrder({...ready,paidAmount:"1"}),false);
 assert.equal(canCancelOrder({...exampleOrder,status:"nuevo",paidAmount:"0",serviceItems:[]}),true);
});
test("los botones se bloquean durante la mutación",()=>{
 const html=renderDetail({order:ready,busy:true});
 assert.match(html,/disabled=""/);
 assert.match(html,/aria-busy="true"/);
});
test("la preparación y el saldo se muestran sin mezclarse",()=>{
 assert.equal(orderStatus("listo").tone,"purple");
 assert.equal(orderStatus("entregado").tone,"green");
 const html=renderDetail({order:ready});
 assert.match(html,/Por entregar/);
 assert.match(html,/Saldo pendiente/);
 assert.match(html,/Confirmar entrega/);
});
test("las cantidades y notas no filtran el identificador interno",()=>{
 const html=renderDetail({order:ready});
 assert.match(html,/Caldo de Gallina/);
 assert.match(html,/Jarra de Chicha/);
 assert.match(html,/order-detail-qty/);
 assert.doesNotMatch(html,/PED-004/);
});
test("Salón y Pedidos reutilizan el mismo detalle",()=>{
 const salon=read("modules/operations/salon/presentation/salon-manager.tsx");
 const orders=read("modules/operations/orders/presentation/orders-manager.tsx");
 assert.match(salon,/<OrderDetailContent/);
 assert.match(orders,/<OrderDetailContent/);
 assert.doesNotMatch(salon,/function OrderDetail\(/);
 assert.doesNotMatch(orders,/function OrderDetail\(/);
});
test("las vistas refrescan estado operativo hasta completar",()=>{
 for(const path of ["modules/operations/salon/presentation/salon-manager.tsx","modules/operations/orders/presentation/orders-manager.tsx"]){
  assert.match(read(path),/meta:\{live:\["orders","kitchen","payments"/);
 }
});
test("agregar productos se impide tras cierre o finalización",()=>{
 assert.equal(canAddConsumption({...served,billClosedAt:"2026-10-11"}),false);
 assert.equal(canAddConsumption({...served,completedAt:"2026-10-11"}),false);
 assert.equal(canAddConsumption({...ready,billClosedAt:undefined}),true);
});
test("el resumen, carga, errores y estados vacíos están disponibles",()=>{
 assert.match(renderDetail({order:ready}),/Resumen de cuenta/);
 assert.match(renderDetail({order:served}),/Cerrar cuenta/);
 assert.match(renderDetail({skeleton:true}),/ds-skeleton/);
 assert.match(renderDetail({order:{...ready,items:[]}}),/Sin ítems cargados aún/);
 assert.match(renderDetail({error:"Sin conexión"}),/No pudimos cargar el pedido/);
});
test("cuenta finalizada no puede cobrarse de nuevo",()=>{
 const closed={...served,billClosedAt:"2026-10-11",accountState:"paid",paidAmount:"30",remainingAmount:"0",completedAt:"2026-10-11"};
 const html=renderDetail({order:closed,permissions:["cash.manage"]});
 assert.match(html,/Total pagado/);
 assert.doesNotMatch(html,/Cobrar saldo|Cerrar cuenta|Confirmar entrega/);
});
