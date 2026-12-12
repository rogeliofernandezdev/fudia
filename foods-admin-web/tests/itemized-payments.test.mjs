import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import vm from "node:vm";
import ts from "typescript";
const read=path=>readFileSync(new URL(`../src/${path}`,import.meta.url),"utf8");
function compile(path,resolve){const exports={};vm.runInNewContext(ts.transpileModule(read(path),{compilerOptions:{module:ts.ModuleKind.CommonJS,target:ts.ScriptTarget.ES2022}}).outputText,{exports,require:resolve});return exports}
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
test("las porciones iguales agregadas en rondas distintas se cobran desde una fila sin perder sus IDs",()=>{
 const items=["first","second"].map(orderItemId=>({orderItemId,name:"Papa a la huancaína",qty:"1.00",remainingQty:"1.00",unitPrice:"5.00"}));
 const details=items.map(item=>({id:item.orderItemId,productId:"potato",name:item.name,qty:item.qty,unitPrice:item.unitPrice,note:""}));
 const groups=draft.groupPayableItems(items,details);assert.equal(groups.length,1);assert.equal(groups[0].remainingQty,2);
 const selected=draft.selectPaymentGroup(groups[0],{unrelated:"1"},2);
 assert.equal(draft.paymentGroupQuantity(groups[0],selected),2);assert.equal(selected.unrelated,"1");
 const payment=draft.paymentItemsDraft(items,selected);assert.equal(payment.amount,10);assert.equal(payment.error,"");
 assert.deepEqual(Array.from(payment.items,item=>({...item})),[{orderItemId:"first",qty:"1"},{orderItemId:"second",qty:"1"}]);
 const partial=draft.selectPaymentGroup(groups[0],selected,1);
 assert.equal(draft.paymentItemsDraft(items,partial).amount,5);assert.equal(partial.first,"1");assert.equal(partial.second,"0");
 const remaining=draft.groupPayableItems([{...items[0],remainingQty:"0.00"},items[1]],details)[0];
 assert.equal(remaining.remainingQty,1);assert.equal(draft.selectPaymentGroup(remaining,{},1).second,"1");
 assert.equal(draft.paymentItemsDraft([{...items[0],remainingQty:"0.00"},items[1]],selected).error.length>0,true);
});
test("precio, producto, notas, modificadores y componentes diferentes conservan sus propias filas",()=>{
 const base={orderItemId:"first",name:"Producto",qty:"1",remainingQty:"1",unitPrice:"5"};
 const detail={id:"first",productId:"potato",name:"Producto",qty:"1",unitPrice:"5",note:""};
 const count=(itemChange={},detailChange={})=>draft.groupPayableItems([base,{...base,orderItemId:"second",...itemChange}],[detail,{...detail,id:"second",...detailChange}]).length;
 assert.equal(count(),1);
 for(const change of [{productId:"other"},{note:"Sin ají"},{itemType:"combo"},{modifiers:[{groupName:"Salsa",name:"Picante"}]},{selections:[{groupName:"Entrada",name:"Papa"}]}])assert.equal(count({},change),2);
 assert.equal(count({unitPrice:"6"}),2);assert.equal(count({name:"Otro nombre"}),2);
 assert.equal(draft.groupPayableItems([base,{...base,orderItemId:"second"}]).length,2,"sin detalle no se agrupa solo por nombre");
 const modifiers=[{groupName:"Salsa",name:"Picante"},{groupName:"Tamaño",name:"Grande"}];
 const selections=[{groupName:"Entrada",name:"Papa",surcharge:"0.00"},{groupName:"Bebida",name:"Chicha",surcharge:"1.00"}];
 assert.equal(draft.groupPayableItems([base,{...base,orderItemId:"second",unitPrice:"5.00"}],[{...detail,modifiers,selections},{...detail,id:"second",modifiers:[...modifiers].reverse(),selections:[...selections].reverse()}]).length,1);
});
test("agrupar cantidades fraccionarias mantiene el redondeo incremental de cada línea",()=>{
 const items=[{orderItemId:"first",name:"Fracción",qty:"1.00",remainingQty:"0.50",unitPrice:"0.03"},{orderItemId:"second",name:"Fracción",qty:"1.00",remainingQty:"1.00",unitPrice:"0.03"}];
 const group=draft.groupPayableItems(items,items.map(item=>({id:item.orderItemId,productId:"fraction",name:item.name,qty:item.qty,unitPrice:item.unitPrice,note:""})))[0];
 assert.equal(group.remainingQty,1.5);
 const selected=draft.selectPaymentGroup(group,{},1);assert.equal(selected.first,"0.5");assert.equal(selected.second,"0.5");
 assert.equal(draft.paymentItemsDraft(items,selected).amount,0.03);
 assert.equal(draft.paymentItemsDraft(items,draft.selectPaymentGroup(group,{},1.5)).amount,0.04);
 assert.equal(draft.paymentGroupQuantity(group,draft.selectPaymentGroup(group,selected,0)),0);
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
