"use client";
/* eslint-disable @next/next/no-img-element -- Menu images come from tenant-configured product URLs. */

import {useEffect,useMemo,useRef,useState,type KeyboardEvent,type RefObject} from "react";
import {useInfiniteQuery,useQuery} from "@tanstack/react-query";
import {Button,EmptyState,ErrorState,Icon,IconButton,IconTile,Modal,ModalBody,ModalFooter,NumberStepper,SearchField,Skeleton,type IconName,type IconTileTone} from "@/design-system";
import {useMoney} from "@/providers";
import {plainText} from "@/shared/format/plain-text";
import type {CatalogProduct,ComboGroup,ComboOption,ComboSelection,ComboSummary,ConfiguredCombo,ConfiguredProduct,ModifierSelection,ProductModifierGroup} from "../domain/catalog-types";
import {listOrderCategories,listOrderCombos,listSalonProducts,listSelectedProductAvailability,orderComboQuery,orderProductModifiersQuery} from "../infrastructure/catalog-api";
import {ComboCatalogDetail,ProductCatalogDetail} from "./comanda-catalog-detail";

export type {CatalogProduct,ComboSelection,ConfiguredCombo,ConfiguredProduct,ModifierSelection} from "../domain/catalog-types";

type Money=(value:string|number)=>string;
const COMBOS="__combos";
const pageSize=24;
type ConfigGroupVisual={icon:IconName;tone:IconTileTone};
const COMBO_PART_VISUALS:{pattern:RegExp;style:ConfigGroupVisual}[]=[
  {pattern:/entrada|sopa|ensalada|piqueo|aperitivo/,style:{icon:"salad",tone:"brand"}},
  {pattern:/segundo|principal|fondo|plato|chaufa|tallarin|arroz/,style:{icon:"dish",tone:"primary"}},
  {pattern:/postre|dulce/,style:{icon:"dessert",tone:"digital"}},
  {pattern:/bebida|refresco|jugo|trago|cafe/,style:{icon:"drink",tone:"teal"}},
];
const normalizeGroupName=(value:string)=>value.normalize("NFD").replace(/[\u0300-\u036f]/g,"").toLowerCase();
function comboPartVisual(name:string,index:number):ConfigGroupVisual{
  const normalized=normalizeGroupName(name);
  return COMBO_PART_VISUALS.find(item=>item.pattern.test(normalized))?.style??{icon:"utensils",tone:COMBO_PART_VISUALS[index%COMBO_PART_VISUALS.length].style.tone};
}

/** Acento visual estable por UUID, independiente del nombre y del orden del API. */
function categoryTone(id:string){
  if(!id)return "indigo";
  if(id===COMBOS)return "violet";
  const tones=["indigo","sky","violet","teal"] as const;
  let hash=0;
  for(let index=0;index<id.length;index++)hash=(hash*31+id.charCodeAt(index))>>>0;
  return tones[hash%tones.length];
}

/**
 * Carta de la comanda: categorías deslizables con lista completa accesible y controles de cantidad.
 * Las páginas del API se cargan al llegar al final de la lista.
 * Enter en el buscador agrega el primer plato disponible.
 */

