"use client";

import {useEffect,useRef,useState} from "react";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,EmptyState,ErrorState,FormField,FormSection,Icon,IconTile,Modal,ModalBody,ModalFooter,SearchField,Select,Skeleton,Status,SummaryTiles,Tag,type IconName,type IconTileTone} from "@/design-system";
import {DetailFacts} from "@/design-system/detail-view";
import {useFeedback,useMoney,useSession} from "@/providers";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {payProviderLabel,payStatusMeta} from "../domain/pay-status";
import type {PayNotification,PayOrderRef} from "../domain/types";
import {PayProviderTag} from "./pay-status-tag";
import {associatePayNotification,getPayNotification,payCollectionAccess,payOrderDetail,paySalesMethods,searchPayOrders} from "../infrastructure/pay-devices-api";
import {refreshConfirmedPayment} from "../infrastructure/pay-cache";
import {usePayCollection} from "./pay-collection-context";
import {senderMatchesCustomer} from "../domain/sender-match";

type PayNotificationMode="detail"|"associate";
type Props={notification?:PayNotification|null;notificationId?:string|null;mode?:PayNotificationMode;onClose:()=>void;onDone:()=>void};

const channelLabel=(channel:string)=>({salon:"Mesa",delivery:"Delivery",mostrador:"Venta rápida",recojo:"Recojo",whatsapp:"WhatsApp"}[channel]??channel);
/** Mismos iconos y familias de color que los canales de Pedidos (índigo salón, verde delivery, naranja recojo/mostrador, violeta WhatsApp). */
const channelTiles:Record<string,{icon:IconName;tone:IconTileTone}>={salon:{icon:"utensils",tone:"indigo"},delivery:{icon:"motorbike",tone:"brand"},recojo:{icon:"box",tone:"peach"},mostrador:{icon:"store",tone:"peach"},whatsapp:{icon:"share",tone:"digital"}};
/** Antigüedad corta del pedido: «hace 15 min», «hace 2 h», «hace 3 d». PostgreSQL
 * puede enviar el desfase solo en horas («-05»), que el navegador no interpreta. */
function orderAge(createdAt?:string,now=Date.now()){
  if(!createdAt)return "";
  const minutes=Math.floor((now-new Date(createdAt.trim().replace(/([+-]\d{2})$/,"$1:00")).getTime())/60000);
  if(!Number.isFinite(minutes))return "";
  const age=minutes<1?"ahora":minutes<60?`hace ${minutes} min`:minutes<1440?`hace ${Math.floor(minutes/60)} h`:`hace ${Math.floor(minutes/1440)} d`;
  // Espacios no separables: en 390 px la antigüedad baja entera, sin dejar «d» sola.
  return age.replace(/ /g," ");
}

/** Dos intenciones con destinos distintos: «detail» es una consulta de solo
 * lectura (sin acciones: asociar tiene su propio botón en la tabla y en el
 * aviso) y «associate» es la tarea de cobro, donde revisar el pedido y su
 * saldo siempre precede al registro. */
export function PayNotificationDetail({notification,notificationId,mode="detail",onClose,onDone}:Props){
  const id=notificationId??notification?.id;
  if(!id)return null;
  return <LiveDetail key={`${id}:${mode}`} id={id} mode={mode} onClose={onClose} onDone={onDone}/>;
}

function LiveDetail({id,mode,onClose,onDone}:{id:string;mode:PayNotificationMode;onClose:()=>void;onDone:()=>void}){
  const payment=useQuery({queryKey:["pay-notification",id],queryFn:()=>getPayNotification(id),staleTime:0,meta:{live:["pay","payments"],poll:query=>(query.state.data as PayNotification|undefined)?.status==="detected"?10000:false}});
  if(payment.data)return <DetailBody referenceError={payment.error?.message} retryReference={()=>void payment.refetch()} notification={payment.data} mode={mode} onClose={onClose} onDone={onDone}/>;
  return <Modal title="Detalle del pago" className="pay-detail-modal" onClose={onClose}><ModalBody>{payment.isError?<ErrorState title="No pudimos cargar el pago" text={payment.error.message} onRetry={()=>void payment.refetch()} retrying={payment.isFetching}/>:<div role="status" aria-label="Cargando el pago"><Skeleton height="var(--size-72)"/><Skeleton height="var(--size-56)"/></div>}</ModalBody></Modal>;
}

