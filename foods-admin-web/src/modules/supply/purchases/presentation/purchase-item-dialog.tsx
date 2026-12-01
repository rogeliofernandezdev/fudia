"use client";
import {Dialog} from "@/design-system/dialog";
import {type FormEvent,useDeferredValue,useEffect,useRef,useState} from "react";
import {useInfiniteQuery,useQuery,useQueryClient} from "@tanstack/react-query";
import {useForm,useWatch} from "react-hook-form";
import {Button,EmptyState,ErrorState,FormField,Icon,Input,Skeleton,Status,ModalHeader,ModalFooter} from "@/design-system";
import {useSession} from "@/providers/session-context";
import {formatRegionalNumber} from "@/shared/i18n/regional-format";
import {purchaseInventoryItemResolver} from "../domain/purchase-schema";
import {linkableControlLabel} from "../domain/linkable-product";
import type {AssignableItem,LinkableProduct,PurchaseInventoryItemDraft,PurchaseInventoryOption} from "../domain/types";
import {assignInventoryItem,listAssignableItems,listLinkableProducts,listPurchaseInventory} from "../infrastructure/purchases-api";
import {PurchaseUnitField} from "./purchase-unit-field";
import {PurchaseCategoryField} from "./purchase-category-field";
import {PurchasePresentationsField} from "./purchase-presentations-field";

/** Buscar es la vista inicial; crear y vincular son salidas explícitas desde la búsqueda. */
type View={kind:"search"}|{kind:"create"}|{kind:"link";product:LinkableProduct};

const blankDraft:PurchaseInventoryItemDraft={
  mode:"new_product",
  productId:"",
  categoryId:"",
  name:"",
  price:"",
  unit:"",
  presentationType:"unit",
  unitsPerPresentation:"1",
  minimumStock:"0",
  optimalStock:"",
};