// Páginas cargadas de la carta (infinite query); 1 mientras no hay datos.
const loadedPageCount=(data:unknown)=>(data as {pages?:unknown[]}|undefined)?.pages?.length??1;
export function ComandaCatalog({qtyByProduct,lineQtyByProduct={},reservedByProduct={},availabilityByProduct={},onAvailability,onPick,onSetQty,onConfigureCombo,disabled=false}:{
  qtyByProduct:Record<string,number>;
  /** Cantidad de la línea simple de cada plato (sin opciones ni menús): alimenta el contador de la tarjeta. */
  lineQtyByProduct?:Record<string,number>;
  reservedByProduct?:Record<string,number>;
  availabilityByProduct?:Record<string,CatalogProduct>;
  /** Informa las existencias cargadas para acotar también las líneas del resumen. */
  onAvailability?:(items:CatalogProduct[])=>void;
  onPick:(p:CatalogProduct)=>void;
  /** Cambia la cantidad de la línea simple desde la tarjeta; 0 la quita. */
  onSetQty?:(p:CatalogProduct,qty:number)=>void;
  onConfigureCombo?:(comboId:string)=>void;
  disabled?:boolean;
}){
  const money=useMoney();
  const[pq,setPq]=useState("");
  const[cat,setCat]=useState("");
  const[categoriesOpen,setCategoriesOpen]=useState(false);
  const[preview,setPreview]=useState<{kind:"product"|"combo";id:string;name:string;open:boolean}|null>(null);
  const categoryTrack=useRef<HTMLDivElement>(null);
  const scrollRef=useRef<HTMLDivElement>(null);
  const sentinel=useRef<HTMLDivElement>(null);
  const combos=cat===COMBOS;
  const q=pq.trim();
  const searching=q.length>0;
  const categories=useQuery({queryKey:["order-categories"],queryFn:listOrderCategories,staleTime:60000});
  const cats=categories.data?.items??[];
  const salonCatalog=useInfiniteQuery({
    queryKey:["order-catalog","salon",cat,q,pageSize],
    queryFn:({pageParam,signal})=>listSalonProducts({categoryId:cat,q,page:pageParam,pageSize},signal),
    initialPageParam:1,
    getNextPageParam:(last,all)=>all.length*pageSize<last.total?all.length+1:undefined,
    enabled:!combos,
    staleTime:10000,
    // Con una sola página, refrescarla cuesta una petición. Con más páginas, TanStack
    // volvería a pedirlas todas cada 10 s: se refresca solo la disponibilidad de lo
    // cargado (loadedAvailability, lotes de 100) y la carta completa al recuperar foco.
    // Con varias páginas, un aviso de disponibilidad tampoco recarga la carta: lo
    // cubre loadedAvailability; solo un cambio de productos la vuelve a leer.
    meta:{live:query=>loadedPageCount(query.state.data)>1?["catalog"]:["availability","catalog","inventory"]},
    refetchIntervalInBackground:false,
    refetchOnWindowFocus:false,
  });
  const comboCatalog=useInfiniteQuery({
    queryKey:["order-catalog","combos",q,pageSize],
    queryFn:({pageParam,signal})=>listOrderCombos({q,page:pageParam,pageSize},signal),
    initialPageParam:1,
    getNextPageParam:(last,all)=>all.length*pageSize<last.total?all.length+1:undefined,
    enabled:combos,
    staleTime:30000,
    meta:{live:["availability","catalog","inventory","orders"]},
  });
  const active=combos?comboCatalog:salonCatalog;
  const loadedPages=salonCatalog.data?.pages;
  const loadedIds=loadedPages&&loadedPages.length>1?loadedPages.flatMap(page=>page.items.map(item=>item.id)):[];
  const loadedAvailability=useQuery({
    queryKey:["order-catalog-availability",cat,q,loadedIds],
    queryFn:()=>listSelectedProductAvailability(loadedIds),
    enabled:!combos&&loadedIds.length>0,
    meta:{live:["availability","catalog","inventory"]},
    refetchIntervalInBackground:false,
    placeholderData:previous=>previous,
  });
  const fresh=loadedAvailability.data;
  const freshAt=loadedAvailability.dataUpdatedAt;
  const catalogAt=salonCatalog.dataUpdatedAt;
  // Una respuesta anterior a la última carga de la carta no la sobrescribe.
  const salonPages=useMemo(()=>{
    if(!loadedPages||!fresh||freshAt<catalogAt)return loadedPages;
    const byId=new Map(fresh.items.map(item=>[item.id,item]));
    return loadedPages.map(page=>({...page,items:page.items.map(item=>byId.get(item.id)??item)}));
  },[loadedPages,fresh,freshAt,catalogAt]);
  const salonItems=salonPages?.flatMap(page=>page.items)??[];
  // Solo las páginas cargadas disparan el aviso; el callback más reciente se lee desde un ref.
  const availabilityRef=useRef(onAvailability);
  useEffect(()=>{availabilityRef.current=onAvailability});
  useEffect(()=>{if(salonPages)availabilityRef.current?.(salonPages.flatMap(page=>page.items))},[salonPages]);
  const comboItems=comboCatalog.data?.pages.flatMap(page=>page.items)??[];

  useEffect(()=>{
    const node=sentinel.current;
    if(!node||typeof IntersectionObserver==="undefined")return;
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)&&active.hasNextPage&&!active.isFetchingNextPage)void active.fetchNextPage();
    },{root:scrollRef.current,rootMargin:"0px 0px 240px 0px"});
    observer.observe(node);
    return()=>observer.disconnect();
  },[active]);

  useEffect(()=>{
    const track=categoryTrack.current;
    const selected=track?.querySelector<HTMLButtonElement>('[aria-pressed="true"]');
    if(!track||!selected)return;
    const left=selected.offsetLeft;
    if(left<track.scrollLeft||left+selected.offsetWidth>track.scrollLeft+track.clientWidth)track.scrollTo({left:Math.max(0,left)});
  },[cat]);
  const closePreview=()=>setPreview(current=>current&&{...current,open:false});
  const choose=(next:string)=>{setCat(next);setPq("");setPreview(null);setCategoriesOpen(false);scrollRef.current?.scrollTo({top:0})};
  const quickAdd=(event:KeyboardEvent<HTMLInputElement>)=>{
    if(event.key!=="Enter"||combos||disabled)return;
    event.preventDefault();
    const first=salonItems.find(item=>{const status=item.availabilityStatus??"available";return status!=="sold_out"&&status!=="unavailable"});
    if(first)onPick(first);
  };

  return(
    <><div className="cmd-catalog">
      <div className="cmd-toolbar">
        <SearchField className="cmd-search" value={pq} onChange={event=>setPq(event.target.value)} onKeyDown={quickAdd} enterKeyHint="done" placeholder={combos?"Buscar menú o combo":"Buscar plato o bebida"} label={combos?"Buscar menú o combo":"Buscar en la carta"}/>
        <CategoryFilters categories={cats} category={cat} loading={categories.isLoading} error={categories.isError} retrying={categories.isFetching} onRetry={()=>void categories.refetch()} onChange={choose} trackRef={categoryTrack} expanded={categoriesOpen} onExpand={()=>setCategoriesOpen(true)} onDismiss={()=>setCategoriesOpen(false)}/>
      </div>

      <div className="cmd-list-scroll" ref={scrollRef}>
        {active.isLoading?(
          <MenuRows n={9}/>
        ):combos?(
          comboCatalog.isError?(
            <ErrorState title="No pudimos cargar los menús" text={comboCatalog.error.message} onRetry={()=>comboCatalog.refetch()} retrying={comboCatalog.isFetching}/>
          ):comboItems.length?(
            <ul className="cmd-list">
              {comboItems.map(combo=><ComboItem key={combo.id} combo={combo} qty={qtyByProduct[combo.id]??0} money={money} disabled={disabled} onConfigure={()=>onConfigureCombo?.(combo.id)} onPreview={()=>setPreview({kind:"combo",id:combo.id,name:combo.name,open:true})}/>)}
            </ul>
          ):(
            <EmptyState icon={searching?"search":"combo"} title={searching?"Sin coincidencias":"Aún no hay menús ni combos"} text={searching?"Ningún menú coincide con la búsqueda.":"Cuando la carta tenga menús o combos activos aparecerán aquí."}/>
          )
        ):salonCatalog.isError?(
          <ErrorState title="No pudimos cargar la carta" text={salonCatalog.error.message} onRetry={()=>salonCatalog.refetch()} retrying={salonCatalog.isFetching}/>
        ):salonItems.length?(
          <ul className="cmd-list">
            {salonItems.map(p=><MenuItem key={p.id} p={availabilityByProduct[p.id]??p} qty={qtyByProduct[p.id]??0} lineQty={lineQtyByProduct[p.id]??0} reserved={reservedByProduct[p.id]??0} money={money} onPick={onPick} onSetQty={onSetQty} disabled={disabled} onPreview={()=>setPreview({kind:"product",id:p.id,name:p.name,open:true})}/>)}
          </ul>
        ):(
          <EmptyState icon={searching?"search":"dish"} title={searching?"Sin coincidencias":"Aún no hay platos"} text={searching?"Ningún plato coincide con la búsqueda.":"Activa productos en Carta y productos para venderlos aquí."}/>
        )}
        <div ref={sentinel} className="cmd-list-sentinel" aria-hidden="true"/>
        {active.isFetchingNextPage&&<MenuRows n={3}/>}
        {active.hasNextPage&&!active.isFetchingNextPage&&<Button kind="secondary" className="cmd-load-more" onClick={()=>void active.fetchNextPage()}>Ver más</Button>}
      </div>
    </div>
    {preview?.kind==="combo"&&<ComboCatalogDetail id={preview.id} name={preview.name} open={preview.open} onClose={closePreview}/>}
    {preview?.kind==="product"&&(()=>{const product=availabilityByProduct[preview.id]??salonItems.find(item=>item.id===preview.id);const categoryName=product?.categoryId?cats.find(item=>item.id===product.categoryId)?.name:null;return <ProductCatalogDetail id={preview.id} name={preview.name} open={preview.open} product={product} categoryName={categoryName} onClose={closePreview}/>})()}</>
  );
}