function DetailBody({notification,mode,onClose,onDone,referenceError,retryReference}:{referenceError?:string;retryReference?:()=>void;notification:PayNotification;mode:PayNotificationMode;onClose:()=>void;onDone:()=>void}){
  const qc=useQueryClient();
  const {notify}=useFeedback();
  const money=useMoney();
  const {location,organization,user}=useSession();
  const {open}=usePayCollection();
  const [view,setView]=useState<"suggestion"|"orders"|"detail">(open?"suggestion":"orders");
  const [q,setQ]=useState("");
  // Espera a que termine de escribir: una consulta por búsqueda, no por letra.
  const query=useDebouncedValue(q.trim());
  const [selected,setSelected]=useState<PayOrderRef|null>(null);
  // Caja del cobro: la del cobro abierto si se asocia ese pedido; si no, la elige el administrador.
  const [shiftId,setShiftId]=useState("");
  const associationHeading=useRef<HTMLHeadingElement>(null);
  const associating=notification.status==="detected"&&mode==="associate";
  // Cada paso empieza arriba: el desplazamiento de la lista de pedidos no se
  // hereda a la revisión (cortaba la tarjeta del pago bajo la cabecera).
  useEffect(()=>{
    if(!associating)return;
    associationHeading.current?.closest(".modal-body")?.scrollTo({top:0});
    associationHeading.current?.focus({preventScroll:true});
  },[associating,view]);
  const dateTime=(value:string)=>formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},{dateStyle:"medium",timeStyle:"short"});

  const methods=useQuery({queryKey:["pay-sales-methods"],queryFn:paySalesMethods,enabled:associating});
  // Con varias cajas abiertas el cobro exige elegir una (2026-12-03: sin ella
  // la asociación fallaba con «Elige una de las cajas abiertas»).
  const access=useQuery({queryKey:["pos-cash-access",organization?.id,location?.id,user?.id],queryFn:payCollectionAccess,enabled:associating,meta:{live:["cash","access"],poll:30000}});
  const shiftOptions=access.data?.canChooseShift?(access.data.shifts??[]):[];
  const chosenShift=shiftOptions.length===1?shiftOptions[0]!.id:shiftOptions.some(item=>item.id===shiftId)?shiftId:"";
  const shiftReady=Boolean(access.data)&&!access.isError&&(shiftOptions.length<2||Boolean(chosenShift));
  // El código estable del catálogo identifica al proveedor, aunque se renombre.
  // El logo del resumen ya dice el medio: no se repite en un selector bloqueado.
  const detectedMethod=methods.data?.items.find(item=>item.code===notification.provider);
  const effectiveMethod=detectedMethod?.code??"";
  const methodReady=Boolean(detectedMethod)&&!methods.isError;
  const pending=useQuery({
    queryKey:["pay-pending-orders",notification.id,query],
    queryFn:()=>searchPayOrders(query),
    enabled:associating&&methodReady&&(view==="orders"||view==="suggestion"&&!open),
    meta:{live:["orders","payments"],poll:30000},
  });
  const amount=Number(notification.amount);
  // Lo que falta cobrar decide: un pedido con pagos parciales se compara por su saldo, no por su total.
  const due=(item:PayOrderRef)=>Number(item.remainingAmount??item.total??0);
  const suggestions=(pending.data?.items??[])
    .filter(item=>item.paymentStatus!=="paid"&&due(item)>0)
    .sort((a,b)=>Math.abs(due(a)-amount)-Math.abs(due(b)-amount))
    .slice(0,8);

  const detail=useQuery({
    queryKey:["pos-order",selected?.id],
    queryFn:()=>payOrderDetail(selected!.id),
    enabled:associating&&Boolean(selected),
    staleTime:0,
    meta:{live:["orders","payments","kitchen"],poll:query=>(query.state.data as Awaited<ReturnType<typeof payOrderDetail>>|undefined)?.order.completedAt?false:30000},
  });
  const remaining=detail.data?Number(detail.data.remainingAmount):null;
  const over=remaining!==null&&amount>remaining;
  const payable=!referenceError&&associating&&Boolean(selected)&&!detail.isFetching&&!detail.isError&&remaining!==null&&remaining>0
    &&!methods.isFetching&&methodReady&&shiftReady;
  const choose=(order:PayOrderRef)=>{setSelected(order);setShiftId(open?.id===order.id?open.shiftId??"":"");setView("detail")};
  const back=()=>{setSelected(null);setShiftId("");setView("orders")};
  const associate=useMutation({
    mutationFn:()=>{
      if(!payable||!selected)throw new Error("Revisa el pedido antes de confirmar.");
      return associatePayNotification(notification.id,selected.id,effectiveMethod,over&&remaining!==null?remaining:undefined,chosenShift||undefined);
    },
    onSuccess:(result:PayNotification)=>{
      void refreshConfirmedPayment(qc,result);
      notify({tone:"success",title:"Pago asociado",message:`${payProviderLabel[result.provider]} · ${money(result.amount)}. El cobro quedó registrado en el pedido.`});
      onDone();
    },
    onError:(error:Error)=>notify({tone:"danger",title:"No se pudo asociar",message:error.message}),
  });
  const meta=payStatusMeta[notification.status];
  const exact=(value?:string|null)=>value!==undefined&&value!==null&&Number(value)===amount;

  return <Modal title={associating?"Asociar pago a pedido":"Detalle del pago"} className="pay-detail-modal" busy={associate.isPending} onClose={onClose}>
    <ModalBody className={associating?"pay-detail-body":"pay-detail-body is-detail"}>
      {referenceError&&<ErrorState title="No pudimos actualizar el pago" text={referenceError} onRetry={retryReference}/>}
      {/* Al asociar (boceto A «Barra de cobertura», 2026-11-22) el resumen reúne
          billetera, monto, remitente y hora en una sola tarjeta: el estado
          siempre es «Detectado» y no se repite. */}
      {associating?<section className="pay-detail-summary is-compact" aria-label="Resumen del pago">
        <PayProviderTag provider={notification.provider} appearance="circle"/>
        <dl className="pay-detail-amount"><dt>Monto recibido</dt><dd>{money(notification.amount)}</dd></dl>
        <p className="pay-detail-sender"><strong>{notification.senderName||"Sin remitente"}</strong><time dateTime={notification.occurredAt}>{dateTime(notification.occurredAt)}</time></p>
      </section>:<>
        {/* Modelo «Registrar lote preparado» (2026-12-05): sección vivid con los
            datos y el estado a la derecha del título; las cifras van en SummaryTiles,
            con el tono de la billetera (Yape violeta, Plin celeste) y su círculo. */}
        <FormSection icon="wallet" title="Datos del pago" appearance="vivid" bare
          aside={<Status tone={meta.tone} icon={notification.status==="associated"?"circleCheck":undefined}>{meta.label}</Status>}>
          <DetailFacts label="Datos del pago" items={[
            {label:"Remitente",value:notification.senderName||"Sin remitente"},
            {label:"Número de operación",value:notification.operationNumber||"No informado"},
            {label:"Teléfono de origen",value:notification.deviceName||"No informado"},
            {label:"Fecha y hora",value:<time dateTime={notification.occurredAt}>{dateTime(notification.occurredAt)}</time>},
          ]}/>
        </FormSection>
        <SummaryTiles label="Resumen del pago" items={[
          {key:"amount",label:"Monto recibido",value:money(notification.amount),icon:"cash",tone:"brand"},
          {key:"wallet",label:"Medio de pago",value:payProviderLabel[notification.provider],icon:"wallet",tone:notification.provider==="plin"?"sky":"purple",media:<PayProviderTag provider={notification.provider} appearance="circle" decorative/>},
        ]}/>
      </>}

      {associating?<section aria-label="Asociar pago a pedido" className="pay-associate">
        <div className={view==="detail"?"sr-only":"pay-associate-heading"}>
          {/* En la revisión, la fila del pedido ya dice qué se revisa: el título queda para lectores de pantalla. */}
          <h3 ref={associationHeading} tabIndex={-1}>{view==="detail"?"Revisa el pedido":"Elige el pedido"}</h3>
          {view==="suggestion"&&<p className="form-help">Estás cobrando este pedido; la asociación nunca es automática.</p>}
        </div>

        {methods.isLoading?<OrderLoading label="Preparando la asociación"/>
        :methods.isError?<ErrorState className="pay-detail-state" title="No pudimos cargar los medios de pago" text={methods.error.message} onRetry={()=>void methods.refetch()}/>
        :!detectedMethod?<EmptyState className="pay-detail-state" icon="wallet" title={`${payProviderLabel[notification.provider]} no está disponible para ventas`} text={`Activa ${payProviderLabel[notification.provider]} en Configuración para asociar este pago.`}/>
        :<>
          {view==="suggestion"&&open&&<>
            <ul className="pay-order-options">
              <li><OrderOption title={open.code} meta="Pedido en cobro" amount={money(open.pending)} note="Por cobrar" exact={exact(open.pending)} onClick={()=>choose({id:open.id,code:open.code})}/></li>
            </ul>
            <Button kind="secondary" icon="search" onClick={()=>setView("orders")}>Buscar otro pedido</Button>
          </>}

          {view!=="detail"&&(view==="orders"||!open)&&<>
            <SearchField value={q} onChange={event=>setQ(event.target.value)} placeholder="Buscar mesa, cliente o pedido" label="Buscar pedidos pendientes de cobro"/>
            {pending.isLoading?<OrderLoading label="Buscando pedidos pendientes"/>
            :pending.isError?<ErrorState className="pay-detail-state" title="No pudimos cargar los pedidos" text={pending.error.message} onRetry={()=>void pending.refetch()}/>
            :suggestions.length?<ul className="pay-order-options">
              {suggestions.map(item=>{
                const {channel,title,meta}=orderIdentity(item);
                const partial=item.total!==undefined&&due(item)<Number(item.total);
                return <li key={item.id}>
                  <OrderOption tile={channelTiles[channel]} title={title} meta={meta} amount={money(String(due(item)))} note={partial?`de ${money(item.total!)}`:"Por cobrar"} exact={exact(String(due(item)))} onClick={()=>choose(item)}/>
                </li>;
              })}
            </ul>:<EmptyState className="pay-detail-state" icon="receipt" title={q.trim()?"No encontramos pedidos":"Sin pedidos pendientes de cobro"} text={q.trim()?"Prueba con otra mesa, cliente o pedido.":"El pago seguirá disponible para asociarlo cuando haya un pedido por cobrar."}/>}
          </>}

          {view==="detail"&&selected&&<div className="pay-detail-selection">
            {detail.isLoading?<OrderLoading label="Cargando el detalle del pedido"/>
            :detail.isError?<ErrorState className="pay-detail-state" title="No pudimos cargar el pedido" text={detail.error.message} onRetry={()=>void detail.refetch()}/>
            :detail.data&&<>
              {selected.remainingAmount!==undefined&&Number(selected.remainingAmount)!==remaining&&<p role="status" className="form-help">El saldo del pedido cambió. Revisa el importe actualizado antes de asociar el pago.</p>}
              <SelectedOrder order={{...selected,code:detail.data.order.code,channel:detail.data.order.channel,customerName:detail.data.order.customerName??selected.customerName}} senderName={notification.senderName}/>
              {remaining!==null&&remaining>0?<PaymentCoverage provider={notification.provider} remaining={remaining} applied={Math.min(amount,remaining)} money={money}/>
              :<div className="pay-balance" role="group" aria-label="Saldo del pedido">
                <span>Saldo pendiente</span><strong>{money(detail.data.remainingAmount)}</strong>
              </div>}
              {remaining===0&&<p className="form-help" role="status">Este pedido ya está pagado. Elige otro pedido para asociar el pago.</p>}
              {over&&remaining!==0&&<p className="form-help" role="status">El pago supera el saldo pendiente en {money(amount-remaining!)}. Se registrará solo el saldo y la diferencia quedará sin aplicar.</p>}
              {remaining!==null&&remaining>0&&(access.isError?<ErrorState className="pay-detail-state" title="No pudimos cargar las cajas abiertas" text={access.error.message} onRetry={()=>void access.refetch()}/>
              :shiftOptions.length>1&&<FormField label="Caja para este cobro"><Select value={chosenShift} disabled={associate.isPending} onChange={event=>setShiftId(event.target.value)} required><option value="">Selecciona una caja abierta</option>{shiftOptions.map(option=><option key={option.id} value={option.id}>{option.cashRegisterName} · {option.openedByName}</option>)}</Select></FormField>)}
            </>}
          </div>}
        </>}
      </section>:notification.status!=="detected"&&<p className="pay-detail-footer-note">{notification.status==="dismissed"?"Este pago fue descartado y se conserva en el historial.":"Este pago ya fue asociado a un pedido."}</p>}
    </ModalBody>
    {associating&&view==="detail"&&<ModalFooter>
      <div className="modal-action-layout">
        <Button action="back" onClick={back} disabled={associate.isPending}>Volver a pedidos</Button>
        <Button disabled={!payable} loading={associate.isPending} onClick={()=>associate.mutate()}>Asociar pago</Button>
      </div>
    </ModalFooter>}
  </Modal>;
}

