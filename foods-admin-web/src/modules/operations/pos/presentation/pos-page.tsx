"use client";
import {DataTable} from "@/design-system/data-table";
import {canChargeAccount,canCollectOrder,tableAccount} from "../../orders/domain/service-flow";
import {lineServiceState} from "../../orders/presentation/order-meta";
import {OrderChannel} from "../../orders/presentation/order-channel";
import {Dialog} from "@/design-system/dialog";
import "./pos.css";
import Link from "next/link";
import dynamic from "next/dynamic";
import {useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,EmptyState,ErrorState,Icon,IconName,IconTile,PageHeader,Pagination,RowActionButton,SearchField,Select,Status,ModalHeader,ModalFooter,ModalWorkspace,ModalItemList,ModalItemNote,ModalItemComponents,DetailContact,DetailTimeline,Skeleton,Tabs} from "@/design-system";
import {useCurrency,useFeedback,useMoney,useSession} from "@/providers";
import {formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {newOperationKey} from "@/shared/api/idempotency";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {pageRoutes} from "@/shared/routing/page-routes";
import {platformPaymentMethod} from "../domain/types";
import type {POSCollectionShift,Payment,PaymentDraft,PaymentMethodOption,POSOrderDetail,POSOrderSummary} from "../domain/types";
import {createPayment,getPOSCollectionAccess,getPOSOrder,listPOSOrders,listSalesPaymentMethods,refundPayment} from "../infrastructure/pos-api";
import {collectionShift} from "../domain/collection-shift";
import {CheckoutBenefits,type BenefitDraft} from "@/modules/benefits";
import {PaymentForm} from "./pos-dialogs";
import {deliveredDocument,FiscalStatus,ticketNoticeFor,useCheckoutOptions} from "@/modules/einvoicing";
import {PayCollectionRegistration} from "@/modules/payment-devices";
const RefundDialog=dynamic(()=>import("./pos-dialogs").then(module=>module.RefundDialog),{ssr:false});
const PaymentTicketDialog=dynamic(()=>import("@/modules/sales").then(module=>module.PaymentTicketDialog),{ssr:false});
const FiscalPrintDialog=dynamic(()=>import("@/modules/einvoicing").then(module=>module.FiscalPrintDialog),{ssr:false});

const paymentMeta={
  pending:{label:"Sin pagos",tone:"gray" as const},
  partial:{label:"Pago parcial",tone:"orange" as const},
  paid:{label:"Pagada",tone:"green" as const},
};
const channelLabel:Record<string,string>={salon:"Salón",mostrador:"Recojo en local",recojo:"Recojo en local",delivery:"Delivery",whatsapp:"WhatsApp"};
const channelIcons:Record<string,IconName>={salon:"utensils",mostrador:"box",recojo:"box",delivery:"motorbike",whatsapp:"share"};

export function POSPage({initialOrderId=""}:{initialOrderId?:string}){
  const qc=useQueryClient();
  const{notify}=useFeedback();
  const{can,location,organization,user}=useSession();
  const money=useMoney();
  const canManage=can("cash.manage");
  const[selectedCash,setSelectedCash]=useState<{scope:string;id:string}|null>(null);
  const cashScope=[organization?.id,location?.id,user?.id].join(":");
  const[q,setQ]=useState("");
  const debouncedQ=useDebouncedValue(q);
  // Cobros es la cola de lo que falta cobrar: lo pagado se consulta en Ventas.
  const[paymentStatus,setPaymentStatus]=useState<"unpaid"|"pending"|"partial">("unpaid");
  const[page,setPage]=useState(1);
  const[size,setSize]=useState(10);
  const[paymentOrderId,setPaymentOrderId]=useState<string|null>(initialOrderId||null);
  const[detailId,setDetailId]=useState<string|null>(null);
  const[refundTarget,setRefundTarget]=useState<Payment|null>(null);
  const[ticketTarget,setTicketTarget]=useState<{orderId:string;paymentId?:string;mode?:"payment"|"prebill";notice?:string}|null>(null);
  const[fiscalTarget,setFiscalTarget]=useState<{documentId:string;orderId:string;paymentId?:string;wait?:boolean}|null>(null);

  const current=useQuery({
    queryKey:["pos-cash-access",organization?.id,location?.id,user?.id],
    queryFn:getPOSCollectionAccess,
    meta:{live:["cash"]},
  });
  const canCollect=canManage||(!current.isError&&Boolean(current.data?.shift));
  const methods=useQuery({
    queryKey:["payment-methods","sales"],
    queryFn:listSalesPaymentMethods,
    enabled:Boolean(paymentOrderId),
    staleTime:60000,
  });
  const orders=useQuery({
    queryKey:["pos-orders",debouncedQ,paymentStatus,page,size],
    queryFn:context=>listPOSOrders({q:debouncedQ,paymentStatus,page,pageSize:size},context?.signal),
    meta:{live:["orders","payments"]},
  });
  const detail=useQuery({
    queryKey:["pos-order",detailId],
    queryFn:()=>getPOSOrder(detailId!),
    enabled:Boolean(detailId),
    // Otro cajero puede cobrar o el mozo agregar platos con el detalle abierto.
    // El diálogo de cobro comparte la clave pero fija sus propias opciones.
    meta:{live:["orders","payments","kitchen"]},
  });
  const paymentOrder=useQuery({
    queryKey:["pos-order",paymentOrderId],
    queryFn:()=>getPOSOrder(paymentOrderId!),
    enabled:Boolean(paymentOrderId)&&canCollect,
    staleTime:0,
    refetchOnMount:"always",
    refetchOnWindowFocus:false,
    meta:{live:["orders","payments","kitchen"]},
  });

  function refresh(){
    void refreshQueriesAfterWrite(qc,["pos-orders","pos-order","salon-floor","orders","order","staff-notices","cash-registers","cash-shift","cash-report","pos-cash-access","sales","sale-detail","dashboard"].map(key=>[key]));
  }

  const pay=useMutation({
    retry:false,
    mutationFn:({orderId,draft,key}:{orderId:string;draft:Parameters<typeof createPayment>[1];key:string})=>createPayment(orderId,draft,key),
    onSuccess:(item,variables)=>{
      setPaymentOrderId(null);
      setSelectedCash(null);
      refresh();
      if(variables.draft?.benefit)void refreshQueriesAfterWrite(qc,[["benefit-report"],["expenses"],["expense-categories"],["report"]]);
      if("order" in item){
        notify({tone:"success",title:"Cuenta cerrada",message:"El beneficio cubrió todo el saldo de la cuenta."});
        return;
      }
      const fiscal=item.fiscalDocument;
      // With a document the printout replaces the payment ticket: it waits briefly for the tax authority, then prints.
      if(fiscal){setFiscalTarget({documentId:fiscal.id,orderId:variables.orderId,paymentId:item.id,wait:true});return;}
      notify({tone:"success",title:"Cobro registrado",message:"El pago quedó asociado al turno activo.",onClose:()=>setTicketTarget({orderId:variables.orderId,paymentId:item.id})});
    },
    onError:(error,variables)=>{void current.refetch();void paymentOrder.refetch();void qc.invalidateQueries({queryKey:["session-context"]});if(!variables?.draft.benefit)notify({tone:"danger",title:"No se pudo registrar el cobro",message:error.message});},
  });

  const refund=useMutation({
    mutationFn:({paymentId,draft,key}:{paymentId:string;draft:Parameters<typeof refundPayment>[1];key:string})=>refundPayment(paymentId,draft,key),
    onSuccess:()=>{
      setRefundTarget(null);
      refresh();
      notify({tone:"success",title:"Devolución registrada",message:"El saldo del pedido y la trazabilidad del turno quedaron actualizados."});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo registrar la devolución",message:error.message}),
  });

  const canChooseShift=Boolean(current.data?.canChooseShift);
  const shiftOptions=canChooseShift?(current.data?.shifts??[]):[];
  const shift=collectionShift(current.data,selectedCash?.scope===cashScope?selectedCash.id:"");
  const hasCollectionShift=Boolean(shift)||shiftOptions.length>0;
  const refundShift=canChooseShift?current.data?.assignedShift:current.data?.shift;
  const items=orders.data?.items??[];
  const canCollectSelected=paymentOrder.data?canCollectOrder(paymentOrder.data.order,user,canManage,canCollect):canCollect;

  function dateTime(value:string){
    return formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},{dateStyle:"medium",timeStyle:"short"});
  }
  function actionsFor(item:POSOrderSummary){
    return <div className="pos-actions">
      <RowActionButton action="view" label={`Ver detalle de ${item.code}`} onClick={()=>setDetailId(item.id)}/>
      {canCollectOrder(item,user,canManage,canCollect)&&item.paymentStatus!=="paid"&&chargeAction(item)}
    </div>;
  }
  // Sin la columna de preparación, el botón deshabilitado explica por qué aún no se puede cobrar.
  function chargeAction(item:POSOrderSummary){
    const ready=canChargeAccount({...item,billClosedAt:item.billClosed?"closed":undefined});
    const label=!hasCollectionShift?"Necesitas un turno abierto para cobrar":!ready?(tableAccount(item)?"La cuenta aún no está cerrada para cobrar":"El pedido aún no está listo para cobrar"):`Cobrar ${item.code}`;
    return <RowActionButton action="charge" label={label} disabled={!hasCollectionShift||!ready} onClick={()=>{setSelectedCash(null);setPaymentOrderId(item.id)}}/>;
  }

  return <div className="pos-page">
    <PageHeader title="Cobros" description="Cobra las mesas con la cuenta cerrada y los pedidos listos, y mantiene Caja sincronizada con pagos y devoluciones."/>

    <section className={"pos-shift-banner "+(shift?"active":"missing")}>
      <span className="pos-shift-icon"><Icon name={shift?"register":"alert"} size={20}/></span>
      {current.isLoading?<div className="pos-shift-loading" aria-label="Cargando turno" aria-busy="true"><i/><i/></div>
      :current.isError?<ErrorState title="No pudimos validar tu turno" text={current.error.message} onRetry={()=>void current.refetch()}/>
      :shift?<><div className="pos-shift-copy"><small>Turno activo</small><b>{shift.cashRegisterName}</b><p>Responsable de apertura: {shift.openedByName}</p></div><Status tone="green">Listo para cobrar</Status></>
      :shiftOptions.length>1?<><div className="pos-shift-copy"><small>Cajas disponibles</small><b>{shiftOptions.length} cajas abiertas en este local</b><p>Selecciona la caja dentro del formulario de cobro.</p></div></>
      :<><div><small>Turno requerido</small><b>No estás asignado a una caja abierta</b><p>{canManage?"Abre un turno antes de registrar cobros.":"Pide al responsable de caja que te asigne al equipo de un turno abierto."}</p></div>{canManage&&cashLink()}</>}
    </section>

    <section className="panel standardized-management pos-panel">
      <div className="pos-toolbar">
        <SearchField value={q} onChange={event=>{setQ(event.target.value);setPage(1)}} placeholder="Buscar pedido, cliente o mesa…" label="Buscar pedidos por cliente o mesa"/>
        <Select chip aria-label="Filtrar por estado de cobro" value={paymentStatus} onChange={event=>{setPaymentStatus(event.target.value as typeof paymentStatus);setPage(1)}}>
          <option value="unpaid">Todos</option>
          <option value="pending">Sin pagos</option>
          <option value="partial">Pago parcial</option>
        </Select>
      </div>

      {orders.isLoading?<POSLoading/>
      :orders.isError?<ErrorState title="No pudimos cargar los pedidos" text={orders.error.message} onRetry={()=>void orders.refetch()}/>
      :!items.length?<EmptyState icon={q?"search":"receipt"} title={q?"Sin coincidencias":paymentStatus==="unpaid"?"No hay cobros pendientes":"No hay pedidos con ese estado de cobro"} text={q?"Prueba con otro término de búsqueda.":"Los pedidos con saldo por cobrar aparecerán aquí. Los pagados se consultan en Ventas."}/>
      :<DataTable label="Pedidos por cobrar" containerClassName="hover-scroll pos-table-wrap" className="pos-table" stickyActions>
        <thead><tr><th>Pedido</th><th>Canal</th><th className="pos-money">Total</th><th className="pos-money">Pagado</th><th className="pos-money">Saldo</th><th>Cobro</th><th className="pos-th-actions">Acciones</th></tr></thead>
        <tbody>{items.map((item,index)=>{
          const meta=paymentMeta[item.paymentStatus];
          const subject=item.tableName||item.customerName||item.code;
          return <tr className={index%2?"alternate":""} key={item.id}>
            <td><span className="pos-order-identity"><span className="row-icon pos-row-icon"><Icon name="receipt" size={18}/></span><span className="pos-order-copy"><b>{subject}</b>{item.origin==="counter"?<small className="pos-counter-items">{[item.code,item.itemsText].filter(Boolean).join(" · ")}</small>:subject!==item.code&&<small className="pos-order-reference">{item.code}</small>}</span></span></td>
            <td><OrderChannel channel={item.channel} origin={item.origin}/></td>
            <td className="pos-money"><b className="table-amount">{money(Number(item.total))}</b></td>
            <td className="pos-money table-amount">{money(Number(item.paidAmount))}</td>
            <td className="pos-money"><strong className="pos-balance table-amount">{money(Number(item.remainingAmount))}</strong></td>
            <td><Status tone={meta.tone}>{meta.label}</Status></td>
            <td>{actionsFor(item)}</td>
          </tr>;
        })}</tbody>
      </DataTable>}

      {!orders.isLoading&&!orders.isError&&items.length>0&&<div className="management-cards pos-order-cards">{items.map(item=>{
        const meta=paymentMeta[item.paymentStatus];
        const subject=item.tableName||item.customerName||item.code;
        return <article key={item.id}>
          <header><span className="row-icon pos-row-icon"><Icon name="receipt" size={18}/></span><div><b>{subject}</b>{item.origin==="counter"?<small className="pos-counter-items">{[item.code,item.itemsText].filter(Boolean).join(" · ")}</small>:subject!==item.code&&<small className="pos-order-reference">{item.code}</small>}</div><Status tone={meta.tone}>{meta.label}</Status></header>
          <div className="pos-card-channel"><OrderChannel channel={item.channel} origin={item.origin}/></div>
          <dl><div><dt>Total</dt><dd>{money(Number(item.total))}</dd></div><div><dt>Pagado</dt><dd>{money(Number(item.paidAmount))}</dd></div><div className="remaining"><dt>Saldo</dt><dd>{money(Number(item.remainingAmount))}</dd></div></dl>
          <footer>{actionsFor(item)}</footer>
        </article>;
      })}</div>}

      {!orders.isLoading&&!orders.isError&&<Pagination page={page} size={size} total={orders.data?.total??0} onPage={setPage} onSize={value=>{setSize(value);setPage(1)}}/>}
    </section>

    {paymentOrderId&&paymentOrder.data&&!paymentOrder.data.order.externalPrepaid&&<PayCollectionRegistration order={{id:paymentOrderId,code:paymentOrder.data.order.code,pending:paymentOrder.data.remainingAmount,...(shift?{shiftId:shift.id}:{})}}/>}
    {paymentOrderId&&<POSPaymentEntry key={paymentOrderId}
      loading={/* Solo la apertura espera una lectura actual; luego se conserva el formulario. */paymentOrder.isPending||(!paymentOrder.isFetchedAfterMount&&paymentOrder.isFetching)}
      error={paymentOrder.error?.message}
      data={paymentOrder.data}
      shiftLoading={current.isLoading}
      shiftError={current.error?.message}
      shiftName={shift?shift.cashRegisterName:null}
      shiftOptions={shiftOptions}
      selectedShiftId={shift?.id??""}
      paymentError={pay.variables?.draft.benefit?pay.error?.message:undefined}
      clearPaymentError={()=>pay.reset()}
      selectShift={id=>setSelectedCash({scope:cashScope,id})}
      methodsLoading={methods.isLoading}
      methodsError={methods.error?.message}
      methods={methods.data?.items}
      retryMethods={()=>void methods.refetch()}
      canCollect={canCollectSelected}
      busy={pay.isPending}
      formatMoney={money}
      close={()=>{if(!pay.isPending){setPaymentOrderId(null);setSelectedCash(null)}}}
      retryOrder={()=>void paymentOrder.refetch()}
      retryShift={()=>void current.refetch()}
      save={(draft,key)=>{if(canCollectSelected&&shift&&!pay.isPending)pay.mutate({orderId:paymentOrderId,draft:canChooseShift?{...draft,shiftId:shift.id}:draft,key})}}
    />}
    {refundTarget&&refundShift&&canManage&&<RefundDialog payment={refundTarget} busy={refund.isPending} formatMoney={money} close={()=>setRefundTarget(null)} save={(draft,key)=>refund.mutate({paymentId:refundTarget.id,draft,key})}/>}
    {detailId&&<POSDetailDialog
      loading={detail.isLoading}
      error={detail.error?.message}
      data={detail.data}
      preview={items.find(item=>item.id===detailId)}
      canManage={canManage}
      hasShift={Boolean(refundShift)}
      formatMoney={money}
      formatDateTime={dateTime}
      retry={()=>void detail.refetch()}
      close={()=>setDetailId(null)}
      refund={setRefundTarget}
      paymentTicket={payment=>{
        const document=deliveredDocument(payment.fiscalDocument);setDetailId(null);
        if(document)setFiscalTarget({documentId:document.id,orderId:detailId,paymentId:payment.id});else setTicketTarget({orderId:detailId,paymentId:payment.id,notice:ticketNoticeFor(payment.fiscalDocument)});
      }}
      ticket={()=>{
        // Reprint what was delivered: the electronic document, or the payment ticket.
        const document=deliveredDocument(detail.data?.fiscalDocument);setDetailId(null);
        if(document)setFiscalTarget({documentId:document.id,orderId:detailId});else setTicketTarget({orderId:detailId,notice:ticketNoticeFor(detail.data?.fiscalDocument)});
      }}
      prebill={()=>{setDetailId(null);setTicketTarget({orderId:detailId,mode:"prebill"})}}
    />}
    {ticketTarget&&<PaymentTicketDialog {...ticketTarget} close={()=>setTicketTarget(null)}/>}
    {fiscalTarget&&<FiscalPrintDialog documentId={fiscalTarget.documentId} wait={fiscalTarget.wait} close={()=>setFiscalTarget(null)} onShowTicket={()=>{setFiscalTarget(null);setTicketTarget({orderId:fiscalTarget.orderId,paymentId:fiscalTarget.paymentId});}}/>}
  </div>;
}

