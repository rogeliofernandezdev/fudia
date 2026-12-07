import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url),root=new URL("../src/",import.meta.url);
const read=file=>readFileSync(new URL(file,root),"utf8");
function compile(file,resolve=require){const exports={};vm.runInNewContext(ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports,require:resolve,Blob,Uint8Array,Date});return exports;}
const receipts=compile("modules/sales/domain/payment-receipt.ts");
const regional=compile("shared/i18n/regional-format.ts");
const note=compile("modules/sales/domain/sales-note.ts",name=>name==="@/shared/i18n/regional-format"?regional:name==="./payment-receipt"?receipts:require(name));
const ticket=compile("shared/ticket/ticket-80mm.ts");

function fixture(){return{
 receiptContext:{organizationName:"Tostadero",legalName:"Corporación Tostadero EIRL",taxId:"20123456789",locationName:"Local principal",address:"Av. Mariscal Cáceres 1055",phone:"",country:"PE",timezone:"America/Lima",currency:"PEN",currencySymbol:"S/",currencyPosition:"before",currencyDecimals:2},
 receiptSummary:{customerDocumentType:"DNI",customerDocumentNumber:"45678912",taxName:"IGV",taxRate:"0.105000",netAmount:"27.15",taxAmount:"2.85",amountInWords:"TREINTA CON 00/100 SOLES"},
 order:{id:"o-1",code:"PED-8C26A1",channel:"delivery",status:"entregado",customerName:"Sergio",customerPhone:"979770970",address:"Jr. San Joaquín 555",reference:"Media cuadra antes de la plazoleta",tableName:"",waiterName:"",createdAt:"2026-12-03T03:50:00Z",subtotal:"30.00",deliveryFee:"0",total:"30.00",
  items:[{id:"i-1",name:"Alitas al limón",qty:"1",unitPrice:"30.00"}]},
 paidAmount:"30.00",remainingAmount:"0.00",paymentStatus:"paid",
 payments:[{id:"p-1",method:"cash",methodName:"Efectivo",amount:"20",netAmount:"20",refundedAmount:"0",createdAt:"2026-12-03T03:59:00Z"},{id:"p-2",method:"cash",methodName:"Efectivo",amount:"10",netAmount:"10",refundedAmount:"0",createdAt:"2026-12-03T03:58:00Z"}]};}
const flat=rows=>rows.map(row=>`${row.text} ${row.right??""}`).join("\n");

test("nota de venta imprime atención, cliente, desglose, letras y forma de pago",()=>{
 const rows=note.salesNoteRows(fixture(),"p-1"),text=flat(rows);
 for(const value of ["Tostadero","Corporación Tostadero EIRL","RUC: 20123456789","NOTA DE VENTA","PED-8C26A1","TIPO DE ATENCIÓN: DELIVERY","CLIENTE: Sergio","DNI: 45678912","DIRECCIÓN: Jr. San Joaquín 555","TELÉFONO: 979770970","REFERENCIA: Media cuadra","SON: TREINTA CON 00/100 SOLES","PAGO CON EFECTIVO: S/30.00"])assert.ok(text.includes(value),value);
 assert.ok(rows.some(row=>row.text==="OP.GRAVADA:"&&row.right==="S/ 27.15"));
 assert.ok(rows.some(row=>row.text==="IGV 10.5%:"&&row.right==="S/ 2.85"));
 assert.ok(rows.some(row=>row.text==="COSTO DELIVERY:"&&row.right==="S/ 0.00"));
 assert.ok(rows.some(row=>row.text==="IMPORTE A PAGAR:"&&row.right==="S/ 30.00"&&!row.bold));
 assert.equal(JSON.stringify(rows.filter(row=>row.text.startsWith("PAGO CON")).map(row=>row.text)),JSON.stringify(["PAGO CON EFECTIVO: S/30.00"]),"un método, una línea");
 const product=rows.find(row=>row.cols&&row.text==="ALITAS AL LIMÓN");
 assert.equal(product.cols.map(col=>col.text).join("|"),"ALITAS AL LIMÓN|1.00|30.00|30.00");
 assert.equal(rows.find(row=>row.cols).cols.map(col=>col.text).join("|"),"PRODUCTO|CANT|P.U|IMPORTE");
 assert.equal(product.cols.reduce((sum,col)=>sum+col.width,0),70);
 assert.ok(!/MESA:|Mozo:|CJ-|CLI-/.test(text),"sin campos vacíos ni códigos generados");
 assert.ok(text.includes("FECHA DE EMISIÓN: 02-12-2026 10:59 PM"),"fecha y hora como la nota impresa");
 assert.ok(!/No es un comprobante|Gestionado/.test(text),"sin pie que la nota impresa no tiene");
 assert.equal(rows.filter(row=>row.rule).map(row=>row.rule).join(),"double,dashed,dashed,dashed,dashed,dashed,dashed,dashed","separadores de guiones; «=====» bajo el encabezado");
 assert.ok(rows.some(row=>row.rule==="dashed"&&row.text==="FORMA DE PAGO"),"FORMA DE PAGO dentro de su separador");
 assert.ok(rows.every(row=>row.size===8||row.text==="Tostadero"),"una sola letra, como la impresora térmica");
});

