import type {FiscalDocumentRef} from "@/modules/einvoicing";
import type {TipPolicy,TipReceipt} from "@/modules/operations/tips";
import type {ServiceItem} from "@/modules/operations/orders";
export type Sale={
  id:string;code:string;channel:string;status:string;customerName:string;tableName:string;
  total:string;paidAmount:string;remainingAmount:string;paymentStatus:"pending"|"partial"|"paid";paymentMethods:string[];createdAt:string;
  /** Último cobro: fecha de la venta en el listado y en los filtros; null si el pedido no tuvo cobros (total cero). */
  paidAt?:string|null;
};
/** `amountTotal`: cobrado neto de todo el filtro (no solo la página), con fechas en la zona del local. */
export type SaleChannelOption={value:string;label:string};
export type SalesResponse={items:Sale[];total:number;page:number;pageSize:number;amountTotal?:string;channelOptions:SaleChannelOption[]};
export type SaleItem={
  id:string;name:string;qty:string;unitPrice:string;note:string;lineTotal?:string;
  selections?:{groupName:string;name:string;surcharge?:string}[];
  modifiers?:{groupName:string;name:string}[];
};
export type SalePayment={
 items?:{orderItemId:string;name:string;qty:string;unitPrice:string;lineTotal:string}[];
 receiptSummary?:PaymentReceiptSummary;
 fiscalDocument?:FiscalDocumentRef;
  id:string;orderId:string;orderCode:string;shiftId:string;affectsCash:boolean;
  method:string;methodName?:string;amount:string;refundedAmount:string;netAmount:string;
  reference:string;cashRegisterName:string;createdByName:string;createdAt:string;
};
export type SaleDetail={
  tipPolicy?:TipPolicy;tip?:TipReceipt;
  receiptContext?:PaymentReceiptContext;
  receiptSummary?:PaymentReceiptSummary;
  order:Pick<Sale,"id"|"code"|"channel"|"status"|"customerName"|"tableName"|"total"|"createdAt">&{completedAt?:string;waiterName?:string;customerPhone?:string;address?:string;reference?:string;subtotal:string;discountTotal?:string;courtesyTotal?:string;deliveryFee:string;notes:string;items?:SaleItem[];serviceItems?:ServiceItem[]};
  paidAmount:string;remainingAmount:string;paymentStatus:"pending"|"partial"|"paid";
  payments:SalePayment[];
  /** Electronic document delivered for the order; absent when charged without one. */
  fiscalDocument?:FiscalDocumentRef;
};
export type PaymentReceiptContext={organizationName:string;legalName:string;taxId:string;locationName:string;address:string;phone:string;country:string;timezone:string;currency:string;currencySymbol:string;currencyPosition:"before"|"after";currencyDecimals:number};
/** Nota de venta (no fiscal): documento del cliente, desglose del impuesto incluido y total en letras. Campos del impuesto vacíos = sin desglose. */
export type PaymentReceiptSummary={customerDocumentType:string;customerDocumentNumber:string;taxName:string;taxRate:string;netAmount:string;taxAmount:string;amountInWords:string};
