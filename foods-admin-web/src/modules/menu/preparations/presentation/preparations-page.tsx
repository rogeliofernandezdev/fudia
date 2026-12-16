"use client";
import "./preparations.css";
import Link from "next/link";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {useMemo,useState} from "react";
import {keepPreviousData,useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {
 Button,
 ChoiceGroup,
 ConfirmDialog,
 DataTable,
 EmptyState,
 ErrorState,
 FormSection,
 Icon,
 InlineNotice,
 Input,
 Modal,
 ModalBody,
 ModalCancel,
 ModalError,
 ModalFooter,
 ModalForm,
 ModalLoading,
 PageHeader,
 Pagination,
 RowActionButton,
 Select,
 Skeleton,
 StatCard,
 SummaryTiles,
 Status,
 Tabs,
 Tag,
 Textarea,
 type TabItem,
} from "@/design-system";
import {useFeedback,useMoney,useSession} from "@/providers";
import {isPermissionError,missingPermissionLabel} from "@/shared/api/client";
import {formatRegionalCalendarDate,formatRegionalNumber} from "@/shared/i18n/regional-format";
import {pageRoutes} from "@/shared/routing/page-routes";
import type {KitchenBatchStatus,KitchenBatchView} from "../domain/types";
import {
 closePreparation,
 createPreparation,
 listPreparationRecipes,
 listPreparations,
 voidPreparation,
} from "../infrastructure/preparations-api";

type StatusFilter="open"|"closed"|"voided"|"all";

const statusLabels:Record<KitchenBatchStatus,string>={
 open:"Abierto",
 closed:"Cerrado",
 voided:"Anulado",
};

const statusTones:Record<KitchenBatchStatus,"green"|"gray"|"red">={
 open:"green",
 closed:"gray",
 voided:"red",
};

export function PreparationsPage(){
 const money=useMoney();
 const qc=useQueryClient();
 const{notify}=useFeedback();
 const{can,organization,location}=useSession();
 const canRead=can("menu.read");
 const canManage=can("recipes.manage");

 const[status,setStatus]=useState<StatusFilter>("open");
 const[from,setFrom]=useState("");
 const[to,setTo]=useState("");
 const[page,setPage]=useState(1);
 const[size,setSize]=useState(20);
 const[createOpen,setCreateOpen]=useState(false);
 const[closeTarget,setCloseTarget]=useState<KitchenBatchView|null>(null);
 const[voidTarget,setVoidTarget]=useState<KitchenBatchView|null>(null);

 const batches=useQuery({
  queryKey:["preparations",organization?.id,location?.id,status,from,to,page,size],
  queryFn:()=>listPreparations({status,from,to,page,pageSize:size}),
  enabled:Boolean(location?.id)&&canRead,
  placeholderData:keepPreviousData,
  meta:{live:["inventory","availability"]},
 });

 function invalidateRelated(){
  void refreshQueriesAfterWrite(qc,["preparations","preparation-recipes","inventory","inventory-movements","product-availability","products","order-catalog","order-catalog-availability","order-selected-availability","order-selected-combos","order-combo","combos","dashboard","reports"].map(key=>[key]));
 }

 const voidBatch=useMutation({
  mutationFn:(id:string)=>voidPreparation(id),
  onSuccess:result=>{
   setVoidTarget(null);
   invalidateRelated();
   notify({
    tone:"success",
    title:"Lote anulado",
    message:`Se devolvieron al inventario los insumos descontados para ${result.productName}.`,
   });
  },
  onError:error=>notify({tone:"danger",title:"No se pudo anular el lote",message:error.message}),
 });

 const items=batches.data?.items??[];
 const summary=batches.data?.summary;
 const total=batches.data?.total??0;
 const activeDateFilters=Boolean(from||to);

 const tabs:TabItem<StatusFilter>[]=[
  {value:"open",label:"Abiertos",icon:"flame",count:summary?.openBatches},
  {value:"closed",label:"Cerrados",icon:"check"},
  {value:"voided",label:"Anulados",icon:"cancel"},
  {value:"all",label:"Todos",icon:"orders"},
 ];

 function formatDate(dateStr:string){
  return formatRegionalCalendarDate(dateStr,location?.country,{day:"2-digit",month:"short",year:"numeric"});
 }

 function formatCount(value:number){
  return formatRegionalNumber(value,location?.country,{maximumFractionDigits:0});
 }

 return <div className="prep-stack">
  <PageHeader
   title="Preparaciones"
   description="Registra lotes cocinados en el local para descontar insumos al preparar y controlar mermas, consumo de personal o reservas al cierre."
   action={canManage?<Button icon="plus" onClick={()=>setCreateOpen(true)}>Registrar lote</Button>:undefined}
  />

  {summary&&summary.pendingPreviousDaysCount>0&&<InlineNotice
   tone="warning"
   title={summary.pendingPreviousDaysCount===1?"Tienes 1 lote pendiente de cierre de un día anterior":`Tienes ${summary.pendingPreviousDaysCount} lotes pendientes de cierre de días anteriores`}
  >
   Cierra los lotes de días anteriores indicando merma, consumo de personal o las porciones que pasan al día siguiente.
   {status!=="open"&&<> <Button kind="secondary" onClick={()=>{setStatus("open");setPage(1)}}>Ver lotes abiertos</Button></>}
  </InlineNotice>}

  {summary&&<div className="prep-kpi-grid">
   <StatCard
    icon="flame"
    tone="primary"
    label="Lotes abiertos"
    value={formatCount(summary.openBatches)}
    meta={summary.pendingPreviousDaysCount>0?`${summary.pendingPreviousDaysCount} de días anteriores`:"Activos para venta"}
    attention={summary.pendingPreviousDaysCount>0}
   />
   <StatCard
    icon="dish"
    tone="brand"
    label="Porciones disponibles"
    value={formatCount(summary.openRemainingPortions)}
    meta="Listas para despachar en orden FIFO"
   />
   <StatCard
    icon="alert"
    tone="danger"
    label="Merma del periodo"
    value={money(summary.wasteValue)}
    meta={`${formatCount(summary.wastePortions)} ${summary.wastePortions===1?"porción":"porciones"}`}
   />
   <StatCard
    icon="users"
    tone="indigo"
    label="Consumo de personal"
    value={money(summary.staffValue)}
    meta={`${formatCount(summary.staffPortions)} ${summary.staffPortions===1?"porción":"porciones"}`}
   />
  </div>}

  <section className="panel standardized-management prep-panel">
   <div className="prep-toolbar">
    <Tabs items={tabs} value={status} onChange={next=>{setStatus(next);setPage(1)}} label="Filtrar lotes por estado"/>
    <div className="prep-filters">
     <div className="prep-date-range" role="group" aria-label="Periodo de lotes">
      <Icon name="calendar" size={16}/>
      <Input type="date" value={from} max={to||undefined} onChange={e=>{setFrom(e.target.value);setPage(1)}} aria-label="Fecha desde"/>
      <span aria-hidden="true">–</span>
      <Input type="date" value={to} min={from||undefined} onChange={e=>{setTo(e.target.value);setPage(1)}} aria-label="Fecha hasta"/>
     </div>
     {activeDateFilters&&<Button kind="secondary" icon="close" onClick={()=>{setFrom("");setTo("");setPage(1)}}>Limpiar fechas</Button>}
    </div>
   </div>

   {!canRead?<ErrorState title="Sin permiso de lectura" text="Tu rol no permite consultar las preparaciones del local."/>
   :batches.isLoading?<PreparationsSkeleton/>
   :batches.isError?<ErrorState
    title={missingPermissionLabel(batches.error)?`Falta el permiso «${missingPermissionLabel(batches.error)}»`:isPermissionError(batches.error)?"Falta un permiso para ver preparaciones":"No pudimos cargar las preparaciones"}
    text={batches.error.message}
    onRetry={isPermissionError(batches.error)?undefined:()=>void batches.refetch()}
    retrying={batches.isFetching}
   />
   :!items.length?<EmptyState
    icon="flame"
    title={status==="open"?"No hay lotes abiertos":"No hay lotes en esta vista"}
    text={status==="open"?"Registra un lote preparado para descontar insumos al cocinar y habilitar porciones para la venta.":"Ajusta los filtros o registra un nuevo lote de cocina."}
    action={canManage&&status==="open"?<Button icon="plus" onClick={()=>setCreateOpen(true)}>Registrar lote</Button>:undefined}
   />
   :<>
    <DataTable label="Lotes de preparación" containerClassName="prep-table-wrap hover-scroll">
     <thead>
      <tr>
       <th>Plato</th>
       <th>Fecha</th>
       <th className="prep-num">Preparadas</th>
       <th className="prep-num">Vendidas</th>
       <th className="prep-num">Restantes</th>
       <th className="prep-num">Costo u. / Lote</th>
       <th>Cierre</th>
       <th>Estado</th>
       <th>Acciones</th>
      </tr>
     </thead>
     <tbody>
      {items.map((batch,index)=>{
       const canVoid=canManage&&batch.status==="open"&&batch.soldPortions===0&&!batch.sourceBatchId;
       const hasClosureItems=batch.wastePortions>0||batch.staffPortions>0||batch.carriedOverPortions>0;
       return <tr className={index%2?"alternate":""} key={batch.id}>
        <td>
         <div className="prep-dish-cell">
          <div className="prep-dish-title">
           <b>{batch.productName}</b>
           {batch.sourceBatchId&&<Tag>Reservado</Tag>}
          </div>
          {batch.note&&<small>{batch.note}</small>}
         </div>
        </td>
        <td>
         <div className="prep-date-cell">
          <span>{formatDate(batch.businessDate)}</span>
          {batch.isPreviousDay&&batch.status==="open"&&<Status tone="orange">Día anterior</Status>}
         </div>
        </td>
        <td className="prep-num">{formatCount(batch.preparedPortions)}</td>
        <td className="prep-num">{formatCount(batch.soldPortions)}</td>
        <td className="prep-num"><span className="prep-remaining-strong">{formatCount(batch.remainingPortions)}</span></td>
        <td>
         <div className="prep-cost-cell">
          <b>{money(batch.unitCost)}</b>
          <small>Lote: {money(batch.totalCost)}</small>
         </div>
        </td>
        <td>
         {batch.status==="closed"?(
          hasClosureItems?<div className="prep-breakdown">
           {batch.wastePortions>0&&<span className="prep-breakdown-waste">Merma: {formatCount(batch.wastePortions)} ({money(batch.wasteValue)})</span>}
           {batch.staffPortions>0&&<span className="prep-breakdown-staff">Personal: {formatCount(batch.staffPortions)} ({money(batch.staffValue)})</span>}
           {batch.carriedOverPortions>0&&<span className="prep-breakdown-carry">Mañana: {formatCount(batch.carriedOverPortions)}</span>}
          </div>:<span className="prep-read-only">Vendido completo</span>
         ):<span className="prep-read-only">—</span>}
        </td>
        <td><Status tone={statusTones[batch.status]}>{statusLabels[batch.status]}</Status></td>
        <td>
         {batch.status==="open"&&canManage?<div className="prep-row-actions">
          <Button kind="secondary" icon="check" onClick={()=>setCloseTarget(batch)}>Cerrar lote</Button>
          {canVoid&&<RowActionButton action="remove" label={`Anular lote de ${batch.productName}`} onClick={()=>setVoidTarget(batch)}/>}
         </div>:<span className="prep-read-only">{batch.closedByName||batch.voidedByName||batch.createdByName||"—"}</span>}
        </td>
       </tr>;
      })}
     </tbody>
    </DataTable>
    <Pagination page={page} size={size} total={total} onPage={setPage} onSize={value=>{setSize(value);setPage(1)}}/>
   </>}
  </section>

  {createOpen&&<CreateBatchDialog
   onClose={()=>setCreateOpen(false)}
   onCreated={()=>{setCreateOpen(false);setStatus("open");setPage(1);invalidateRelated()}}
  />}

  {closeTarget&&<CloseBatchDialog
   batch={closeTarget}
   onClose={()=>setCloseTarget(null)}
   onClosed={()=>{setCloseTarget(null);invalidateRelated()}}
  />}

  <ConfirmDialog
   open={Boolean(voidTarget)}
   title="Anular lote preparado"
   description={voidTarget?`Se anulará el lote de ${voidTarget.productName} (${voidTarget.preparedPortions} porciones) y se devolverán todos sus insumos al inventario en el Kárdex.`:""}
   confirmLabel="Anular lote"
   pending={voidBatch.isPending}
   onCancel={()=>setVoidTarget(null)}
   onConfirm={()=>voidTarget&&voidBatch.mutate(voidTarget.id)}
  />
 </div>;
}

function CreateBatchDialog({onClose,onCreated}:{onClose:()=>void;onCreated:()=>void}){
 const money=useMoney();
 const{notify}=useFeedback();
 const{organization,location}=useSession();

 const recipes=useQuery({
  queryKey:["preparation-recipes",organization?.id,location?.id],
  queryFn:listPreparationRecipes,
 });

 const options=useMemo(()=>recipes.data?.items??[],[recipes.data?.items]);
 const[productId,setProductId]=useState("");
 const[portions,setPortions]=useState("10");
 const[note,setNote]=useState("");
 const[attempted,setAttempted]=useState(false);

 const selectedId=productId||options[0]?.productId||"";
 const selected=useMemo(()=>options.find(item=>item.productId===selectedId)??null,[options,selectedId]);

 const parsedPortions=Number(portions);
 const portionsValid=Number.isInteger(parsedPortions)&&parsedPortions>0;
 const exceedsStock=Boolean(selected&&portionsValid&&parsedPortions>selected.maxPreparable);
 const estimatedUnit=Number(selected?.estimatedUnitCost??0);
 const estimatedTotal=portionsValid?estimatedUnit*parsedPortions:0;

 const create=useMutation({
  mutationFn:createPreparation,
  onSuccess:result=>{
   notify({
    tone:"success",
    title:"Lote registrado",
    message:`${result.productName}: ${result.preparedPortions} porciones listas (${money(result.unitCost)} c/u).`,
   });
   onCreated();
  },
  onError:error=>notify({tone:"danger",title:"No se pudo registrar el lote",message:error.message}),
 });

 function handleSubmit(event:React.FormEvent){
  event.preventDefault();
  setAttempted(true);
  if(!selectedId||!portionsValid||exceedsStock)return;
  create.mutate({productId:selectedId,portions:parsedPortions,note:note.trim()});
 }

 const dirty=Boolean(note.trim())||portions!=="10"||Boolean(productId);

 return <Modal title="Registrar lote preparado" size="md" onClose={onClose} dirty={dirty} busy={create.isPending}>
  {recipes.isLoading?<ModalLoading kind="form" rows={4} label="Cargando recetas por lote"/>
  :recipes.isError?<ModalError title="No pudimos cargar las recetas" text={recipes.error.message} onRetry={()=>void recipes.refetch()} retrying={recipes.isFetching}/>
  :!options.length?<>
   <ModalBody>
    <EmptyState
     icon="cookingPot"
     title="No tienes recetas configuradas por lote"
     text="Primero edita una receta en Recetas y selecciona el modo «Por lote preparado (Preparaciones)»."
     action={<Link className="button primary" href={pageRoutes.recipes}>Ir a Recetas</Link>}
    />
   </ModalBody>
   <ModalFooter><ModalCancel label="Cerrar"/></ModalFooter>
  </>
  :<ModalForm onSubmit={handleSubmit} noValidate>
   <ModalBody className="prep-modal-body-stack">
    <FormSection icon="flame" title="Datos del lote" appearance="vivid">
     <label className="prep-field-group span-2">
      <span>Plato con receta por lote</span>
      <Select value={selectedId} onChange={e=>setProductId(e.target.value)} disabled={create.isPending} aria-label="Plato con receta por lote">
       {options.map(option=><option key={option.productId} value={option.productId}>
        {option.productName}{option.openRemaining>0?` (${option.openRemaining} disp.)`:""}
       </option>)}
      </Select>
     </label>
     <label className="prep-field-group">
      <span>Porciones preparadas</span>
      <Input
       type="number"
       min="1"
       step="1"
       inputMode="numeric"
       value={portions}
       disabled={create.isPending}
       aria-invalid={attempted&&(!portionsValid||exceedsStock)}
       onChange={e=>setPortions(e.target.value)}
      />
      {attempted&&!portionsValid&&<small className="field-error">Ingresa un número entero mayor que cero.</small>}
     </label>
     <label className="prep-field-group">
      <span>Observación <small>Opcional</small></span>
      <Input
       type="text"
       maxLength={250}
       value={note}
       disabled={create.isPending}
       placeholder="Ej. Turno almuerzo"
       onChange={e=>setNote(e.target.value)}
      />
     </label>
    </FormSection>

    {/* Resumen con color (2026-12-05): cada cifra en su tarjeta tintada; sin stock suficiente el máximo pasa a rojo. */}
    {selected&&<SummaryTiles label="Resumen del lote" items={[
     {key:"max",label:"Máximo según stock",value:`${formatRegionalNumber(selected.maxPreparable,location?.country,{maximumFractionDigits:0})} porciones`,icon:exceedsStock||selected.maxPreparable===0?"alert":"package",tone:exceedsStock||selected.maxPreparable===0?"danger":"brand"},
     {key:"unit",label:"Costo por porción",value:money(selected.estimatedUnitCost),icon:"tag",tone:"sky"},
     {key:"total",label:"Costo del lote",value:money(estimatedTotal),icon:"cash",tone:"primary"},
    ]}/>}

    {selected&&(exceedsStock||selected.maxPreparable===0)&&<InlineNotice
     tone="danger"
     title="Stock insuficiente de insumos"
    >
     {selected.maxPreparable===0
      ?`No hay stock suficiente${selected.limitingIngredient?` de ${selected.limitingIngredient}`:""} para preparar este lote.`
      :`Con el stock actual${selected.limitingIngredient?` de ${selected.limitingIngredient}`:""} alcanzan hasta ${selected.maxPreparable} ${selected.maxPreparable===1?"porción":"porciones"}.`}
    </InlineNotice>}
   </ModalBody>
   <ModalFooter>
    <ModalCancel/>
    <Button type="submit" icon="check" disabled={create.isPending||!portionsValid||exceedsStock} loading={create.isPending}>
     {create.isPending?"Registrando…":"Registrar lote"}
    </Button>
   </ModalFooter>
  </ModalForm>}
 </Modal>;
}

type CloseDestination="waste"|"staff"|"carry";

function CloseBatchDialog({batch,onClose,onClosed}:{batch:KitchenBatchView;onClose:()=>void;onClosed:()=>void}){
 const money=useMoney();
 const{notify}=useFeedback();
 const{location}=useSession();

 const[waste,setWaste]=useState("0");
 const[staff,setStaff]=useState("0");
 const[carryOver,setCarryOver]=useState("0");
 const[note,setNote]=useState("");

 const wasteNum=Number(waste||0);
 const staffNum=Number(staff||0);
 const carryNum=Number(carryOver||0);
 const validNumbers=Number.isInteger(wasteNum)&&wasteNum>=0&&Number.isInteger(staffNum)&&staffNum>=0&&Number.isInteger(carryNum)&&carryNum>=0;
 const assigned=validNumbers?wasteNum+staffNum+carryNum:0;
 const balanced=validNumbers&&assigned===batch.remainingPortions;
 const unitCost=Number(batch.unitCost||0);

 const close=useMutation({
  mutationFn:()=>closePreparation(batch.id,{
   wastePortions:wasteNum,
   staffPortions:staffNum,
   carryOverPortions:carryNum,
   note:note.trim(),
  }),
  onSuccess:()=>{
   notify({
    tone:"success",
    title:"Lote cerrado",
    message:carryNum>0
     ?`Cierre registrado. Se trasladaron ${carryNum} ${carryNum===1?"porción":"porciones"} al día siguiente.`
     :`El cierre de ${batch.productName} quedó registrado correctamente.`,
   });
   onClosed();
  },
  onError:error=>notify({tone:"danger",title:"No se pudo cerrar el lote",message:error.message}),
 });

 const rem=String(batch.remainingPortions);
 const quickTarget:CloseDestination|""=waste===rem&&staff==="0"&&carryOver==="0"?"waste":staff===rem&&waste==="0"&&carryOver==="0"?"staff":carryOver===rem&&waste==="0"&&staff==="0"?"carry":"";

 function assignAll(target:CloseDestination){
  setWaste(target==="waste"?rem:"0");
  setStaff(target==="staff"?rem:"0");
  setCarryOver(target==="carry"?rem:"0");
 }

 function handleSubmit(event:React.FormEvent){
  event.preventDefault();
  if(!balanced)return;
  close.mutate();
 }

 const dirty=waste!=="0"||staff!=="0"||carryOver!=="0"||Boolean(note.trim());

 return <Modal title="Cerrar lote" size="md" onClose={onClose} dirty={dirty} busy={close.isPending}>
  <ModalForm onSubmit={handleSubmit} noValidate>
   <ModalBody className="prep-modal-body-stack">
    <div className="prep-close-context">
     <strong>{batch.productName}</strong>
     <small>{formatRegionalCalendarDate(batch.businessDate,location?.country,{day:"2-digit",month:"short",year:"numeric"})}</small>
    </div>
    <SummaryTiles label="Resumen del lote por cerrar" items={[
     {key:"remaining",label:"Porciones por cerrar",value:formatRegionalNumber(batch.remainingPortions,location?.country,{maximumFractionDigits:0}),icon:"hourglass",tone:"primary"},
     {key:"unit",label:"Costo fijo por porción",value:money(batch.unitCost),icon:"tag",tone:"sky"},
    ]}/>

    {batch.remainingPortions>0&&<>
     {/* Asignación rápida como selección única (2026-12-05): queda marcada mientras todo el sobrante esté en ese destino. */}
     <ChoiceGroup name="prep-close-target" label="Asignación rápida" appearance="radio" value={quickTarget} disabled={close.isPending} options={[
      {value:"waste",label:"Todo a merma"},
      {value:"staff",label:"Todo a personal"},
      {value:"carry",label:"Todo para mañana"},
     ]} onChange={event=>assignAll(event.target.value as CloseDestination)}/>

     <div className="prep-close-grid">
      <div className="prep-close-field">
       <label>
        <span>Merma</span>
        <Input type="number" min="0" max={batch.remainingPortions} step="1" inputMode="numeric" value={waste} disabled={close.isPending} onChange={e=>setWaste(e.target.value)}/>
       </label>
       <small>Valor: {money(validNumbers?wasteNum*unitCost:0)}</small>
      </div>
      <div className="prep-close-field">
       <label>
        <span>Consumo de personal</span>
        <Input type="number" min="0" max={batch.remainingPortions} step="1" inputMode="numeric" value={staff} disabled={close.isPending} onChange={e=>setStaff(e.target.value)}/>
       </label>
       <small>Valor: {money(validNumbers?staffNum*unitCost:0)}</small>
      </div>
      <div className="prep-close-field">
       <label>
        <span>Guardar para mañana</span>
        <Input type="number" min="0" max={batch.remainingPortions} step="1" inputMode="numeric" value={carryOver} disabled={close.isPending} onChange={e=>setCarryOver(e.target.value)}/>
       </label>
       <small>Mantiene costo fijo sin descontar insumos otra vez</small>
      </div>
     </div>

     <div className={`prep-balance-bar ${balanced?"ok":"mismatch"}`} role="status">
      <span>Asignadas: {assigned} de {batch.remainingPortions} porciones</span>
      <span>{balanced?"Cuadre exacto":`Faltan ${batch.remainingPortions-assigned}`}</span>
     </div>
    </>}

    <label className="prep-field-group">
     <span>Nota de cierre <small>Opcional</small></span>
     <Textarea rows={2} maxLength={250} value={note} disabled={close.isPending} placeholder="Ej. Sobrante refrigerado para el siguiente turno." onChange={e=>setNote(e.target.value)}/>
    </label>
   </ModalBody>

   <ModalFooter>
    <ModalCancel/>
    <Button type="submit" icon="check" disabled={close.isPending||!balanced} loading={close.isPending}>
     {close.isPending?"Cerrando…":"Cerrar lote"}
    </Button>
   </ModalFooter>
  </ModalForm>
 </Modal>;
}

function PreparationsSkeleton(){
 return <div className="prep-table-wrap" aria-label="Cargando preparaciones" aria-busy="true">
  <table className="prep-skeleton-table">
   <thead>
    <tr>
     <th>Plato</th>
     <th>Fecha</th>
     <th className="prep-num">Preparadas</th>
     <th className="prep-num">Vendidas</th>
     <th className="prep-num">Restantes</th>
     <th className="prep-num">Costo u. / Lote</th>
     <th>Cierre</th>
     <th>Estado</th>
     <th>Acciones</th>
    </tr>
   </thead>
   <tbody>
    {Array.from({length:6},(_,row)=><tr className={row%2?"alternate":""} key={row}>
     {Array.from({length:9},(_,cell)=><td key={cell}><Skeleton height="var(--size-20)"/></td>)}
    </tr>)}
   </tbody>
  </table>
 </div>;
}
