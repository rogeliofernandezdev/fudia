"use client";

import {Dialog} from "@/design-system/dialog";
import "../../styles/salon-comanda.css";
import "../../styles/salon.css";
import {useState,useCallback,useEffect} from "react";
import {formatTableOccupation} from "../domain/occupation-time";
import {tableStatusMeta} from "../domain/table-status";
import {reservationArrival,reservationPreNotice} from "@/shared/reservation-arrival";
import {formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {ReservationPreNotice} from "./reservation-pre-notice";
import {ReservationWait} from "./reservation-wait";
import {serverClockTime} from "@/shared/time/server-clock";
import {liveReceivedAt} from "@/shared/live/live-responses";
import {useMutation,useQuery,useQueryClient,type QueryKey} from "@tanstack/react-query";
import {Button,ConfirmDialog,EmptyState,ErrorState,Icon,IconTile,PageHeader,SearchField,Skeleton,Status} from "@/design-system";
import {ComandaView} from "../../orders/presentation/comanda-view";
import type {Draft,Order} from "../domain/types";
import {newOperationKey} from "@/shared/api/idempotency";
import {useIntentKeys} from "@/shared/hooks/use-intent-keys";
import {createSalonOrder,getSalonFloor,getSalonOrder,sendSalonOrder,updateSalonOrder,updateSalonOrderStatus} from "../infrastructure/salon-api";
import {useFeedback} from "@/providers/feedback-provider";
import {useSession} from "@/providers/session-context";
import {useMoney} from "@/providers";

import {canManageOrderService} from "../../orders/domain/order-actions";
import {addOrderConsumption,transferOrderTable} from "../../orders/infrastructure/service-api";
import {cacheConfirmedOrder} from "../../orders/infrastructure/order-cache";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {LiveConnectionStatus} from "@/shared/live/live-connection-status";
import {OrderDetailContent,OrderDetailSkeleton,orderDetailTitleId} from "../../orders/presentation/order-detail-dialog";
import {TransferTableDialog} from "../../orders/presentation/transfer-table-dialog";
import {useOrderDeepLink} from "../../orders/presentation/use-order-deep-link";
import {isEditableOrder,statusMeta} from "../../orders/presentation/order-meta";

/* ── helpers ── */
const tableOrder=new Intl.Collator("es",{numeric:true,sensitivity:"base"});
const emptyDraft=(tableId=""):Draft=>({channel:"salon",customerName:"",customerPhone:"",address:"",reference:"",tableId,notes:"",deliveryFee:"0",lines:[]});
const draftFromOrder=(o:Order):Draft=>({
  expectedVersion:o.version,
  channel:o.channel||"salon",
  customerName:o.customerName||"",
  customerPhone:o.customerPhone||"",
  address:o.address||"",
  reference:o.reference||"",
  tableId:o.tableId||"",
  notes:o.notes||"",
  deliveryFee:o.deliveryFee||"0",
  lines:(o.items??[]).map(it=>({
    lineKey:it.id,
    sourceItemId:it.id,
    itemType:it.itemType==="combo"?"combo":"product",
    productId:it.productId,
    name:it.name,
    qty:Number(it.qty)||1,
    unitPrice:Number(it.unitPrice)||0,
    note:it.note||"",
    selections:(it.selections??[]).map(sel=>({
      groupId:sel.groupId,
      groupName:sel.groupName,
      productId:sel.productId,
      name:sel.name,
      quantity:sel.quantity??1,
      surcharge:Number(sel.surcharge)||0,
    })),
    modifiers:(it.modifiers??[]).map(modifier=>({
      groupId:modifier.groupId,
      groupName:modifier.groupName,
      optionId:modifier.optionId,
      name:modifier.name,
      surcharge:Number(modifier.surcharge)||0,
    })),
  })),
});

/* ═══════════════════════════════════════════════════
   SalonManager — vista operativa del mozo
═══════════════════════════════════════════════════ */
export function SalonManager({initialOrderId}:{initialOrderId?:string}={}){
  const qc=useQueryClient();
  const{notify}=useFeedback();
  const{can,user,location}=useSession();
  const money=useMoney();
  const canManage=can("orders.manage");

  const[q,setQ]=useState("");
  const[detailId,setDetailId]=useState<string|null>(null);
  useOrderDeepLink(initialOrderId,setDetailId);
  const[draft,setDraft]=useState<Draft|null>(null);
  const[editingOrderId,setEditingOrderId]=useState<string|null>(null);
  const[cancelTarget,setCancelTarget]=useState<Order|null>(null);
  const[transferTarget,setTransferTarget]=useState<Order|null>(null);
  const[transferKey,setTransferKey]=useState("");
  const[zone,setZone]=useState("");
  const[additionKey,setAdditionKey]=useState<string|null>(null);
  // Clave del intento de alta de comanda: nace al abrir la mesa y sobrevive a los reintentos del mismo intento.
  const[createKey,setCreateKey]=useState<string|null>(null);
  const[editKey,setEditKey]=useState<string|null>(null);
  const intents=useIntentKeys();
  const[clock,setClock]=useState(()=>Date.now());
  // Advance timers locally even if a background request is delayed; no page reload.
  useEffect(()=>{
    const timer=window.setInterval(()=>setClock(Date.now()),30000);
    return()=>window.clearInterval(timer);
  },[]);

  const floor=useQuery({
    queryKey:["salon-floor"],
    queryFn:getSalonFloor,
    // React Query refreshes only this cached resource, never the entire page.
    meta:{live:["orders","kitchen","payments","salon","reservations"]},
    refetchIntervalInBackground:false,
  });
  const floorPending=floor.isLoading||(!floor.isFetchedAfterMount&&floor.isFetching);
  const receivedAt=liveReceivedAt(floor.data,floor.dataUpdatedAt);
  const serverClock={observedAt:floor.data?.observedAt,receivedAt};
  // Hora de la reserva en la zona horaria del local, nunca la del navegador.
  const reservationTime=(value:string)=>formatRegionalDateTime(value,{country:location?.country,timeZone:location?.timezone},{timeStyle:"short"});
  const detail=useQuery({
    queryKey:["order",detailId],
    queryFn:()=>getSalonOrder(detailId!),
    enabled:Boolean(detailId),
    meta:{live:["orders","kitchen","payments"]},
  });

  const invalidate=useCallback((confirmed?:Pick<Order,"id">,pages:readonly QueryKey[]=[])=>refreshQueriesAfterWrite(qc,["salon-floor","reservations","orders","order","pos-orders","pos-order","dashboard","kitchen-tickets","product-availability","products","order-catalog","order-catalog-availability","order-selected-availability","order-selected-combos","order-combo","sales","staff-notices"].map(key=>[key]),confirmed?[["order",confirmed.id],...pages]:[],[["order-catalog"],["order-catalog-availability"],["order-selected-availability"],["order-selected-combos"],["order-combo"]]),[qc]);

  const advance=useMutation({
    mutationFn:(v:{id:string;status:string})=>v.status==="confirmado"?sendSalonOrder(v.id,intents.keyFor(`send:${v.id}`)):updateSalonOrderStatus(v.id,v.status,intents.keyFor(`status:${v.id}:${v.status}`)),
    onSuccess:(order,v)=>{cacheConfirmedOrder(qc,order);intents.settle(v.status==="confirmado"?`send:${v.id}`:`status:${v.id}:${v.status}`);const refresh=invalidate(order);if(order.status!=="entregado")notify({tone:"success",title:"Pedido actualizado",message:"El estado fue actualizado correctamente."});return refresh},
    onError:e=>notify({tone:"danger",title:"No se pudo actualizar el pedido",message:e.message}),
  });
  const create=useMutation({
    mutationFn:({draft,sendToKitchen,key}:{draft:Draft;sendToKitchen:boolean;key:string})=>createSalonOrder(draft,sendToKitchen,key),
    onSuccess:(o,variables)=>{
      setDraft(null);setEditingOrderId(null);setDetailId(null);setCreateKey(null);invalidate();
      notify({
        tone:"success",
        title:variables.sendToKitchen?"Comanda enviada":"Comanda guardada",
        message:variables.sendToKitchen?`Pedido ${o.code} registrado y enviado a su área de atención.`:`Pedido ${o.code} guardado, sin enviar a cocina.`,
      });
    },
    onError:e=>{
      void refreshQueriesAfterWrite(qc,[["salon-floor"],["order-catalog"],["order-catalog-availability"],["order-selected-availability"],["order-selected-combos"],["order-combo"]]);
      notify({tone:"danger",title:"No se pudo registrar la comanda",message:e.message});
    },
  });
  const update=useMutation({
    mutationFn:({id,v}:{id:string;v:Draft})=>additionKey?addOrderConsumption(id,v,additionKey):updateSalonOrder(id,v,editKey??newOperationKey()),
    onSuccess:o=>{
      const added=Boolean(additionKey);
      const pages=cacheConfirmedOrder(qc,o);
      setDraft(null);
      setEditingOrderId(null);
      setAdditionKey(null);
      setEditKey(null);
      setDetailId(added?o.id:null);
      if(!added)notify({tone:"success",title:"Comanda actualizada",message:`Pedido ${o.code} guardado correctamente.`});
      void invalidate(o,pages);
    },
    onError:e=>{
      void refreshQueriesAfterWrite(qc,[["salon-floor"],["order",editingOrderId],["order-catalog"],["order-catalog-availability"],["order-selected-availability"],["order-selected-combos"],["order-combo"]]);
      notify({tone:"danger",title:"No se pudo guardar la comanda",message:e.message});
    },
  });
  const cancel=useMutation({
    mutationFn:(o:Order)=>updateSalonOrderStatus(o.id,"cancelado",intents.keyFor(`status:${o.id}:cancelado`)),
    onSuccess:(order,o)=>{cacheConfirmedOrder(qc,order);intents.settle(`status:${o.id}:cancelado`);setCancelTarget(null);invalidate(order);setDetailId(null);notify({tone:"success",title:"Pedido cancelado",message:"La mesa quedó libre."})},
    onError:e=>notify({tone:"danger",title:"No se pudo cancelar el pedido",message:e.message}),
  });
  const transfer=useMutation({
    mutationFn:({orderId,tableId,key}:{orderId:string;tableId:string;key:string})=>transferOrderTable(orderId,tableId,key),
    onSuccess:moved=>{
      setTransferTarget(null);
      setTransferKey("");
      cacheConfirmedOrder(qc,moved);
      void invalidate(moved);
      notify({tone:"success",title:"Mesa cambiada",message:`La cuenta ahora está en ${moved.tableName||"la nueva mesa"}.`});
    },
    onError:e=>{
      void qc.invalidateQueries({queryKey:["salon-floor"]});
      notify({tone:"danger",title:"No se pudo cambiar de mesa",message:e.message});
    },
  });

  // El API agrupa por zona; sin encabezados de zona eso parece desordenado. Orden natural por número de mesa (01, 02… 10).
  const tables=[...floor.data?.items??[]].sort((a,b)=>tableOrder.compare(a.name,b.name));
  const zones=[...new Set(tables.map(t=>t.zone).filter(Boolean))];
  const visible=tables.filter(t=>{
    const matchZone=!zone||t.zone===zone;
    const needle=q.trim().toLowerCase();
    const matchQ=!needle||t.name.toLowerCase().includes(needle)||t.zone.toLowerCase().includes(needle)||(t.order?.code??"").toLowerCase().includes(needle)||(t.order?.customerName??"").toLowerCase().includes(needle)||(t.reservation?.customerName??"").toLowerCase().includes(needle)||(t.upcomingReservation?.customerName??"").toLowerCase().includes(needle);
    return matchZone&&matchQ;
  });
  const occupiedCount=tables.filter(t=>t.order||t.reservation?.status==="seated").length;
  const freeCount=tables.filter(t=>!t.order&&!t.reservation).length;
  const openTotal=tables.reduce((sum,t)=>sum+Number(t.order?.total??0),0);
  const closeDraft=()=>{setDraft(null);setEditingOrderId(null);setAdditionKey(null);setCreateKey(null);setEditKey(null);setDetailId(null)};
  const openNewDraft=(tableId:string)=>{const table=tables.find(t=>t.id===tableId);if(table?.reservation&&table.reservation.status!=="seated")return;setEditingOrderId(null);setAdditionKey(null);setCreateKey(newOperationKey());setDraft({...emptyDraft(tableId),customerName:table?.reservation?.customerName??""})};
  const addProducts=(o:Order)=>{setAdditionKey(crypto.randomUUID());setEditingOrderId(o.id);setDraft({...emptyDraft(o.tableId),customerName:o.customerName,expectedVersion:o.version})};
  const editOrder=(o:Order)=>{
    if(!canManage||!canManageOrderService(o,user?.id))return;
    if(!isEditableOrder(o))return;
    setEditingOrderId(o.id);
    setEditKey(newOperationKey());
    setDraft(draftFromOrder(o));
  };
  const openTransfer=(o:Order)=>{setTransferKey(newOperationKey());setTransferTarget(o)};

  const zoneTabs=[{value:"",label:"Todas"},...zones.map(z=>({value:z,label:z}))];
  const loading=detail.isLoading;
  const closeDetail=()=>setDetailId(null);
  const countSkeleton=<Skeleton width="var(--size-24)" height="var(--size-18)"/>;

  return(
    <>
      <PageHeader title="Salón" description="Consulta el estado de las mesas y gestiona las comandas activas desde un solo lugar." action={<LiveConnectionStatus apiError={floor.isError}/>}/>

      {/* Resumen como tablero de app: cuatro tarjetas iguales con IconTile vivid, cifra y rótulo alineados a la izquierda; la cifra remonta al cambiar. */}
      <dl className="salon-overview-stats" aria-label="Resumen del salón">
        <div><dt>Mesas</dt><dd><IconTile name="grid" tone="navy" appearance="vivid"/>{floorPending?countSkeleton:<b key={tables.length}>{tables.length}</b>}</dd></div>
        <div className="free"><dt>Libres</dt><dd><IconTile name="check" tone="brand" appearance="vivid"/>{floorPending?countSkeleton:<b key={freeCount}>{freeCount}</b>}</dd></div>
        <div className="occupied"><dt>Ocupadas</dt><dd><IconTile name="utensils" tone="primary" appearance="vivid"/>{floorPending?countSkeleton:<b key={occupiedCount}>{occupiedCount}</b>}</dd></div>
        <div><dt>Consumo abierto</dt><dd><IconTile name="wallet" tone="sky" appearance="vivid"/>{floorPending?countSkeleton:<b key={money(openTotal)}>{money(openTotal)}</b>}</dd></div>
      </dl>

      <section className="salon-controls" aria-label="Controles del salón">
        <div className="salon-toolbar">
          <SearchField className="salon-search" label="Buscar mesas" value={q} onChange={e=>setQ(e.target.value)} placeholder="Buscar mesa, zona, pedido o familia…"/>
          <Button kind="secondary" icon="refresh" className="salon-refresh" onClick={()=>floor.refetch()} aria-label="Actualizar salón" disabled={floor.isFetching}>
            {floor.isFetching?"Actualizando…":"Actualizar"}
          </Button>
        </div>
        {zones.length>1&&<div className="cmd-chips salon-zones" role="group" aria-label="Filtrar por zona">{zoneTabs.map(item=><button type="button" key={item.value} className="cmd-chip" aria-pressed={zone===item.value} onClick={()=>setZone(item.value)}>{zone===item.value&&<span className="cmd-chip-check" aria-hidden="true"><Icon name="check" size={14}/></span>}{item.label}</button>)}</div>}
      </section>

      {/* Floor plan */}
      {floorPending?(
        <div className="salon-grid" role="status" aria-busy="true" aria-label="Cargando mesas">
          {Array.from({length:8},(_,i)=><SalonTableSkeleton key={i}/>)}
        </div>
      ):floor.isError&&(!floor.data||!floor.isFetchedAfterMount)?(
        <ErrorState title="No pudimos cargar el salón" text={floor.error.message} onRetry={()=>floor.refetch()} retrying={floor.isFetching}/>
      ):!tables.length?(
        <EmptyState icon="utensils" title="Aún no hay mesas configuradas" text={<>Registra las mesas del restaurante en <strong>Mesas y zonas</strong> para empezar a tomar pedidos.</>}/>
      ):(
        <div className="salon-grid">
          {visible.map(t=>{
            const o=t.order;
            const reservation=t.reservation;
            const upcoming=t.upcomingReservation;
            const reserved=Boolean(reservation&&reservation.status!=="seated");
            const meta=o?statusMeta[o.status]??{label:o.status,tone:"gray" as const}:null;
            const tableMeta=tableStatusMeta[reservation?(reserved?"reserved":"seated"):"free"];
            const elapsed=o?formatTableOccupation(t.occupiedSince,clock):null;
            const tableState=o||reservation?"occupied":"free";
            // A la espera del cliente: sin pedido y reserva aún no sentada.
            const awaiting=reserved&&!o;
            const plate=t.name.replace(/^mesa\s*/i,"")||t.name;
            const plateSize=plate.length<=3?"is-short":plate.length<=6?"is-medium":"is-long";
            const viaQR=o?.channel==="whatsapp";
            const seats=`${t.seats} ${t.seats===1?"persona":"personas"}`;
            const tableCaption=!o?seats:viaQR&&!o.waiterName?<><Icon name="whatsapp" size={14}/>Pedido por QR</>:<span title={o.waiterName||undefined}>Mozo: {o.waiterName?o.waiterName.split(/\s+/).slice(0,2).join(" "):"sin asignar"}</span>;
            const nowMs=serverClockTime(serverClock,clock);
            const arrival=awaiting&&reservation?reservationArrival(reservation.startsAt,reservation.toleranceMinutes,nowMs):null;
            const arrivalLimit=arrival&&Number.isFinite(arrival.deadlineMs)?reservationTime(new Date(arrival.deadlineMs).toISOString()):"—";
            const preNotice=upcoming?reservationPreNotice(upcoming.startsAt,nowMs):null;
            const upcomingStart=upcoming?reservationTime(upcoming.startsAt):"";
            return(
              <button
                key={t.id}
                type="button"
                className={`salon-table ${tableState}${awaiting?" awaiting":""}${reservation?" has-guest":""}${upcoming?" has-prenotice":""}`}
                onClick={()=>o?setDetailId(o.id):canManage&&openNewDraft(t.id)}
                disabled={!o&&(!canManage||reserved)}
                aria-label={`Mesa ${t.name}${o?`, ocupada, pedido ${o.code}${viaQR?", pedido por QR":""}${reservation?`, reserva de ${reservation.customerName}`:""}`:reservation?`, reserva de ${reservation.customerName}${reserved?`, reservada, espera hasta las ${arrivalLimit}`:", en mesa"}`:", libre"}${upcoming&&preNotice?`, ${preNotice.started?"comienza":`${preNotice.label.toLowerCase()} comenzará`} la reserva de ${upcoming.customerName} a las ${upcomingStart}`:""}`}
              >
                {/* Plano de mesa: quién o dónde y estado arriba; el plato es la mesa (lleno = ocupada). */}
                <header className="salon-table-head">
                  {/* Con reserva, quien reservó va bajo el plato (esperando o ya sentado); ya sentada, la cabecera muestra la zona como las demás mesas. */}
                  <span className="salon-table-who">{awaiting&&reservation?`Reserva ${reservationTime(reservation.startsAt)}`:reservation?(t.zone||seats):o?(o.customerName||t.zone||seats):t.zone}</span>
                  {o&&meta?<Status tone={meta.tone} emphasis>{meta.label}</Status>:<Status tone={tableMeta.tone} emphasis>{tableMeta.label}</Status>}
                </header>

                <div className={`salon-table-stage${elapsed?.known?" has-time":""}`}>
                  {/* Tiempo ocupada en la esquina superior del casetón (opción B, 2026-11-28). */}
                  {elapsed?.known&&<small className={`salon-table-elapsed${elapsed.needsReview?" is-stale":""}`} title={elapsed.description}><Icon name="clock" size={14}/>{elapsed.label}</small>}
                  {awaiting&&reservation?(
                    <ReservationWait plate={plate} plateClassName={`salon-table-plate is-awaiting ${plateSize}`} customerName={reservation.customerName} startsAt={reservation.startsAt} toleranceMinutes={reservation.toleranceMinutes} clock={serverClock}/>
                  ):<>
                    <strong className={`salon-table-plate ${plateSize}`} aria-hidden="true">
                      <span>{plate}</span>
                      {viaQR&&<span className="salon-table-qr"><Icon name="whatsapp" size={14}/></span>}
                      {/* La mesa sentada desde una reserva conserva su distintivo; con QR, al otro lado. */}
                      {reservation&&<span className={`salon-table-reserved${viaQR?" is-start":""}`}><Icon name="calendar" size={14}/></span>}
                    </strong>
                    {/* Bajo el plato: quién reservó (misma posición que en la espera) y quién la atiende (o el origen QR); libre, su capacidad. */}
                    {reservation?<span className="salon-table-wait">
                      <span className="salon-table-guest"><span title={reservation.customerName}>{reservation.customerName}</span></span>
                      <small className="salon-table-caption">{tableCaption}</small>
                    </span>:<small className="salon-table-caption">{tableCaption}</small>}
                  </>}
                </div>

                {upcoming&&<ReservationPreNotice customerName={upcoming.customerName} startsAt={upcoming.startsAt} startLabel={upcomingStart} nowMs={nowMs}/>}

                <footer className="salon-table-foot">
                  {o?<span className="salon-table-amount">
                    <b className="salon-table-total">{money(o.total)}</b>
                  </span>
                  :<b className="salon-table-open">{awaiting?<><span className="salon-table-open-long">Esperando al cliente</span><span className="salon-table-open-short">En espera</span></>:"Abrir mesa"}</b>}
                  <span className="salon-table-go" aria-hidden="true"><Icon name={o?"orders":awaiting?"tables":"plus"} size={18}/></span>
                </footer>
              </button>
            );
          })}
          {!visible.length&&<EmptyState className="salon-grid-empty" icon="search" title="Sin coincidencias" text="Ajusta la búsqueda o el filtro de zona."/>}
        </div>
      )}

      {/* Detalle del pedido */}
      {detailId&&(
        <div className="modal-backdrop modal-overlay-in" hidden={Boolean(draft)} inert={Boolean(draft)} aria-hidden={draft?true:undefined}>
          <Dialog onResponseClose={closeDetail} className="crud-modal order-detail modal-panel-in" role="dialog" aria-modal="true" aria-labelledby={orderDetailTitleId} aria-busy={loading}>
            {loading?<OrderDetailSkeleton variant="table" close={closeDetail} preview={tables.find(table=>table.order?.id===detailId)?.order??undefined}/>:(
              <OrderDetailContent
                variant="table"
                order={detail.data}
                error={detail.error?.message}
                retry={()=>detail.refetch()}
                retrying={detail.isFetching}
                canManage={canManage}
                busy={advance.isPending}
                close={closeDetail}
                advance={st=>advance.mutate({id:detailId,status:st})}
                edit={editOrder}
                transfer={openTransfer}
                add={addProducts}
                cancel={o=>setCancelTarget(o)}
              />
            )}
          </Dialog>
        </div>
      )}

      {/* La comanda hija conserva el detalle montado y su consulta activa. */}
      {draft&&(
        <ComandaView
          initial={draft}
          externalChange={Boolean(draft.expectedVersion&&detail.data?.version&&draft.expectedVersion!==detail.data.version)}
          mode={additionKey?"append":editingOrderId?"edit":"create"}
          allTables={tables}
          busy={editingOrderId?update.isPending:create.isPending}
          close={closeDraft}
          save={async(v,sendToKitchen)=>{try{if(editingOrderId)await update.mutateAsync({id:editingOrderId,v});else await create.mutateAsync({draft:v,sendToKitchen,key:createKey??newOperationKey()})}catch{/* El error mantiene la comanda abierta para corregir o reintentar. */}}}
          notify={notify}
        />
      )}

      {transferTarget&&(
        <TransferTableDialog
          order={transferTarget}
          tables={tables}
          busy={transfer.isPending}
          onClose={()=>{if(!transfer.isPending){setTransferTarget(null);setTransferKey("")}}}
          onConfirm={tableId=>transfer.mutate({orderId:transferTarget.id,tableId,key:transferKey||newOperationKey()})}
        />
      )}

      <ConfirmDialog
        open={Boolean(cancelTarget)}
        title="Cancelar pedido"
        description={`El pedido ${cancelTarget?.code??""} quedará cancelado y la mesa quedará libre.`}
        tone="danger"
        confirmLabel="Cancelar pedido"
        pending={cancel.isPending}
        onCancel={()=>setCancelTarget(null)}
        onConfirm={()=>cancelTarget&&cancel.mutate(cancelTarget)}
      />
    </>
  );
}

/** Tarjeta de mesa en carga: misma geometría que el plano de mesa (cabecera, plato y pie). */
function SalonTableSkeleton(){
  return(
    <div className="salon-table free salon-table-skeleton" aria-hidden="true">
      <div className="salon-table-head">
        <Skeleton width="var(--size-92)" height="var(--size-12)"/>
        <Skeleton width="var(--size-72)" height="var(--size-24)" radius="var(--radius-pill)"/>
      </div>
      <div className="salon-table-stage">
        <Skeleton width="var(--size-88)" height="var(--size-88)" radius="var(--radius-pill)"/>
      </div>
      <div className="salon-table-foot">
        <Skeleton width="var(--size-86)" height="var(--size-16)"/>
        <Skeleton width="var(--size-44)" height="var(--size-44)" radius="var(--radius-pill)"/>
      </div>
    </div>
  );
}
