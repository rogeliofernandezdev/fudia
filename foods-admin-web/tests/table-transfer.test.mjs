import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";

const read=path=>readFileSync(new URL(`../${path}`,import.meta.url),"utf8");

const serviceFlowSource=read("src/modules/operations/orders/domain/service-flow.ts");
const context={exports:{}};
vm.runInNewContext(ts.transpileModule(serviceFlowSource,{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,context);
const {canTransferOrderTable}=context.exports;

test("cambiar mesa: permitido en cuenta abierta de Salón o QR en mesa antes de cerrar cuenta",()=>{
  for(const status of ["nuevo","confirmado","preparando","listo","entregado"]){
    assert.equal(canTransferOrderTable({channel:"salon",tableId:"t-1",tableName:"Mesa 1",status}),true);
    assert.equal(canTransferOrderTable({channel:"whatsapp",tableId:"t-1",tableName:"Mesa 1",status}),true);
  }
});

test("cambiar mesa: prohibido tras Cuenta cerrada, al completar, cancelar o fuera de mesa",()=>{
  assert.equal(canTransferOrderTable({channel:"salon",tableId:"t-1",tableName:"Mesa 1",status:"entregado",billClosedAt:"2026-12-10T10:00:00Z"}),false);
  assert.equal(canTransferOrderTable({channel:"salon",tableId:"t-1",tableName:"Mesa 1",status:"entregado",completedAt:"2026-12-10T10:05:00Z"}),false);
  assert.equal(canTransferOrderTable({channel:"salon",tableId:"t-1",tableName:"Mesa 1",status:"cancelado"}),false);
  assert.equal(canTransferOrderTable({channel:"delivery",tableId:"",tableName:"",status:"confirmado"}),false);
  assert.equal(canTransferOrderTable({channel:"recojo",tableId:"",tableName:"",status:"confirmado"}),false);
  assert.equal(canTransferOrderTable({channel:"mostrador",tableId:"",tableName:"",status:"confirmado"}),false);
  assert.equal(canTransferOrderTable({channel:"whatsapp",tableId:"",tableName:"",status:"confirmado"}),false);
});

test("cambiar mesa: API usa PATCH con idempotencia y modal contempla carga, error y vacío",()=>{
  const api=read("src/modules/operations/orders/infrastructure/service-api.ts");
  assert.match(api,/export function transferOrderTable/);
  assert.match(api,/orders\/\$\{id\}\/table/);
  assert.match(api,/method:"PATCH"/);
  assert.match(api,/idempotencyHeader\(operationKey\)/);

  const dialog=read("src/modules/operations/orders/presentation/transfer-table-dialog.tsx");
  assert.match(dialog,/Modal/);
  assert.match(dialog,/Skeleton/);
  assert.match(dialog,/ErrorState/);
  assert.match(dialog,/EmptyState/);
  assert.match(dialog,/enabled:!tables/);

  const detail=read("src/modules/operations/orders/presentation/order-detail-dialog.tsx");
  assert.match(detail,/canTransferOrderTable\(order\)/);
  assert.match(detail,/Cambiar mesa/);

  const salon=read("src/modules/operations/salon/presentation/salon-manager.tsx");
  assert.match(salon,/TransferTableDialog/);
  assert.match(salon,/tables=\{tables\}/);

  const orders=read("src/modules/operations/orders/presentation/orders-manager.tsx");
  assert.match(orders,/TransferTableDialog/);
});