/** Fila completa pulsable: canal | mesa o cliente con «código · antigüedad» |
 * lo que falta cobrar. El pedido se revisa antes de confirmar, sin un botón
 * «Revisar» repetido en cada fila. */
function OrderOption({tile,title,meta,amount,note,exact,onClick}:{tile?:{icon:IconName;tone:IconTileTone};title:string;meta?:string;amount:string;note:string;exact:boolean;onClick:()=>void}){
  return <button type="button" className="pay-order-option" aria-label={`Revisar ${title}${meta?`, ${meta}`:""}`} onClick={onClick}>
    <IconTile name={tile?.icon??"receipt"} tone={tile?.tone??"primary"}/>
    <span className="pay-order-main">
      <span className="pay-order-code"><strong>{title}</strong>{exact&&<Tag icon="check">Monto exacto</Tag>}</span>
      {meta&&<small>{meta}</small>}
    </span>
    <span className="pay-order-side">
      <span className="pay-order-due"><strong className="pay-order-total">{amount}</strong><small>{note}</small></span>
      <Icon name="chevron" size={16} className="pay-order-chevron"/>
    </span>
  </button>;
}

/** Se reconoce por la mesa («Mesa 2») o el cliente; canal, código del pedido y
 * antigüedad acompañan. Igual en la lista y en la revisión. */
