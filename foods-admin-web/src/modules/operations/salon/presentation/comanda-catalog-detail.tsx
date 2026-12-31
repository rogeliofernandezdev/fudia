"use client";
/* eslint-disable @next/next/no-img-element -- Menu images come from tenant-configured product URLs. */

import {useState,type ReactNode} from "react";
import {useQuery} from "@tanstack/react-query";
import {DetailFacts,DetailHero,EmptyState,ErrorState,Icon,IconTile,Modal,ModalBody,ModalError,ModalLoading,Skeleton,Status,SummaryTiles,Tag,type DetailFact,type IconName,type IconTileTone,type SummaryTile} from "@/design-system";
import {useMoney} from "@/providers";
import {plainText} from "@/shared/format/plain-text";
import type {CatalogProduct,ComboGroup,ProductModifierGroup} from "../domain/catalog-types";
import {orderComboQuery,orderProductModifiersQuery} from "../infrastructure/catalog-api";

type DetailProps={id:string;name:string;open:boolean;onClose:()=>void};
type PartStyle={icon:IconName;tone:IconTileTone};

const DESTINATIONS:Record<NonNullable<CatalogProduct["serviceDestination"]>,{label:string;icon:IconName}>={
  kitchen:{label:"Cocina",icon:"chefHat"},
  bar:{label:"Barra",icon:"drink"},
  direct:{label:"Entrega directa",icon:"utensils"},
};

const DAYS=[{d:1,n:"Lun"},{d:2,n:"Mar"},{d:3,n:"Mié"},{d:4,n:"Jue"},{d:5,n:"Vie"},{d:6,n:"Sáb"},{d:0,n:"Dom"}];

const PART_STYLES:{pattern:RegExp;style:PartStyle}[]=[
  {pattern:/entrada|sopa|ensalada|piqueo|aperitivo/,style:{icon:"salad",tone:"brand"}},
  {pattern:/segundo|principal|fondo|plato/,style:{icon:"dish",tone:"primary"}},
  {pattern:/postre|dulce/,style:{icon:"dessert",tone:"digital"}},
  {pattern:/bebida|refresco|jugo|trago|cafe/,style:{icon:"drink",tone:"teal"}},
];

const normalizeGroup=(value:string)=>value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();

function groupVisual(name:string,index:number,kind:"product"|"combo"):PartStyle{
  if(kind==="product")return {icon:"checklist",tone:"primary"};
  const normalized=normalizeGroup(name);
  return PART_STYLES.find(item=>item.pattern.test(normalized))?.style??{icon:"utensils",tone:PART_STYLES[index%PART_STYLES.length].style.tone};
}

function formatNumber(value:number):string{
  return Number.isInteger(value)?String(value):Number(value.toFixed(3)).toString();
}

function formatSaleSchedule(schedule:{availableDays?:number[]|null;availableUntilTime?:string|null;availableFrom?:string|null;availableUntil?:string|null}):{value:string;detail?:string}{
  const days=schedule.availableDays?.length
    ?schedule.availableDays.map(day=>DAYS.find(item=>item.d===day)?.n).filter(Boolean).join(", ")
    :"Todos los días";
  const untilTime=schedule.availableUntilTime?`Hasta ${schedule.availableUntilTime.slice(0,5)}`:"";
  const fromDate=schedule.availableFrom?schedule.availableFrom.slice(0,10):"";
  const untilDate=schedule.availableUntil?schedule.availableUntil.slice(0,10):"";
  const range=fromDate&&untilDate?(fromDate===untilDate?`Solo el ${fromDate}`:`Del ${fromDate} al ${untilDate}`)
    :fromDate?`Desde ${fromDate}`:untilDate?`Hasta ${untilDate}`:"";
  const detail=[untilTime,range].filter(Boolean).join(" · ");
  return {value:days,detail:detail||undefined};
}

function productAvailabilityStatus(product:CatalogProduct):{tone:"green"|"orange"|"red";label:string}{
  const status=product.availabilityStatus??"available";
  const hasRemaining=typeof product.remaining==="number"&&Number.isFinite(product.remaining);
  if(status==="sold_out")return {tone:"red",label:"Agotado"};
  if(status==="unavailable")return {tone:"red",label:"Fuera de horario"};
  if(status==="low")return {tone:"orange",label:hasRemaining?`Quedan ${formatNumber(product.remaining!)}`:"Pocas unidades"};
  return {tone:"green",label:hasRemaining?`Quedan ${formatNumber(product.remaining!)}`:"Disponible"};
}

