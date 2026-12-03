"use client";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {DataTable} from "@/design-system/data-table";
import {Dialog} from "@/design-system/dialog";
import "./recipes.css";
import dynamic from "next/dynamic";
import {useState} from "react";
import {keepPreviousData,useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Skeleton} from "@/design-system/skeleton";
import {createLookupSelectStyles} from "@/design-system/search-select-styles";
import {Button,ChoiceGroup,ConfirmDialog,Pagination,SearchField,EmptyState,ErrorState,FieldLabel,Icon,InlineNotice,Input,Select,PageHeader,RowActionButton,Status,Tag,Textarea,Tooltip,ModalHeader,ModalFooter,ModalForm} from "@/design-system";
import {compatibleMeasurementUnits,convertMeasurementQuantity,suggestedRecipeUnit} from "@/shared/units/measurement-unit";
import {stockStatus} from "@/shared/stock-status";
import {useFeedback,useMoney,useSession} from "@/providers";
import {isPermissionError,missingPermissionLabel} from "@/shared/api/client";
import {evaluateDraftRecipeCapacity} from "../domain/recipe-capacity";
import {
 getRecipe,
 getRecipeProductAvailability,
 listRecipeInventory,
 listRecipeProducts,
 listRecipes,
 listRecipeUnits,
 saveRecipe,
 type RecipeConsumptionMode,
 type RecipeDraft,
 type RecipeSummary,
} from "../infrastructure/recipes-api";

const empty=(productId=""):RecipeDraft=>({productId,yieldQuantity:"1",consumptionMode:"on_sale",notes:"",active:true,items:[]});
const RecipeCostPanel=dynamic(()=>import("./recipe-cost-panel").then(module=>module.RecipeCostPanel),{loading:()=><Skeleton height="var(--size-64)"/>});
const wasteHint="Porcentaje que se pierde al limpiar o preparar el insumo. El inventario descuenta cantidad ÷ (1 − merma %).";
// El API devuelve números DECIMAL como texto con escala fija («0.0000»);
// al editar se muestran sin ceros de relleno (0, 0.04, 2) para que el campo
// no parezca una cifra de precisión. El guardado vuelve a enviar el texto tal cual.
const trimDecimal=(value:string)=>{const n=Number(value);return value.trim()!==""&&Number.isFinite(n)?String(n):value};
// The async autocomplete (react-select + emotion) only lives inside the recipe modal:
// load it on demand and keep the generic signature for typed options.
const AsyncSelect=dynamic(()=>import("react-select/async"),{ssr:false,loading:()=><Skeleton height="var(--control-height)"/>}) as unknown as typeof import("react-select/async").default;

type RecipeLookupOption={label:string;value:string;unit?:string;stockQuantity?:string;minimumStock?:string};
const recipeLookupSelectStyles=createLookupSelectStyles<RecipeLookupOption>({
 dropdownIndicator:base=>({...base,color:"var(--ink-500)",padding:"0 var(--space-2)","&:hover":{color:"var(--primary-700)"}}),
 clearIndicator:base=>({...base,color:"var(--ink-400)",padding:"0 var(--space-1-5)","&:hover":{color:"var(--danger-600)"}}),
 loadingMessage:base=>({...base,color:"var(--ink-500)",fontSize:"var(--font-size-label)"}),
});
async function loadRecipeProductOptions(q:string):Promise<RecipeLookupOption[]>{
 const search=q.trim();
 if(search.length>0&&search.length<3)return [];
 const response=await listRecipeProducts(search);
 return response.items
  .filter(product=>product.quantityControl!=="inventory")
  .map(product=>({value:product.id,label:product.name}));
}
async function loadRecipeIngredientOptions(q:string):Promise<RecipeLookupOption[]>{
 const search=q.trim();
 if(search.length>0&&search.length<3)return [];
 const response=await listRecipeInventory(search);
 return response.items.map(item=>({value:item.id,label:item.name,unit:item.unit,stockQuantity:item.quantity,minimumStock:item.minimumStock}));
}