function POSPaymentEntry({loading,error,data,shiftLoading,shiftError,shiftName,shiftOptions=[],selectedShiftId="",paymentError,clearPaymentError,selectShift,methodsLoading,methodsError,methods,retryMethods,canCollect,busy,formatMoney,close,retryOrder,retryShift,save}:{loading:boolean;error?:string;data?:POSOrderDetail;shiftLoading:boolean;shiftError?:string;shiftName:string|null;shiftOptions?:POSCollectionShift[];selectedShiftId?:string;paymentError?:string;clearPaymentError?:()=>void;selectShift?:(id:string)=>void;methodsLoading:boolean;methodsError?:string;methods?:PaymentMethodOption[];retryMethods:()=>void;canCollect:boolean;busy:boolean;formatMoney:(value:number)=>string;close:()=>void;retryOrder:()=>void;retryShift:()=>void;save:(draft:PaymentDraft,operationKey:string)=>void}){
  const fiscal=useCheckoutOptions();
  const currency=useCurrency();
  // Clave del intento de cobro: estable mientras el formulario está abierto, de modo
  // que un reintento tras timeout recupera el cobro confirmado en lugar de duplicarlo.
  const[operationKey]=useState(()=>newOperationKey());
  const[confirmedBenefitBalance,setConfirmedBenefitBalance]=useState<string>();
  const[benefitDraft,setBenefitDraft]=useState<BenefitDraft>();
  const{location}=useSession();
  const formatTime=(value:string)=>formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},{timeStyle:"short"});
  let state:{title:string;text:string;icon?:IconName;retry?:()=>void;cash?:boolean}|undefined;
  let form:React.ReactNode;
  // Pagado en la app: solo se registra ese pago, por el total y sin descuentos ni propina.
  const prepaid=Boolean(data?.order.externalPrepaid);
  // El repartidor de una plataforma paga el pedido completo en un solo cobro.
  const fullOnly=Boolean(data?.order.externalOrderId);
  // Sin beneficios: el precio lo acordó la plataforma. Uno ya aplicado sigue visible para poder anularlo.
  const showBenefits=!prepaid&&(!fullOnly||Boolean(data?.benefits?.some(benefit=>!benefit.voided)));
  const available=prepaid?[platformPaymentMethod(data?.order.externalProviderName)]:methods;
  if(!canCollect)state={title:"No puedes registrar cobros",text:"Necesitas permiso de cobro o una asignación activa a un turno abierto.",icon:"lock"};
  else if(error)state={title:"No pudimos cargar el pedido",text:error,retry:retryOrder};
  else if(shiftError)state={title:"No pudimos validar tu caja",text:shiftError,retry:retryShift};
  else if(methodsError)state={title:"No pudimos cargar los medios de pago",text:methodsError,retry:retryMethods};
  else if(!loading&&!shiftLoading&&!methodsLoading&&(fiscal.isFetchedAfterMount||fiscal.isError)){
    if(!data)state={title:"Pedido no disponible",text:"No pudimos encontrar este pedido en el local activo.",retry:retryOrder};
    else if(data.order.courtesyClosedAt)state={title:"Cuenta cerrada por cortesía",text:"La cuenta quedó cubierta al 100 % sin cobro en caja.",icon:"circleCheck"};
    else if(data.paymentStatus==="paid"||Number(data.remainingAmount)<=0)state={title:"El pedido ya está pagado",text:"No tiene saldo pendiente de cobro.",icon:"circleCheck"};
    else if(data.order.completedAt||data.order.status==="cancelado")state={title:"El pedido está cerrado",text:"No se pueden registrar nuevos cobros.",icon:"lock"};
    else if(!canChargeAccount(data.order))state=tableAccount(data.order)?{title:"Cuenta no disponible para cobro",text:"El mozo debe entregar todos los productos y cerrar la cuenta antes de cobrar.",icon:"clock"}:{title:"Pedido no listo",text:"El pedido todavía no está listo para cobrar.",icon:"clock"};
    else if(!shiftName&&!shiftOptions.length)state={title:"Necesitas un turno de caja",text:"Abre un turno o únete a una caja para registrar el cobro.",icon:"register",cash:true};
    else if(!available?.length)state={title:"Sin medios de pago para ventas",text:"Activa al menos un medio para ventas en Configuración › Medios de pago.",icon:"wallet"};
    else {
      const benefitNeedsReview=Boolean(benefitDraft&&(benefitDraft.input.version!==data.order.version||Number(data.paidAmount)>0||data.fiscalDocument));
      const preview=benefitNeedsReview?undefined:benefitDraft?.preview;
      const setBenefit=(draft:BenefitDraft|undefined)=>{setBenefitDraft(draft);clearPaymentError?.()};
      form=<PaymentForm
        prepaid={prepaid} fullOnly={fullOnly}
        benefits={!showBenefits?undefined:<CheckoutBenefits data={data} draft={benefitDraft} needsReview={benefitNeedsReview} onDraftChange={setBenefit} onVoided={next=>{setBenefit(undefined);setConfirmedBenefitBalance(next.remainingAmount)}}/>}
        sourceBalance={data.remainingAmount} confirmedBenefitBalance={confirmedBenefitBalance}
        benefitCoversAccount={preview?.total==="0.00"} benefitNeedsReview={benefitNeedsReview} paymentError={paymentError}
        key={data.order.id} payableItems={prepaid||fullOnly?undefined:preview?preview.payableItems:data.payableItems} itemPaymentIssue={prepaid||fullOnly?undefined:preview?preview.itemPaymentIssue:data.itemPaymentIssue} hasItemPayments={data.hasItemPayments} methods={available}
        order={{...data.order,total:preview?.total??data.order.total,paidAmount:data.paidAmount,remainingAmount:preview?.total??data.remainingAmount,paymentStatus:data.paymentStatus}}
        shiftName={shiftName??""} shiftOptions={shiftOptions} selectedShiftId={selectedShiftId} selectShift={selectShift} busy={busy} formatMoney={formatMoney} currency={currency} close={close}
        save={draft=>save(preview&&benefitDraft?{...draft,benefit:benefitDraft.input}:draft,operationKey)}
        tipPolicy={prepaid?undefined:data.tipPolicy} registeredTip={data.tip} fiscalOptions={fiscal.data?.enabled?fiscal.data:undefined} fiscalIssue={fiscal.data&&!fiscal.data.enabled?fiscal.data.issue:undefined} deposits={prepaid?undefined:data.deposits} formatTime={formatTime}/>;
    }
  }
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className={"crud-modal pos-payment-modal modal-panel-in"+(state?"":" pos-checkout-modal")} role="dialog" aria-modal="true" aria-labelledby="pos-payment-entry-title" aria-busy={busy||(!state&&!form)}>

    <ModalHeader title={data?.order.tableName||data?.order.customerName||"Cobrar saldo"} titleId="pos-payment-entry-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
    {form??(state?state.retry?<ErrorState title={state.title} text={state.text} onRetry={state.retry}/>:<EmptyState icon={state.icon} title={state.title} text={state.text} action={state.cash?cashLink():undefined}/>:<POSPaymentLoading/>)}
  </Dialog></div>;
}