function comboAvailabilityStatus(groups:ComboGroup[]):{tone:"green"|"orange"|"red";label:string}|null{
  if(!groups.length)return null;
  const blocked=groups.some(group=>{
    const minimum=group.required?Math.max(1,group.minSelections):group.minSelections;
    const availableCount=group.options.filter(option=>option.available).length;
    return availableCount<minimum;
  });
  if(blocked)return {tone:"red",label:"Sin stock"};
  if(groups.some(group=>group.options.some(option=>!option.available)))return {tone:"orange",label:"Opciones limitadas"};
  return {tone:"green",label:"Disponible"};
}

// La carta conserva el último detalle observado al cerrar su modal, para que
// «Elegir» reutilice la misma lectura y siga recibiendo sus cambios en vivo.
export function ProductCatalogDetail({id,name,open,product,categoryName,onClose}:DetailProps&{product?:CatalogProduct;categoryName?:string|null}){
  const money=useMoney();
  const config=useQuery({...orderProductModifiersQuery(id),enabled:Boolean(product?.hasModifiers)});
  if(!open)return null;

  const description=plainText(product?.description);
  const allergens=product?.allergens??[];
  const availability=product?productAvailabilityStatus(product):null;
  const unavailable=product?.availabilityStatus==="sold_out"||product?.availabilityStatus==="unavailable";
  const resolvedCategory=product?.categoryName??categoryName??null;
  const destination=product?.serviceDestination?DESTINATIONS[product.serviceDestination]:null;
  const prepLabel=product?.prepMinutes&&product.prepMinutes>0
    ?`${product.prepMinutes} min`
    :product?.serviceDestination==="direct"
      ?"Entrega inmediata"
      :null;
  const groups=product?.hasModifiers?(config.data?.groups??[]):[];
  const optionCount=groups.reduce((sum,group)=>sum+group.options.length,0);
  const schedule=product?formatSaleSchedule(product):null;
  const hasScheduleRestriction=Boolean(product&&(product.availableDays?.length||product.availableFrom||product.availableUntil||product.availableUntilTime));

  const tiles:SummaryTile[]=product?[
    {key:"price",label:product.hasModifiers?"Precio base":"Precio",value:money(product.price),icon:"tag",tone:"primary"},
    {key:"category",label:"Categoría",value:resolvedCategory||"Sin categoría",icon:"layers",tone:"indigo"},
    ...(destination?[{key:"destination",label:"Preparación",value:destination.label,icon:destination.icon,tone:"sky" as const}]:[]),
  ]:[];

  const facts:DetailFact[]=product?[
    {label:"Tiempo estimado",value:prepLabel||<span className="cmd-detail-muted">No especificado</span>},
    {label:"Alérgenos",value:allergens.length>0
      ?<div className="cmd-detail-allergens">{allergens.map(allergen=><Tag key={allergen} icon="alert">{allergen}</Tag>)}</div>
      :<span className="cmd-detail-muted">No registra alérgenos.</span>},
    ...(hasScheduleRestriction&&schedule?[{label:"Horario de venta",value:<>{schedule.value}{schedule.detail&&<small>{schedule.detail}</small>}</>,wide:true}]:[]),
  ]:[];

  return <Modal title="Detalle del producto" size="md" closeLabel="Cerrar detalle del producto" onClose={onClose}>
    <ModalBody className="cmd-catalog-detail">
      {product?<>
        <section className="cmd-detail-card cmd-detail-identity-card" aria-label="Identidad del producto">
          <CatalogDetailMedia title={product.name||name} kind="product" imageUrl={product.imageUrl} unavailable={unavailable}/>
          <div className="cmd-detail-identity-copy">
            <DetailHero
              title={product.name||name}
              status={<>
                {availability&&<Status tone={availability.tone}>{availability.label}</Status>}
                {product.featured&&<Tag icon="star">Recomendado</Tag>}
              </>}
            />
            <p className={`cmd-detail-description${description?"":" is-empty"}`}>{description||"Sin descripción registrada."}</p>
          </div>
        </section>

        <SummaryTiles className="cmd-detail-tiles" label="Resumen del producto" items={tiles}/>

        {product.note&&<section className="modal-detail-notes cmd-detail-notes" aria-labelledby="cmd-detail-note-title">
          <IconTile name="edit" tone="indigo" size="sm"/>
          <div>
            <h3 id="cmd-detail-note-title">Nota de hoy</h3>
            <p>{product.note}</p>
          </div>
        </section>}

        <section className="cmd-detail-card" aria-labelledby="cmd-detail-info-title">
          <header className="cmd-detail-card-head modal-section-rule">
            <h3 id="cmd-detail-info-title" className="modal-section-title">Información del producto</h3>
          </header>
          <DetailFacts label="Información del producto" items={facts}/>
        </section>

        {product.hasModifiers&&<section className="cmd-detail-card" aria-labelledby="cmd-detail-modifiers">
          <header className="cmd-detail-card-head modal-section-rule">
            <h3 id="cmd-detail-modifiers" className="modal-section-title">Opciones al pedir</h3>
            {groups.length>0&&<span className="cmd-detail-card-meta">{groups.length} {groups.length===1?"grupo":"grupos"} · {optionCount} {optionCount===1?"opción":"opciones"}</span>}
          </header>
          {config.isPending?<CatalogGroupsSkeleton/>
          :config.isError?<ErrorState title="No pudimos cargar las opciones del plato" text={config.error.message} onRetry={()=>void config.refetch()} retrying={config.isFetching}/>
          :<CatalogChoiceGroups groups={config.data.groups} empty="Este plato no tiene opciones para elegir." kind="product"/>}
        </section>}
      </>:<EmptyState icon="dish" title="Este plato ya no está en la carta" text="Vuelve a la carta para consultar otro plato disponible."/>}
    </ModalBody>
  </Modal>;
}