export function PurchaseItemDialog({
  currencySymbol,busy,close,choose,save,
}:{
  currencySymbol:string;
  busy:boolean;
  close:()=>void;
  choose:(item:PurchaseInventoryOption)=>void;
  save:(draft:PurchaseInventoryItemDraft)=>Promise<void>;
}){
  const{location,organization,modules}=useSession();
  const usesRecipes=Boolean(modules?.recetas);
  const[view,setView]=useState<View>({kind:"search"});
  const[search,setSearch]=useState("");
  const deferredSearch=useDeferredValue(search.trim());
  const[catalogBusy,setCatalogBusy]=useState(false);
  const submitting=useRef(false);
  const searching=view.kind==="search";
  const linkSearch=deferredSearch.length>=2;

  // La lista crece por páginas con el scroll; la búsqueda escrita acota el servidor.
  const items=useInfiniteQuery({
    queryKey:["purchase-item-picker",organization?.id,deferredSearch],
    queryFn:({pageParam})=>listPurchaseInventory(deferredSearch,pageParam),
    initialPageParam:1,
    getNextPageParam:(last,all)=>all.length*last.pageSize<last.total?all.length+1:undefined,
    enabled:searching,
    staleTime:10000,
  });
  const existing=items.data?.pages.flatMap(page=>page.items)??[];
  const resultsRef=useRef<HTMLDivElement>(null);
  const moreRef=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const node=moreRef.current;
    if(!node||typeof IntersectionObserver==="undefined")return;
    const observer=new IntersectionObserver(entries=>{
      if(entries.some(entry=>entry.isIntersecting)&&items.hasNextPage&&!items.isFetchingNextPage)void items.fetchNextPage();
    },{root:resultsRef.current,rootMargin:"0px 0px 240px 0px"});
    observer.observe(node);
    return()=>observer.disconnect();
  },[items]);
  // Artículos de la empresa que este local aún no usa: se agregan, no se duplican.
  const assignable=useQuery({
    queryKey:["purchase-assignable-items",organization?.id,location?.id,deferredSearch],
    queryFn:()=>listAssignableItems(deferredSearch),
    enabled:searching&&linkSearch,
    staleTime:10000,
  });
  const queryClient=useQueryClient();
  const[assigning,setAssigning]=useState("");
  const[assignError,setAssignError]=useState("");
  const linkable=useQuery({
    queryKey:["purchase-linkable-products",organization?.id,deferredSearch],
    queryFn:()=>listLinkableProducts(deferredSearch),
    enabled:searching&&linkSearch,
    staleTime:10000,
  });
  // Sin Recetas casi todo se compra para revender; con Recetas lo habitual es un insumo.
  const{control,register,handleSubmit,setValue,setError,reset,formState:{errors,isSubmitted,isSubmitting}}=useForm<PurchaseInventoryItemDraft>({
    defaultValues:{...blankDraft,mode:usesRecipes?"new_ingredient":"new_product"},
    resolver:purchaseInventoryItemResolver,
    mode:"onSubmit",
    reValidateMode:"onChange",
  });
  const mode=useWatch({control,name:"mode"});
  const categoryId=useWatch({control,name:"categoryId"})??"";
  const unit=useWatch({control,name:"unit"})??"";
  const unitName=useWatch({control,name:"unitName"});
  const presentations=useWatch({control,name:"presentations"})??[];
  const locked=busy||isSubmitting;
  const validationMessage=Object.values(errors).find(error=>typeof error?.message==="string")?.message;

  async function submit(){
    if(searching||busy||catalogBusy||submitting.current)return;
    // Lock before asynchronous validation; await the request before allowing a retry.
    submitting.current=true;
    try{await handleSubmit(draft=>save(draft))()}
    catch(error){
      if(error&&typeof error==="object"&&"code" in error&&error.code==="inventory_item_name_taken"){
        setError("name",{type:"server",message:"Ya existe un artículo o producto con ese nombre. Búscalo y selecciónalo en lugar de crear uno nuevo."},{shouldFocus:true});
      }
    }
    finally{submitting.current=false}
  }

  async function addFromCompany(item:AssignableItem){
    if(assigning)return;
    setAssigning(item.inventoryItemId);setAssignError("");
    try{
      await assignInventoryItem(item.inventoryItemId);
      for(const key of ["purchase-item-picker","purchase-assignable-items","purchase-inventory","inventory","inventory-products"])void queryClient.invalidateQueries({queryKey:[key]});
      const added=(await listPurchaseInventory(item.name)).items.find(option=>option.id===item.inventoryItemId);
      if(added)choose(added);
      else setAssignError("Agregamos "+item.name+" a este local. Búscalo de nuevo para elegirlo.");
    }catch(error){
      setAssignError(error instanceof Error?error.message:"No pudimos agregar el artículo a este local.");
    }finally{setAssigning("")}
  }

  function startCreate(){
    reset({...blankDraft,mode:usesRecipes?"new_ingredient":"new_product",name:search.trim()});
    setView({kind:"create"});
  }
  function startLink(product:LinkableProduct){
    reset({...blankDraft,mode:"link_product",productId:product.productId,name:product.name});
    setView({kind:"link",product});
  }
  function setSold(sold:boolean){
    setValue("mode",sold?"new_product":"new_ingredient",{shouldDirty:true,shouldValidate:isSubmitted});
    if(!sold){
      setValue("categoryId","",{shouldDirty:true});
      setValue("price","",{shouldDirty:true});
    }
  }

  const linkableItems=linkSearch?linkable.data?.items??[]:[];
  const assignableItems=linkSearch?assignable.data?.items??[]:[];
  const nothingFound=!items.isLoading&&!items.isError&&!existing.length&&(!linkSearch||(!linkable.isLoading&&!linkable.isError&&!linkableItems.length&&!assignable.isLoading&&!assignable.isError&&!assignableItems.length));

  const integerInput={type:"text" as const,inputMode:"numeric" as const,pattern:"[0-9]*",autoComplete:"off",onInput:(event:FormEvent<HTMLInputElement>)=>{const clean=event.currentTarget.value.replace(/[^0-9]/g,"");if(clean!==event.currentTarget.value)event.currentTarget.value=clean;}};
  const stockFields=<><section className="purchase-item-section">
    <div className="purchase-section-title"><span><Icon name="box" size={18}/></span><div><b>Unidad y presentación</b><small>Cómo se almacena y cómo se compra.</small></div></div>
    <div className="form-grid">
      <PurchaseUnitField value={unit} onChange={value=>{setValue("unit",value,{shouldDirty:true,shouldValidate:isSubmitted});setValue("unitCountable",undefined);setValue("unitName",undefined);setValue("presentations",[],{shouldDirty:true})}} error={errors.unit?.message} help={usesRecipes?"Elige la unidad que usas para medir este insumo en tus recetas.":undefined} disabled={locked||catalogBusy} onBusyChange={setCatalogBusy}/>
    </div>
    <PurchasePresentationsField unit={unit} value={presentations} disabled={locked} onBusyChange={setCatalogBusy} error={errors.presentations?.message??errors.unitsPerPresentation?.message} onUnitRuleChange={rule=>{setValue("unitCountable",rule.countable);setValue("unitName",rule.unitName)}} onChange={rows=>{
      setValue("presentations",rows,{shouldDirty:true,shouldValidate:isSubmitted});
      const preferred=rows.find(row=>row.isDefault)??rows[0];
      setValue("presentationType",preferred?.presentationType??"unit",{shouldDirty:true});
      setValue("unitsPerPresentation",preferred?.unitsPerPresentation??"1",{shouldDirty:true});
    }}/>
  </section>
  <section className="purchase-item-section">
    <div className="purchase-section-title"><span><Icon name="stock" size={18}/></span><div><b>Niveles de stock del local</b><small>{location?.name??"Local activo"}{unitName?` · Cantidades en ${unitName.toLowerCase()}`:""}</small></div></div>
    <div className="form-grid">
      <FormField label="Stock mínimo" icon="box" className="numeric-value" optional error={errors.minimumStock?.message} help="Nivel para avisarte que queda poco stock."><Input {...integerInput} placeholder="0" disabled={locked} {...register("minimumStock")}/></FormField>
      <FormField label="Stock óptimo" icon="box" className="numeric-value" optional error={errors.optimalStock?.message} help="Meta al reponer, al menos igual al mínimo. Vacío: usa el mínimo."><Input {...integerInput} placeholder="Igual al mínimo" disabled={locked} {...register("optimalStock")}/></FormField>
    </div>
  </section></>;

  return <div className="modal-backdrop modal-overlay-in" role="presentation">
    <Dialog onResponseClose={close} className="crud-modal purchase-item-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="purchase-item-title" aria-busy={locked}>

      <ModalHeader title={view.kind==="create"?"Nuevo artículo":view.kind==="link"?"Controlar con inventario":"Agregar artículo"} titleId="purchase-item-title" onClose={close} busy={locked||catalogBusy} closeLabel="Cerrar"/>

      <form autoComplete="off" onSubmit={event=>event.preventDefault()} noValidate>
        <div className="purchase-item-body" inert={busy}>
          {view.kind==="search"?<section className="purchase-item-section purchase-existing-section">
            <label className="purchase-existing-search">Buscar artículo
              <span className="ds-input-shell purchase-existing-search-control"><Icon name="search" size={16}/><Input autoFocus value={search} onChange={event=>setSearch(event.target.value)} placeholder="Escribe el nombre del producto o insumo"/></span>
            </label>

            {items.isLoading?<div className="purchase-item-results" role="status" aria-busy="true" aria-label="Cargando artículos">{Array.from({length:4},(_,index)=><Skeleton key={index}/>)}</div>
            :items.isError?<ErrorState title="No pudimos cargar los artículos" text={items.error.message} onRetry={()=>void items.refetch()}/>
            :nothingFound?<EmptyState
              icon="search"
              title={deferredSearch?"No encontramos ese artículo":"No hay artículos disponibles"}
              text={deferredSearch?"Créalo ahora y quedará agregado a la orden.":"Crea el primer artículo para abastecimiento."}
              action={<Button type="button" kind="secondary" icon="plus" onClick={startCreate}>Crear artículo nuevo</Button>}
            />:<>
              {existing.length>0&&<div className="purchase-result-list" aria-label="Artículos de inventario" ref={resultsRef}>
                {existing.map(item=>{const stock=Number(item.quantity??0);return <button type="button" className="purchase-result" key={item.id} onClick={()=>choose(item)}>
                  <span className="purchase-result-copy"><b>{item.name}</b><small>{item.kind==="ingredient"?"Insumo":"Se vende"} · {item.unitName??item.unit}</small></span>
                  {stock>0?<span className="purchase-result-stock">{formatRegionalNumber(stock,location?.country,{maximumFractionDigits:3})} {item.unitName??item.unit}</span>:<Status tone="gray">Agotado</Status>}
                  <Icon name="chevron" size={16}/>
                </button>})}
                {items.hasNextPage&&<div className="purchase-result-sentinel" aria-hidden="true" ref={moreRef}/>}
                {items.isFetchingNextPage&&<Skeleton/>}
                {items.hasNextPage&&!items.isFetchingNextPage&&<Button type="button" kind="secondary" className="purchase-load-more" onClick={()=>void items.fetchNextPage()}>Cargar más artículos</Button>}
              </div>}
              {linkSearch&&(assignable.isLoading?<div className="purchase-item-results" role="status" aria-busy="true" aria-label="Buscando en otros locales"><Skeleton/></div>
              :assignable.isError?<div className="purchase-validation" role="alert"><Icon name="alert" size={16}/>{assignable.error.message}<Button type="button" kind="secondary" icon="refresh" onClick={()=>void assignable.refetch()}>Reintentar</Button></div>
              :assignableItems.length>0&&<div className="purchase-linkable-group">
                <p className="purchase-linkable-title">En otros locales</p>
                <div className="purchase-result-list" aria-label="Artículos de otros locales">
                  {assignableItems.map(item=><button type="button" className="purchase-result" key={item.inventoryItemId} disabled={Boolean(assigning)} aria-busy={assigning===item.inventoryItemId} onClick={()=>void addFromCompany(item)}>
                    <span className="purchase-result-copy"><b>{item.name}</b><small>{item.inactiveHere?"Desactivado en este local":item.locations.length?"Lo usa "+item.locations.join(", "):"Sin local asignado"} · {item.unitName}</small></span>
                    <span className="purchase-result-action">{assigning===item.inventoryItemId?"Agregando…":item.inactiveHere?"Reactivar":"Agregar"}</span>
                    <Icon name="chevron" size={16}/>
                  </button>)}
                </div>
                {assignError&&<p className="field-error" role="alert">{assignError}</p>}
              </div>)}
              {linkSearch&&(linkable.isLoading?<div className="purchase-item-results" role="status" aria-busy="true" aria-label="Buscando en la carta"><Skeleton/></div>
              :linkable.isError?<div className="purchase-validation" role="alert"><Icon name="alert" size={16}/>{linkable.error.message}<Button type="button" kind="secondary" icon="refresh" onClick={()=>void linkable.refetch()}>Reintentar</Button></div>
              :linkableItems.length>0&&<div className="purchase-linkable-group">
                <p className="purchase-linkable-title">En tu carta, sin inventario</p>
                <div className="purchase-result-list" aria-label="Productos de la carta sin inventario">
                  {linkableItems.map(product=><button type="button" className="purchase-result" key={product.productId} onClick={()=>startLink(product)}>
                    <span className="purchase-result-copy"><b>{product.name}</b><small>{linkableControlLabel(product)}{product.categoryName?" · "+product.categoryName:""}</small></span>
                    <span className="purchase-result-action">Vincular</span>
                    <Icon name="chevron" size={16}/>
                  </button>)}
                </div>
              </div>)}
              <button type="button" className="purchase-add-row" onClick={startCreate}><Icon name="plus" size={18}/>Crear artículo nuevo</button>
            </>}
          </section>:view.kind==="create"?<>
            <section className="purchase-item-section">
              <div className="form-grid">
                <label className="span-2">Nombre<Input autoFocus autoComplete="off" maxLength={160} {...register("name")} placeholder="Ej. Inca Kola 500 ml o Carne de res" aria-invalid={Boolean(errors.name)}/>{errors.name?.message&&<small className="field-error">{errors.name.message}</small>}</label>
                <label className="switch-row compact span-2"><input type="checkbox" checked={mode==="new_product"} disabled={locked} onChange={event=>setSold(event.target.checked)}/><span/><b>Se vende a clientes<small>{mode==="new_product"?"Aparecerá en la carta y su disponibilidad saldrá del stock.":"Queda como insumo: no aparece en la carta."}</small></b></label>
                {mode==="new_product"&&<>
                  <PurchaseCategoryField value={categoryId} onChange={value=>setValue("categoryId",value,{shouldDirty:true,shouldValidate:isSubmitted})} error={errors.categoryId?.message} disabled={busy} onBusyChange={setCatalogBusy}/>
                  <label>Precio de venta<div className="money-input"><span>{currencySymbol}</span><Input inputMode="decimal" {...register("price")} placeholder="0.00" aria-invalid={Boolean(errors.price)}/></div>{errors.price?.message&&<small className="field-error">{errors.price.message}</small>}</label>
                </>}
              </div>
            </section>
            {stockFields}
            <div className="purchase-item-zero-note"><Icon name="lock" size={16}/><p><b>Stock inicial: 0</b>El stock cambia únicamente al confirmar una recepción.{usesRecipes?" Todo artículo puede usarse como ingrediente en Recetas.":""}</p></div>
          </>:<>
            <section className="purchase-item-section purchase-link-summary">
              <span className="purchase-existing-icon"><Icon name="dish" size={18}/></span>
              <div><b>{view.product.name}</b><small>{linkableControlLabel(view.product)}{view.product.categoryName?" · "+view.product.categoryName:""}</small></div>
            </section>
            <div className="purchase-item-zero-note"><Icon name="lock" size={16}/><p><b>Conserva nombre, precio, categoría e historial</b>Desde ahora su stock se llevará con Compras e Inventario y empieza en 0: aparecerá «Agotado» hasta que confirmes una recepción o registres una entrada en Inventario.</p></div>
            {stockFields}
          </>}
        </div>
        <ModalFooter>
          {!searching&&typeof validationMessage==="string"&&<div className="purchase-validation" role="alert"><Icon name="alert" size={16}/>{validationMessage}</div>}
          {searching
            ?<Button type="button" action="cancel" onClick={close} disabled={locked}>Cancelar</Button>
            :<Button type="button" action="back" onClick={()=>setView({kind:"search"})} disabled={locked||catalogBusy}>Volver</Button>}
          {!searching&&<Button type="button" onClick={()=>void submit()} disabled={locked||catalogBusy} loading={locked}>{locked?"Guardando…":view.kind==="link"?"Vincular y agregar":"Crear y agregar"}</Button>}
        </ModalFooter>
      </form>
    </Dialog>
  </div>;
}