function POSPaymentLoading(){return <div className="modal-body pos-payment-body pos-checkout pos-payment-loading" aria-label="Cargando formulario de cobro" aria-busy="true">
  <div className="pos-checkout-summary"><i/><b/></div>
  <div className="pos-checkout-main">
    <div className="pos-payment-loading-methods">{Array.from({length:4},(_,index)=><i key={index}/>)}</div>
    <div className="pos-payment-loading-field"><i/><b/></div>
    <div className="pos-payment-loading-tender">{Array.from({length:4},(_,index)=><i key={index}/>)}</div>
  </div>
</div>}

/** Detalle de cobro con el patrón de Detalle de pedido: cabecera con mesa o cliente, identidad, tarjeta, pestañas y resumen fijo. */
export function POSDetailDialog({loading,error,data,preview,canManage,hasShift,formatMoney,formatDateTime,retry,close,refund,ticket,prebill,paymentTicket}:{paymentTicket?:(payment:Payment)=>void;loading:boolean;error?:string;data?:POSOrderDetail;preview?:Pick<POSOrderSummary,"tableName"|"customerName"|"channel">;canManage:boolean;hasShift:boolean;formatMoney:(value:number)=>string;formatDateTime:(value:string)=>string;retry?:()=>void;close:()=>void;refund:(payment:Payment)=>void;ticket?:()=>void;prebill?:()=>void}){
  const closed=Boolean(data&&(data.order.completedAt||data.order.status==="cancelado"));
  // La cabecera no espera al API: con la fila del listado ya se conocen mesa, cliente y canal.
  const head=data?.order??preview;
  const tableName=head?.tableName?.trim();
  const title=tableName?(/^mesa\b/i.test(tableName)?tableName:`Mesa ${tableName}`):head?.customerName||(head?"Venta directa":"Detalle de cobro");
  const paid=Number(data?.paidAmount??0);
  const remaining=Number(data?.remainingAmount??0);
  const[tab,setTab]=useState<"products"|"payments">("products");
  const pending=remaining>0.00001;
  const hasPayments=paid>0.00001;
  const tip=data?.tip;
  const tipCharged=Boolean(tip&&!tip.directToStaff);
  // El resumen no repite el importe principal: el desglose solo aparece cuando explica una diferencia
  // (pagos registrados que dejan saldo, o una propina cobrada); sin nada que explicar queda solo la franja.
  const breakdown=Boolean(tip)||(pending&&hasPayments);
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal pos-detail-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="pos-detail-title" aria-busy={loading}>
    {loading?<POSDetailLoading close={close} withFooter={Boolean(ticket)} heading={head?{title}:undefined} withContact={!head||Boolean(head.customerName)}/>:<>
    <ModalHeader title={title} titleId="pos-detail-title" onClose={close} closeLabel="Cerrar detalle"/>
    {error?<div className="modal-body pos-detail-body"><ErrorState title="No pudimos cargar el cobro" text={error} onRetry={retry}/></div>
    :!data?<div className="modal-body pos-detail-body"><EmptyState icon="receipt" title="No hay detalle disponible"/></div>
    :<ModalWorkspace summary={<section className={`modal-summary pos-detail-totals is-band${pending?"":" is-paid"}`} aria-labelledby="pos-detail-summary-title">
      <div className="modal-summary-heading"><h3 id="pos-detail-summary-title" className="modal-section-title">Resumen de cobro</h3></div>
      {breakdown&&<div className="modal-summary-lines">
        {(tipCharged||(pending&&hasPayments))&&<div className="modal-summary-line"><span>Total</span><b>{formatMoney(Number(data.order.total))}</b></div>}
        {tip&&<div className="modal-summary-line"><span>{tip.directToStaff?"Propina directa al personal":"Propina cobrada"}</span><b>{formatMoney(Number(tip.amount))}</b></div>}
        {pending&&hasPayments&&<div className="modal-summary-line pos-detail-paid has-payment"><span>Pagado neto</span><b>{formatMoney(paid)}</b></div>}
      </div>}
      <div className="modal-summary-total"><span>{pending?"Saldo pendiente":tipCharged?"Total pagado con propina":"Total pagado"}</span><strong>{formatMoney(pending?remaining:Number(data.order.total)+(tipCharged?Number(tip!.amount):0))}</strong></div>
    </section>}>
    <div className="modal-body pos-detail-body" tabIndex={0} aria-label="Productos y pagos del pedido">
      <div className="pos-detail-content">
        <section className="pos-detail-hero" aria-label="Resumen del cobro">
          <div className="pos-detail-identity">
            <div className="pos-detail-status" aria-label="Estado de pago"><Status tone={paymentMeta[data.paymentStatus].tone}>{paymentMeta[data.paymentStatus].label}</Status><span>{data.order.code}</span></div>
            {/* Fecha y canal comparten una línea; bajan a la siguiente solo si no caben. */}
            <div className="pos-detail-meta">
              <p><Icon name="clock" size={14}/><time dateTime={data.order.createdAt}>{formatDateTime(data.order.createdAt)}</time></p>
              <p><Icon name={channelIcons[data.order.channel]??"receipt"} size={14}/><span>{[channelLabel[data.order.channel]??data.order.channel,data.order.channel==="salon"&&`Atendido por ${data.order.waiterName||"sin asignar"}`].filter(Boolean).join(" · ")}</span></p>
            </div>
            {data.fiscalDocument&&<p className="pos-detail-fiscal"><Icon name={data.fiscalDocument.documentType==="invoice"?"invoice":"receipt"} size={14}/><span>{data.fiscalDocument.label} {data.fiscalDocument.number}</span>{data.fiscalDocument.status!=="ACCEPTED"&&<FiscalStatus status={data.fiscalDocument.status}/>}</p>}
          </div>
          {data.order.customerName&&<DetailContact name={data.order.customerName}/>}
        </section>

        <Tabs className="pos-detail-tabs" label="Información del cobro" value={tab} onChange={setTab} items={[
          {value:"products",label:"Productos",icon:"dish",tone:"primary",count:data.order.items?.length??0},
          {value:"payments",label:"Pagos",icon:"payment",tone:"primary",count:data.payments.length},
        ]}/>

        <section className="detail-panel pos-detail-panel" role="tabpanel" aria-labelledby="pos-detail-products-title" hidden={tab!=="products"}>
          <h3 id="pos-detail-products-title" className="sr-only">Productos del pedido</h3>
          {data.order.items?.length?<ModalItemList>{data.order.items.map(item=>{const line=lineServiceState(data.order.serviceItems??[],item.id,data.order.status);return <div className="modal-item-row has-state" role="listitem" key={item.id}><IconTile className="modal-item-state" name={line.look.icon} tone={line.look.tone} appearance="vivid" size="sm"/><div className="modal-item-info"><span className="modal-item-name"><b className="modal-item-quantity">{Number(item.qty)}×</b>{item.name}</span>{item.note&&<ModalItemNote>{item.note}</ModalItemNote>}<span className="modal-item-meta">{Number(item.qty)>1&&<span>{formatMoney(Number(item.unitPrice))} c/u</span>}{line.destination&&<span>{line.destination}</span>}{line.label&&<span className="modal-item-status">{line.label}</span>}</span><ModalItemComponents label={`Detalle de ${item.name}`} items={[...(item.selections??[]).map((selection,index)=>({key:`selection-${index}`,group:selection.groupName,name:selection.name,extra:Number(selection.surcharge)>0&&<small>+{formatMoney(Number(selection.surcharge))}</small>})),...(item.modifiers??[]).map((modifier,index)=>({key:`modifier-${index}`,group:modifier.groupName,name:modifier.name}))]}/></div><strong className="modal-item-total">{formatMoney(Number(item.qty)*Number(item.unitPrice))}</strong></div>})}</ModalItemList>:<p className="pos-detail-empty">No hay productos registrados.</p>}
        </section>
        <section className="detail-panel pos-detail-panel" role="tabpanel" aria-labelledby="pos-detail-payments-title" hidden={tab!=="payments"}>
          <h3 id="pos-detail-payments-title" className="sr-only">Pagos registrados</h3>
          {data.payments.length?<DetailTimeline label="Pagos del pedido" steps={data.payments.map(payment=>{
            const net=Number(payment.netAmount);
            return {
              key:payment.id,
              icon:payment.affectsCash?"cash":"wallet",
              title:payment.methodName,
              time:formatDateTime(payment.createdAt),
              description:[payment.items?.map(item=>`${Number(item.qty)} × ${item.name}`).join(", "),payment.cashRegisterName,`Cobrado por: ${payment.createdByName||"Sin información"}`,payment.reference].filter(Boolean).join(" · "),
              aside:<span className="pos-payment-values">{formatMoney(Number(payment.amount))}{net>0&&Boolean(payment.items?.length)&&paymentTicket&&<Button kind="secondary" icon="eye" onClick={()=>paymentTicket(payment)}>Previsualizar</Button>}{Number(payment.refundedAmount)>0&&<small>Devuelto {formatMoney(Number(payment.refundedAmount))}</small>}{canManage&&net>0&&!closed&&<Button kind="ghost" className="pos-refund-action" icon="undo" disabled={!hasShift} onClick={()=>refund(payment)}>Devolver</Button>}</span>,
            };
          })}/>
          :<p className="pos-detail-empty">Sin pagos registrados.</p>}
        </section>
      </div>
    </div></ModalWorkspace>}
    {!error&&data&&<ModalFooter>{remaining>0&&!closed&&prebill&&<Button kind="secondary" icon="receipt" onClick={prebill}>Ver precuenta</Button>}{paid>0&&ticket&&<Button kind="secondary" icon="eye" onClick={ticket}>Previsualizar</Button>}</ModalFooter>}
    </>}
  </Dialog></div>;
}