function CategoryFilters({categories,category,loading,error,retrying,onRetry,onChange,trackRef,expanded=false,onExpand,onDismiss}:{categories:{id:string;name:string}[];category:string;loading:boolean;error:boolean;retrying:boolean;onRetry:()=>void;onChange:(id:string)=>void;trackRef?:RefObject<HTMLDivElement|null>;expanded?:boolean;onExpand?:()=>void;onDismiss?:()=>void}){
  return <><nav className="cmd-category-nav" aria-label="Filtrar la carta">
    <div className="cmd-chips" ref={trackRef} role="group" aria-label="Categorías de productos">
      <button type="button" className="cmd-chip" aria-pressed={category===""} onClick={()=>onChange("")}>Todo</button>
      <button type="button" className="cmd-chip cmd-chip-combos" aria-pressed={category===COMBOS} onClick={()=>onChange(COMBOS)}><Icon name="combo" size={18}/>Menús y combos</button>
      {loading?<span className="cmd-category-loading" role="status" aria-label="Cargando categorías"><Skeleton width="var(--size-88)" height="var(--control-height)"/><Skeleton width="var(--size-88)" height="var(--control-height)"/></span>:categories.map(item=><button type="button" key={item.id} className="cmd-chip" aria-pressed={category===item.id} onClick={()=>onChange(item.id)}>{item.name}</button>)}
    </div>
    <Button kind="secondary" className="cmd-category-all" icon="menu" aria-label="Ver todas las categorías" aria-haspopup="dialog" aria-expanded={expanded} onClick={onExpand}><span>Categorías</span></Button>
    {error&&<div className="cmd-category-error" role="alert"><span>No pudimos cargar las categorías.</span><Button kind="ghost" onClick={onRetry} loading={retrying}>Reintentar</Button></div>}
  </nav>{expanded&&<Modal title="Categorías de la carta" size="sm" onClose={()=>onDismiss?.()} closeLabel="Cerrar categorías">
    <ModalBody><div className="cmd-category-options" role="group" aria-label="Todas las categorías">
      {[{id:"",name:"Todo"},{id:COMBOS,name:"Menús y combos"},...categories].map(item=><button type="button" className="cmd-category-option" key={item.id} aria-pressed={category===item.id} onClick={()=>onChange(item.id)}><span className={"cmd-category-label cmd-tone-"+categoryTone(item.id)}><i className="cmd-category-dot" aria-hidden="true"/>{item.name}</span>{category===item.id&&<Icon name="check" size={18}/>}</button>)}
      {loading&&<Skeleton height="var(--control-height)"/>}
      {error&&<ErrorState title="No pudimos cargar las categorías" text="Reintenta para consultar la lista completa." onRetry={onRetry} retrying={retrying}/>}
    </div></ModalBody>
  </Modal>}</>;
}

