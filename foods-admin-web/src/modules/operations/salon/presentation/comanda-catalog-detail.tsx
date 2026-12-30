"use client";

import {useQuery} from "@tanstack/react-query";
import {DetailFacts,ErrorState,Modal,ModalBody,ModalError,ModalLoading,Skeleton,Status,Tag} from "@/design-system";
import {useMoney} from "@/providers";
import {plainText} from "@/shared/format/plain-text";
import type {CatalogProduct,ComboGroup,ProductModifierGroup} from "../domain/catalog-types";
import {orderComboQuery,orderProductModifiersQuery} from "../infrastructure/catalog-api";

type DetailProps={id:string;name:string;open:boolean;onClose:()=>void};

// La carta conserva el último detalle observado al cerrar su modal, para que
// «Elegir» reutilice la misma lectura y siga recibiendo sus cambios en vivo.
export function ProductCatalogDetail({id,name,open,product,onClose}:DetailProps&{product?:CatalogProduct}){
  const config=useQuery({...orderProductModifiersQuery(id),enabled:Boolean(product?.hasModifiers)});
  if(!open)return null;
  const description=plainText(product?.description);
  const allergens=product?.allergens??[];

  return <Modal title={product?.name??name} size="md" closeLabel="Cerrar detalle del plato" onClose={onClose}>
    <ModalBody className="cmd-catalog-detail">
      {product?<>
        <CatalogDetailSummary description={description||"Este plato no tiene descripción registrada."} price={product.price} priceLabel="Precio"/>
        {allergens.length>0&&<section className="cmd-detail-section">
          <h3 className="modal-section-title">Alérgenos</h3>
          <div className="cmd-detail-allergens">{allergens.map(allergen=><Tag key={allergen}>{allergen}</Tag>)}</div>
        </section>}
        {product.hasModifiers&&(
          config.isPending?<div className="modal-loading detail" role="status" aria-busy="true" aria-label="Cargando opciones del plato">
            {Array.from({length:2},(_,index)=><div className="modal-loading-row" key={index}><Skeleton className="modal-loading-label"/><Skeleton className="modal-loading-value"/></div>)}
          </div>
          :config.isError?<ErrorState title="No pudimos cargar las opciones del plato" text={config.error.message} onRetry={()=>void config.refetch()} retrying={config.isFetching}/>
          :<CatalogChoiceGroups groups={config.data.groups} empty="Este plato no tiene opciones para elegir."/>
        )}
      </>:<p className="modal-description">Este plato ya no está en la carta.</p>}
    </ModalBody>
  </Modal>;
}

export function ComboCatalogDetail({id,name,open,onClose}:DetailProps){
  const combo=useQuery(orderComboQuery(id));
  if(!open)return null;

  return <Modal title={combo.data?.name??name} size="md" closeLabel="Cerrar detalle del menú" onClose={onClose}>
    {combo.isPending?<ModalLoading kind="detail" rows={3} label="Cargando contenido del menú"/>
    :combo.isError?<ModalError title="No pudimos cargar el contenido del menú" text={combo.error.message} onRetry={()=>void combo.refetch()} retrying={combo.isFetching}/>
    :<ModalBody className="cmd-catalog-detail">
      <CatalogDetailSummary description={plainText(combo.data.description)} price={combo.data.price} priceLabel="Precio base"/>
      <CatalogChoiceGroups groups={combo.data.groups} empty="Este menú no tiene opciones registradas."/>
    </ModalBody>}
  </Modal>;
}

function CatalogDetailSummary({description,price,priceLabel}:{description:string;price:string;priceLabel:string}){
  const money=useMoney();
  return <>
    {description&&<p className="modal-description">{description}</p>}
    <DetailFacts items={[{label:priceLabel,value:money(price),wide:true}]}/>
  </>;
}

function CatalogChoiceGroups({groups,empty}:{groups:(ComboGroup|ProductModifierGroup)[];empty:string}){
  const money=useMoney();
  if(!groups.length)return <p className="modal-description">{empty}</p>;
  return groups.map(group=>{
    const minimum=group.required?Math.max(1,group.minSelections):group.minSelections;
    const rule=minimum===0?`Opcional · hasta ${group.maxSelections}`
      :minimum===group.maxSelections?`Elige ${minimum}`:`Elige de ${minimum} a ${group.maxSelections}`;
    return <section className="cmd-detail-section" key={group.id}>
      <h3 className="modal-section-title">{group.name}</h3>
      <p className="modal-description">{rule}</p>
      {group.options.length?<ul className="cmd-detail-options" aria-label={group.name}>{group.options.map(option=>{
        const comboOption="productId" in option?option:null;
        const quantity=comboOption?.quantity??1;
        return <li key={"productId" in option?option.productId:option.id}>
          <span>{quantity>1&&`${quantity} × `}{option.name}</span>
          {comboOption?.available===false&&<Status tone="gray">No disponible</Status>}
          {Number(option.surcharge)>0&&<strong>+ {money(option.surcharge)}</strong>}
        </li>;
      })}</ul>:<p className="modal-description">Esta parte no tiene opciones registradas.</p>}
    </section>;
  });
}