function orderIdentity(item:PayOrderRef){
  const channel=item.channel??"",table=channel==="salon"?item.tableName:"";
  const title=table||item.customerName||channelLabel(channel)||item.code;
  const meta=[table?"":channelLabel(channel),item.code,orderAge(item.createdAt)].filter(part=>part&&part!==title).join(" · ");
  return {channel,title,meta};
}

/** Revisión del pedido elegido (boceto A, 2026-11-22): icono del canal,
 * mesa o cliente como título y «canal · código · antigüedad»; si el remitente
 * es el cliente, una etiqueta lo confirma. */
function SelectedOrder({order,senderName}:{order:PayOrderRef;senderName?:string}){
  const {channel,title,meta}=orderIdentity(order);
  const tile=channelTiles[channel];
  return <div className="pay-selected-order" role="group" aria-label="Pedido seleccionado">
    <IconTile name={tile?.icon??"receipt"} tone={tile?.tone??"primary"}/>
    <span className="pay-order-main"><strong>{title}</strong>{meta&&<small>{meta}</small>}</span>
    {senderMatchesCustomer(senderName,order.customerName)&&<Status tone="green" icon="userCheck">Coincide con el remitente</Status>}
  </div>;
}

/** Barra de cobertura (boceto A, 2026-11-22): lo que quedará pendiente como
 * cifra principal y el estado resultante (etiqueta de cuenta de Ventas/POS:
 * Pago parcial naranja, Pago completo verde); la barra muestra qué parte del
 * saldo cubre este pago en el color de la billetera; debajo, Saldo, Este pago
 * y Cubre. Si el pago excede el saldo solo aplica el saldo. */