/** Opciones de un menú o combo: hoja inferior en móvil y modal mediano en escritorio. */
export function ComboConfigurator({comboId,initialSelections=[],editing=false,onClose,onConfirm,canSelect}:{
  comboId:string;
  initialSelections?:ComboSelection[];
  editing?:boolean;
  onClose:()=>void;
  onConfirm:(combo:ConfiguredCombo)=>void;
  canSelect?:(selections:ComboSelection[],detail:import("../domain/catalog-types").ComboDetail)=>boolean;
}){
  const[selected,setSelected]=useState<Record<string,string[]>>(()=>{
    const result:Record<string,string[]>={};
    for(const sel of initialSelections)result[sel.groupId]=[...(result[sel.groupId]??[]),sel.productId];
    return result;
  });
  const money=useMoney();
  const combo=useQuery(orderComboQuery(comboId));
  const data=combo.data;
  const initialMapped=useRef(false);

  useEffect(()=>{
    if(!data||initialMapped.current)return;
    const mapped:Record<string,string[]>={};
    for(const selection of initialSelections){
      const normalizedName=selection.groupName.trim().toLowerCase();
      const group=data.groups.find(item=>item.id===selection.groupId||item.name.trim().toLowerCase()===normalizedName);
      if(!group||!group.options.some(option=>option.productId===selection.productId))continue;
      mapped[group.id]=[...(mapped[group.id]??[]),selection.productId];
    }
    setSelected(mapped);
    initialMapped.current=true;
  },[data,initialSelections]);

  const choices=(values:Record<string,string[]>)=>data?data.groups.flatMap(group=>(values[group.id]??[]).flatMap(id=>{const option=group.options.find(item=>item.productId===id);return option?[{groupId:group.id,groupName:group.name,productId:id,name:option.name,quantity:option.quantity??1,surcharge:Number(option.surcharge)||0}]:[]})):[];
  const optionAvailable=(group:ComboGroup,option:ComboOption)=>{
    if(!data)return false;
    const existing=initialSelections.some(selection=>selection.productId===option.productId&&(selection.groupId===group.id||selection.groupName.trim().toLowerCase()===group.name.trim().toLowerCase()));
    if(!option.available&&!(editing&&existing&&canSelect))return false;
    const ids=selected[group.id]??[];
    const next=ids.includes(option.productId)?ids:group.maxSelections===1?[option.productId]:[...ids,option.productId];
    return !canSelect||canSelect(choices({...selected,[group.id]:next}),data);
  };
  const toggle=(group:ComboGroup,option:ComboOption)=>{
    setSelected(prev=>{
      const current=prev[group.id]??[];
      if(current.includes(option.productId))return{...prev,[group.id]:current.filter(id=>id!==option.productId)};
      if(!optionAvailable(group,option))return prev;
      if(group.maxSelections===1)return{...prev,[group.id]:[option.productId]};
      if(current.length>=group.maxSelections)return prev;
      return{...prev,[group.id]:[...current,option.productId]};
    });
  };

  const pendingRequired=data?data.groups.filter(group=>{
    const minimum=group.required?Math.max(1,group.minSelections):group.minSelections;
    return minimum>0&&(selected[group.id]?.length??0)<minimum;
  }).length:0;
  const valid=Boolean(data&&data.groups.every(group=>{
    const selectedIds=selected[group.id]??[];
    const count=selectedIds.length;
    const minimum=group.required?Math.max(1,group.minSelections):group.minSelections;
    const allAvailable=selectedIds.every(id=>(()=>{const option=group.options.find(option=>option.productId===id);return option&&optionAvailable(group,option)})());
    return count>=minimum&&count<=group.maxSelections&&allAvailable;
  }));

  const selections:ComboSelection[]=choices(selected);
  const extrasTotal=selections.reduce((sum,sel)=>sum+sel.surcharge,0);
  const finalPrice=Number(data?.price??0)+extrasTotal;
  const description=plainText(data?.description);

  return(
    <Modal title={data?.name??"Elige las opciones"} size="md" onClose={onClose} closeLabel="Cerrar selección de opciones" className="cmd-combo">
      <ModalBody className="cmd-combo-body">
        {description&&<div className="cmd-combo-intro"><p className="modal-description">{description}</p></div>}
        {combo.isLoading?(
          <ComboConfiguratorSkeleton/>
        ):combo.isError?(
          <ErrorState title="No pudimos cargar este menú" text={combo.error.message} onRetry={()=>combo.refetch()} retrying={combo.isFetching}/>
        ):data?(
          data.groups.map((group,index)=>{
            const selectedIds=selected[group.id]??[];
            const minimum=group.required?Math.max(1,group.minSelections):group.minSelections;
            const optional=minimum===0;
            const ready=optional?selectedIds.length>0:selectedIds.length>=minimum&&selectedIds.length<=group.maxSelections;
            const atLimit=group.maxSelections>1&&selectedIds.length>=group.maxSelections;
            const visual=comboPartVisual(group.name,index);
            const ruleLabel=optional
              ?`Opcional · hasta ${group.maxSelections}`
              :`Obligatorio · elige ${minimum}${group.maxSelections>minimum?` a ${group.maxSelections}`:""}`;
            return(
              <section className={"cmd-combo-group"+(ready?" is-ready":"")} key={group.id} aria-labelledby={`cmd-group-${group.id}`}>
                <header>
                  <div className="cmd-combo-group-heading">
                    <IconTile name={visual.icon} tone={visual.tone} size="sm"/>
                    <div className="cmd-combo-group-copy">
                      <h3 id={`cmd-group-${group.id}`}>{group.name}</h3>
                      <small>{ruleLabel}</small>
                    </div>
                  </div>
                  <span className={`cmd-combo-progress${optional&&!selectedIds.length?" optional":ready?" ready":""}`}>
                    {optional
                      ?(selectedIds.length?`${selectedIds.length} de ${group.maxSelections}`:"Opcional")
                      :ready?<><Icon name="check" size={14}/>Listo</>:<>{selectedIds.length} de {minimum}</>}
                  </span>
                </header>
                <div className="cmd-combo-options">
                  {group.options.map(option=>{
                    const picked=selectedIds.includes(option.productId);
                    const available=optionAvailable(group,option);
                    const surcharge=Number(option.surcharge)||0;
                    const quantity=option.quantity??1;
                    return(
                      <button type="button" key={option.productId} className="cmd-combo-option" aria-pressed={picked} disabled={!picked&&(!available||atLimit)} onClick={()=>toggle(group,option)}>
                        <span className="cmd-combo-check" aria-hidden="true">{picked&&<Icon name="check" size={14}/>}</span>
                        <span className="cmd-combo-option-copy">
                          <span className="cmd-combo-option-title">{quantity>1&&<span className="cmd-combo-qty">{quantity} ×</span>}<b>{option.name}</b></span>
                          {!available&&<small>{option.available?"Sin saldo disponible en la comanda":"Agotado"}</small>}
                        </span>
                        <span className={`cmd-combo-option-price${surcharge>0?"":" is-included"}`}>{surcharge>0?`+ ${money(surcharge)}`:"Incluido"}</span>
                      </button>
                    );
                  })}
                </div>
              </section>
            );
          })
        ):null}
      </ModalBody>
      <ModalFooter className="cmd-combo-foot">
        <div className="cmd-combo-total">
          <small>Total del menú</small>
          <strong>{combo.isLoading?<Skeleton width="var(--size-72)" height="var(--size-18)"/>:money(finalPrice)}</strong>
          {!combo.isLoading&&pendingRequired>0&&<span className="cmd-combo-foot-hint is-pending">Falta elegir en {pendingRequired} {pendingRequired===1?"grupo obligatorio":"grupos obligatorios"}</span>}
          {!combo.isLoading&&pendingRequired===0&&extrasTotal>0&&<span className="cmd-combo-foot-hint">Incluye + {money(extrasTotal)} en extras</span>}
        </div>
        <Button icon={editing?"check":"plus"} disabled={!valid||combo.isLoading||combo.isError||combo.isFetching} onClick={()=>data&&onConfirm({productId:data.id,name:data.name,unitPrice:finalPrice,selections,imageUrl:data.imageUrl,availability:data})}>
          {editing?"Guardar":"Agregar menú"}
        </Button>
      </ModalFooter>
    </Modal>
  );
}

