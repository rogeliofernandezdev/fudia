"use client";

import "./transfer-table-dialog.css";
import {useMemo,useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Button,EmptyState,ErrorState,Icon,SearchField,Skeleton} from "@/design-system";
import {Modal,ModalBody,ModalCancel,ModalFooter} from "@/design-system/modal";
import {useSession} from "@/providers";
import {formatRegionalDateTime} from "@/shared/i18n/regional-format";
import {getSalonFloor} from "../../salon/infrastructure/salon-api";
import type {FloorTable} from "../../salon/domain/types";
import type {Order} from "../domain/types";
import {tableTitle} from "./order-meta";

const tableOrder=new Intl.Collator("es",{numeric:true,sensitivity:"base"});
const shortPlate=(name?:string)=>{
  const raw=(name??"").trim().replace(/^mesa\s*/i,"");
  return raw||name?.trim()||"—";
};

type TransferTableDialogProps={
  order:Pick<Order,"id"|"code"|"tableId"|"tableName"|"customerName">;
  /** Mesas ya cargadas por Salón; si se omite (p. ej. desde Pedidos), se consulta el plano al abrir. */
  tables?:FloorTable[];
  busy:boolean;
  onClose:()=>void;
  onConfirm:(tableId:string)=>void;
};

export function TransferTableDialog({order,tables,busy,onClose,onConfirm}:TransferTableDialogProps){
  const{location}=useSession();
  const[selectedId,setSelectedId]=useState("");
  const[q,setQ]=useState("");
  const[zone,setZone]=useState("");

  const floor=useQuery({
    queryKey:["salon-floor"],
    queryFn:getSalonFloor,
    enabled:!tables,
    meta:{live:["orders","salon","reservations"]},
  });

  const allTables=useMemo(()=>tables??floor.data?.items??[],[tables,floor.data?.items]);
  const currentTable=useMemo(()=>allTables.find(t=>t.id===order.tableId)??null,[allTables,order.tableId]);
  const freeTables=useMemo(
    ()=>allTables
      .filter(t=>t.id!==order.tableId&&!t.order&&!t.reservation)
      .sort((a,b)=>tableOrder.compare(a.name,b.name)),
    [allTables,order.tableId],
  );
  const zones=useMemo(()=>[...new Set(freeTables.map(t=>t.zone).filter(Boolean))],[freeTables]);
  const visible=useMemo(()=>{
    const needle=q.trim().toLowerCase();
    return freeTables.filter(t=>{
      const matchZone=!zone||t.zone===zone;
      const matchQ=!needle||t.name.toLowerCase().includes(needle)||t.zone.toLowerCase().includes(needle);
      return matchZone&&matchQ;
    });
  },[freeTables,zone,q]);

  const selectedTable=freeTables.find(t=>t.id===selectedId)??null;
  const loading=!tables&&floor.isPending;
  const failed=!tables&&floor.isError&&!floor.data;
  const upcomingTime=(iso:string)=>formatRegionalDateTime(iso,{country:location?.country,timeZone:location?.timezone},{timeStyle:"short"});

  const originPlate=shortPlate(order.tableName);
  const targetPlate=selectedTable?shortPlate(selectedTable.name):"";
  const originCaption=currentTable?.zone||order.customerName||"Cuenta abierta";
  const targetCaption=selectedTable
    ?[selectedTable.zone,`${selectedTable.seats} ${selectedTable.seats===1?"persona":"personas"}`].filter(Boolean).join(" · ")
    :"Selecciona una libre";

  return (
    <Modal
      title="Cambiar de mesa"
      size="md"
      busy={busy}
      dirty={Boolean(selectedId)}
      onClose={onClose}
      closeLabel="Cerrar cambio de mesa"
    >
      <ModalBody className="transfer-table-body">
        <section className="transfer-table-route" aria-label="Resumen del cambio de mesa">
          <div className="transfer-table-endpoint">
            <span className={`transfer-table-plate is-origin${originPlate.length>3?" is-long":""}`} aria-hidden="true">{originPlate}</span>
            <div className="transfer-table-endpoint-copy">
              <span>Mesa actual</span>
              <strong>{tableTitle(order.tableName)}</strong>
              <small>{originCaption}</small>
            </div>
          </div>

          <div className="transfer-table-bridge" aria-hidden="true">
            <span className="transfer-table-bridge-line"/>
            <span className="transfer-table-bridge-icon"><Icon name="transfer" size={16}/></span>
            <span className="transfer-table-bridge-line"/>
          </div>

          <div className={`transfer-table-endpoint is-target${selectedTable?"":" is-empty"}`}>
            <span className={`transfer-table-plate ${selectedTable?"is-target":"is-empty"}${targetPlate.length>3?" is-long":""}`} aria-hidden="true">
              {selectedTable?targetPlate:<Icon name="tables" size={18}/>}
            </span>
            <div className="transfer-table-endpoint-copy">
              <span>Mesa destino</span>
              <strong>{selectedTable?tableTitle(selectedTable.name):"Sin elegir"}</strong>
              <small>{targetCaption}</small>
            </div>
          </div>
        </section>

        {loading?(
          <div className="transfer-table-grid" role="status" aria-busy="true" aria-label="Cargando mesas libres">
            {Array.from({length:6},(_,index)=>(
              <div className="transfer-table-skeleton" key={index} aria-hidden="true">
                <Skeleton width="var(--size-40)" height="var(--size-40)" radius="var(--radius-pill)"/>
                <div className="transfer-table-skeleton-copy">
                  <Skeleton width="var(--size-88)" height="var(--size-14)"/>
                  <Skeleton width="var(--size-116)" height="var(--size-10)"/>
                </div>
              </div>
            ))}
          </div>
        ):failed?(
          <ErrorState
            title="No pudimos cargar las mesas"
            text={floor.error.message}
            onRetry={()=>floor.refetch()}
            retrying={floor.isFetching}
          />
        ):!freeTables.length?(
          <EmptyState
            icon="tables"
            title="No hay mesas libres disponibles"
            text="Todas las demás mesas están ocupadas o reservadas en este momento."
          />
        ):(
          <section className="transfer-table-section" aria-labelledby="transfer-table-heading">
            <div className="transfer-table-section-head">
              <h3 id="transfer-table-heading" className="transfer-table-section-title">
                Mesas libres
                <span className="transfer-table-count">{freeTables.length} {freeTables.length===1?"disponible":"disponibles"}</span>
              </h3>
            </div>

            {(freeTables.length>6||zones.length>1)&&(
              <div className="transfer-table-controls">
                {freeTables.length>6&&(
                  <SearchField
                    label="Buscar mesa libre"
                    value={q}
                    onChange={e=>setQ(e.target.value)}
                    placeholder="Buscar por nombre o zona…"
                  />
                )}
                {zones.length>1&&(
                  <div className="transfer-table-zones" role="group" aria-label="Filtrar mesas libres por zona">
                    <button type="button" className="transfer-table-zone" aria-pressed={!zone} onClick={()=>setZone("")}>
                      {!zone&&<span className="transfer-table-zone-check" aria-hidden="true"><Icon name="check" size={14}/></span>}
                      Todas
                    </button>
                    {zones.map(item=>(
                      <button type="button" key={item} className="transfer-table-zone" aria-pressed={zone===item} onClick={()=>setZone(item)}>
                        {zone===item&&<span className="transfer-table-zone-check" aria-hidden="true"><Icon name="check" size={14}/></span>}
                        {item}
                      </button>
                    ))}
                  </div>
                )}
              </div>
            )}

            {visible.length?(
              <div className="transfer-table-grid" role="group" aria-label="Mesas libres disponibles">
                {visible.map(t=>{
                  const selected=selectedId===t.id;
                  const plate=shortPlate(t.name);
                  const seats=`${t.seats} ${t.seats===1?"persona":"personas"}`;
                  return (
                    <button
                      key={t.id}
                      type="button"
                      className="transfer-table-card"
                      aria-pressed={selected}
                      disabled={busy}
                      onClick={()=>setSelectedId(t.id)}
                    >
                      <span className={`transfer-table-card-plate${plate.length>3?" is-long":""}`} aria-hidden="true">{plate}</span>
                      <span className="transfer-table-card-info">
                        <strong className="transfer-table-card-name">{tableTitle(t.name)}</strong>
                        <span className="transfer-table-card-meta">
                          <span><Icon name="users" size={14}/>{seats}</span>
                          {t.zone&&<><span className="transfer-table-card-dot" aria-hidden="true">·</span><span>{t.zone}</span></>}
                        </span>
                        {t.upcomingReservation&&(
                          <span className="transfer-table-card-upcoming">
                            <Icon name="clock" size={14}/>Reserva {upcomingTime(t.upcomingReservation.startsAt)}
                          </span>
                        )}
                      </span>
                      <span className="transfer-table-card-check" aria-hidden="true">
                        {selected&&<Icon name="check" size={14}/>}
                      </span>
                    </button>
                  );
                })}
              </div>
            ):(
              <EmptyState
                icon="search"
                title="Sin coincidencias"
                text="Prueba con otro nombre o zona."
                action={<Button kind="secondary" icon="close" onClick={()=>{setQ("");setZone("")}}>Limpiar filtro</Button>}
              />
            )}

            <p className="transfer-table-note">
              <Icon name="info" size={16}/>
              <span>Se conservan los platos, las comandas en preparación y la reserva vinculada.</span>
            </p>
          </section>
        )}
      </ModalBody>

      <ModalFooter>
        <ModalCancel/>
        <Button
          icon="transfer"
          disabled={!selectedTable||busy}
          loading={busy}
          onClick={()=>selectedTable&&onConfirm(selectedTable.id)}
        >
          {busy?"Cambiando…":"Confirmar cambio"}
        </Button>
      </ModalFooter>
    </Modal>
  );
}
