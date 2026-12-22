"use client";
import {Dialog} from "@/design-system/dialog";
import {OrderDispatchActions} from "@/modules/delivery";
import "../../styles/orders.css";
import dynamic from "next/dynamic";
import {useState} from "react";
import {usePathname,useRouter,useSearchParams} from "next/navigation";
import {keepPreviousData,useMutation,useQuery,useQueryClient,type QueryKey} from "@tanstack/react-query";
import {Button,ConfirmDialog,DataTable,EmptyState,ErrorState,Icon,PageHeader,Pagination,RowActionButton,SearchField,Select,Skeleton,Status,TableSkeleton,Tabs} from "@/design-system";
import type {Order} from "../domain/types";
import {newOperationKey} from "@/shared/api/idempotency";
import {useIntentKeys} from "@/shared/hooks/use-intent-keys";
import {createManualOrder,getOrder,listOrders,quoteDelivery,sendOrder,updateOrderStatus} from "../infrastructure/orders-api";
import type {ManualOrderDraft} from "../domain/manual-order-schema";
import {decideExternalOrder} from "@/modules/delivery-catalog";
const ManualOrderDialog=dynamic(()=>import("./manual-order-dialog").then(module=>module.ManualOrderDialog),{ssr:false});
import {useFeedback} from "@/providers/feedback-provider";
import {useSettings} from "@/providers/settings-context";
import {useMoney} from "@/providers";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {useSession} from "@/providers/session-context";
import {ComandaView} from "./comanda-view";
import type {Draft} from "../../salon/domain/types";
import {addOrderConsumption,transferOrderTable} from "../infrastructure/service-api";
import {cacheConfirmedOrder} from "../infrastructure/order-cache";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {OrderDetailContent,OrderDetailSkeleton,orderDetailTitleId} from "./order-detail-dialog";
import {ExternalOrderContent,externalOrderTitle,isExternalOrder,type ExternalOrderDecision} from "./external-order-dialog";
import {TransferTableDialog} from "./transfer-table-dialog";
import {useCreateDeepLink,useOrderDeepLink} from "./use-order-deep-link";
import {channelIcons,channelTone,orderStatus,originLabel,registeredAt,serviceChannel} from "./order-meta";
import {OrderChannel} from "./order-channel";

const columns=["Pedido","Canal","Estado","Registrado","Total","Acciones"];