/** Mínimo efectivo de un grupo: uno obligatorio exige al menos una opción. */
const modifierMinimum=(group:ProductModifierGroup)=>group.required?Math.max(1,group.minSelections):group.minSelections;

/**
 * Opciones de un plato simple (término, acompañamiento, adicionales) con el mismo patrón
 * que los menús. El botón no se bloquea: si falta un grupo obligatorio, lo marca y lo muestra.
 */
export function ProductOptionsConfigurator({product,initialModifiers=[],editing=false,onClose,onConfirm}:{
  product:Pick<CatalogProduct,"id"|"name"|"description"|"price"|"imageUrl">;
  initialModifiers?:ModifierSelection[];
  editing?:boolean;
  onClose:()=>void;
  onConfirm:(product:ConfiguredProduct)=>void;
}){
  const money=useMoney();
  const config=useQuery(orderProductModifiersQuery(product.id));
  const groups=config.data?.groups??[];
  const[selected,setSelected]=useState<Record<string,string[]>>(()=>{
    const result:Record<string,string[]>={};
    for(const modifier of initialModifiers)result[modifier.groupId]=[...(result[modifier.groupId]??[]),modifier.optionId];
    return result;
  });
  const[invalid,setInvalid]=useState<string[]>([]);
  const groupRefs=useRef<Record<string,HTMLElement|null>>({});
  const toggle=(group:ProductModifierGroup,optionId:string)=>{
    setSelected(prev=>{
      const current=prev[group.id]??[];
      if(current.includes(optionId))return{...prev,[group.id]:current.filter(id=>id!==optionId)};
      if(group.maxSelections===1)return{...prev,[group.id]:[optionId]};
      if(current.length>=group.maxSelections)return prev;
      return{...prev,[group.id]:[...current,optionId]};
    });
    setInvalid(prev=>prev.filter(id=>id!==group.id));
  };
  const modifiers:ModifierSelection[]=groups.flatMap(group=>(selected[group.id]??[]).flatMap(optionId=>{
    const option=group.options.find(item=>item.id===optionId);
    return option?[{groupId:group.id,groupName:group.name,optionId:option.id,name:option.name,surcharge:Number(option.surcharge)||0}]:[];
  }));
  const extrasTotal=modifiers.reduce((sum,modifier)=>sum+modifier.surcharge,0);
  const unitPrice=(Number(product.price)||0)+extrasTotal;
  const confirm=()=>{
    const pending=groups.filter(group=>(selected[group.id]?.length??0)<modifierMinimum(group)).map(group=>group.id);
    if(pending.length){setInvalid(pending);groupRefs.current[pending[0]]?.scrollIntoView({behavior:"smooth",block:"start"});return}
    onConfirm({productId:product.id,name:product.name,unitPrice,modifiers,imageUrl:product.imageUrl});
  };
  return(
    <Modal title={product.name} size="md" onClose={onClose} closeLabel="Cerrar opciones del plato" className="cmd-combo cmd-options">
      <ModalBody className="cmd-combo-body">
        {plainText(product.description)&&<div className="cmd-combo-intro"><p className="modal-description">{plainText(product.description)}</p></div>}
        {config.isLoading?(
          <ComboConfiguratorSkeleton/>
        ):config.isError?(
          <ErrorState title="No pudimos cargar las opciones" text={config.error.message} onRetry={()=>config.refetch()} retrying={config.isFetching}/>
        ):!groups.length?(
          <EmptyState icon="dish" title="Este plato ya no tiene opciones" text="Agrégalo tal cual: sus opciones se quitaron en Carta y productos."/>
        ):groups.map(group=>{
          const picked=selected[group.id]??[];
          const minimum=modifierMinimum(group);
          const optional=minimum===0;
          const ready=optional?picked.length>0:picked.length>=minimum;
          const single=group.maxSelections===1;
          const full=!single&&picked.length>=group.maxSelections;
          const hasError=invalid.includes(group.id);
          const ruleLabel=optional
            ?`Opcional · hasta ${group.maxSelections}`
            :`Obligatorio · elige ${minimum}${group.maxSelections>minimum?` a ${group.maxSelections}`:""}`;
          return(
            <section className={"cmd-combo-group"+(hasError?" invalid":ready?" is-ready":"")} key={group.id} ref={node=>{groupRefs.current[group.id]=node}} aria-labelledby={`cmd-modifier-${group.id}`}>
              <header>
                <div className="cmd-combo-group-heading">
                  <IconTile name="checklist" tone={hasError?"danger":"primary"} size="sm"/>
                  <div className="cmd-combo-group-copy">
                    <h3 id={`cmd-modifier-${group.id}`}>{group.name}</h3>
                    <small>{ruleLabel}</small>
                  </div>
                </div>
                <span className={`cmd-combo-progress${optional&&!picked.length?" optional":ready?" ready":""}`}>
                  {optional?(picked.length?`${picked.length} de ${group.maxSelections}`:"Opcional"):ready?<><Icon name="check" size={14}/>Listo</>:<>{picked.length} de {minimum}</>}
                </span>
              </header>
              <div className="cmd-combo-options" role={single?"radiogroup":"group"} aria-labelledby={`cmd-modifier-${group.id}`}>
                {group.options.map(option=>{
                  const on=picked.includes(option.id);
                  const surcharge=Number(option.surcharge)||0;
                  return(
                    <button type="button" key={option.id} className="cmd-combo-option" role={single?"radio":undefined} aria-checked={single?on:undefined} aria-pressed={single?undefined:on} data-picked={on} disabled={full&&!on} onClick={()=>toggle(group,option.id)}>
                      <span className="cmd-combo-check" aria-hidden="true">{on&&<Icon name="check" size={14}/>}</span>
                      <span className="cmd-combo-option-copy"><span className="cmd-combo-option-title"><b>{option.name}</b></span></span>
                      <span className={`cmd-combo-option-price${surcharge>0?"":" is-included"}`}>{surcharge>0?`+ ${money(surcharge)}`:"Incluido"}</span>
                    </button>
                  );
                })}
              </div>
              {hasError&&<p className="cmd-combo-error" role="alert"><Icon name="alert" size={14}/>Elige una opción de {group.name} para continuar</p>}
            </section>
          );
        })}
      </ModalBody>
      <ModalFooter className="cmd-combo-foot">
        <div className="cmd-combo-total">
          <small>Total del plato</small>
          <strong>{config.isLoading?<Skeleton width="var(--size-72)" height="var(--size-18)"/>:money(unitPrice)}</strong>
          {!config.isLoading&&extrasTotal>0&&<span className="cmd-combo-foot-hint">Incluye + {money(extrasTotal)} en extras</span>}
        </div>
        <Button icon={editing?"check":"plus"} disabled={config.isLoading||config.isError} onClick={confirm}>{editing?"Guardar":"Agregar"}</Button>
      </ModalFooter>
    </Modal>
  );
}