test("con logo no repite el nombre comercial; sin logo el nombre encabeza",()=>{
 const withLogo=note.salesNoteRows(fixture(),undefined,true),plain=note.salesNoteRows(fixture());
 assert.ok(!withLogo.some(row=>row.text==="Tostadero"));
 assert.equal(withLogo[0].rule,"double");
 assert.equal(withLogo[1].text,"Corporación Tostadero EIRL");
 assert.ok(plain[0].text==="Tostadero"&&plain[0].bold);
});

test("sin impuesto resuelto ni documento omite esas líneas; pago parcial lo dice",()=>{
 const sample=fixture();sample.receiptSummary={customerDocumentType:"",customerDocumentNumber:"",taxName:"",taxRate:"",netAmount:"",taxAmount:"",amountInWords:""};
 sample.order.channel="salon";sample.order.tableName="Mesa 4";sample.order.waiterName="Lucía";sample.order.address="";sample.order.reference="";
 sample.payments=[sample.payments[0]];sample.paidAmount="20.00";sample.remainingAmount="10.00";
 const text=flat(note.salesNoteRows(sample));
 assert.ok(!/OP\. GRAVADA|IGV|SON:|DNI|COSTO DELIVERY|DIRECCIÓN/.test(text));
 for(const value of ["TIPO DE ATENCIÓN: SALÓN","MESA: Mesa 4","SALDO PENDIENTE: S/10.00","Mozo: Lucía","PAGO PARCIAL"])assert.ok(text.includes(value),value);
});

test("rechaza pedidos sin cobro y respeta el ancho de 80 mm en columnas",()=>{
 const sample=fixture();sample.payments=[];
 assert.throws(()=>note.salesNoteRows(sample),/cobros vigentes/);
 const long=fixture();long.order.items[0].name="Ceviche mixto con chicharrón de calamar y canchita serrana extra";
 const layout=ticket.layoutTicket(note.salesNoteRows(long),"PED-8C26A1",false,"courier");
 assert.equal(layout.font,"courier");
 for(const item of layout.pages.flatMap(page=>page.texts))assert.ok(item.x>=5&&item.x<=75,`${item.text} @ ${item.x}`);
 assert.ok(layout.pages[0].texts.filter(item=>item.text.startsWith("CEVICHE")||item.x===5&&/CALAMAR|SERRANA/.test(item.text)).length>=1);
 const label=layout.pages[0].texts.find(item=>item.text.includes("FORMA DE PAGO"));
 assert.match(label.text,/^-{8,} FORMA DE PAGO -{8,}$/,"guiones a ambos lados");
 assert.ok(layout.pages[0].texts.some(item=>/^=+$/.test(item.text))&&layout.pages[0].texts.some(item=>/^-+$/.test(item.text)));
 assert.equal(layout.pages[0].rules.length,0,"sin líneas continuas");
});
