import type {SaleDetail} from "./types";

/** Individual receipts use the persisted charge snapshot, never the whole table. */
export function paymentReceiptDetail(detail:SaleDetail,paymentId?:string):SaleDetail{
 if(!paymentId)return detail;
 const payment=detail.payments.find(item=>item.id===paymentId);
 if(!payment?.items?.length)return detail;
 return {...detail,
  order:{...detail.order,customerName:"",customerPhone:"",address:"",reference:"",notes:"",subtotal:payment.amount,discountTotal:"0",courtesyTotal:"0",total:payment.amount,deliveryFee:"0",items:payment.items.map(item=>({id:item.orderItemId,name:item.name,qty:item.qty,unitPrice:item.unitPrice,lineTotal:item.lineTotal,note:""}))},
  payments:[payment],paidAmount:payment.netAmount,remainingAmount:"0.00",paymentStatus:"paid",
  receiptSummary:payment.receiptSummary,fiscalDocument:payment.fiscalDocument,tip:undefined,
 };
}
