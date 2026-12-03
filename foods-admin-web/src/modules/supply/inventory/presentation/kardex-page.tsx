"use client";
import {DataTable} from "@/design-system/data-table";
import "./inventory.css";
import {useState} from "react";
import {useQuery} from "@tanstack/react-query";
import {Button,EmptyState,ErrorState,Icon,Input,PageHeader,Pagination,Select,Status} from "@/design-system";
import {useSession} from "@/providers/session-context";
import {useCurrency} from "@/providers";
import {formatRegionalDateTime,formatRegionalNumber} from "@/shared/i18n/regional-format";
import {listStockMovements} from "../infrastructure/inventory-api";
import type {InventoryProductOption,StockMovement} from "../domain/types";
import {InventoryItemLookup} from "./inventory-item-lookup";

const movementLabels:Record<StockMovement["movementType"],string>={
 entry:"Entrada",sale:"Venta",sale_reversal:"Reversa de venta",sale_adjustment:"Ajuste por edición",
 inventory_adjustment:"Ajuste de inventario",supplier_return:"Devolución a proveedor",receipt_correction:"Corrección de recepción",
 transfer_out:"Transferencia salida",transfer_in:"Transferencia entrada",recipe_consumption:"Consumo por receta",recipe_reversal:"Reversa de receta",
 production:"Preparación",production_reversal:"Anulación de preparación",
};
function movementLabel(item:StockMovement){
 if(item.movementType==="inventory_adjustment"){
  if(item.adjustmentType==="cost_adjustment")return "Ajuste de costo";
  return item.adjustmentType==="exit"?"Ajuste de salida":"Ajuste de entrada";
 }
 return movementLabels[item.movementType];
}
function movementTone(item:StockMovement,delta:number){
 if(item.adjustmentType==="cost_adjustment")return "blue" as const;
 return delta<0?"orange" as const:"green" as const;
}
function traceLabel(item:StockMovement){return item.reasonLabel||item.sourceReference||"Sin referencia"}