export function ComboCatalogDetail({id,name,open,onClose}:DetailProps){
  const money=useMoney();
  const combo=useQuery(orderComboQuery(id));
  if(!open)return null;

  const groups=combo.data?.groups??[];
  const optionCount=groups.reduce((sum,group)=>sum+group.options.length,0);
  const availability=combo.data?comboAvailabilityStatus(groups):null;
  const schedule=combo.data?formatSaleSchedule(combo.data):null;
  const hasScheduleRestriction=Boolean(combo.data&&(combo.data.availableDays?.length||combo.data.availableFrom||combo.data.availableUntil||combo.data.availableUntilTime));
  const description=plainText(combo.data?.description);

  const tiles:SummaryTile[]=combo.data?[
    {key:"price",label:"Precio base",value:money(combo.data.price),icon:"tag",tone:"primary"},
    {key:"parts",label:"Partes",value:`${groups.length} ${groups.length===1?"parte":"partes"}`,icon:"combo",tone:"purple"},
    {key:"options",label:"Opciones",value:`${optionCount} ${optionCount===1?"opción":"opciones"}`,icon:"layers",tone:"sky"},
  ]:[];

  const facts:DetailFact[]=combo.data&&hasScheduleRestriction&&schedule?[
    {label:"Horario de venta",value:<>{schedule.value}{schedule.detail&&<small>{schedule.detail}</small>}</>,wide:true},
  ]:[];

  return <Modal title="Detalle del menú" size="md" closeLabel="Cerrar detalle del menú" onClose={onClose}>
    {combo.isPending?<ModalLoading kind="detail" rows={3} label="Cargando contenido del menú"/>
    :combo.isError?<ModalError title="No pudimos cargar el contenido del menú" text={combo.error.message} onRetry={()=>void combo.refetch()} retrying={combo.isFetching}/>
    :<ModalBody className="cmd-catalog-detail">
      <section className="cmd-detail-card cmd-detail-identity-card" aria-label="Identidad del menú">
        <CatalogDetailMedia title={combo.data.name||name} kind="combo" imageUrl={combo.data.imageUrl} unavailable={availability?.tone==="red"}/>
        <div className="cmd-detail-identity-copy">
          <DetailHero
            title={combo.data.name||name}
            status={availability&&<Status tone={availability.tone}>{availability.label}</Status>}
          />
          <p className={`cmd-detail-description${description?"":" is-empty"}`}>{description||"Sin descripción registrada."}</p>
        </div>
      </section>

      <SummaryTiles className="cmd-detail-tiles" label="Resumen del menú" items={tiles}/>

      {facts.length>0&&<section className="cmd-detail-card" aria-labelledby="cmd-detail-combo-info">
        <header className="cmd-detail-card-head modal-section-rule">
          <h3 id="cmd-detail-combo-info" className="modal-section-title">Información del menú</h3>
        </header>
        <DetailFacts label="Información del menú" items={facts}/>
      </section>}

      <section className="cmd-detail-card" aria-labelledby="cmd-detail-combo-groups">
        <header className="cmd-detail-card-head modal-section-rule">
          <h3 id="cmd-detail-combo-groups" className="modal-section-title">Qué incluye</h3>
        </header>
        <CatalogChoiceGroups groups={groups} empty="Este menú no tiene opciones registradas." kind="combo"/>
      </section>
    </ModalBody>}
  </Modal>;
}

