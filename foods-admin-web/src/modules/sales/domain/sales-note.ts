import {formatRegionalNumber} from "@/shared/i18n/regional-format";
import type {TicketRow} from "@/shared/ticket/ticket-80mm";
import type {SaleDetail} from "./types";
import {paymentReceiptDetail} from "./payment-receipt";

const serviceLabels:Record<string,string>={salon:"SALÓN",mostrador:"RECOJO EN LOCAL",recojo:"RECOJO EN LOCAL",delivery:"DELIVERY",whatsapp:"WHATSAPP"};
/** Product, quantity, unit price and amount over the 70 mm content area. */
const columns=[31,11,14,14] as const;
const size=8;

/** Emission time as a thermal note prints it: 02-12-2026 10:59 PM, in the location's time zone. */
function emissionTime(value:string,timeZone:string){
 const date=new Date(value);
 if(Number.isNaN(date.getTime()))return "";
 const parts=Object.fromEntries(new Intl.DateTimeFormat("en-US",{timeZone:timeZone||undefined,day:"2-digit",month:"2-digit",year:"numeric",hour:"2-digit",minute:"2-digit",hour12:true}).formatToParts(date).map(part=>[part.type,part.value]));
 return `${parts.day}-${parts.month}-${parts.year} ${parts.hour}:${parts.minute} ${String(parts.dayPeriod).toUpperCase()}`;
}

/**
 * Nota de venta de 80 mm con el formato de una nota térmica: separadores de guiones
 * («=====» bajo el encabezado), una sola letra monoespaciada y «FORMA DE PAGO»
 * centrada dentro de su separador. Documento operativo no fiscal con los datos de
 * atención, tabla de productos, desglose del impuesto incluido, total en letras y
 * forma de pago. Con logo, el logo reemplaza al nombre comercial.
 */
export function salesNoteRows(detail:SaleDetail,paymentId?:string,withLogo=false):TicketRow[]{
 detail=paymentReceiptDetail(detail,paymentId);
 const identity=detail.receiptContext,summary=detail.receiptSummary;
 if(!identity)throw new Error("No pudimos cargar los datos del restaurante. Actualiza el servicio y reintenta.");
 if(paymentId&&!detail.payments.some(payment=>payment.id===paymentId))throw new Error("El cobro fue confirmado, pero aún no aparece en el detalle. Reintenta la nota sin volver a cobrar.");
 const payments=detail.payments.filter(payment=>Number(payment.netAmount)>0);
 if(!payments.length)throw new Error("Este pedido no tiene cobros vigentes para generar una nota de venta.");
 const number=(value:string|number)=>formatRegionalNumber(Number(value),identity.country,{minimumFractionDigits:identity.currencyDecimals,maximumFractionDigits:identity.currencyDecimals});
 const money=(value:string|number,gap=" ")=>identity.currencyPosition==="before"?`${identity.currencySymbol}${gap}${number(value)}`:`${number(value)}${gap}${identity.currencySymbol}`;
 const quantity=(value:string|number)=>formatRegionalNumber(Number(value),identity.country,{minimumFractionDigits:2,maximumFractionDigits:3});
 const rows:TicketRow[]=[];
 // One type size, as the thermal printer prints it; only the trade name without logo stands out.
 const text=(value:string,options:Omit<TicketRow,"text">={})=>{if(value)rows.push({text:value,size,...options});};
 const field=(label:string,value:string|undefined,bold=false)=>{if(value?.trim())text(`${label}: ${value.trim()}`,{bold});};
 const rule=(style:"dashed"|"double"="dashed",label="")=>rows.push({text:label,rule:style,size});
 const table=(cells:string[])=>rows.push({text:cells[0],size,cols:cells.map((cell,index)=>({text:cell,width:columns[index],align:index?"right":"left"}))});

 if(!withLogo)rows.push({text:identity.organizationName,bold:true,center:true,size:13});
 rule("double");
 if(withLogo||identity.legalName!==identity.organizationName)text(identity.legalName,{center:true});
 text(identity.taxId?`${identity.country==="PE"?"RUC":"Identificación fiscal"}: ${identity.taxId}`:"",{center:true});
 text(identity.address,{center:true});rule();
 text("NOTA DE VENTA",{center:true});text(detail.order.code,{center:true});rule();

 // The date belongs to the latest payment, never to the print request.
 const latest=[...payments].sort((a,b)=>Date.parse(b.createdAt)-Date.parse(a.createdAt))[0];
 field("FECHA DE EMISIÓN",emissionTime(latest.createdAt,identity.timezone));
 field("TIPO DE ATENCIÓN",serviceLabels[detail.order.channel]??detail.order.channel.toUpperCase());rule();

 const order=detail.order,before=rows.length;
 field("CLIENTE",order.customerName,true);
 if(summary?.customerDocumentNumber)field(summary.customerDocumentType||"DOCUMENTO",summary.customerDocumentNumber,true);
 field("DIRECCIÓN",order.address);field("TELÉFONO",order.customerPhone);field("REFERENCIA",order.reference);
 field("MESA",order.tableName);field("Mozo",order.waiterName);
 if(rows.length>before)rule();

 table(["PRODUCTO","CANT","P.U","IMPORTE"]);rule();
 if(!order.items?.length)text("Sin detalle de productos registrado.");
 for(const item of order.items??[])table([item.name.toUpperCase(),quantity(item.qty),number(item.unitPrice),number(item.lineTotal??Number(item.qty)*Number(item.unitPrice))]);
 rule();

 if(summary?.taxName&&summary.taxRate){
  const percent=formatRegionalNumber(Math.round(Number(summary.taxRate)*10000)/100,identity.country,{maximumFractionDigits:2});
  text("OP.GRAVADA:",{right:money(summary.netAmount)});
  text(`${summary.taxName.toUpperCase()} ${percent}%:`,{right:money(summary.taxAmount)});
 }
 if(order.channel==="delivery"||Number(order.deliveryFee)>0)text("COSTO DELIVERY:",{right:money(order.deliveryFee||0)});
 if(Number(order.discountTotal)>0)text("DESCUENTO:",{right:`-${money(order.discountTotal??0)}`});
 if(Number(order.courtesyTotal)>0)text("CORTESÍA:",{right:`-${money(order.courtesyTotal??0)}`});
 text("IMPORTE A PAGAR:",{right:money(order.total)});
 if(summary?.amountInWords){rows.push({text:" ",size});text(`SON: ${summary.amountInWords}`);}

 rule("dashed","FORMA DE PAGO");
 // One line per method: two cash payments read as one cash line, as on the printed note.
 const methods:{name:string;amount:number}[]=[];
 for(const payment of payments){
  const name=payment.methodName||payment.method,line=methods.find(method=>method.name===name);
  if(line)line.amount+=Number(payment.netAmount);else methods.push({name,amount:Number(payment.netAmount)});
 }
 for(const method of methods)text(`PAGO CON ${method.name.toUpperCase()}: ${money(method.amount,"")}`);
 // A partial payment must never read as a paid account.
 if(Number(detail.remainingAmount)>0){text(`PAGADO: ${money(detail.paidAmount,"")}`);text(`SALDO PENDIENTE: ${money(detail.remainingAmount,"")}`,{bold:true});text("PAGO PARCIAL",{center:true,bold:true});}
 return rows;
}