function ComboItem({combo,qty,money,onConfigure,onPreview,disabled=false}:{combo:ComboSummary;qty:number;money:Money;onConfigure:()=>void;onPreview:()=>void;disabled?:boolean}){
  return(
    <li className="cmd-combo-card">
      <button type="button" className={"cmd-item cmd-item-combo"+(qty>0?" picked":"")} disabled={disabled} onClick={onConfigure} aria-label={`Elegir opciones de ${combo.name}${qty>0?`, llevas ${qty}`:""}`}>
        <span className="cmd-item-visual" aria-hidden="true"><Icon name="combo" size={32}/>{combo.imageUrl&&<img className="cmd-item-thumb" src={combo.imageUrl} alt="" loading="lazy" onError={event=>{event.currentTarget.hidden=true}}/>}</span>
        <span className="cmd-item-copy">
          <strong>{combo.name}</strong>
          <small className="cmd-item-description">{combo.groupCount} {combo.groupCount===1?"elección":"elecciones"}</small>
          <span className="cmd-item-foot">
            <span className="cmd-item-price">desde {money(combo.price)}</span>
            <span className="cmd-item-action choose" aria-hidden="true"><Icon name="checklist" size={18}/>Elegir{qty>0&&<b className="cmd-item-count">{qty}</b>}</span>
          </span>
        </span>
      </button>
      <IconButton icon="eye" label={`Ver detalle de ${combo.name}`} aria-haspopup="dialog" className="cmd-item-preview" onClick={onPreview}/>
    </li>
  );
}

