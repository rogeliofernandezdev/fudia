"use client";
import {useEffect,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Tabs,type TabItem} from "@/design-system";
import {useSession} from "@/providers";
import {PdfViewer} from "@/shared/pdf-viewer";
import {loadRestaurantReportLogo} from "@/shared/api/restaurant-branding";
import {getSaleDetail} from "../infrastructure/sales-api";
import type {SaleDetail} from "../domain/types";

type Mode="payment"|"prebill";
/** Formato impreso de un cobro: el ticket de siempre o la nota de venta con datos de atención. */
type Format="ticket"|"note";
const formats:TabItem<Format>[]=[{value:"ticket",label:"Ticket",icon:"receipt"},{value:"note",label:"Nota de venta",icon:"invoice"}];
type Target={source:SaleDetail;paymentId?:string;mode:Mode;format:Format};
const same=(target:Target|null|undefined,source:SaleDetail|undefined,paymentId:string|undefined,mode:Mode,format:Format)=>
 Boolean(target)&&target!.source===source&&target!.paymentId===paymentId&&target!.mode===mode&&target!.format===format;

export function PaymentTicketDialog({orderId,paymentId,close,mode="payment",notice}:{orderId:string;paymentId?:string;mode?:Mode;close:()=>void;notice?:string}){
 const{organization,location}=useSession();
 const detail=useQuery({queryKey:["payment-ticket",organization?.id,location?.id,orderId],queryFn:()=>getSaleDetail(orderId),staleTime:0,refetchOnMount:"always",refetchOnWindowFocus:false});
 // La precuenta no es un cobro: solo tiene el formato ticket.
 const[chosen,setChosen]=useState<Format>("ticket"),format:Format=mode==="prebill"?"ticket":chosen;
 const[prepared,setPrepared]=useState<Target&{document:Blob;filename:string}|null>(null);
 const[error,setError]=useState<Target&{message:string}|null>(null),[attempt,setAttempt]=useState(0);
 useEffect(()=>{
  if(!detail.data||detail.isFetching)return;
  let cancelled=false;const data=detail.data,target={source:data,paymentId,mode,format};
  const code=data.order.code.replace(/[^a-zA-Z0-9_-]/g,"-");
  import("../infrastructure/payment-ticket-pdf").then(async builder=>{
   const logo=await loadRestaurantReportLogo();
   const document=format==="note"
    ?builder.buildSalesNotePdf(builder.layoutSalesNote(data,paymentId,Boolean(logo)),logo)
    :builder.buildPaymentTicketPdf(builder.layoutPaymentTicket(data,paymentId,mode,Boolean(logo)),logo);
   const name=format==="note"?"nota-de-venta":mode==="prebill"?"precuenta":"ticket";
   if(!cancelled){setPrepared({...target,document,filename:`${name}-${code}-80mm.pdf`});setError(null);}
  }).catch(cause=>{if(!cancelled)setError({...target,message:cause instanceof Error?cause.message:"No pudimos preparar el documento."});});
  return()=>{cancelled=true;};
 },[detail.data,detail.isFetching,paymentId,mode,format,attempt]);
 const current=same(prepared,detail.data,paymentId,mode,format)?prepared:null;
 const failure=detail.isError?detail.error.message:same(error,detail.data,paymentId,mode,format)?error?.message:null;
 const selector=mode==="payment"&&<Tabs items={formats} value={format} onChange={setChosen} label="Formato de impresión"/>;
 const context=selector||notice?<>{selector}{notice&&<span>{notice}</span>}</>:undefined;
 return <PdfViewer title={mode==="prebill"?"Precuenta":format==="note"?"Nota de venta":"Ticket de venta"} size="sm" document={current?.document??null} filename={current?.filename??"ticket.pdf"} onClose={close} notice={context}
  loading={detail.isPending||detail.isFetching||(!current&&!failure)} error={failure}
  onRetry={()=>{setError(null);setPrepared(null);if(detail.isError)void detail.refetch();else setAttempt(value=>value+1);}}/>;
}