function CatalogDetailMedia({title,kind,imageUrl,unavailable}:{title:string;kind:"product"|"combo";imageUrl:string|null;unavailable?:boolean}):ReactNode{
  const [brokenUrl,setBrokenUrl]=useState<string|null>(null);
  const showPhoto=Boolean(imageUrl&&brokenUrl!==imageUrl);
  return <div className={`cmd-detail-thumb${kind==="combo"?" is-combo":""}${showPhoto?"":" is-empty"}${unavailable?" is-unavailable":""}`}>
    {showPhoto
      ?<img src={imageUrl!} alt={title} loading="lazy" onError={()=>setBrokenUrl(imageUrl)}/>
      :<div className="cmd-detail-thumb-empty" aria-hidden="true">
        <Icon name={kind==="combo"?"combo":"dish"} size={28}/>
        <span>Sin foto</span>
      </div>}
  </div>;
}

function CatalogGroupsSkeleton(){
  return <div className="cmd-detail-loading" role="status" aria-busy="true" aria-label="Cargando opciones del plato">
    {Array.from({length:2},(_,index)=><div className="cmd-detail-loading-group" key={index} aria-hidden="true">
      <div className="cmd-detail-loading-head">
        <Skeleton width="var(--size-28)" height="var(--size-28)" radius="var(--radius-tile)"/>
        <Skeleton width="var(--size-138)" height="var(--size-14)"/>
        <Skeleton width="var(--size-72)" height="var(--size-22)" radius="var(--radius-pill)"/>
      </div>
      <div className="cmd-detail-loading-rows">
        <Skeleton height="var(--size-36)" radius="var(--radius-control)"/>
        <Skeleton height="var(--size-36)" radius="var(--radius-control)"/>
      </div>
    </div>)}
  </div>;
}

function CatalogChoiceGroups({groups,empty,kind}:{groups:(ComboGroup|ProductModifierGroup)[];empty:string;kind:"product"|"combo"}){
  const money=useMoney();
  if(!groups.length)return <p className="cmd-detail-empty">{empty}</p>;
  return <div className="cmd-detail-groups">{groups.map((group,index)=>{
    const minimum=group.required?Math.max(1,group.minSelections):group.minSelections;
    const rule=minimum===0?`Opcional · hasta ${group.maxSelections}`
      :minimum===group.maxSelections?`Elige ${minimum}`:`Elige de ${minimum} a ${group.maxSelections}`;
    const style=groupVisual(group.name,index,kind);
    return <section className="cmd-detail-group" key={group.id}>
      <div className="cmd-detail-group-head">
        <div className="cmd-detail-group-title">
          <IconTile name={style.icon} tone={style.tone} size="sm"/>
          <h4 className="cmd-detail-group-name">{group.name}</h4>
        </div>
        <Tag>{rule}</Tag>
      </div>
      {group.options.length?<ul className="cmd-detail-options" aria-label={group.name}>{group.options.map(option=>{
        const comboOption="productId" in option?option:null;
        const quantity=comboOption?.quantity??1;
        const unavailable=comboOption?.available===false;
        const surcharge=Number(option.surcharge);
        const stockHints=[
          comboOption&&typeof comboOption.remaining==="number"&&Number.isFinite(comboOption.remaining)?`Quedan ${formatNumber(comboOption.remaining)}`:"",
          comboOption&&typeof comboOption.quotaRemaining==="number"&&Number.isFinite(comboOption.quotaRemaining)?`Tope hoy: ${formatNumber(comboOption.quotaRemaining)}`:"",
        ].filter(Boolean);
        return <li key={"productId" in option?option.productId:option.id} className={unavailable?"is-unavailable":undefined}>
          <div className="cmd-detail-option-main">
            <span className="cmd-detail-option-copy">
              {quantity>1&&<span className="cmd-detail-qty">{quantity} ×</span>}
              <span>{option.name}</span>
            </span>
            {stockHints.length>0&&<small className="cmd-detail-option-stock">{stockHints.join(" · ")}</small>}
          </div>
          <span className="cmd-detail-option-meta">
            {unavailable&&<Status tone="gray">No disponible</Status>}
            {surcharge>0?<strong>+ {money(option.surcharge)}</strong>:<span className="cmd-detail-included">Incluido</span>}
          </span>
        </li>;
      })}</ul>:<p className="cmd-detail-group-empty">Esta parte no tiene opciones registradas.</p>}
    </section>;
  })}</div>;
}