function POSLoading(){return <>
  <div className="table-wrap pos-table-wrap pos-table-skeleton" aria-label="Cargando pedidos" aria-busy="true"><table className="pos-table"><thead><tr><th>Pedido</th><th>Canal</th><th>Total</th><th>Pagado</th><th>Saldo</th><th>Cobro</th><th>Acciones</th></tr></thead><tbody>{Array.from({length:5},(_,index)=><tr key={index}><td><span className="pos-sk-entity"><i/><span><b/></span></span></td>{Array.from({length:5},(_,cell)=><td key={cell}><i className="pos-sk-line"/></td>)}<td><span className="pos-sk-actions"><i/><i/></span></td></tr>)}</tbody></table></div>
  <div className="management-cards pos-order-cards pos-card-skeleton" aria-hidden="true">{Array.from({length:4},(_,index)=><article key={index}><header><i/><span><b/></span><i/></header><i/><div/><footer><i/><i/></footer></article>)}</div>
</>}

/** Skeleton con la geometría final: cabecera, identidad, tarjeta, pestañas, productos, resumen y acción. */
/** Con `heading` (datos de la fila) la cabecera ya es la real; solo sin ellos (enlace directo) se dibuja su skeleton. */
function POSDetailLoading({close,withFooter,heading,withContact}:{close:()=>void;withFooter:boolean;heading?:{title:string};withContact:boolean}){return <>
  {heading?<ModalHeader title={heading.title} titleId="pos-detail-title" onClose={close} closeLabel="Cerrar detalle"/>
  :<ModalHeader title={<><span className="sr-only">Cargando detalle de cobro</span><Skeleton width="var(--size-138)" height="var(--size-16)"/></>} titleId="pos-detail-title" onClose={close} closeLabel="Cerrar detalle"/>}
  <ModalWorkspace summary={<section className="modal-summary is-band" aria-hidden="true">
    <div className="modal-summary-heading"><Skeleton width="var(--size-138)" height="var(--size-13)"/></div>
    <div className="modal-summary-lines">{Array.from({length:2},(_,index)=><div className="modal-summary-line" key={index}><Skeleton width="var(--size-72)" height="var(--size-9)"/><Skeleton width="var(--size-68)" height="var(--size-16)"/></div>)}</div>
    <div className="modal-summary-total"><Skeleton width="var(--size-116)" height="var(--size-10)"/><Skeleton width="var(--size-108)" height="var(--size-24)"/></div>
  </section>}>
  <div className="modal-body pos-detail-body" role="status" aria-label="Cargando detalle del pedido" aria-busy="true">
    <div className="pos-detail-content" aria-hidden="true">
      <div className="pos-detail-hero">
        <div className="pos-detail-identity"><Skeleton width="var(--size-72)" height="var(--size-24)" radius="var(--radius-pill)"/><Skeleton width="var(--size-150)" height="var(--size-9)"/></div>
        {withContact&&<Skeleton width="100%" height="var(--size-68)" radius="var(--radius-card)"/>}
      </div>
      <Skeleton width="min(var(--size-320),100%)" height="var(--size-44)" radius="var(--radius-pill)"/>
      <ModalItemList className="pos-detail-panel">
        {Array.from({length:3},(_,index)=><div className="modal-item-row" role="listitem" key={index}>
          <Skeleton width="var(--size-32)" height="var(--size-32)" radius="var(--radius-pill)"/>
          <span className="pos-detail-skeleton-copy"><Skeleton width="min(var(--size-220),72%)" height="var(--size-11)"/><Skeleton width="var(--size-92)" height="var(--size-9)"/></span>
          <Skeleton width="var(--size-66)" height="var(--size-10)"/>
        </div>)}
      </ModalItemList>
    </div>
  </div>
  </ModalWorkspace>
  {withFooter&&<ModalFooter><Skeleton className="pos-detail-skeleton-action"/></ModalFooter>}
</>}

/** Acceso a Caja cuando falta turno: enlace con apariencia de botón secundario. */
function cashLink(){return <Link href={pageRoutes.cash} className="button secondary"><Icon name="register" size={18}/><span>Ir a Caja</span></Link>}