/**
 * Tarjeta vertical del plato: foto arriba, nombre, descripción breve, precio y acción.
 * «+ Agregar» pasa a contador cuando el plato simple ya tiene línea propia en la comanda;
 * los platos con opciones siempre abren su hoja con «Elegir».
 */
function MenuItem({p,qty,lineQty=0,reserved=0,money,onPick,onSetQty,onPreview,disabled=false}:{p:CatalogProduct;qty:number;lineQty?:number;reserved?:number;money:Money;onPick:(p:CatalogProduct)=>void;onSetQty?:(p:CatalogProduct,qty:number)=>void;onPreview:()=>void;disabled?:boolean}){
  const availability=p.availabilityStatus??"available";
  const unavailable=availability==="sold_out"||availability==="unavailable";
  const stockMax=typeof p.remaining==="number"&&Number.isFinite(p.remaining)?Math.max(0,Math.floor(p.remaining+reserved)):undefined;
  const atLimit=stockMax!==undefined&&qty>=stockMax;
  const label=unavailable?`${p.name}, no disponible`:p.hasModifiers?`Elegir opciones de ${p.name}${qty>0?`, llevas ${qty}`:""}`:qty>0?`Agregar otro ${p.name}, llevas ${qty}`:`Agregar ${p.name}`;
  const description=plainText(p.description);
  const stepper=!p.hasModifiers&&lineQty>0&&Boolean(onSetQty);
  const badge=availability==="low"?{tone:"low",text:p.remaining!==null&&p.remaining!==undefined?`Quedan ${p.remaining}`:"Pocas unidades"}
    :availability==="sold_out"?{tone:"blocked",text:"Agotado"}
    :availability==="unavailable"?{tone:"blocked",text:"Fuera de horario"}
    :typeof p.remaining==="number"&&Number.isFinite(p.remaining)?{tone:"available",text:`Quedan ${p.remaining}`}:null;
  const visual=<><Icon name="dish" size={32}/>{p.imageUrl&&<img className="cmd-item-thumb" src={p.imageUrl} alt="" loading="lazy" onError={event=>{event.currentTarget.hidden=true}}/>}</>;
  return(
    <li>
      <article className={"cmd-item"+(qty>0?" picked":"")+(unavailable?" unavailable":"")} aria-label={p.name}>
        <div className="cmd-item-media">
          <span className="cmd-item-visual" aria-hidden="true">{visual}</span>
          {badge&&<small className={"cmd-item-badge "+badge.tone}>{badge.text}</small>}
          <IconButton icon="eye" label={`Ver detalle de ${p.name}`} aria-haspopup="dialog" className="cmd-item-preview" onClick={onPreview}/>
        </div>
        <div className="cmd-item-copy">
          <strong>{p.name}</strong>
          {description&&<p className="cmd-item-description">{description}</p>}
          <div className="cmd-item-foot">
            <span className="cmd-item-price">{money(p.price)}</span>
            {stepper?(
              // Sin tope informado no hay máximo; con tope, el + solo suma lo que queda por vender.
              // Agotado o fuera de horario bloquea aumentar, pero deja reducir o quitar lo elegido.
              <NumberStepper appearance="soft" value={lineQty} min={1} max={unavailable?lineQty:stockMax===undefined?undefined:lineQty+Math.max(0,stockMax-qty)} label={p.name} disabled={disabled} onChange={next=>onSetQty?.(p,next)} onRemove={()=>onSetQty?.(p,0)}/>
            ):(
              <button type="button" className={"cmd-item-action"+(p.hasModifiers?" choose":"")} disabled={disabled||unavailable||atLimit} aria-label={label} onClick={()=>onPick(p)}>
                <Icon name={p.hasModifiers?"checklist":"plus"} size={18}/>{p.hasModifiers?"Elegir":"Agregar"}{p.hasModifiers&&qty>0&&<b className="cmd-item-count">{qty}</b>}
              </button>
            )}
          </div>
        </div>
      </article>
    </li>
  );
}

