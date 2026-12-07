import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const read=path=>readFileSync(new URL(`../src/${path}`,import.meta.url),"utf8");
function compile(path,resolve){const exports={};vm.runInNewContext(ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:resolve});return exports}
const draft=compile("modules/operations/pos/domain/payment-items.ts");
const receipt=compile("modules/sales/domain/payment-receipt.ts");
const regional=compile("shared/i18n/regional-format.ts");
const resolve=name=>name==="./payment-receipt"?receipt:regional;
const ticket=compile("modules/sales/domain/payment-ticket.ts",resolve),note=compile("modules/sales/domain/sales-note.ts",resolve);
const items=[{orderItemId:"rice",name:"Arroz con pollo",qty:"2.00",remainingQty:"1.00",unitPrice:"20.00"},{orderItemId:"drink",name:"Chicha morada",qty:"1.00",remainingQty:"1.00",unitPrice:"5.00"},{orderItemId:"paid",name:"Arroz chaufa",qty:"1.00",remainingQty:"0.00",unitPrice:"22.00"}];
test("cada persona elige cantidades pendientes y el importe coincide con sus productos",()=>{
 const selected=draft.paymentItemsDraft(items,{rice:"1",drink:"1"});assert.equal(selected.amount,25);assert.equal(selected.items.length,2);assert.equal(selected.error,"");
 for(const quantities of [{rice:"2"},{paid:"1"},{rice:"-1"},{rice:"1/2"},{rice:"0.001"}])assert.ok(draft.paymentItemsDraft(items,quantities).error);
 const fractional={orderItemId:"line",name:"Producto",qty:"1.00",remainingQty:"1.00",unitPrice:"0.03"};
 assert.equal(draft.paymentItemAmount(fractional,0.5),0.02);assert.equal(draft.paymentItemAmount({...fractional,remainingQty:"0.50"},0.5),0.01);
});
test("ticket y nota individuales no incluyen productos, pagos ni datos del otro comensal",()=>{
 const detail={receiptContext:{organizationName:"Restaurante",legalName:"Restaurante SAC",taxId:"20123456789",country:"PE",timezone:"America/Lima",currencySymbol:"S/",currencyPosition:"before",currencyDecimals:2,address:"Lima"},receiptSummary:{taxName:"IGV",taxRate:"0.18",netAmount:"43.22",taxAmount:"7.78",amountInWords:"CINCUENTA Y UN"},order:{id:"order",code:"PED-123",channel:"salon",customerName:"Otro cliente",tableName:"Mesa 2",createdAt:"2026-12-07T15:00:00Z",total:"51",subtotal:"51",deliveryFee:"0",items:[{id:"other",name:"Arroz chaufa",qty:"1",unitPrice:"22"}]},remainingAmount:"26",paidAmount:"25",payments:[{id:"first",amount:"25",netAmount:"25",methodName:"Yape",createdAt:"2026-12-07T15:00:00Z",items:[{orderItemId:"rice",name:"Arroz con pollo",qty:"1",unitPrice:"20",lineTotal:"20"},{orderItemId:"drink",name:"Chicha morada",qty:"1",unitPrice:"5",lineTotal:"5"}],receiptSummary:{taxName:"IGV",taxRate:"0.18",netAmount:"21.19",taxAmount:"3.81",amountInWords:"VEINTICINCO"}},{id:"other",amount:"26",netAmount:"26",methodName:"Tarjeta",createdAt:"2026-12-07T15:01:00Z"}]};
 const before=JSON.stringify(detail);
 const projected=receipt.paymentReceiptDetail(detail,"first");assert.equal(projected.order.total,"25");assert.equal(projected.remainingAmount,"0.00");assert.equal(projected.payments.length,1);
 for(const rows of [ticket.paymentTicketRows(detail,"first"),note.salesNoteRows(detail,"first")]){
  const text=JSON.stringify(rows).toLowerCase();assert.ok(text.includes("arroz con pollo"));assert.ok(text.includes("chicha morada"));
  for(const forbidden of ["arroz chaufa","otro cliente","tarjeta","pago parcial","saldo pendiente"])assert.ok(!text.includes(forbidden),forbidden);
 }
 assert.equal(JSON.stringify(detail),before,"rendering one receipt must not mutate the full account");
});
