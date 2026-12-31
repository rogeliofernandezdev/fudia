"use client";

import {useQuery} from "@tanstack/react-query";
import {DetailFacts,EmptyState,ErrorState,IconTile,ModalBody,ModalHeader,Skeleton,SummaryTiles,Tag,type IconName,type IconTileTone} from "@/design-system";
import {Dialog} from "@/design-system/dialog";
import {useCurrency,useMoney} from "@/providers";
import {useSession} from "@/providers/session-context";
import {ApiClientError} from "@/shared/api/client";
import {formatRegionalNumber} from "@/shared/i18n/regional-format";
import {getInventoryItem} from "../infrastructure/inventory-api";
import type {InventoryItem,InventoryStatus} from "../domain/types";
import {InventoryAreaTags,InventoryStockStatus} from "./inventory-item-labels";

function stockHeroPresentation(active:boolean,status?:InventoryStatus):{surface:string;icon:IconName;tone:IconTileTone}{
 if(!active)return {surface:"",icon:"package",tone:"neutral"};
 if(status==="out")return {surface:" is-danger",icon:"alert",tone:"danger"};
 if(status==="low")return {surface:" is-warning",icon:"alert",tone:"warning"};
 return {surface:" is-healthy",icon:"package",tone:"brand"};
}

export function InventoryItemDetailDialog({itemId,listedItem,close}:{itemId:string;listedItem?:Pick<InventoryItem,"status"|"serviceAreaLabels">&{name?:string};close:()=>void}){
 const {location}=useSession();
 const {symbol,position,decimals}=useCurrency();
 const money=useMoney();
 const detail=useQuery({
  queryKey:["inventory-item",itemId],
  queryFn:({signal})=>getInventoryItem(itemId,signal),
  meta:{live:["inventory","catalog"]},
 });
 const item=detail.data;
 const missing=detail.error instanceof ApiClientError&&detail.error.code==="inventory_item_not_found";
 let content;
 if(missing||(!detail.isPending&&!detail.isError&&!item)){
  content=<EmptyState icon="stock" title="Artículo no disponible" text="El artículo ya no está disponible en este local."/>;
 }else if(detail.isError){
  content=<ErrorState title="No pudimos cargar el artículo" text={detail.error.message} onRetry={()=>void detail.refetch()} retrying={detail.isFetching}/>;
 }else{
  const factPlaceholder=<Skeleton width="var(--size-88)" height="var(--size-14)"/>;
  const costPlaceholder=<Skeleton width="var(--size-96)" height="var(--size-14)"/>;
  const formatQuantity=(quantity:string,unit:string)=>`${formatRegionalNumber(Number(quantity),location?.country,{maximumFractionDigits:6})} ${unit}`;
  let averageCost="No disponible";
  if(item?.averageUnitCost!=null){
   const amount=formatRegionalNumber(Number(item.averageUnitCost),location?.country,{minimumFractionDigits:decimals,maximumFractionDigits:Math.max(4,decimals)});
   const currencyAmount=position==="before"?`${symbol} ${amount}`:`${amount} ${symbol}`;
   averageCost=`${currencyAmount} por ${item.unit}`;
  }
  const stockValue=item?.stockValue==null?"No disponible":money(item.stockValue);
  const effectiveStatus=item?.status??listedItem?.status;
  const hero=item?stockHeroPresentation(item.active,effectiveStatus):{surface:"",icon:"package" as const,tone:"neutral" as const};
  content=<div className="inventory-detail-stack" role={detail.isPending?"status":undefined} aria-label={detail.isPending?"Cargando artículo":undefined}>
   <section className={`inventory-detail-hero${hero.surface}`} aria-label="Existencia actual">
    <div className="inventory-detail-hero-head">
     <div className="inventory-detail-hero-main">
      <IconTile name={hero.icon} tone={hero.tone} size="lg"/>
      <div className="inventory-detail-hero-copy">
       <span className="inventory-detail-hero-label">Existencia</span>
       <strong className="inventory-detail-hero-value">{item?formatQuantity(item.quantity,item.unit):<Skeleton width="var(--size-110)" height="var(--size-28)"/>}</strong>
      </div>
     </div>
     {item?<InventoryStockStatus active={item.active} status={effectiveStatus}/>:<Skeleton width="var(--size-76)" height="var(--size-22)" radius="var(--radius-pill)"/>}
    </div>
    <dl className="inventory-detail-thresholds">
     <div>
      <dt>Stock mínimo</dt>
      <dd>{item?formatQuantity(item.minimumStock,item.unit):factPlaceholder}</dd>
     </div>
     <div>
      <dt>Stock óptimo</dt>
      <dd>{item?formatQuantity(item.optimalStock,item.unit):factPlaceholder}</dd>
     </div>
    </dl>
   </section>

   <section className="inventory-detail-group" aria-labelledby="inventory-item-information-title">
    <h3 className="modal-section-title modal-section-rule" id="inventory-item-information-title">Datos del artículo</h3>
    <div className="inventory-detail-facts">
     <DetailFacts label="Datos del artículo" items={[
      {label:"Tipo",value:item?<Tag>{item.productId?"Producto":"Insumo"}</Tag>:factPlaceholder},
      {label:"Unidad",value:item?(item.unitName||item.unit):factPlaceholder},
      {label:"Área",value:item?<InventoryAreaTags labels={item.serviceAreaLabels??listedItem?.serviceAreaLabels}/>:factPlaceholder},
     ]}/>
    </div>
   </section>

   <section className="inventory-detail-group" aria-labelledby="inventory-item-costs-title">
    <h3 className="modal-section-title modal-section-rule" id="inventory-item-costs-title">Costos</h3>
    <div className="inventory-detail-costs">
     <SummaryTiles label="Costos del stock" items={[
      {key:"averageCost",label:"Costo promedio por unidad",value:item?averageCost:costPlaceholder,icon:"tag",tone:item&&item.averageUnitCost!=null?"sky":"neutral"},
      {key:"stockValue",label:"Valor total del stock",value:item?stockValue:costPlaceholder,icon:"cash",tone:item&&item.stockValue!=null?"primary":"neutral"},
     ]}/>
    </div>
   </section>
  </div>;
 }

 return <div className="modal-backdrop modal-overlay-in" role="presentation">
  <Dialog onResponseClose={close} className="crud-modal inventory-item-detail modal-panel-in" aria-labelledby="inventory-item-detail-title" aria-busy={detail.isPending||undefined}>
   <ModalHeader title={item?.name??listedItem?.name??"Detalle del artículo"} titleId="inventory-item-detail-title" onClose={close} closeLabel="Cerrar"/>
   <ModalBody>{content}</ModalBody>
  </Dialog>
 </div>;
}