export function OrdersManager({initialOrderId,initialCreate=false}:{initialOrderId?:string;initialCreate?:boolean}={}){
 const router=useRouter();const pathname=usePathname();const params=useSearchParams();const attention=params.get("attention")==="true";
 const qc=useQueryClient();const{notify}=useFeedback();const settings=useSettings();const money=useMoney();const{can,location}=useSession();const canManage=can("orders.manage");
 const[q,setQ]=useState("");const debouncedQ=useDebouncedValue(q);const[channel,setChannel]=useState("");const[status,setStatus]=useState("");const[page,setPage]=useState(1);const[size,setSize]=useState(10);
 const[detailId,setDetailId]=useState<string|null>(null);const[cancelTarget,setCancelTarget]=useState<Order|null>(null);const[transferTarget,setTransferTarget]=useState<Order|null>(null);const[transferKey,setTransferKey]=useState("");
 useOrderDeepLink(initialOrderId,setDetailId,attention?"?attention=true":"");
 const[creating,setCreating]=useState(false);
 // Clave del intento de alta: nace al abrir el formulario y sobrevive a los reintentos del mismo intento.
 const[createKey,setCreateKey]=useState("");
 const[adding,setAdding]=useState<{order:Order;draft:Draft;requestKey:string}|null>(null);
 const list=useQuery({queryKey:["orders",debouncedQ,channel,status,page,size,attention],queryFn:context=>listOrders({q:debouncedQ,channel,status,page,pageSize:size,attention},context?.signal),placeholderData:keepPreviousData,meta:{live:["orders","kitchen","payments","delivery","catalog"]}});
 useCreateDeepLink(initialCreate,canManage&&Boolean(list.data?.channelOptions.length),()=>{setCreateKey(newOperationKey());setCreating(true)},attention?"?attention=true":"");
 const detail=useQuery({queryKey:["order",detailId],queryFn:()=>getOrder(detailId!),enabled:Boolean(detailId),meta:{live:["orders","kitchen","payments","delivery"]}});
 const invalidate=(confirmed?:Order,pages:readonly QueryKey[]=[])=>refreshQueriesAfterWrite(qc,["orders","order","salon-floor","reservations","pos-orders","pos-order","dashboard","kitchen-tickets","order-catalog","order-catalog-availability","order-selected-availability","order-selected-combos","order-combo","product-availability","products","sales","staff-notices"].map(key=>[key]),confirmed?[["order",confirmed.id],...pages]:[],[["order-catalog"],["order-catalog-availability"],["order-selected-availability"],["order-selected-combos"],["order-combo"]]);
 const create=useMutation({mutationFn:({draft,key}:{draft:ManualOrderDraft;key:string})=>createManualOrder(draft,key),onSuccess:order=>{setCreating(false);setCreateKey("");setChannel(order.channel);setStatus("");setQ("");setPage(1);invalidate();notify({tone:"success",title:"Pedido registrado",message:"El pedido fue enviado a Cocina. Puedes seguir su avance en Pedidos y registrar el cobro en Cobros."})},onError:error=>{void refreshQueriesAfterWrite(qc,[["order-catalog"],["order-catalog-availability"],["order-selected-availability"],["order-selected-combos"],["order-combo"]]);notify({tone:"danger",title:"No se pudo registrar el pedido",message:error.message})}});
 const intents=useIntentKeys();
 const advance=useMutation({mutationFn:(v:{id:string;status:string})=>v.status==="confirmado"?sendOrder(v.id,intents.keyFor(`send:${v.id}`)):updateOrderStatus(v.id,v.status,intents.keyFor(`status:${v.id}:${v.status}`)),onSuccess:(order,v)=>{cacheConfirmedOrder(qc,order);intents.settle(v.status==="confirmado"?`send:${v.id}`:`status:${v.id}:${v.status}`);const refresh=invalidate(order);if(order.channel!=="salon"||order.status!=="entregado")notify({tone:"success",title:"Pedido actualizado",message:"El estado del pedido fue actualizado."});return refresh},onError:e=>notify({tone:"danger",title:"No se pudo actualizar el pedido",message:e.message})});
 const cancel=useMutation({mutationFn:(o:Order)=>updateOrderStatus(o.id,"cancelado",intents.keyFor(`status:${o.id}:cancelado`)),onSuccess:(order,o)=>{cacheConfirmedOrder(qc,order);intents.settle(`status:${o.id}:cancelado`);setCancelTarget(null);invalidate(order);notify({tone:"success",title:"Pedido cancelado",message:"El pedido quedó marcado como cancelado."})},onError:e=>notify({tone:"danger",title:"No se pudo cancelar el pedido",message:e.message})});
 const append=useMutation({mutationFn:(draft:Draft)=>addOrderConsumption(adding!.order.id,draft,adding!.requestKey),onSuccess:order=>{const pages=cacheConfirmedOrder(qc,order);setAdding(null);setDetailId(order.id);void invalidate(order,pages)},onError:error=>notify({tone:"danger",title:"No se pudieron agregar los productos",message:error.message})});
 const transfer=useMutation({mutationFn:({orderId,tableId,key}:{orderId:string;tableId:string;key:string})=>transferOrderTable(orderId,tableId,key),onSuccess:moved=>{setTransferTarget(null);setTransferKey("");cacheConfirmedOrder(qc,moved);void invalidate(moved);notify({tone:"success",title:"Mesa cambiada",message:`La cuenta ahora está en ${moved.tableName||"la nueva mesa"}.`})},onError:error=>{void qc.invalidateQueries({queryKey:["salon-floor"]});notify({tone:"danger",title:"No se pudo cambiar de mesa",message:error.message})}});
 const decideExternal=useMutation({mutationFn:({id,decision,reason}:ExternalOrderDecision)=>decideExternalOrder(id,decision,reason),onSuccess:(result,v)=>{void invalidate();if(v.decision==="accept"){if(result.orderId)setDetailId(result.orderId);notify({tone:"success",title:"Pedido aceptado",message:"El pedido fue enviado a Cocina. Puedes seguir su avance en Pedidos y registrar el cobro en Cobros."})}else{setDetailId(null);notify({tone:"success",title:"Pedido rechazado",message:"El pedido externo fue rechazado."})}},onError:error=>notify({tone:"danger",title:"No se pudo responder el pedido",message:error.message})});
 const openTransfer=(order:Order)=>{setTransferKey(newOperationKey());setTransferTarget(order)};
 const addProducts=(order:Order)=>{setAdding({order,requestKey:crypto.randomUUID(),draft:{channel:"salon",tableId:order.tableId,customerName:order.customerName,customerPhone:"",address:"",reference:"",notes:"",deliveryFee:"0",lines:[],expectedVersion:order.version}})};
 const items=list.data?.items??[];const counts=list.data?.channelCounts??{};const channelOptions=list.data?.channelOptions??[];
 const channelLabel=(v:string)=>channelOptions.find(o=>o.value===v)?.label??v;
 const showChannelCounts=Boolean(list.data)&&!list.isError;
 const filteredTotal=Object.values(counts).reduce((a,b)=>a+b,0);
 const tabs=[{value:"",label:"Todos",icon:"receipt" as const,tone:channelTone(""),count:showChannelCounts?filteredTotal:undefined},...channelOptions.map(o=>({value:o.value,label:o.label,icon:channelIcons[o.value]??"receipt",tone:channelTone(o.value),count:showChannelCounts?counts[o.value]??0:undefined}))];
 const pickChannel=(v:string)=>{setChannel(v);setPage(1)};
 const pickAttention=(value:boolean)=>{const next=new URLSearchParams(params.toString());if(value)next.set("attention","true");else next.delete("attention");setPage(1);router.replace(`${pathname}${next.size?`?${next}`:""}`,{scroll:false})};
 const hasActiveFilters=Boolean(q||channel||status||attention);
 const clearFilters=()=>{setQ("");setChannel("");setStatus("");setPage(1);if(attention)pickAttention(false)};
 const loading=detail.isLoading;
 const closeDetail=()=>setDetailId(null);
 const preview=detailId?list.data?.items.find(item=>item.id===detailId):undefined;
 return <div className="orders-page-shell"><PageHeader title="Pedidos" description="Revisa el origen, estado y avance de cada pedido sin perder el contexto operativo." action={canManage?<Button icon="plus" disabled={list.isPending||list.isError||!(list.data?.channelOptions.length)} onClick={()=>{setCreateKey(newOperationKey());setCreating(true)}}>Nuevo pedido</Button>:undefined}/>
 <section className="panel management standardized-management orders-panel" aria-busy={list.isFetching&&list.isPlaceholderData}>
  {/* Como Dinely (2026-12-05): las pestañas de canal encabezan la tarjeta y los filtros van debajo. */}
  <div className="orders-card-tabs">
   {list.isPending?<div className="orders-tabs-skeleton" role="status" aria-label="Cargando canales">{Array.from({length:4},(_,index)=><Skeleton key={index} width="var(--size-88)" height="var(--size-20)"/>)}</div>
   :<Tabs items={tabs} value={channel} onChange={pickChannel} label="Filtrar pedidos por canal"/>}
  </div>
  <div className="toolbar">
   <SearchField label="Buscar pedidos" value={q} onChange={e=>{setQ(e.target.value);setPage(1)}} placeholder="Buscar cliente, mesa o teléfono"/>
   <Button kind="secondary" icon="clock" aria-pressed={attention} onClick={()=>pickAttention(!attention)}>Por atender{attention?" · Por urgencia":""}</Button>
   <Select chip aria-label="Filtrar por estado" value={status} onChange={e=>{setStatus(e.target.value);setPage(1)}}><option value="">Todos</option>{(list.data?.statusOptions??[]).map(o=><option key={o.value} value={o.value}>{o.label}</option>)}</Select>
   {hasActiveFilters&&<Button kind="ghost" icon="close" onClick={clearFilters}>Limpiar filtros</Button>}
  </div>
  {list.isPending?<TableSkeleton columns={columns} label="Cargando pedidos"/>
  :list.isError?<ErrorState title="No pudimos cargar los pedidos" text={list.error.message} onRetry={()=>list.refetch()} retrying={list.isFetching}/>
  :!items.length?<EmptyState icon={attention&&!q&&!channel&&!status?"shoppingBagCheck":hasActiveFilters?"search":"receipt"} title={attention&&!q&&!channel&&!status?"Todo al día":hasActiveFilters?"Sin coincidencias":"Aún no hay pedidos"} text={attention&&!q&&!channel&&!status?"No hay pedidos por atender.":hasActiveFilters?"Prueba con otro canal, estado o término de búsqueda.":"Los pedidos nuevos aparecerán aquí cuando ingresen."} action={hasActiveFilters?<Button kind="secondary" icon="close" onClick={clearFilters}>Limpiar filtros</Button>:undefined}/>
  :<DataTable label="Listado de pedidos" containerClassName="hover-scroll" className="orders-table">
     <thead><tr>{columns.map(column=><th key={column}>{column}</th>)}</tr></thead>
     <tbody>{items.map((o,index)=>{const meta=orderStatus(o.operationalStatus??o.status);const service=serviceChannel(o.channel);const subject=o.tableName||o.customerName||"Pedido";const secondary=o.tableName&&o.customerName?o.customerName:undefined;return <tr className={`orders-row${index%2?" alternate":""}`} key={o.id} onClick={event=>{if(!(event.target as HTMLElement).closest("button,a"))setDetailId(o.id)}}>
      <td>
       <span className={"row-icon order-row-icon oc-"+service}><Icon name={channelIcons[service]??"receipt"} size={18}/></span>
       <b>{subject}</b>
       {secondary&&<small>{secondary}</small>}
       {attention&&o.attention&&<small>{o.attention.label}</small>}
       {service==="salon"&&<small className="order-staff">Mozo: {o.waiterName||"Sin asignar"}</small>}
       {o.origin!=="counter"&&<small className="order-mobile-channel">{channelLabel(service)}{o.channel==="whatsapp"?" · vía WhatsApp":o.externalProviderName?` · vía ${o.externalProviderName}`:""}</small>}
       {o.origin==="counter"&&<small className="order-mobile-origin">{originLabel(o.origin)}</small>}
       <small className="order-mobile-registered"><time dateTime={o.createdAt}>{registeredAt(o.createdAt,location?.country,location?.timezone)}</time></small>
      </td>
      <td><OrderChannel channel={o.channel} origin={o.origin} label={channelLabel(service)} externalProviderName={o.externalProviderName}/></td>
      <td><Status tone={meta.tone}>{meta.label}</Status></td>
      <td><time className="order-registered" dateTime={o.createdAt}>{registeredAt(o.createdAt,location?.country,location?.timezone)}</time></td>
      <td><b className={`order-table-total table-amount${o.status==="cancelado"?" is-cancelled":""}`}>{money(o.total)}</b></td>
      <td><div className="orders-table-actions"><RowActionButton action="view" label={`Ver detalle de ${subject}`} onClick={()=>setDetailId(o.id)}/><OrderDispatchActions order={o} busy={list.isPlaceholderData||advance.isPending||cancel.isPending}/></div></td>
     </tr>})}</tbody>
   </DataTable>}
  <Pagination page={page} size={size} total={list.data?.total??0} onPage={setPage} onSize={v=>{setSize(v);setPage(1)}}/>
 </section>
 {creating&&canManage&&<ManualOrderDialog channels={list.data?.manualChannelOptions??channelOptions} currencySymbol={settings.currencySymbol} quoteDelivery={quoteDelivery} busy={create.isPending} onClose={()=>{if(!create.isPending)setCreating(false)}} onSave={async draft=>{try{await create.mutateAsync({draft,key:createKey})}catch{/* Feedback conserva el error y el formulario permanece abierto. */}}}/>}
 {detailId&&<div className="modal-backdrop modal-overlay-in" hidden={Boolean(adding)} inert={Boolean(adding)} aria-hidden={adding?true:undefined}>
  <Dialog onResponseClose={closeDetail} className="crud-modal order-detail modal-panel-in" role="dialog" aria-modal="true" aria-labelledby={orderDetailTitleId} aria-busy={loading}>
   {loading?<OrderDetailSkeleton variant="order" close={closeDetail} preview={preview} title={isExternalOrder(preview)?externalOrderTitle(preview):undefined}/>
   :!detail.error&&isExternalOrder(detail.data)?<ExternalOrderContent order={detail.data} canManage={canManage} busy={advance.isPending||decideExternal.isPending} close={closeDetail} decide={v=>decideExternal.mutateAsync(v).then(()=>{}).catch(()=>{})} advance={st=>advance.mutate({id:detailId,status:st})} cancel={o=>setCancelTarget(o)}/>
   :<OrderDetailContent variant="order" order={detail.data} error={detail.error?.message} retry={()=>detail.refetch()} retrying={detail.isFetching} canManage={canManage} busy={advance.isPending} close={closeDetail} advance={st=>advance.mutate({id:detailId,status:st})} add={addProducts} transfer={openTransfer} cancel={o=>setCancelTarget(o)}/>}
  </Dialog>
 </div>}
 {adding&&<ComandaView mode="append" initial={adding.draft} externalChange={Boolean(adding.order.version&&detail.data?.version&&adding.order.version!==detail.data.version)} allTables={[{id:adding.order.tableId,name:adding.order.tableName,zone:"",seats:0,order:null}]} busy={append.isPending} close={()=>{setAdding(null);setDetailId(null)}} save={draft=>append.mutateAsync(draft).then(()=>{}).catch(()=>{})} notify={notify}/>}
 {transferTarget&&<TransferTableDialog order={transferTarget} busy={transfer.isPending} onClose={()=>{if(!transfer.isPending){setTransferTarget(null);setTransferKey("")}}} onConfirm={tableId=>transfer.mutate({orderId:transferTarget.id,tableId,key:transferKey||newOperationKey()})}/>}
 <ConfirmDialog open={Boolean(cancelTarget)} title="Cancelar pedido" description={`${cancelTarget?.tableName||cancelTarget?.customerName||"El pedido seleccionado"} quedará cancelado y no podrá reactivarse.`} tone="danger" confirmLabel="Cancelar pedido" pending={cancel.isPending} onCancel={()=>setCancelTarget(null)} onConfirm={()=>cancelTarget&&cancel.mutate(cancelTarget)}/></div>;
}