export function KardexPage(){
 const{location}=useSession();
 const currency=useCurrency();
 const[itemFilter,setItemFilter]=useState<InventoryProductOption|null>(null);
 const inventoryItemId=itemFilter?.id??"";
 const[movementType,setMovementType]=useState("");
 const[sourceType,setSourceType]=useState("");
 const[from,setFrom]=useState("");
 const[to,setTo]=useState("");
 const[page,setPage]=useState(1);
 const[size,setSize]=useState(25);
 const movements=useQuery({queryKey:["inventory-movements",inventoryItemId,movementType,sourceType,from,to,page,size],queryFn:()=>listStockMovements({inventoryItemId,movementType,sourceType,from,to,page,pageSize:size}),meta:{live:["inventory"]}});
 const items=movements.data?.items??[];
 const activeFilters=[inventoryItemId,movementType,sourceType,from,to].filter(Boolean).length;
 function resetFilters(){setItemFilter(null);setMovementType("");setSourceType("");setFrom("");setTo("");setPage(1)}

 return <>
  <PageHeader title="Kárdex" description="Trazabilidad física y valorizada de cada movimiento de inventario del local."/>
  <section className="panel standardized-management inventory-panel">
   <div className="inventory-toolbar kardex-toolbar">
    <div className="kardex-filters">
     <InventoryItemLookup clearable ariaLabel="Filtrar Kárdex por artículo" placeholder="Todos los artículos" value={itemFilter} onChange={item=>{setItemFilter(item);setPage(1)}}/>
     <Select chip value={movementType} onChange={event=>{setMovementType(event.target.value);setPage(1)}} aria-label="Filtrar por tipo de movimiento"><option value="">Todos los movimientos</option>{Object.entries(movementLabels).map(([value,label])=><option key={value} value={value}>{label}</option>)}</Select>
     <Select chip value={sourceType} onChange={event=>{setSourceType(event.target.value);setPage(1)}} aria-label="Filtrar por origen"><option value="">Todos los orígenes</option><option value="kitchen_batch">Preparación (lote)</option><option value="purchase_receipt">Recepción de compra</option><option value="purchase_return">Devolución/corrección</option><option value="inventory_transfer">Transferencia</option><option value="order">Pedido / receta</option><option value="inventory_adjustment">Ajuste</option><option value="inventory_entry">Entrada manual</option></Select>
     <div className="kardex-range" role="group" aria-label="Periodo">
      <Icon name="calendar" size={16}/>
      <Input type="date" value={from} max={to||undefined} onChange={event=>{setFrom(event.target.value);setPage(1)}} aria-label="Fecha desde"/>
      <span aria-hidden="true">–</span>
      <Input type="date" value={to} min={from||undefined} onChange={event=>{setTo(event.target.value);setPage(1)}} aria-label="Fecha hasta"/>
     </div>
    </div>
    {activeFilters>0&&<Button kind="secondary" icon="close" onClick={resetFilters}>Limpiar filtros</Button>}
   </div>

   {movements.isLoading?<KardexSkeleton/>:movements.isError?
    <ErrorState title="No pudimos cargar el Kárdex" text={movements.error.message} onRetry={()=>void movements.refetch()}/>
   :!items.length?<EmptyState icon={activeFilters?"search":"ledger"} title={activeFilters?"Sin coincidencias":"Aún no hay movimientos"} text={activeFilters?"Ningún movimiento coincide con los filtros seleccionados.":"Los ingresos, salidas y ajustes del local aparecerán aquí."} action={activeFilters>0?<Button kind="secondary" icon="close" onClick={resetFilters}>Limpiar filtros</Button>:undefined}/>
   :<>
    <DataTable label="Movimientos del Kárdex" containerClassName="inventory-table-wrap" className="kardex-table" scrollbarPosition="top">
      <thead><tr><th>Artículo</th><th>Fecha</th><th>Tipo</th><th>Motivo</th><th>Cantidad</th><th>Stock anterior</th><th>Stock resultante</th><th>Costo u.</th><th>Valor mov.</th><th>Valor saldo</th><th>Usuario</th></tr></thead>
      <tbody>{items.map((item,index)=>{const delta=Number(item.quantityDelta);const isCost=item.adjustmentType==="cost_adjustment";return <tr className={index%2?"alternate":""} key={item.id}>
       <td className="inventory-product-cell"><span className={"row-icon r"+index%3}><Icon name="stock" size={18}/></span><b>{item.itemName}</b></td>
       <td>{formatRegionalDateTime(item.createdAt,{country:location?.country,timeZone:location?.timezone})}</td>
       <td><Status tone={movementTone(item,delta)}>{movementLabel(item)}</Status></td>
       <td><div className="kardex-reason"><b>{traceLabel(item)}</b>{item.note&&<small>{item.note}</small>}</div></td>
       <td><b className="inventory-quantity">{isCost?"—":`${delta>0?"+":""}${formatRegionalNumber(delta,location?.country,{maximumFractionDigits:6})} ${item.unitName}`}</b></td>
       <td>{formatRegionalNumber(Number(item.balanceBefore),location?.country,{maximumFractionDigits:6})} {item.unitName}</td>
       <td>{formatRegionalNumber(Number(item.balanceAfter),location?.country,{maximumFractionDigits:6})} {item.unitName}</td>
       <td>{currency.symbol} {formatRegionalNumber(Number(item.unitCost),location?.country,{minimumFractionDigits:2,maximumFractionDigits:2})} por {item.unitName}</td>
       <td>{formatRegionalNumber(Number(item.valueDelta),location?.country,{minimumFractionDigits:2,maximumFractionDigits:2})}</td>
       <td><b className="table-amount">{formatRegionalNumber(Number(item.balanceValueAfter),location?.country,{minimumFractionDigits:2,maximumFractionDigits:2})}</b></td>
       <td>{item.createdByName||"Usuario no disponible"}</td>
      </tr>})}</tbody>
     </DataTable>
    <div className="management-cards kardex-cards">
     {items.map((item,index)=>{const delta=Number(item.quantityDelta);const isCost=item.adjustmentType==="cost_adjustment";return <article key={item.id}>
      <header><span className={"row-icon r"+index%3}><Icon name="stock" size={18}/></span><div><b>{item.itemName}</b><small>{formatRegionalDateTime(item.createdAt,{country:location?.country,timeZone:location?.timezone})}</small></div><Status tone={movementTone(item,delta)}>{movementLabel(item)}</Status></header>
      <dl>
       <div><dt>Cantidad</dt><dd>{isCost?"—":`${delta>0?"+":""}${formatRegionalNumber(delta,location?.country,{maximumFractionDigits:6})} ${item.unitName}`}</dd></div>
       <div><dt>Stock resultante</dt><dd>{formatRegionalNumber(Number(item.balanceAfter),location?.country,{maximumFractionDigits:6})} {item.unitName}</dd></div>
       <div><dt>Valor mov.</dt><dd>{formatRegionalNumber(Number(item.valueDelta),location?.country,{minimumFractionDigits:2,maximumFractionDigits:2})}</dd></div>
       <div><dt>Valor saldo</dt><dd>{formatRegionalNumber(Number(item.balanceValueAfter),location?.country,{minimumFractionDigits:2,maximumFractionDigits:2})}</dd></div>
      </dl>
      <footer><span><b>{traceLabel(item)}</b>{item.note&&<small>{item.note}</small>}</span><small>{item.createdByName||"Usuario no disponible"}</small></footer>
     </article>})}
    </div>
   </>}
   {!movements.isLoading&&!movements.isError&&<Pagination page={page} size={size} total={movements.data?.total??0} onPage={setPage} onSize={value=>{setSize(value);setPage(1)}}/>}
  </section>
 </>;
}

function KardexSkeleton(){
 return <>
  <div className="table-wrap inventory-table-wrap kardex-skeleton-table"><table className="kardex-table" aria-label="Cargando Kárdex"><thead><tr>{["Artículo","Fecha","Tipo","Motivo","Cantidad","Stock anterior","Stock resultante","Costo u.","Valor mov.","Valor saldo","Usuario"].map(label=><th key={label}>{label}</th>)}</tr></thead><tbody>{Array.from({length:6},(_,index)=><tr className="inventory-skeleton" key={index}>{Array.from({length:11},(_,cell)=><td key={cell}><i/></td>)}</tr>)}</tbody></table></div>
  <div className="management-cards kardex-skeleton-cards" aria-label="Cargando Kárdex">{Array.from({length:4},(_,index)=><article key={index}><header><i/><div><span/><small/></div></header><dl><div/><div/><div/><div/></dl></article>)}</div>
 </>;
}