function PaymentCoverage({provider,remaining,applied,money}:{provider:PayNotification["provider"];remaining:number;applied:number;money:(value:number)=>string}){
  const left=Math.max(0,Math.round((remaining-applied)*100)/100);
  const covered=left===0?100:Math.min(99,Math.max(1,Math.round(applied/remaining*100)));
  return <section className="pay-coverage" aria-label="Cobertura del pago">
    <div className="pay-coverage-head">
      <dl className="pay-coverage-left"><dt>Quedará pendiente</dt><dd>{money(left)}</dd></dl>
      {left>0?<Status tone="orange">Pago parcial</Status>:<Status tone="green" icon="circleCheck">Pago completo</Status>}
    </div>
    <div className="pay-coverage-bar" data-provider={provider} role="img" aria-label={`Este pago cubre el ${covered} % del saldo`}><span style={{width:`${covered}%`}}/></div>
    <dl className="pay-coverage-legend">
      <div><dt>Saldo</dt><dd>{money(remaining)}</dd></div>
      <div><dt><i className="pay-coverage-dot" data-provider={provider} aria-hidden="true"/>Este pago</dt><dd>−&nbsp;{money(applied)}</dd></div>
      <div><dt>Cubre</dt><dd>{covered}&nbsp;%</dd></div>
    </dl>
  </section>;
}

function OrderLoading({label}:{label:string}){
  return <div className="pay-order-loading" role="status" aria-label={label} aria-busy="true">
    <Skeleton height="var(--size-56)"/><Skeleton height="var(--size-56)"/><Skeleton height="var(--size-56)"/>
  </div>;
}
