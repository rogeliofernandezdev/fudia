import {formatRegionalDateTime,formatRegionalNumber} from "@/shared/i18n/regional-format";
import type {TicketRow} from "@/shared/ticket/ticket-80mm";
import type {SaleDetail} from "./types";

const serviceLabels:Record<string,string>={salon:"SALÓN",mostrador:"RECOJO EN LOCAL",recojo:"RECOJO EN LOCAL",delivery:"DELIVERY",whatsapp:"WHATSAPP"};
/** Product, quantity, unit price and amount over the 70 mm content area. */
const columns=[30,10,15,15] as const;

/**
 * Nota de venta de 80 mm: documento operativo no fiscal con los datos de atención
 * (cliente, documento, dirección, referencia, mozo), tabla de productos, desglose
 * del impuesto incluido, total en letras y forma de pago. Con logo, el logo
 * reemplaza al nombre comercial; sin logo se imprime el nombre.
 */
export function salesNoteRows(detail:SaleDetail,paymentId?:string,withLogo=false):TicketRow[]{
 const identity=detail.receiptContext,summary=detail.receiptSummary;
 if(!identity)throw new Error("No pudimos cargar los datos del restaurante. Actualiza el servicio y reintenta.");
 if(paymentId&&!detail.payments.some(payment=>payment.id===paymentId))throw new Error("El cobro fue confirmado, pero aún no aparece en el detalle. Reintenta la nota sin volver a cobrar.");
 const payments=detail.payments.filter(payment=>Number(payment.netAmount)>0);
 if(!payments.length)throw new Error("Este pedido no tiene cobros vigentes para generar una nota de venta.");
 const number=(value:string|number)=>formatRegionalNumber(Number(value),identity.country,{minimumFractionDigits:identity.currencyDecimals,maximumFractionDigits:identity.currencyDecimals});
 const money=(value:string|number)=>identity.currencyPosition==="before"?`${identity.currencySymbol} ${number(value)}`:`${number(value)} ${identity.currencySymbol}`;
 const quantity=(value:string|number)=>formatRegionalNumber(Number(value),identity.country,{maximumFractionDigits:3});
 const rows:TicketRow[]=[];
 const text=(value:string,options:Omit<TicketRow,"text">={})=>{if(value)rows.push({text:value,...options});};
 const field=(label:string,value:string|undefined,bold=false)=>{if(value?.trim())text(`${label}: ${value.trim()}`,{bold});};
 const rule=()=>rows.push({text:"",rule:true});
 const table=(cells:string[],bold=false)=>rows.push({text:cells[0],bold,size:8,cols:cells.map((cell,index)=>({text:cell,width:columns[index],align:index?"right":"left"}))});

 if(!withLogo)text(identity.organizationName,{bold:true,center:true,size:13});
 if(withLogo||identity.legalName!==identity.organizationName)text(identity.legalName,{center:true});
 text(identity.taxId?`${identity.country==="PE"?"RUC":"Identificación fiscal"}: ${identity.taxId}`:"",{center:true});
 text(identity.address,{center:true});rule();
 text("NOTA DE VENTA",{bold:true,center:true,size:11});text(detail.order.code,{bold:true,center:true,size:11});rule();

 // The date belongs to the latest payment, never to the print request.
 const latest=[...payments].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))[0];
 field("FECHA DE EMISIÓN",formatRegionalDateTime(latest.createdAt,{country:identity.country,timeZone:identity.timezone}));
 field("TIPO DE ATENCIÓN",serviceLabels[detail.order.channel]??detail.order.channel.toUpperCase());rule();

 const order=detail.order,before=rows.length;
 field("CLIENTE",order.customerName,true);
 if(summary?.customerDocumentNumber)field(summary.customerDocumentType||"DOCUMENTO",summary.customerDocumentNumber,true);
 field("DIRECCIÓN",order.address);field("TELÉFONO",order.customerPhone);field("REFERENCIA",order.reference);
 field("MESA",order.tableName);field("MOZO",order.waiterName);
 if(rows.length>before)rule();

 table(["PRODUCTO","CANT.","P.U.","IMPORTE"],true);rule();
 if(!order.items?.length)text("Sin detalle de productos registrado.",{size:8});
 for(const item of order.items??[])table([item.name,quantity(item.qty),number(item.unitPrice),number(Number(item.qty)*Number(item.unitPrice))]);
 rule();

 if(summary?.taxName&&summary.taxRate){
  const percent=formatRegionalNumber(Math.round(Number(summary.taxRate)*10000)/100,identity.country,{maximumFractionDigits:2});
  text("OP. GRAVADA:",{right:money(summary.netAmount)});
  text(`${summary.taxName.toUpperCase()} ${percent} %:`,{right:money(summary.taxAmount)});
 }
 if(order.channel==="delivery"||Number(order.deliveryFee)>0)text("COSTO DELIVERY:",{right:money(order.deliveryFee||0)});
 text("IMPORTE A PAGAR:",{right:money(order.total),bold:true,size:10});
 text(summary?.amountInWords?`SON: ${summary.amountInWords}`:"",{size:8});

 text("FORMA DE PAGO",{bold:true,center:true,size:9});
 // One line per method: two cash payments read as one cash line, as on the printed note.
 const methods:{name:string;amount:number}[]=[];
 for(const payment of payments){
  const name=payment.methodName||payment.method,line=methods.find(method=>method.name===name);
  if(line)line.amount+=Number(payment.netAmount);else methods.push({name,amount:Number(payment.netAmount)});
 }
 for(const method of methods)text(`PAGO CON ${method.name.toUpperCase()}:`,{right:money(method.amount)});
 // A partial payment must never read as a paid account.
 const remaining=Number(detail.remainingAmount);
 if(remaining>0){text("PAGADO:",{right:money(detail.paidAmount)});text("SALDO PENDIENTE:",{right:money(detail.remainingAmount),bold:true});}
 rule();
 text("No es un comprobante fiscal",{center:true,size:8});
 if(remaining>0)text("PAGO PARCIAL",{center:true,bold:true,size:9});
 text("Gestionado con Fudia",{center:true,size:8});
 return rows;
}