/** Tarjetas en carga con la misma geometría vertical que la carta. */
function MenuRows({n}:{n:number}){
  return(
    <ul className="cmd-list" aria-hidden="true">
      {Array.from({length:n},(_,i)=>(
        <li className="cmd-item cmd-item-skeleton" key={i}>
          <Skeleton className="cmd-item-visual" width="100%" height="auto" radius="0"/>
          <span className="cmd-item-copy">
            <Skeleton width={i%3===0?"72%":"58%"} height="var(--size-14)"/>
            <Skeleton width="88%" height="var(--size-12)"/>
            <span className="cmd-item-foot"><Skeleton width="var(--size-56)" height="var(--size-14)"/><Skeleton width="var(--size-104)" height="var(--size-44)" radius="var(--radius-pill)"/></span>
          </span>
        </li>
      ))}
    </ul>
  );
}

/** Opciones del menú en carga: tarjetas de grupo con encabezado y filas seleccionables. */
function ComboConfiguratorSkeleton(){
  return(
    <div className="cmd-combo-skeleton" role="status" aria-label="Cargando opciones del menú">
      {Array.from({length:2},(_,group)=>(
        <section className="cmd-combo-group" key={group} aria-hidden="true">
          <header>
            <div className="cmd-combo-group-heading">
              <Skeleton width="var(--size-28)" height="var(--size-28)" radius="var(--radius-tile)"/>
              <div className="cmd-combo-group-copy"><Skeleton width="var(--size-138)" height="var(--size-14)"/><Skeleton width="var(--size-92)" height="var(--size-10)"/></div>
            </div>
            <Skeleton width="var(--size-56)" height="var(--size-22)" radius="var(--radius-pill)"/>
          </header>
          <div className="cmd-combo-skeleton-rows">
            {Array.from({length:3},(_,option)=><Skeleton key={option} height="var(--size-44)" radius="var(--radius-control)"/>)}
          </div>
        </section>
      ))}
    </div>
  );
}