export function RecipesPage(){
 const money=useMoney();
 const qc=useQueryClient();
 const{notify}=useFeedback();
 const{can,organization,location}=useSession();
 const[q,setQ]=useState("");
 const debouncedQ=useDebouncedValue(q);
 const[page,setPage]=useState(1);
 const[size,setSize]=useState(10);
 const[draft,setDraft]=useState<RecipeDraft|null>(null);
 const[editingProductId,setEditingProductId]=useState("");
 const[loadingId,setLoadingId]=useState("");
 const[attempted,setAttempted]=useState(false);
 const[statusTarget,setStatusTarget]=useState<RecipeSummary|null>(null);
 const[productOption,setProductOption]=useState<RecipeLookupOption|null>(null);
 const[ingredientOptions,setIngredientOptions]=useState<Record<string,RecipeLookupOption>>({});
 const canManage=can("recipes.manage");

 // Paginado en el servidor (el API corta en 100) y con la búsqueda en pausa de 300 ms:
 // una receta 101 sigue apareciendo y escribir no lanza una petición por tecla.
 const recipes=useQuery({queryKey:["recipes",organization?.id,location?.id,debouncedQ,page,size],queryFn:()=>listRecipes({q:debouncedQ,page,pageSize:size}),placeholderData:keepPreviousData});
 const ingredientDefaults=useQuery({queryKey:["recipe-inventory-options","initial"],queryFn:()=>listRecipeInventory(""),enabled:Boolean(draft)});
 const unitCatalog=useQuery({queryKey:["recipe-units",organization?.id],queryFn:listRecipeUnits,enabled:Boolean(draft),staleTime:30000});
 const productAvailability=useQuery({
  queryKey:["recipe-product-availability",organization?.id,location?.id,draft?.productId],
  queryFn:()=>getRecipeProductAvailability(draft?.productId??""),
  enabled:Boolean(draft?.productId),
  staleTime:0,
 });
 const units=unitCatalog.data?.items??[];
 // Sin «Ver inventario» no se puede listar ni buscar insumos: se explica qué falta y no se ofrece reintentar.
 const ingredientsForbidden=isPermissionError(ingredientDefaults.error);
 // Los insumos salen de GET inventory/products, que solo exige «Ver inventario»: se nombra
 // aunque un backend anterior responda el texto genérico.
 const ingredientsPermission=missingPermissionLabel(ingredientDefaults.error)||"Ver inventario";

 const save=useMutation({
  mutationFn:saveRecipe,
  onSuccess:r=>{
   setDraft(null);
   setEditingProductId("");
   setProductOption(null);
   setIngredientOptions({});
   setAttempted(false);
   for(const key of ["recipes","preparations","preparation-recipes","product-availability","products","order-catalog","combos","dashboard"])void qc.invalidateQueries({queryKey:[key]});
   notify({tone:"success",title:"Receta guardada",message:r.productName+" ya usa la configuración de consumo indicada."});
  },
  onError:e=>notify({tone:"danger",title:"No se pudo guardar",message:e.message}),
 });

 const statusChange=useMutation({
  mutationFn:async({productId,active}:{productId:string;active:boolean})=>{
   const recipe=await getRecipe(productId);
   return saveRecipe({
    productId:recipe.productId,
    yieldQuantity:recipe.yieldQuantity,
    consumptionMode:recipe.consumptionMode??"on_sale",
    notes:recipe.notes,
    active,
    items:recipe.items.map(item=>({
     inventoryItemId:item.inventoryItemId,
     quantity:item.consumptionQuantity??item.quantity,
     consumptionUnit:item.consumptionUnit,
     wastePercent:item.wastePercent,
    })),
   });
  },
  onSuccess:(_,variables)=>{
   setStatusTarget(null);
   for(const key of ["recipes","preparations","preparation-recipes","product-availability","products","order-catalog","combos","dashboard"])void qc.invalidateQueries({queryKey:[key]});
   notify({
    tone:"success",
    title:variables.active?"Receta activada":"Receta desactivada",
    message:variables.active?"El consumo automático vuelve a estar activo.":"La receta queda conservada sin consumir insumos automáticamente.",
   });
  },
  onError:e=>notify({tone:"danger",title:"No se pudo cambiar el estado",message:e.message}),
 });

 function openNew(){
  setEditingProductId("");
  setProductOption(null);
  setIngredientOptions({});
  setAttempted(false);
  setDraft(empty());
 }

 async function edit(productId:string){
  setLoadingId(productId);
  setAttempted(false);
  try{
   const r=await getRecipe(productId);
   setEditingProductId(productId);
   setProductOption({value:r.productId,label:r.productName});
   const hydrated=can("inventory.read")&&r.items.length
    ?await Promise.all(r.items.map(async item=>{
     const response=await Promise.resolve(listRecipeInventory(item.name??"")).catch(()=>null);
     const found=response?.items.find(candidate=>candidate.id===item.inventoryItemId);
     return [item.inventoryItemId,{value:item.inventoryItemId,label:item.name??"Insumo",unit:item.unit??"",...(found?{stockQuantity:found.quantity,minimumStock:found.minimumStock}:{})}] as const;
    }))
    :r.items.map(item=>[item.inventoryItemId,{value:item.inventoryItemId,label:item.name??"Insumo",unit:item.unit??""}] as const);
   setIngredientOptions(Object.fromEntries(hydrated));
   setDraft({
    productId:r.productId,
    yieldQuantity:trimDecimal(r.yieldQuantity),
    consumptionMode:r.consumptionMode??"on_sale",
    notes:r.notes,
    active:r.active,
    items:r.items.map(i=>({inventoryItemId:i.inventoryItemId,quantity:trimDecimal(i.consumptionQuantity??i.quantity),consumptionUnit:i.consumptionUnit??i.unit,wastePercent:trimDecimal(i.wastePercent)})),
   });
  }catch(e){
   notify({tone:"danger",title:"No se pudo cargar la receta",message:e instanceof Error?e.message:"Inténtalo nuevamente."});
  }finally{
   setLoadingId("");
  }
 }

 function resetRecipe(){
  setDraft(null);
  setEditingProductId("");
  setProductOption(null);
  setIngredientOptions({});
  setAttempted(false);
 }

 function closeRecipe(){if(!save.isPending)resetRecipe()}

 function addIngredient(){
  if(!draft||draft.items.some(item=>!item.inventoryItemId))return;
  setDraft({...draft,items:[...draft.items,{inventoryItemId:"",quantity:"1",wastePercent:"0"}]});
 }

 function submit(event:React.FormEvent){
  event.preventDefault();
  if(!draft||unitCatalog.isLoading||unitCatalog.isError||!units.length)return;
  setAttempted(true);
  const ids=draft.items.map(item=>item.inventoryItemId).filter(Boolean);
  const duplicateIngredient=new Set(ids).size!==ids.length;
  const invalidItems=draft.items.some(item=>{
   const quantity=Number(item.quantity);
   const waste=Number(item.wastePercent||0);
   return !item.inventoryItemId||!item.consumptionUnit||!compatibleMeasurementUnits(units,ingredientOptions[item.inventoryItemId]?.unit??"").some(unit=>unit.code===item.consumptionUnit)||!/^\d+(\.\d{1,6})?$/.test(item.quantity)||!Number.isFinite(quantity)||quantity<=0||!Number.isFinite(waste)||waste<0||waste>=100;
  });
  if(!draft.productId||!Number.isFinite(Number(draft.yieldQuantity))||Number(draft.yieldQuantity)<=0||!draft.items.length||invalidItems||duplicateIngredient){
   return;
  }
  save.mutate(draft);
 }

 const items=recipes.data?.items??[];
 // Al desactivar o filtrar, la página actual puede quedar más allá del total: vuelve a la última.
 const lastPage=Math.max(1,Math.ceil((recipes.data?.total??0)/size));
 if(recipes.data&&page>lastPage)setPage(lastPage);
 const selectedAvailability=productAvailability.data??null;
 const pendingTodayPortions=selectedAvailability&&selectedAvailability.quantityControl==="portions"&&selectedAvailability.manualStatus!=="sold_out"&&selectedAvailability.portionQuantity!=null
  ?Math.max(0,selectedAvailability.portionQuantity-selectedAvailability.soldQuantity)
  :0;
 const draftCapacity=draft&&draft.active&&draft.consumptionMode!=="batch"&&draft.items.length>0&&units.length>0
  ?evaluateDraftRecipeCapacity(draft.yieldQuantity,draft.items,ingredientOptions,units)
  :null;
 const draftShortage=draftCapacity?.complete&&pendingTodayPortions>0?draftCapacity.check(pendingTodayPortions):null;

 return <>
  <PageHeader
   title="Recetas"
   description="Define el consumo de insumos de los platos preparados. Inventario y Kárdex continúan operando aunque una receta esté desactivada."
   action={canManage?<Button icon="plus" onClick={openNew}>Nueva receta</Button>:undefined}
  />

  <section className="panel standardized-management">
   <div className="toolbar">
    <SearchField label="Buscar recetas por plato" value={q} onChange={e=>{setQ(e.target.value);setPage(1)}} placeholder="Buscar plato con receta..."/>
   </div>
   {recipes.isLoading?<RecipeListSkeleton/>:recipes.isError?
    <ErrorState title={missingPermissionLabel(recipes.error)?`Falta el permiso «${missingPermissionLabel(recipes.error)}»`:isPermissionError(recipes.error)?"Falta un permiso para ver las recetas":"No pudimos cargar las recetas"} text={recipes.error.message} onRetry={isPermissionError(recipes.error)?undefined:()=>void recipes.refetch()} retrying={recipes.isFetching}/>
   :!items.length&&debouncedQ?
    <EmptyState icon="search" title="Sin coincidencias" text="Ningún plato con receta coincide con la búsqueda."/>
   :!items.length?
    <EmptyState icon="cookingPot" title="Aún no hay recetas" text="Configura una receta para descontar insumos automáticamente al vender un plato preparado." action={canManage?<Button icon="plus" onClick={openNew}>Nueva receta</Button>:undefined}/>
   :<><DataTable label="Listado de recetas" containerClassName="hover-scroll"><thead><tr><th>Producto</th><th>Porciones</th><th>Insumos</th><th>Precio sugerido</th><th>Estado</th><th>Acciones</th></tr></thead><tbody>{items.map((r,i)=><tr className={i%2?"alternate":""} key={r.id}><td><div className="recipe-product-cell"><b>{r.productName}</b>{r.consumptionMode==="batch"&&<Tag>Por lote</Tag>}</div></td><td>{trimDecimal(r.yieldQuantity)}</td><td>{r.itemCount}</td><td>{r.suggestedPrice!=null?<>{money(r.suggestedPrice)}<small>Sin impuestos</small></>:<span className="recipe-read-only">Costo incompleto</span>}</td><td><Status active={r.active}>{r.active?"Activa":"Inactiva"}</Status></td><td>{canManage?<div className="table-actions"><RowActionButton action="edit" label={loadingId===r.productId?"Cargando receta":"Editar receta"} disabled={loadingId===r.productId||statusChange.isPending} onClick={()=>void edit(r.productId)}/><RowActionButton action={r.active?"deactivate":"activate"} stateLabel={`Estado de ${r.productName}`} label={r.active?"Desactivar receta":"Activar receta"} disabled={statusChange.isPending||loadingId===r.productId} onClick={()=>r.active?setStatusTarget(r):statusChange.mutate({productId:r.productId,active:true})}/></div>:<span className="recipe-read-only">Solo lectura</span>}</td></tr>)}</tbody></DataTable><Pagination page={page} size={size} total={recipes.data?.total??0} onPage={setPage} onSize={value=>{setSize(value);setPage(1)}}/></>}
  </section>

  {draft&&<div className="modal-backdrop modal-overlay-in" role="presentation">
   <Dialog onResponseClose={resetRecipe} className="crud-modal recipe-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="recipe-modal-title" aria-busy={save.isPending}>
    <ModalHeader title={editingProductId?"Editar receta":"Configurar receta"} titleId="recipe-modal-title" onClose={closeRecipe} busy={save.isPending} closeLabel="Cerrar"/>

    <ModalForm className="recipe-form" onSubmit={submit} noValidate>
     <div className="recipe-form-body">
      <section className="recipe-main-fields" aria-label="Datos de la receta">
       <label className="recipe-product-field">
        <span>Plato preparado</span>
        <AsyncSelect<RecipeLookupOption,false>
         cacheOptions
         defaultOptions
         inputId="recipe-product"
         instanceId="recipe-product-autocomplete"
         loadOptions={loadRecipeProductOptions}
         value={productOption}
         isDisabled={Boolean(editingProductId)||save.isPending}
         isClearable={!editingProductId}
         isSearchable
         aria-label="Plato preparado"
         aria-invalid={attempted&&!draft.productId}
         placeholder="Buscar plato preparado..."
         loadingMessage={()=>"Buscando platos..."}
         noOptionsMessage={({inputValue})=>inputValue.trim().length>0&&inputValue.trim().length<3?"Escribe al menos 3 caracteres":inputValue.trim()?"No hay coincidencias":"No hay platos preparados disponibles"}
         onChange={option=>{setProductOption(option);setDraft({...draft,productId:option?.value??""})}}
         styles={recipeLookupSelectStyles}
         className={`react-select-container recipe-product-autocomplete${attempted&&!draft.productId?" invalid":""}`}
         classNamePrefix="rs"
         menuPortalTarget={typeof document==="undefined"?undefined:document.body}
         menuPosition="fixed"
        />
        {attempted&&!draft.productId&&<small className="field-error">Busca y selecciona el plato de la receta.</small>}
       </label>

       <label className="recipe-yield-field">
        <FieldLabel hint="Cantidad de porciones o platos que obtienes con los insumos indicados.">Porciones</FieldLabel>
        <Input type="number" min="0.001" step="0.001" inputMode="decimal" value={draft.yieldQuantity} aria-invalid={attempted&&Number(draft.yieldQuantity)<=0} onChange={e=>setDraft({...draft,yieldQuantity:e.target.value})}/>
        {attempted&&Number(draft.yieldQuantity)<=0&&<small className="field-error">Debe ser mayor que cero.</small>}
       </label>

       <div className="recipe-mode-field">
        <span>Consumo de insumos</span>
        <ChoiceGroup
         name="recipe-consumption-mode"
         label="Consumo de insumos"
         value={draft.consumptionMode}
         disabled={save.isPending}
         onChange={e=>setDraft({...draft,consumptionMode:e.target.value as RecipeConsumptionMode})}
         options={[
          {value:"on_sale",label:"Al vender (a la carta)",icon:"orders"},
          {value:"batch",label:"Por lote preparado (Preparaciones)",icon:"flame"},
         ]}
        />
        <small className="recipe-mode-help">
         {draft.consumptionMode==="batch"
          ?"Descuenta los insumos al registrar un lote en Preparaciones. Las ventas descuentan porciones del lote sin volver a descontar insumos."
          :"Descuenta los insumos del inventario automáticamente cada vez que se vende el plato."}
        </small>
       </div>

       <label className="recipe-notes-field">
        <span>Notas <small>Opcional</small></span>
        <Textarea rows={2} maxLength={500} value={draft.notes} onChange={e=>setDraft({...draft,notes:e.target.value})} placeholder="Ej. Preparar por lote y conservar refrigerado."/>
       </label>
      </section>

      <section className="recipe-ingredients">
       <header className="recipe-ingredients-toolbar">
        <div>
         <span className="recipe-section-icon"><Icon name="stock" size={18}/></span>
         <span><b>Insumos de la receta</b><small>Indica la cantidad consumida para las porciones definidas arriba.</small></span>
        </div>
        <Button type="button" kind="secondary" icon="plus" disabled={save.isPending||ingredientsForbidden||draft.items.some(item=>!item.inventoryItemId)} onClick={addIngredient}>Agregar insumo</Button>
       </header>

       {unitCatalog.isLoading?<div className="recipe-inline-state" role="status" aria-label="Cargando unidades de consumo"><Skeleton height="var(--control-height)"/></div>:unitCatalog.isError?<ErrorState title="No pudimos cargar las unidades de consumo" text={unitCatalog.error.message} onRetry={isPermissionError(unitCatalog.error)?undefined:()=>void unitCatalog.refetch()}/>:!units.length?<EmptyState icon="stock" title="No hay unidades de consumo" text="Registra unidades de inventario para configurar la receta."/>:null}
       {ingredientsForbidden?<div className="recipe-inline-state error" role="alert"><Icon name="alert" size={18}/><span><b>{`Falta el permiso «${ingredientsPermission}»`}</b><small>Tu rol no puede ver los insumos. Pide a un administrador que lo agregue a tu rol en Usuarios y roles.</small></span></div>
       :ingredientDefaults.isError&&draft.items.length===0?<div className="recipe-inline-state error"><Icon name="alert" size={18}/><span><b>No pudimos cargar los insumos</b><small>Reintenta la carga o busca un insumo cuando agregues una fila.</small></span><Button kind="secondary" icon="refresh" onClick={()=>ingredientDefaults.refetch()}>Reintentar</Button></div>
       :draft.items.length===0?<div className={attempted?"recipe-inline-state warning":"recipe-inline-state"}><Icon name="stock" size={20}/><span><b>Agrega al menos un insumo</b><small>La receta necesita un insumo con cantidad válida para poder guardarse.</small></span></div>
       :<div className="recipe-ingredients-grid">
        <div className="recipe-ingredients-head"><span>Insumo</span><span>Cantidad y unidad</span><span>Merma %<Tooltip label="Ayuda sobre la merma" content={wasteHint} className="recipe-merma-help"><Icon name="info" size={16}/></Tooltip></span><span>Acción</span></div>
        {draft.items.map((item,index)=>{
         const selected=ingredientOptions[item.inventoryItemId]??null;
         const consumptionUnits=compatibleMeasurementUnits(units,selected?.unit??"");
         const baseUnit=units.find(unit=>unit.code===selected?.unit);
         const consumptionUnit=units.find(unit=>unit.code===item.consumptionUnit);
         const equivalent=convertMeasurementQuantity(item.quantity,consumptionUnit,baseUnit);
         const usedIds=new Set(draft.items.map(source=>source.inventoryItemId).filter(id=>id&&id!==item.inventoryItemId));
         const defaultOptions=(ingredientDefaults.data?.items??[])
          .filter(source=>!usedIds.has(source.id))
          .map(source=>({value:source.id,label:source.name,unit:source.unit,stockQuantity:source.quantity,minimumStock:source.minimumStock}));
         const ingredientInvalid=attempted&&!item.inventoryItemId;
         const quantityInvalid=attempted&&(!/^\d+(\.\d{1,6})?$/.test(item.quantity)||Number(item.quantity)<=0);
         const unitInvalid=attempted&&!consumptionUnits.some(unit=>unit.code===item.consumptionUnit);
         const waste=Number(item.wastePercent||0);
         const wasteInvalid=attempted&&(waste<0||waste>=100||!Number.isFinite(waste));
         return <div className="recipe-ingredient-row" key={index}>
          <label className="recipe-ingredient-source" data-label="INSUMO">
           <AsyncSelect<RecipeLookupOption,false>
            cacheOptions
            defaultOptions={defaultOptions}
            instanceId={`recipe-ingredient-${index}`}
            loadOptions={async inputValue=>(await loadRecipeIngredientOptions(inputValue)).filter(option=>!usedIds.has(option.value))}
            value={selected}
            isDisabled={save.isPending}
            isClearable
            isSearchable
            aria-label={`Insumo ${index+1}`}
            aria-invalid={ingredientInvalid}
            placeholder="Buscar insumo..."
            loadingMessage={()=>"Buscando insumos..."}
            noOptionsMessage={({inputValue})=>inputValue.trim().length>0&&inputValue.trim().length<3?"Escribe al menos 3 caracteres":inputValue.trim()?"No hay coincidencias":"No hay insumos disponibles"}
            formatOptionLabel={(option,meta)=>meta.context==="menu"&&option.stockQuantity!==undefined
             ?(()=>{const status=stockStatus(Number(option.stockQuantity),Number(option.minimumStock||0));return <span className="recipe-option-line"><span className="recipe-option-name">{option.label}</span><Status tone={status.tone}>{status.label}</Status></span>})()
             :option.label}
            onChange={option=>{
             if(option)setIngredientOptions(current=>({...current,[option.value]:option}));
             setDraft({...draft,items:draft.items.map((source,i)=>i===index?{...source,inventoryItemId:option?.value??"",consumptionUnit:option?suggestedRecipeUnit(units,option.unit??""):""}:source)});
            }}
            styles={recipeLookupSelectStyles}
            className={`react-select-container recipe-ingredient-autocomplete${ingredientInvalid?" invalid":""}`}
            classNamePrefix="rs"
            menuPortalTarget={typeof document==="undefined"?undefined:document.body}
            menuPosition="fixed"
           />
           {ingredientInvalid&&<small className="field-error">Selecciona un insumo.</small>}
           {selected&&selected.stockQuantity!==undefined&&(()=>{const status=stockStatus(Number(selected.stockQuantity),Number(selected.minimumStock||0));return <div className="recipe-ingredient-stock" data-status={status.key}>
            <Status tone={status.tone}>{status.label}</Status>
            {status.key!=="ok"&&<small>{status.hint}</small>}
           </div>})()}
          </label>
          <div className="recipe-ingredient-quantity" data-label="CANTIDAD Y UNIDAD">
           <div className="recipe-quantity-control">
            <Input aria-label={`Cantidad del insumo ${index+1}`} type="number" min="0.000001" step="any" inputMode="decimal" disabled={save.isPending} aria-invalid={quantityInvalid} value={item.quantity} onChange={e=>setDraft({...draft,items:draft.items.map((x,i)=>i===index?{...x,quantity:e.target.value}:x)})}/>
            <Select aria-label={`Unidad de consumo del insumo ${index+1}`} value={item.consumptionUnit??""} disabled={save.isPending||unitCatalog.isLoading||unitCatalog.isError||!selected||!consumptionUnits.length} aria-invalid={unitInvalid} onChange={event=>{
             const nextUnit=units.find(unit=>unit.code===event.target.value);
             const quantity=convertMeasurementQuantity(item.quantity,consumptionUnit,nextUnit);
             if(item.quantity.trim()!==""&&!quantity)return;
             setDraft({...draft,items:draft.items.map((source,i)=>i===index?{...source,consumptionUnit:event.target.value,quantity:quantity||source.quantity}:source)});
            }}><option value="">Unidad</option>{consumptionUnits.map(unit=><option key={unit.code} value={unit.code}>{unit.name}</option>)}</Select>
           </div>
           {equivalent&&item.consumptionUnit!==selected?.unit&&<small className="field-help">Equivale a {equivalent} {selected?.unit} de inventario.</small>}
           {quantityInvalid&&<small className="field-error">Ingresa una cantidad mayor que 0, con hasta seis decimales.</small>}
           {unitInvalid&&<small className="field-error">Elige una unidad compatible con el insumo.</small>}
          </div>
          <div className="recipe-ingredient-waste">
           <span className="recipe-waste-label">Merma %<Tooltip label={`Ayuda sobre la merma del insumo ${index+1}`} content={wasteHint} className="recipe-merma-help"><Icon name="info" size={16}/></Tooltip></span>
           <Input aria-label={`Merma del insumo ${index+1}`} aria-description={wasteHint} type="number" min="0" max="99.9999" step="0.01" inputMode="decimal" disabled={save.isPending} aria-invalid={wasteInvalid} value={item.wastePercent} onChange={e=>setDraft({...draft,items:draft.items.map((x,i)=>i===index?{...x,wastePercent:e.target.value}:x)})}/>
           {wasteInvalid&&<small className="field-error">Entre 0 y 99.99.</small>}
          </div>
          <div className="recipe-ingredient-action" data-label="ACCIÓN"><RowActionButton action="remove" label={`Quitar ${selected?.label??"insumo"}`} disabled={save.isPending} onClick={()=>setDraft({...draft,items:draft.items.filter((_,i)=>i!==index)})}/></div>
         </div>;
        })}
       </div>}
      </section>
      {draftShortage?<InlineNotice className="recipe-capacity-notice" tone="danger" title="El cupo de hoy supera el stock de insumos">{`${productOption?.label??"Este plato"} tiene ${pendingTodayPortions} ${pendingTodayPortions===1?"porción pendiente":"porciones pendientes"} hoy, pero el stock actual de ${draftShortage.ingredientName} (${draftShortage.available} ${draftShortage.unit}) ${draftShortage.maxPortions===0?"no alcanza":`solo alcanza para ${draftShortage.maxPortions}`} (necesitas ${draftShortage.required} ${draftShortage.unit}). Ajusta el cupo en Disponibilidad o registra stock en Inventario.`}</InlineNotice>
      :draftCapacity?.complete&&pendingTodayPortions>0&&draftCapacity.maxPortions!=null?<InlineNotice className="recipe-capacity-notice" tone="info" title="Cupo compatible con los insumos">{`Cupo pendiente hoy: ${pendingTodayPortions} ${pendingTodayPortions===1?"porción":"porciones"}. Con el stock actual alcanzan hasta ${draftCapacity.maxPortions} ${draftCapacity.maxPortions===1?"porción":"porciones"}${draftCapacity.limitingIngredient?` (${draftCapacity.limitingIngredient})`:""}.`}</InlineNotice>:null}
      {can("inventory.read")&&<RecipeCostPanel draft={draft} ingredients={ingredientOptions} units={units}/>}
     </div>

     <ModalFooter className="recipe-form-footer">
      <Button kind="ghost" icon="close" disabled={save.isPending} onClick={closeRecipe}>Cancelar</Button>
      <Button type="submit" icon="check" disabled={save.isPending||unitCatalog.isLoading||unitCatalog.isError||!units.length} loading={save.isPending}>{save.isPending?"Guardando…":"Guardar"}</Button>
     </ModalFooter>
    </ModalForm>
   </Dialog>
  </div>}

  <ConfirmDialog
   open={Boolean(statusTarget)}
   title="Desactivar receta"
   description={statusTarget?`La receta de ${statusTarget.productName} quedará conservada, pero dejará de descontar insumos automáticamente.`:""}
   confirmLabel="Desactivar"
   pending={statusChange.isPending}
   onCancel={()=>setStatusTarget(null)}
   onConfirm={()=>statusTarget&&statusChange.mutate({productId:statusTarget.productId,active:false})}
  />
 </>;
}

function RecipeListSkeleton(){
 return <div className="table-wrap recipe-skeleton-wrap" aria-label="Cargando recetas" aria-busy="true">
  <table className="recipe-skeleton-table">
   <thead><tr><th>Producto</th><th>Porciones</th><th>Insumos</th><th>Precio sugerido</th><th>Estado</th><th>Acciones</th></tr></thead>
   <tbody>
    {Array.from({length:5},(_,row)=><tr className={row%2?"alternate":""} key={row}>
     <td><span className="recipe-skeleton-product"><i/><small/></span></td>
     <td><i className="recipe-skeleton-number"/></td>
     <td><i className="recipe-skeleton-number short"/></td>
     <td><i className="recipe-skeleton-number"/></td>
     <td><i className="recipe-skeleton-status"/></td>
     <td><span className="recipe-skeleton-actions"><i/><i/></span></td>
    </tr>)}
   </tbody>
  </table>
 </div>;
}
