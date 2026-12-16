"use client";
import {DataTable} from "@/design-system/data-table";
import {Dialog} from "@/design-system/dialog";
import dynamic from "next/dynamic";
import "./purchases.css";
import {useRef,useState} from "react";
import {useFieldArray,useForm,useWatch} from "react-hook-form";
import {useMutation,useQuery,useQueryClient} from "@tanstack/react-query";
import {Button,ConfirmDialog,EmptyState,ErrorState,FormField,Icon,IconButton,IconTile,Input,InlineNotice,Modal,ModalBody,ModalCancel,ModalFooter,ModalForm,ModalHeader,MoneyInput,PageHeader,Pagination,RemoteModalSkeleton,RowActionButton,SearchField,Select,Status,TableSkeleton,Tabs,TabsBar,Tag,Textarea,FormSection} from "@/design-system";
import {useCurrency,useFeedback,useMoney,useSession,useSettings} from "@/providers";
import {formatRegionalCalendarDate,formatRegionalDateTime,formatRegionalNumber} from "@/shared/i18n/regional-format";
import {useDebouncedValue} from "@/shared/hooks/use-debounced-value";
import {refreshQueriesAfterWrite} from "@/shared/live/confirmed-queries";
import {useIntentKeys} from "@/shared/hooks/use-intent-keys";
import {lookupSupplierCompany,type ExternalCompany} from "@/modules/external-companies";
import {newOperationKey} from "@/shared/api/idempotency";
import {purchaseOrderResolver,supplierResolver} from "../domain/purchase-schema";
import {purchaseLineTotal,purchaseOrderTotal,requiresWholeQuantity} from "../domain/purchase-totals";
import {canReviewPurchase,purchaseStatusMeta} from "../domain/purchase-status";
import {unitQuantityLabel} from "../../inventory/domain/unit-label";
import type {PurchaseInventoryOption,PurchaseOrder,PurchaseOrderDraft,PurchaseOrderEvent,PurchaseOrderSummary,PurchaseReceiptDetail,PurchaseStatus,PurchaseTab,Supplier,SupplierDraft} from "../domain/types";
import {approvePurchaseOrder,createPurchaseInventoryItem,createPurchaseReturn,getPurchaseOrder,getPurchaseReceipt,listPurchaseInventoryAll,listPurchaseOrders,listSuppliers,receivePurchaseOrder,savePurchaseOrder,saveSupplier,setPurchaseOrderStatus,setSupplierActive} from "../infrastructure/purchases-api";

const PurchaseItemDialog=dynamic(()=>import("./purchase-item-dialog").then(module=>module.PurchaseItemDialog),{ssr:false});
const PurchasePresentationDialog=dynamic(()=>import("./purchase-presentation-dialog").then(module=>module.PurchasePresentationDialog),{ssr:false});
const PurchaseReceiptDialog=dynamic(()=>import("./purchase-receipt-dialog").then(module=>module.PurchaseReceiptDialog),{ssr:false});
const PurchaseReturnDialog=dynamic(()=>import("./purchase-return-dialog").then(module=>module.PurchaseReturnDialog),{ssr:false});

const statusMeta=purchaseStatusMeta;
const emptyOrder:PurchaseOrderDraft={id:"",supplierId:"",expectedAt:"",notes:"",items:[]};
const emptySupplier:SupplierDraft={id:"",taxId:"",name:"",email:"",phone:""};
const orderColumns=["Proveedor","Entrega esperada","Creada","Total","Estado","Acciones"];
const receiptColumns=["Proveedor","Entrega esperada","Artículos","Estado","Acciones"];
const supplierColumns=["Proveedor","RUC","Contacto","Estado","Acciones"];
// El API devuelve DECIMAL con escala fija («1.000», «40.000»); al editar se conserva el número limpio (1, 40, 1.5).
const trimDecimal=(value:string)=>{const n=Number(value);return value.trim()!==""&&Number.isFinite(n)?String(n):value};


export function PurchasesPage(){
  const qc=useQueryClient();
  const{notify}=useFeedback();
  const{can,location}=useSession();
  const settings=useSettings();
  const money=useMoney();
  const canManage=can("purchases.manage");
  const canEditSupplier=canManage&&can("third_parties.manage");
  const canApprove=can("purchases.approve");
  const canReceive=can("purchases.receive");
  const reviewAccess={manage:canManage,approve:canApprove,receive:canReceive};
  const[tab,setTab]=useState<PurchaseTab>("orders");
  const[q,setQ]=useState("");
  const debouncedQ=useDebouncedValue(q);
  const[status,setStatus]=useState("");
  const[page,setPage]=useState(1);
  const[size,setSize]=useState(10);
  const[orderDraft,setOrderDraft]=useState<PurchaseOrderDraft|null>(null);
  const[orderDraftLoading,setOrderDraftLoading]=useState(false);
  const[detailId,setDetailId]=useState<string|null>(null);
  const[detailMode,setDetailMode]=useState<"view"|"review">("view");
  const[supplierDraft,setSupplierDraft]=useState<SupplierDraft|null>(null);
  const[supplierTarget,setSupplierTarget]=useState<Supplier|null>(null);
  const[cancelTarget,setCancelTarget]=useState<PurchaseOrderSummary|PurchaseOrder|null>(null);
  const[receiptOrder,setReceiptOrder]=useState<PurchaseOrder|null>(null);
  const[receiptLoadingId,setReceiptLoadingId]=useState<string|null>(null);
  const[receiptDetail,setReceiptDetail]=useState<PurchaseReceiptDetail|null>(null);
  const[receiptDetailLoading,setReceiptDetailLoading]=useState("");
  const[returnReceipt,setReturnReceipt]=useState<PurchaseReceiptDetail|null>(null);
  const orderAction=useRef(false);

  const orders=useQuery({
    queryKey:["purchase-orders",debouncedQ,status,page,size],
    meta:{live:["purchases"]},
    queryFn:()=>listPurchaseOrders({q:debouncedQ,status,page,pageSize:size}),
    enabled:tab==="orders",
  });
  const receipts=useQuery({
    queryKey:["purchase-orders","receipts",debouncedQ,status,page,size],
    meta:{live:["purchases"]},
    queryFn:()=>listPurchaseOrders({q:debouncedQ,status:status||"receivable",page,pageSize:size}),
    enabled:tab==="receipts",
  });
  const ordersSummary=useQuery({
    queryKey:["purchase-orders","summary"],
    meta:{live:["purchases"]},
    queryFn:()=>listPurchaseOrders({q:"",status:"",page:1,pageSize:1}),
  });
  const suppliersSummary=useQuery({
    queryKey:["suppliers","summary"],
    meta:{live:["purchases"]},
    queryFn:()=>listSuppliers({page:1,pageSize:1}),
  });
  const receivableSummary=useQuery({
    queryKey:["purchase-orders","receivable-summary"],
    meta:{live:["purchases"]},
    queryFn:()=>listPurchaseOrders({q:"",status:"receivable",page:1,pageSize:1}),
  });
  const suppliers=useQuery({
    queryKey:["suppliers",debouncedQ,status,page,size],
    meta:{live:["purchases"]},
    queryFn:()=>listSuppliers({q:debouncedQ,status,page,pageSize:size}),
    enabled:tab==="suppliers",
  });
  const activeSuppliers=useQuery({
    queryKey:["suppliers","active","purchase-editor"],
    queryFn:()=>listSuppliers({status:"active",page:1,pageSize:100}),
    enabled:Boolean(orderDraft),
    staleTime:30000,
  });
  const inventory=useQuery({
    queryKey:["purchase-inventory"],
    queryFn:()=>listPurchaseInventoryAll(),
    enabled:Boolean(orderDraft),
    staleTime:30000,
  });
  const activeOrderId=detailId??receiptOrder?.id??orderDraft?.id;
  const detail=useQuery({
    queryKey:["purchase-order",activeOrderId],
    meta:{live:["purchases"]},
    queryFn:()=>getPurchaseOrder(activeOrderId!),
    enabled:Boolean(activeOrderId),
    staleTime:0,
  });

  const receiptId=returnReceipt?.id??receiptDetail?.id;
  const receipt=useQuery({queryKey:["purchase-receipt",receiptId],queryFn:()=>getPurchaseReceipt(receiptId!),enabled:Boolean(receiptId),staleTime:0,meta:{live:["purchases"]}});

  const saveOrder=useMutation({
    mutationFn:savePurchaseOrder,
    onSuccess:()=>{
      setOrderDraft(null);
      void refreshQueriesAfterWrite(qc,[["purchase-orders"],["purchase-order"],["dashboard"]]);
      notify({tone:"success",title:"Orden guardada",message:"La orden quedó en borrador y lista para revisión."});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo guardar la orden",message:error.message}),
  });

  const transition=useMutation({
    retry:false,
    mutationFn:({id,next}:{id:string;next:"draft"|"pending_approval"|"cancelled"})=>setPurchaseOrderStatus(id,next),
    onSuccess:()=>{
      setDetailId(null);
      setCancelTarget(null);
      notify({tone:"success",title:"Estado actualizado",message:"La orden de compra quedó actualizada."});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo actualizar la orden",message:error.message}),
    onSettled:refreshOrderState,
  });
  const intents=useIntentKeys();
  const approve=useMutation({
    retry:false,
    mutationFn:(id:string)=>approvePurchaseOrder(id,intents.keyFor(`approve:${id}`)),
    onSuccess:(_,id)=>{intents.settle(`approve:${id}`);setDetailId(null);notify({tone:"success",title:"Orden aprobada",message:"La orden ya está disponible para recepción."})},
    onError:error=>notify({tone:"danger",title:"No se pudo aprobar",message:error.message}),
    onSettled:refreshOrderState,
  });

  function refreshOrderState(){
    return refreshQueriesAfterWrite(qc,[["purchase-orders"],["purchase-order"],["dashboard"]]);
  }
  async function runOrderAction(action:()=>Promise<unknown>){
    if(orderAction.current)return;
    orderAction.current=true;
    try{await action()}catch{/* The mutation reports the API error through onError. */}
    finally{orderAction.current=false}
  }

  const receive=useMutation({
    mutationFn:receivePurchaseOrder,
    onSuccess:result=>{
      setReceiptOrder(null);
      void refreshQueriesAfterWrite(qc,["purchase-orders","purchase-order","purchase-receipt","purchase-inventory","inventory","inventory-products","inventory-movements","product-availability","products","order-catalog","order-catalog-availability","order-selected-availability","order-selected-combos","order-combo","combos","purchase-receipts","dashboard"].map(key=>[key]));
      notify({
        tone:"success",
        title:result.status==="received"?"Recepción completada":"Recepción parcial registrada",
        message:"La recepción quedó registrada en la orden y actualizó Inventario y Kárdex.",
      });
    },
    onError:error=>notify({tone:"danger",title:"No se pudo registrar la recepción",message:error.message}),
  });

  const returnPurchase=useMutation({
    mutationFn:createPurchaseReturn,
    onSuccess:result=>{setReturnReceipt(null);setReceiptDetail(null);void refreshQueriesAfterWrite(qc,["purchase-order","purchase-orders","purchase-receipt","inventory","inventory-products","inventory-movements","product-availability","products","order-catalog","order-catalog-availability","order-selected-availability","order-selected-combos","order-combo","combos"].map(key=>[key]));notify({tone:"success",title:result.kind==="receipt_correction"?"Recepción corregida":"Devolución registrada",message:"Inventario y Kárdex quedaron actualizados."})},
    onError:error=>notify({tone:"danger",title:"No se pudo procesar",message:error.message}),
  });

  const supplierSave=useMutation({
    mutationFn:({draft,key}:{draft:SupplierDraft;key:string})=>saveSupplier(draft,key),
    onSuccess:()=>{
      setSupplierDraft(null);
      void refreshQueriesAfterWrite(qc,[["suppliers"],["external-companies"],["external-company"],["benefit-companies"],["benefits"]]);
      notify({tone:"success",title:"Proveedor guardado",message:"El directorio de proveedores quedó actualizado."});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo guardar el proveedor",message:error.message}),
  });

  const supplierStatus=useMutation({
    mutationFn:(supplier:Supplier)=>setSupplierActive(supplier.id,!supplier.active),
    onSuccess:()=>{
      setSupplierTarget(null);
      void refreshQueriesAfterWrite(qc,[["suppliers"],["external-companies"],["external-company"],["benefit-companies"],["benefits"]]);
      notify({tone:"success",title:"Estado actualizado",message:"El proveedor conserva su historial de compras."});
    },
    onError:error=>notify({tone:"danger",title:"No se pudo actualizar el proveedor",message:error.message}),
  });

  async function editOrder(id:string){
    setOrderDraftLoading(true);
    setOrderDraft({...emptyOrder,id});
    try{
      const order=await qc.fetchQuery({queryKey:["purchase-order",id],queryFn:()=>getPurchaseOrder(id),staleTime:0,meta:{live:["purchases"]}});
      setOrderDraft({
        id:order.id,
        supplierId:order.supplierId,
        expectedAt:order.expectedAt??"",
        notes:order.notes,
        items:order.items.map(item=>({
          inventoryItemId:item.inventoryItemId,
          presentationId:item.presentationId,
          quantity:trimDecimal(item.quantity),
          unitCost:trimDecimal(item.unitCost),
        })),
      });
    }catch(error){
      setOrderDraft(null);
      notify({tone:"danger",title:"No se pudo cargar la orden",message:(error as Error).message});
    }finally{
      setOrderDraftLoading(false);
    }
  }

  function openDetail(id:string,mode:"view"|"review"){
    setDetailMode(mode);
    setDetailId(id);
  }

  async function openReceipt(id:string){
    setReceiptLoadingId(id);
    try{
      const order=await qc.fetchQuery({queryKey:["purchase-order",id],queryFn:()=>getPurchaseOrder(id),staleTime:0,meta:{live:["purchases"]}});
      setReceiptOrder(order);
    }catch(error){
      notify({tone:"danger",title:"No se pudo preparar la recepción",message:(error as Error).message});
    }finally{
      setReceiptLoadingId(null);
    }
  }
  async function openReceiptDetail(id:string){
    setReceiptDetailLoading(id);
    try{setReceiptDetail(await qc.fetchQuery({queryKey:["purchase-receipt",id],queryFn:()=>getPurchaseReceipt(id),staleTime:0,meta:{live:["purchases"]}}))}
    catch(error){notify({tone:"danger",title:"No se pudo cargar la recepción",message:(error as Error).message})}
    finally{setReceiptDetailLoading("")}
  }

  function changeTab(next:PurchaseTab){
    if(next==="receipts")void qc.invalidateQueries({queryKey:["purchase-orders","receipts"]});
    setTab(next);
    setQ("");
    setStatus("");
    setPage(1);
  }

  const orderItems=orders.data?.items??[];
  const receiptItems=receipts.data?.items??[];
  const supplierItems=suppliers.data?.items??[];
  const headerAction=tab==="orders"
    ?canManage?<Button icon="plus" onClick={()=>setOrderDraft({...emptyOrder})}>Nueva orden</Button>:undefined
    :tab==="suppliers"&&canManage
      ?<Button icon="plus" onClick={()=>setSupplierDraft({...emptySupplier})}>Nuevo proveedor</Button>
      :undefined;

  return <>
    <PageHeader
      title="Compras"
      description="Crea órdenes de compra, recibe mercadería y administra proveedores desde flujos separados."
    />

    <TabsBar action={headerAction}>
      <Tabs<PurchaseTab> label="Compras" value={tab} onChange={changeTab} items={[
        {value:"orders",label:"Órdenes de compra",icon:"receipt",count:ordersSummary.data?.total},
        {value:"receipts",label:"Recepciones",icon:"stock",count:receivableSummary.data?.total},
        {value:"suppliers",label:"Proveedores",icon:"truck",count:suppliersSummary.data?.total},
      ]}/>
    </TabsBar>

    <section className="panel standardized-management purchases-panel">

      <div className="purchases-toolbar">
        <SearchField
          value={q}
          onChange={event=>{setQ(event.target.value);setPage(1)}}
          placeholder={tab==="suppliers"?"Buscar proveedor o RUC...":tab==="receipts"?"Buscar orden pendiente de recepción...":"Buscar por proveedor..."}
        />

        {tab==="orders"?<Select chip aria-label="Filtrar órdenes por estado" value={status} onChange={event=>{setStatus(event.target.value);setPage(1)}}>
          <option value="">Todos los estados</option>
          {Object.entries(statusMeta).map(([value,meta])=><option value={value} key={value}>{meta.label}</option>)}
        </Select>:tab==="receipts"?<Select chip aria-label="Filtrar recepciones" value={status} onChange={event=>{setStatus(event.target.value);setPage(1)}}>
          <option value="">Todas pendientes</option>
          <option value="approved">Sin recibir</option>
          <option value="partially_received">Recepción parcial</option>
        </Select>:<Select chip aria-label="Filtrar proveedores por estado" value={status} onChange={event=>{setStatus(event.target.value);setPage(1)}}>
          <option value="">Todos los estados</option>
          <option value="active">Activos</option>
          <option value="inactive">Inactivos</option>
        </Select>}

        <p>
          <Icon name="store" size={16}/>
          {tab==="orders"
            ?"La orden registra lo solicitado y no modifica el stock."
            :tab==="receipts"
              ?"Órdenes aprobadas con cantidades pendientes. El historial de cada orden está en su detalle."
              :"Proveedores compartidos por la empresa para abastecer cualquiera de sus locales."}
        </p>
      </div>

      {tab==="orders"?<>
        {orders.isLoading?<TableSkeleton columns={orderColumns} label="Cargando órdenes de compra"/>
        :orders.isError?<ErrorState title="No pudimos cargar las órdenes" text={orders.error.message} onRetry={()=>void orders.refetch()}/>
        :!orderItems.length?<EmptyState
          icon={q||status?"search":"receipt"}
          title={q||status?"Sin coincidencias":"Aún no hay órdenes de compra"}
          text={q||status?"Ajusta la búsqueda o los filtros.":canManage?"Crea una orden y agrega los artículos que necesitas abastecer.":"No hay órdenes registradas para este local."}
          action={canManage&&!q&&!status?<Button icon="plus" onClick={()=>setOrderDraft({...emptyOrder})}>Nueva orden</Button>:undefined}
        />:<>
          <DataTable label="Órdenes de compra" containerClassName="hover-scroll purchases-table-wrap">
            <thead><tr>{orderColumns.map(column=><th key={column}>{column}</th>)}</tr></thead>
            <tbody>{orderItems.map((order,index)=>{const meta=statusMeta[order.status];return <tr className={index%2?"alternate":""} key={order.id}>
              <td><span className={"row-icon r"+index%3}><Icon name="receipt" size={18}/></span><b>{order.supplierName}</b><small>{order.itemCount} {order.itemCount===1?"artículo":"artículos"}</small></td>
              <td>{order.expectedAt?formatRegionalCalendarDate(order.expectedAt,location?.country,{dateStyle:"medium"}):"Sin fecha"}</td>
              <td>{formatRegionalDateTime(order.createdAt,{country:location?.country,timeZone:location?.timezone},{dateStyle:"medium"})}</td>
              <td><b className="purchase-money table-amount">{money(order.total)}</b></td>
              <td><Status tone={meta.tone}>{meta.label}</Status></td>
              <td><div className="table-actions">
                <RowActionButton action="view" onClick={()=>openDetail(order.id,"view")}/>
                {canReviewPurchase(order.status,reviewAccess)&&<RowActionButton action="review" onClick={()=>openDetail(order.id,"review")}/>}
              </div></td>
            </tr>})}</tbody>
          </DataTable>

          <div className="management-cards purchases-cards">{orderItems.map(order=>{const meta=statusMeta[order.status];return <article key={order.id}>
            <header><span className="row-icon r0"><Icon name="receipt"/></span><div><b>{order.supplierName}</b><small>{order.itemCount} {order.itemCount===1?"artículo":"artículos"}</small></div><Status tone={meta.tone}>{meta.label}</Status></header>
            <dl><div><dt>Entrega</dt><dd>{order.expectedAt?formatRegionalCalendarDate(order.expectedAt,location?.country,{dateStyle:"short"}):"Sin fecha"}</dd></div><div><dt>Total</dt><dd>{money(order.total)}</dd></div><div><dt>Creada</dt><dd>{formatRegionalDateTime(order.createdAt,{country:location?.country,timeZone:location?.timezone},{dateStyle:"short"})}</dd></div></dl>
            <footer><RowActionButton action="view" onClick={()=>openDetail(order.id,"view")}/>{canReviewPurchase(order.status,reviewAccess)&&<RowActionButton action="review" onClick={()=>openDetail(order.id,"review")}/>}</footer>
          </article>})}</div>
        </>}
        {!orders.isLoading&&!orders.isError&&<Pagination page={page} size={size} total={orders.data?.total??0} onPage={setPage} onSize={value=>{setSize(value);setPage(1)}}/>}
      </>:tab==="receipts"?<>
        {receipts.isLoading?<TableSkeleton columns={receiptColumns} label="Cargando recepciones pendientes"/>
        :receipts.isError?<ErrorState title="No pudimos cargar las recepciones pendientes" text={receipts.error.message} onRetry={()=>void receipts.refetch()}/>
        :!receiptItems.length?<EmptyState
          icon={q||status?"search":"check"}
          title={q||status?"Sin coincidencias":"No hay mercadería pendiente de recibir"}
          text={q||status?"Ajusta la búsqueda o el filtro.":"Solo aparecen órdenes aprobadas con cantidades pendientes."}
        />:<>
          <DataTable label="Recepciones de compra" containerClassName="hover-scroll purchases-table-wrap purchase-receipts-table">
            <thead><tr>{receiptColumns.map(column=><th key={column}>{column}</th>)}</tr></thead>
            <tbody>{receiptItems.map((order,index)=>{const meta=statusMeta[order.status];const loading=receiptLoadingId===order.id;return <tr className={index%2?"alternate":""} key={order.id}>
              <td><span className={"row-icon r"+index%3}><Icon name="stock" size={18}/></span><b>{order.supplierName}</b></td>
              <td>{order.expectedAt?formatRegionalCalendarDate(order.expectedAt,location?.country,{dateStyle:"medium"}):"Sin fecha"}</td>
              <td>{order.itemCount}</td>
              <td><Status tone={meta.tone}>{meta.label}</Status></td>
              <td><div className="purchase-receipt-actions">
                <RowActionButton action="view" onClick={()=>openDetail(order.id,"view")}/>
                {canReceive&&<Button kind="secondary" icon="stock" disabled={loading} onClick={()=>void openReceipt(order.id)} loading={loading}>{loading?"Cargando…":order.status==="partially_received"?"Continuar":"Recibir"}</Button>}
              </div></td>
            </tr>})}</tbody>
          </DataTable>

          <div className="management-cards purchases-cards purchase-receipt-cards">{receiptItems.map(order=>{const meta=statusMeta[order.status];const loading=receiptLoadingId===order.id;return <article key={order.id}>
            <header><span className="row-icon r2"><Icon name="stock"/></span><div><b>{order.supplierName}</b><small>{order.itemCount} {order.itemCount===1?"artículo":"artículos"}</small></div><Status tone={meta.tone}>{meta.label}</Status></header>
            <dl><div><dt>Entrega</dt><dd>{order.expectedAt?formatRegionalCalendarDate(order.expectedAt,location?.country,{dateStyle:"short"}):"—"}</dd></div></dl>
            <footer><RowActionButton action="view" onClick={()=>openDetail(order.id,"view")}/>{canReceive&&<Button kind="secondary" icon="stock" disabled={loading} onClick={()=>void openReceipt(order.id)} loading={loading}>{loading?"Cargando…":order.status==="partially_received"?"Continuar":"Recibir"}</Button>}</footer>
          </article>})}</div>
        </>}
        {!receipts.isLoading&&!receipts.isError&&<Pagination page={page} size={size} total={receipts.data?.total??0} onPage={setPage} onSize={value=>{setSize(value);setPage(1)}}/>}
      </>:<>
        {suppliers.isLoading?<TableSkeleton columns={supplierColumns} label="Cargando proveedores"/>
        :suppliers.isError?<ErrorState title="No pudimos cargar los proveedores" text={suppliers.error.message} onRetry={()=>void suppliers.refetch()}/>
        :!supplierItems.length?<EmptyState
          icon={q||status?"search":"truck"}
          title={q||status?"Sin coincidencias":"Aún no hay proveedores"}
          text={q||status?"Ajusta la búsqueda o los filtros.":canManage?"Registra el primer proveedor para empezar a crear órdenes.":"No hay proveedores registrados."}
          action={canManage&&!q&&!status?<Button icon="plus" onClick={()=>setSupplierDraft({...emptySupplier})}>Nuevo proveedor</Button>:undefined}
        />:<>
          <DataTable label="Proveedores" containerClassName="hover-scroll purchases-table-wrap">
            <thead><tr>{supplierColumns.map(column=><th key={column}>{column}</th>)}</tr></thead>
            <tbody>{supplierItems.map((supplier,index)=><tr className={index%2?"alternate":""} key={supplier.id}>
              <td><span className={"row-icon r"+index%3}><Icon name="truck" size={18}/></span><b>{supplier.name}</b></td>
              <td>{supplier.taxId||"—"}</td>
              <td>{supplier.phone||supplier.email||"Sin contacto"}{supplier.phone&&supplier.email&&<small>{supplier.email}</small>}</td>
              <td><Status active={supplier.active}>{supplier.active?"Activo":"Inactivo"}</Status></td>
              <td><div className="table-actions">{canManage&&<>
                {canEditSupplier&&<RowActionButton action="edit" onClick={()=>setSupplierDraft({id:supplier.id,taxId:supplier.taxId,name:supplier.name,email:supplier.email,phone:supplier.phone})}/>}
                <RowActionButton action={supplier.active?"deactivate":"activate"} stateLabel={`Estado de ${supplier.name}`} onClick={()=>setSupplierTarget(supplier)}/>
              </>}</div></td>
            </tr>)}</tbody>
          </DataTable>

          <div className="management-cards purchases-cards">{supplierItems.map(supplier=><article key={supplier.id}>
            <header><span className="row-icon r1"><Icon name="truck"/></span><div><b>{supplier.name}</b><small>{supplier.taxId||"Sin RUC"}</small></div><Status active={supplier.active}>{supplier.active?"Activo":"Inactivo"}</Status></header>
            <dl><div><dt>Teléfono</dt><dd>{supplier.phone||"—"}</dd></div><div><dt>Correo</dt><dd>{supplier.email||"—"}</dd></div></dl>
            {canManage&&<footer>{canEditSupplier&&<RowActionButton action="edit" onClick={()=>setSupplierDraft({id:supplier.id,taxId:supplier.taxId,name:supplier.name,email:supplier.email,phone:supplier.phone})}/>}<RowActionButton action={supplier.active?"deactivate":"activate"} stateLabel={`Estado de ${supplier.name}`} onClick={()=>setSupplierTarget(supplier)}/></footer>}
          </article>)}</div>
        </>}
        {!suppliers.isLoading&&!suppliers.isError&&<Pagination page={page} size={size} total={suppliers.data?.total??0} onPage={setPage} onSize={value=>{setSize(value);setPage(1)}}/>}
      </>}
    </section>

    {orderDraft&&(orderDraftLoading||activeSuppliers.isLoading||inventory.isLoading
      ?<RemoteModalSkeleton className="purchase-order-modal" label="Cargando datos de compra" rows={7} title={orderDraft.id?"Editar orden":"Nueva orden de compra"} close={()=>{setOrderDraft(null);setOrderDraftLoading(false)}}/>
      :activeSuppliers.isError||inventory.isError
        ?<PurchaseEditorError message={(activeSuppliers.error??inventory.error)?.message??"No pudimos cargar los datos necesarios."} close={()=>setOrderDraft(null)} retry={()=>{void activeSuppliers.refetch();void inventory.refetch()}}/>
        :<PurchaseOrderDialog key={orderDraft.id||"new"} initial={orderDraft} reference={detail.data} referenceError={detail.error?.message} retryReference={()=>void detail.refetch()} suppliers={activeSuppliers.data?.items??[]} inventory={inventory.data?.items??[]} currencySymbol={settings.currencySymbol} busy={saveOrder.isPending} close={()=>setOrderDraft(null)} save={draft=>saveOrder.mutate(draft)}/>
    )}

    {supplierDraft&&<SupplierDialog initial={supplierDraft} busy={supplierSave.isPending} close={()=>setSupplierDraft(null)} save={(draft,key)=>supplierSave.mutate({draft,key})}/>}
    {detailId&&(detail.isLoading
      ?<RemoteModalSkeleton className="purchase-detail-modal" label="Cargando orden de compra" rows={6} title={detailMode==="view"?"Detalle de orden":"Revisar orden"} close={()=>setDetailId(null)}/>
      :detail.isError
        ?<PurchaseDetailError message={detail.error.message} close={()=>setDetailId(null)}/>
        :detail.data&&<PurchaseDetail
          order={detail.data}
          mode={detailMode}
          canManage={canManage}
          canApprove={canApprove}
          canReceive={canReceive}
          busy={transition.isPending||approve.isPending}
          pending={approve.isPending?"approve":transition.isPending?transition.variables?.next:undefined}
          currency={money(detail.data.total)}
          country={location?.country}
          timezone={location?.timezone}
          close={()=>setDetailId(null)}
          edit={()=>{setDetailId(null);void editOrder(detail.data.id)}}
          changeStatus={next=>{void runOrderAction(()=>transition.mutateAsync({id:detail.data.id,next}))}}
          approve={()=>{void runOrderAction(()=>approve.mutateAsync(detail.data.id))}}
          receive={()=>{setDetailId(null);changeTab("receipts")}}
          cancel={()=>setCancelTarget(detail.data)}
          viewReceipt={id=>void openReceiptDetail(id)}
          viewingReceiptId={receiptDetailLoading}
        />
    )}

    {receiptOrder&&<PurchaseReceiptDialog key={receiptOrder.id} referenceError={detail.error?.message} retryReference={()=>void detail.refetch()} order={detail.data?.id===receiptOrder.id?detail.data:receiptOrder} busy={receive.isPending} close={()=>setReceiptOrder(null)} save={draft=>receive.mutate(draft)}/>}
    {receiptDetail&&receipt.isError?<PurchaseDetailError message={receipt.error.message} close={()=>setReceiptDetail(null)}/>:receiptDetail&&<ReceiptHistoryDetail receipt={receipt.data??receiptDetail} canManage={canManage} close={()=>setReceiptDetail(null)} startReturn={()=>setReturnReceipt(receipt.data??receiptDetail)}/>}
    {returnReceipt&&<PurchaseReturnDialog key={returnReceipt.id} referenceError={receipt.error?.message} retryReference={()=>void receipt.refetch()} receipt={receipt.data??returnReceipt} busy={returnPurchase.isPending} close={()=>setReturnReceipt(null)} save={draft=>returnPurchase.mutate(draft)}/>}

    <ConfirmDialog
      open={Boolean(supplierTarget)}
      title={supplierTarget?.active?"Desactivar proveedor":"Activar proveedor"}
      description={supplierTarget?.active
        ?"“"+(supplierTarget?.name??"")+"” dejará de estar disponible para nuevas órdenes. Su historial se conservará."
        :"“"+(supplierTarget?.name??"")+"” volverá a estar disponible para nuevas órdenes."}
      tone={supplierTarget?.active?"danger":"success"}
      confirmLabel={supplierTarget?.active?"Desactivar":"Activar"}
      pending={supplierStatus.isPending}
      onCancel={()=>setSupplierTarget(null)}
      onConfirm={()=>supplierTarget&&supplierStatus.mutate(supplierTarget)}
    />

    <ConfirmDialog
      open={Boolean(cancelTarget)}
      title="Cancelar orden de compra"
      description={"“"+(cancelTarget?.number??"")+"” quedará cancelada y ya no podrá recibirse. El historial se conservará."}
      tone="danger"
      confirmLabel="Cancelar orden"
      pending={transition.isPending}
      onCancel={()=>setCancelTarget(null)}
      onConfirm={()=>{if(cancelTarget)void runOrderAction(()=>transition.mutateAsync({id:cancelTarget.id,next:"cancelled"}))}}
    />
  </>;
}

function PurchaseOrderDialog({initial,suppliers,inventory,currencySymbol,busy,close,save,reference,referenceError,retryReference}:{referenceError?:string;retryReference?:()=>void;reference?:PurchaseOrder;initial:PurchaseOrderDraft;suppliers:Supplier[];inventory:PurchaseInventoryOption[];currencySymbol:string;busy:boolean;close:()=>void;save:(draft:PurchaseOrderDraft)=>void}){
  const qc=useQueryClient();
  const[openedReference]=useState(reference?.updatedAt);
  const{location}=useSession();
  const{notify}=useFeedback();
  const money=useMoney();
  const currency=useCurrency();
  // Artículos elegidos o creados durante la sesión: completan el catálogo paginado mientras el refresco llega.
  const[sessionItems,setSessionItems]=useState<PurchaseInventoryOption[]>([]);
  const[presentationTarget,setPresentationTarget]=useState<{item:PurchaseInventoryOption;index:number}|null>(null);
  const[itemTarget,setItemTarget]=useState<number|"new"|null>(null);
  const{control,register,handleSubmit,setValue,setError,formState:{errors,isSubmitted}}=useForm<PurchaseOrderDraft>({defaultValues:initial,resolver:purchaseOrderResolver,mode:"onSubmit",reValidateMode:"onChange"});
  const{fields,append,remove}=useFieldArray({control,name:"items"});
  const lines=useWatch({control,name:"items"})??[];
  const selectedSupplierId=useWatch({control,name:"supplierId"})??"";
  const expectedAtValue=useWatch({control,name:"expectedAt"})??"";
  const selectedSupplier=suppliers.find(supplier=>supplier.id===selectedSupplierId);
  const catalog=[...inventory.map(item=>sessionItems.find(updated=>updated.id===item.id)??item),...sessionItems.filter(item=>!inventory.some(existing=>existing.id===item.id))];
  const total=purchaseOrderTotal(lines);

  function submit(draft:PurchaseOrderDraft){
    if(referenceError)return;
    if(reference&&reference.status!=="draft"){setError("items",{type:"manual",message:"La orden ya no está en borrador. Revisa su estado actualizado."});return;}
    const invalid=draft.items.findIndex(line=>{
      const presentation=catalog.find(item=>item.id===line.inventoryItemId)?.presentations.find(option=>option.id===line.presentationId);
      return presentation&&requiresWholeQuantity(presentation.presentationType)&&!Number.isInteger(Number(line.quantity));
    });
    if(invalid>=0){
      setError(`items.${invalid}.quantity`,{type:"manual",message:"Esta presentación se compra en cantidades enteras."});
      return;
    }
    save(draft);
  }

  function applyItem(target:number|"new",item:PurchaseInventoryOption,preferredPresentationId?:string){
    const presentation=item.presentations.find(option=>option.id===preferredPresentationId)
      ??item.presentations.find(option=>option.isDefault)
      ??item.presentations.find(option=>option.presentationType==="unit")
      ??item.presentations[0];
    const next={inventoryItemId:item.id,presentationId:presentation?.id??"",quantity:"1",unitCost:""};
    setSessionItems(current=>current.some(existing=>existing.id===item.id)?current:[...current,item]);
    if(target==="new")append(next);
    else{
      setValue(`items.${target}.inventoryItemId`,item.id,{shouldDirty:true,shouldValidate:isSubmitted});
      setValue(`items.${target}.presentationId`,presentation?.id??"",{shouldDirty:true,shouldValidate:isSubmitted});
    }
    setItemTarget(null);
  }

  const createItem=useMutation({
    retry:false,
    mutationFn:({draft}:{target:number|"new";draft:Parameters<typeof createPurchaseInventoryItem>[0]})=>createPurchaseInventoryItem(draft),
    onSuccess:(item,variables)=>{
      setSessionItems(current=>current.some(existing=>existing.id===item.id)?current:[...current,item]);
      const presentation=item.presentations.find(option=>option.isDefault);
      applyItem(variables.target,item,presentation?.id);
      void qc.invalidateQueries({queryKey:["purchase-inventory"]});
      void qc.invalidateQueries({queryKey:["purchase-linkable-products"]});
      void qc.invalidateQueries({queryKey:["inventory"]});
      void qc.invalidateQueries({queryKey:["products"]});
      void qc.invalidateQueries({queryKey:["product-availability"]});
      notify(variables.draft.mode==="link_product"
        ?{tone:"success",title:"Producto vinculado",message:item.name+" ahora controla su stock con Inventario y quedó agregado a la orden."}
        :{tone:"success",title:"Artículo creado",message:item.name+" quedó con stock 0 y agregado a la orden."});
    },
    onError:error=>{
      if("code" in error&&error.code==="inventory_item_name_taken")return;
      notify({tone:"danger",title:"No se pudo crear el artículo",message:error.message});
    },
  });

  return <>
    <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal purchase-order-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="purchase-order-title" aria-busy={busy}>
      <ModalHeader title={initial.id?"Editar orden":"Nueva orden de compra"} titleId="purchase-order-title" onClose={close} busy={busy} closeLabel="Cerrar"/>
      <ModalForm onSubmit={handleSubmit(submit)} noValidate inert={busy}><ModalBody className="purchase-form-body">
        {referenceError&&<ErrorState title="No pudimos actualizar la orden" text={referenceError} onRetry={retryReference}/>}
        {!busy&&openedReference&&reference?.updatedAt!==openedReference&&<p role="status" className="form-help">La orden cambió mientras la editabas. Tus cambios se conservan; revisa la nueva versión antes de guardar.</p>}
        <FormSection icon="invoice" appearance="vivid" title="Datos de la orden" bare>
          <div className="form-grid purchase-order-meta-grid">
            <FormField label="Proveedor" error={errors.supplierId?.message}><Select autoFocus {...register("supplierId")}><option value="">{suppliers.length?"Selecciona un proveedor":"No hay proveedores activos"}</option>{suppliers.map(supplier=><option value={supplier.id} key={supplier.id}>{supplier.name}{supplier.taxId?" · "+supplier.taxId:""}</option>)}</Select></FormField>
            <FormField label="Entrega esperada" optional><Input type="date" {...register("expectedAt")}/></FormField>
            <FormField className="span-2" label="Notas" optional error={errors.notes?.message}><Textarea className="purchase-order-notes" rows={1} maxLength={500} {...register("notes")} placeholder="Condiciones, referencia o indicaciones para la compra"/></FormField>
          </div>
        </FormSection>

        <section className="purchase-form-section purchase-order-lines-section" aria-labelledby="purchase-order-lines-title">
          <div className="purchase-lines-section-head">
            <h3 className="form-section-title" id="purchase-order-lines-title"><IconTile name="stock" tone="brand" appearance="vivid" size="sm"/>Artículos</h3>
            {fields.length>0&&<span className="purchase-section-count">{fields.length} {fields.length===1?"artículo":"artículos"}</span>}
          </div>
          {!fields.length&&<div className="purchase-lines-empty">
            <p className="purchase-lines-help">Busca un artículo existente o crea uno nuevo para incluirlo en la orden.</p>
          </div>}
          {fields.length>0&&<div className="purchase-lines-box">
            <div className="purchase-lines-header" aria-hidden="true"><span>Presentación de compra</span><span>Cantidad</span><span>Costo unitario</span><span>Subtotal</span><span/></div>
            <ol className="purchase-lines">{fields.map((field,index)=>{
              // Recién agregado, useWatch aún no trae la línea: los valores del campo permiten pintar sus presentaciones y preseleccionar la predeterminada.
              const value=lines[index]??field;
              const selected=catalog.find(item=>item.id===value?.inventoryItemId);
              const presentation=selected?.presentations.find(option=>option.id===value?.presentationId);
              const qty=Number(value?.quantity??0);
              const factor=Number(presentation?.unitsPerPresentation??1);
              const unitCostNum=Number(value?.unitCost??0);
              const hasConversion=Boolean(selected&&presentation&&Number.isFinite(qty)&&qty>0&&Number.isFinite(factor)&&factor>0&&factor!==1);
              const unitLabel=selected?.unitName??selected?.unit??"";
              const stockUnits=hasConversion?unitQuantityLabel(formatRegionalNumber(qty*factor,location?.country,{maximumFractionDigits:3}),unitLabel):"";
              const perBaseUnit=hasConversion&&Number.isFinite(unitCostNum)&&unitCostNum>0?money(unitCostNum/factor)+" / "+unitLabel.toLocaleLowerCase("es"):"";
              return <li className="purchase-line" key={field.id}>
                <div className="purchase-line-head">
                  <div className="purchase-line-title-row">
                    <b>{selected?.name??"Artículo no disponible"}</b>
                    {selected&&<Tag>{selected.kind==="ingredient"?"Insumo":"Se vende"}</Tag>}
                    <span className="purchase-line-unit">{selected?unitLabel:"Selecciona otro artículo"}</span>
                  </div>
                  {stockUnits&&<span className="purchase-line-equivalence">Ingresa {stockUnits}{perBaseUnit?" · "+perBaseUnit:""}</span>}
                </div>
                <div className="purchase-line-fields">
                  <FormField as="div" label="Presentación de compra" error={errors.items?.[index]?.presentationId?.message}><div className="purchase-reference-controls"><Select aria-label={"Presentación de compra de "+(selected?.name??"artículo")} {...register(`items.${index}.presentationId`)} disabled={!selected} aria-invalid={Boolean(errors.items?.[index]?.presentationId)}><option value="">Selecciona...</option>{(selected?.presentations??[]).map(option=><option value={option.id} key={option.id}>{presentationName(option.presentationType,option.unitsPerPresentation,selected?.unitName??selected?.unit,option.name)}</option>)}</Select>{selected&&<IconButton icon="plus" label="Nueva presentación" accessibleLabel={"Nueva presentación de "+selected.name} onClick={()=>setPresentationTarget({item:selected,index})}/>}</div></FormField>
                  <FormField label="Cantidad" icon={false} error={errors.items?.[index]?.quantity?.message}><Input className="purchase-qty-input" aria-label={"Cantidad de "+(selected?.name??"artículo")} type="number" min="0.001" step={requiresWholeQuantity(presentation?.presentationType??"unit")?"1":"0.001"} inputMode="decimal" {...register(`items.${index}.quantity`)}/></FormField>
                  <FormField label="Costo unitario" error={errors.items?.[index]?.unitCost?.message}><MoneyInput symbol={currencySymbol} position={currency.position} aria-label={"Costo unitario de "+(selected?.name??"artículo")} {...register(`items.${index}.unitCost`)} placeholder="0.00" aria-invalid={Boolean(errors.items?.[index]?.unitCost)}/></FormField>
                  <div className="purchase-line-total"><small>Subtotal</small><b>{money(purchaseLineTotal(value?.quantity??"",value?.unitCost??""))}</b></div>
                  <div className="purchase-line-actions standard-actions">
                    <RowActionButton action="remove" className="purchase-line-remove" label={"Quitar "+(selected?.name??"artículo")} onClick={()=>remove(index)}/>
                  </div>
                </div>
              </li>;
            })}</ol>
          </div>}
          <button type="button" className="purchase-add-row" onClick={()=>setItemTarget("new")}><Icon name="plus" size={18}/>Agregar artículo</button>
          {typeof errors.items?.message==="string"&&<div className="purchase-validation" role="alert"><Icon name="alert" size={16}/>{errors.items.message}</div>}
        </section>
      </ModalBody>
      {fields.length>0&&<div className="purchase-total">
        <div className="purchase-total-meta">
          <b>{selectedSupplier?selectedSupplier.name:"Resumen de la orden"}</b>
          <span>{fields.length} {fields.length===1?"artículo":"artículos"}{expectedAtValue?" · Entrega "+formatRegionalCalendarDate(expectedAtValue,location?.country):""}</span>
        </div>
        <div className="purchase-total-card">
          <span>Total estimado</span>
          <strong>{money(total)}</strong>
        </div>
      </div>}
      <ModalFooter><Button type="button" action="cancel" onClick={close} disabled={busy}>Cancelar</Button><Button type="submit" disabled={busy||Boolean(referenceError)||!suppliers.length||fields.length===0} loading={busy}>{busy?"Guardando…":"Guardar borrador"}</Button></ModalFooter></ModalForm>
    </Dialog></div>

    {presentationTarget&&<PurchasePresentationDialog item={presentationTarget.item} close={()=>setPresentationTarget(null)} save={presentation=>{
      const item=presentationTarget.item;
      const updated={...item,presentations:[...item.presentations.filter(row=>row.id!==presentation.id).map(row=>({...row,isDefault:presentation.isDefault?false:row.isDefault})),presentation]};
      setSessionItems(current=>[...current.filter(row=>row.id!==item.id),updated]);
      setValue(`items.${presentationTarget.index}.presentationId`,presentation.id,{shouldDirty:true,shouldValidate:isSubmitted});
      setPresentationTarget(null);
      notify({tone:"success",title:"Presentación guardada",message:"La conversión quedó disponible para próximas compras."});
    }}/>}
    {itemTarget!==null&&<PurchaseItemDialog
      currencySymbol={currencySymbol}
      busy={createItem.isPending}
      close={()=>setItemTarget(null)}
      choose={item=>applyItem(itemTarget,item)}
      save={async draft=>{
        try{await createItem.mutateAsync({target:itemTarget,draft})}
        catch(error){if(error&&typeof error==="object"&&"code" in error&&error.code==="inventory_item_name_taken")throw error;}
      }}
    />}
  </>;
}

function SupplierDialog({initial,busy,close,save}:{initial:SupplierDraft;busy:boolean;close:()=>void;save:(draft:SupplierDraft,key:string)=>void}){
  const editing=Boolean(initial.id);
  const [operationKey]=useState(newOperationKey);
  const{register,control,handleSubmit,reset,formState:{errors,isDirty}}=useForm<SupplierDraft>({defaultValues:initial,resolver:supplierResolver,mode:"onSubmit",reValidateMode:"onChange"});
  const [company,setCompany]=useState<ExternalCompany|null>(null);
  const [checkedTaxId,setCheckedTaxId]=useState("");
  const taxId=useWatch({control,name:"taxId"}).trim();
  const name=useWatch({control,name:"name"}).trim();
  const lookup=useMutation({
    mutationFn:(filter:{q:string}|{country:string;documentType:string;documentNumber:string})=>lookupSupplierCompany(filter),
    onSuccess:(_,filter)=>setCheckedTaxId("documentNumber" in filter?filter.documentNumber:""),
  });
  const lookupMatches=lookup.data && ("q" in (lookup.variables??{}) || checkedTaxId===taxId)?lookup.data.items:[];
  const mustCheckDocument=!editing&&!company&&Boolean(taxId)&&(checkedTaxId!==taxId||lookupMatches.length>0);
  const unavailable=Boolean(company&&(!company.active||company.supplierId));
  const lookupPending=lookup.isPending;
  function selectCompany(item:ExternalCompany){
    setCompany(item);
    reset({...initial,thirdPartyId:item.id,name:item.name,taxId:item.documentType==="RUC"?item.documentNumber:"",email:item.email??"",phone:item.phone??""});
  }
  return <Modal title={editing?"Editar proveedor":"Nuevo proveedor"} size="md" className="supplier-modal" dirty={isDirty} busy={busy} onClose={close}>
    <ModalForm onSubmit={handleSubmit((draft)=>{if(!mustCheckDocument&&!unavailable)save(draft,operationKey)})} noValidate inert={busy}>
      <ModalBody className="supplier-body">
        <div className="supplier-sections">
          <FormSection icon="truck" appearance="vivid" title="Datos del proveedor" bare>
            <div className="form-grid supplier-identity-grid">
              <FormField label="Nombre o razón social" icon="edit" error={errors.name?.message}>
                <Input autoFocus maxLength={180} autoComplete="organization" readOnly={Boolean(company)} {...register("name")} placeholder="Ej. Distribuidora Andina"/>
              </FormField>
              <FormField label="RUC" optional error={errors.taxId?.message}>
                <Input
                  className="supplier-ruc-input"
                  readOnly={Boolean(company)}
                  icon="badge"
                  inputMode="numeric"
                  pattern="[0-9]*"
                  maxLength={11}
                  autoComplete="off"
                  onInput={event=>{
                    const clean=event.currentTarget.value.replace(/[^0-9]/g,"");
                    if(clean!==event.currentTarget.value)event.currentTarget.value=clean;
                  }}
                  {...register("taxId")}
                  placeholder="Ej. 20123456789"
                />
              </FormField>
            </div>
          </FormSection>

          {!editing&&<div className="form-grid">
            {company?<div className="span-2">
              <InlineNotice tone={unavailable?"warning":"success"}>
                {!company.active?"La empresa está inactiva en el maestro."
                  :company.supplierId?company.supplierStatus==="active"?"La empresa ya tiene un perfil de proveedor."
                    :"El perfil de proveedor existe. Reactívalo desde el listado de Compras."
                    :`Se usará la empresa «${company.name}».`}
              </InlineNotice>
              <Button kind="secondary" onClick={()=>{setCompany(null);reset(initial);lookup.reset()}}>Cambiar empresa</Button>
            </div>:<>
              <div className="span-2"><Button kind="secondary" icon="search" disabled={lookupPending||(!taxId&&name.length<3)}
                loading={lookupPending} onClick={()=>lookup.mutate(taxId?{country:"PE",documentType:"RUC",documentNumber:taxId}:{q:name})}>
                Buscar empresa externa
              </Button></div>
              {lookup.error&&<div className="span-2"><InlineNotice tone="danger">{lookup.error.message}</InlineNotice></div>}
              {lookup.isSuccess&&!lookupMatches.length&&<div className="span-2"><InlineNotice tone="success">Puedes registrar un proveedor nuevo.</InlineNotice></div>}
              {lookupMatches.map(item=><div key={item.id}><Button kind="secondary" onClick={()=>selectCompany(item)}>
                {item.name} {item.documentNumber&&`· ${item.documentNumber}`}
              </Button></div>)}
            </>}
          </div>}

          <section className="purchase-form-section" aria-labelledby="supplier-contact-title">
            <div className="purchase-lines-section-head">
              <h3 className="form-section-title" id="supplier-contact-title">
                <IconTile name="phone" tone="brand" appearance="vivid" size="sm"/>Contacto
              </h3>
              <span className="purchase-section-count">Opcional</span>
            </div>
            <div className="form-grid">
              <FormField label="Teléfono" error={errors.phone?.message}>
                <Input icon="phone" type="tel" inputMode="tel" maxLength={40} autoComplete="tel" readOnly={Boolean(company)} {...register("phone")} placeholder="Ej. 987 654 321"/>
              </FormField>
              <FormField label="Correo electrónico" error={errors.email?.message}>
                <Input icon="mail" type="email" inputMode="email" maxLength={180} autoComplete="email" readOnly={Boolean(company)} {...register("email")} placeholder="compras@proveedor.com"/>
              </FormField>
            </div>
          </section>
        </div>
      </ModalBody>
      <ModalFooter>
        <ModalCancel/>
        <Button type="submit" disabled={busy||lookupPending||mustCheckDocument||unavailable} loading={busy}>
          {company&&!company.supplierId?"Habilitar proveedor":busy?"Guardando…":"Guardar"}
        </Button>
      </ModalFooter>
    </ModalForm>
  </Modal>;
}

function PurchaseDetail({order,mode,canManage,canApprove,canReceive,busy,pending,currency,country,timezone,close,edit,changeStatus,approve,receive,cancel,viewReceipt,viewingReceiptId}:{order:PurchaseOrder;mode:"view"|"review";canManage:boolean;canApprove:boolean;canReceive:boolean;busy:boolean;/** Acción en curso: su botón muestra el gerundio y el spinner. */pending?:"approve"|"draft"|"pending_approval"|"cancelled";currency:string;country?:string|null;timezone?:string|null;close:()=>void;edit:()=>void;changeStatus:(next:"draft"|"pending_approval"|"cancelled")=>void;approve:()=>void;receive:()=>void;cancel:()=>void;viewReceipt:(id:string)=>void;viewingReceiptId:string}){
  const money=useMoney();
  const meta=statusMeta[order.status];
  const receivable=order.status==="approved"||order.status==="partially_received";
  const cancellable=order.status==="draft"||order.status==="pending_approval"||order.status==="approved";
  const hasReviewActions=mode==="review"&&(canManage||canApprove||canReceive)&&order.status!=="received"&&order.status!=="cancelled";
  const packagedItems=order.items.filter(item=>item.presentationType!=="unit"&&Number(item.stockQuantity)>0);
  const totalRequested=order.items.reduce((sum,item)=>sum+Number(item.quantity),0);
  const totalReceived=order.items.reduce((sum,item)=>sum+Number(item.receivedQuantity),0);
  const receiptProgress=totalRequested>0?Math.min(100,Math.round((totalReceived/totalRequested)*100)):0;
  const showProgress=receivable||order.status==="received";
  const history=order.history??[];
  return <div className="modal-backdrop modal-overlay-in"><Dialog onResponseClose={close} className="crud-modal purchase-detail-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="purchase-detail-title" aria-busy={busy}><ModalHeader title={mode==="view"?"Detalle de orden":"Revisar orden"} titleId="purchase-detail-title" onClose={close} busy={busy} closeLabel="Cerrar"/><div className="purchase-detail-body">
    <section className="purchase-detail-summary">
      <div className="purchase-detail-identity">
        <IconTile name="truck" tone="primary" appearance="vivid" size="lg"/>
        <div className="purchase-detail-supplier">
          <small>Proveedor</small>
          <b>{order.supplierName}</b>
          <div className="purchase-detail-meta">
            <div><Icon name="clock" size={14}/><small>Creada</small><b>{formatRegionalDateTime(order.createdAt,{country,timeZone:timezone},{dateStyle:"medium",timeStyle:"short"})}</b></div>
            <div><Icon name="calendar" size={14}/><small>Entrega</small><b>{order.expectedAt?formatRegionalCalendarDate(order.expectedAt,country,{dateStyle:"medium"}):"Sin fecha"}</b></div>
          </div>
        </div>
      </div>
      <div className="purchase-detail-total"><small>Total de la orden</small><strong>{currency}</strong><span>{order.itemCount} {order.itemCount===1?"artículo":"artículos"}</span></div>
    </section>
    {order.notes&&<div className="purchase-detail-note-bar"><Icon name="note" size={16}/><div><small>Notas</small><p>{order.notes}</p></div></div>}
    {showProgress&&<div className="purchase-detail-progress" aria-label="Progreso de recepción">
      <div className="purchase-detail-progress-head"><span>Progreso de recepción</span><b>{formatRegionalNumber(totalReceived,country,{maximumFractionDigits:3})} de {formatRegionalNumber(totalRequested,country,{maximumFractionDigits:3})} ({receiptProgress}%)</b></div>
      <div className="purchase-detail-progress-track" role="progressbar" aria-valuenow={receiptProgress} aria-valuemin={0} aria-valuemax={100}><span style={{width:`${receiptProgress}%`}}/></div>
    </div>}
    <section className="purchase-detail-section" aria-labelledby="purchase-items-title">
      <header className="purchase-detail-section-head"><h3 id="purchase-items-title">Artículos de la orden</h3><span className="purchase-section-count">{order.itemCount} {order.itemCount===1?"artículo":"artículos"}</span></header>
      <div className="purchase-detail-lines"><DataTable label="Estado de recepción por artículo" containerClassName="hover-scroll purchase-detail-table-wrap" className="purchase-receipt-progress-table"><thead><tr><th>Artículo</th><th>Presentación</th><th className="numeric-col">Solicitado</th><th className="numeric-col">Recibido</th><th className="numeric-col">Pendiente</th><th className="numeric-col">Costo</th><th className="numeric-col">Total</th></tr></thead><tbody>{order.items.map((item,index)=><tr className={index%2?"alternate":""} key={item.id}><td><b>{item.itemName}</b></td><td className="purchase-presentation-cell">{presentationName(item.presentationType,item.unitsPerPresentation,item.unitName??item.unit,item.presentationName)}</td><td className="numeric-col">{formatRegionalNumber(Number(item.quantity),country,{maximumFractionDigits:3})}</td><td className="numeric-col"><b className="purchase-received-qty">{formatRegionalNumber(Number(item.receivedQuantity),country,{maximumFractionDigits:3})}</b></td><td className="numeric-col"><b className={Number(item.pendingQuantity)>0?"purchase-pending-qty":""}>{formatRegionalNumber(Number(item.pendingQuantity),country,{maximumFractionDigits:3})}</b></td><td className="numeric-col purchase-money">{money(item.unitCost)}</td><td className="numeric-col"><b className="table-amount">{money(item.lineTotal)}</b></td></tr>)}</tbody></DataTable>
      <ul className="purchase-detail-mobile-items">{order.items.map(item=><li key={item.id}>
        <div className="purchase-mobile-item-head"><b>{item.itemName}</b><strong className="purchase-money">{money(item.lineTotal)}</strong></div>
        <p className="purchase-mobile-item-meta">{presentationName(item.presentationType,item.unitsPerPresentation,item.unitName??item.unit,item.presentationName)} · {money(item.unitCost)} c/u</p>
        <dl className="purchase-mobile-item-stats">
          <div><dt>Solicitado</dt><dd><b>{formatRegionalNumber(Number(item.quantity),country,{maximumFractionDigits:3})}</b></dd></div>
          <div><dt>Recibido</dt><dd><b className="purchase-received-qty">{formatRegionalNumber(Number(item.receivedQuantity),country,{maximumFractionDigits:3})}</b></dd></div>
          <div><dt>Pendiente</dt><dd><b className={Number(item.pendingQuantity)>0?"purchase-pending-qty":""}>{formatRegionalNumber(Number(item.pendingQuantity),country,{maximumFractionDigits:3})}</b></dd></div>
        </dl>
      </li>)}</ul></div>
      {packagedItems.length>0&&<div className="purchase-detail-equivalences"><small>Equivalencia en inventario</small><ul>{packagedItems.map(item=><li key={item.id}><span><b>{item.itemName}</b> · {formatRegionalNumber(Number(item.quantity),country,{maximumFractionDigits:3})} × {presentationName(item.presentationType,item.unitsPerPresentation,item.unitName??item.unit,item.presentationName)}</span><strong>Total: {unitQuantityLabel(formatRegionalNumber(Number(item.stockQuantity),country,{maximumFractionDigits:3}),item.unitName??item.unit)}</strong></li>)}</ul></div>}
    </section>
    {(history.length>0||receivable)&&<section className="purchase-detail-section purchase-order-history" aria-labelledby="purchase-history-title">
      <header className="purchase-detail-section-head"><h3 id="purchase-history-title">Recepciones y correcciones</h3>{history.length>0&&<span className="purchase-section-count">{history.length} {history.length===1?"documento":"documentos"}</span>}</header>
      {history.length?<div className="purchase-detail-lines"><ol className="purchase-history-list">{history.map(event=>{const meta=historyMeta[event.kind];return <li className={"purchase-history-event "+event.kind} key={event.id}>
        <span className="purchase-history-icon" aria-hidden="true"><Icon name={meta.icon} size={16}/></span>
        <div><b>{meta.label}</b><small><time dateTime={event.createdAt}>{formatRegionalDateTime(event.createdAt,{country,timeZone:timezone},{dateStyle:"medium",timeStyle:"short"})}</time> · {event.createdByName} · {event.itemCount} {event.itemCount===1?"artículo":"artículos"}</small>{event.reason&&<p>{event.reason}</p>}{event.notes&&<p>{event.notes}</p>}</div>
        {event.kind==="receipt"&&<RowActionButton action="view" label={viewingReceiptId===event.id?"Cargando recepción":`Ver recepción del ${formatRegionalDateTime(event.createdAt,{country,timeZone:timezone},{dateStyle:"medium",timeStyle:"short"})}`} disabled={viewingReceiptId===event.id} aria-busy={viewingReceiptId===event.id} onClick={()=>viewReceipt(event.id)}/>}
      </li>})}</ol></div>:<p className="purchase-history-empty">Todavía no se recibió mercadería de esta orden.</p>}
    </section>}
    {hasReviewActions&&<div className="purchase-next-step" role="note"><Icon name="info" size={16}/><div><b>Siguiente paso</b><span>{nextStepLabel(order.status)}</span></div></div>}
  </div><ModalFooter status={<Status tone={meta.tone}>{meta.label}</Status>} statusLabel="Estado de la orden">{hasReviewActions&&<div className="purchase-detail-actions">{canManage&&cancellable&&<Button action="cancel-record" onClick={cancel} disabled={busy}>Cancelar orden</Button>}{canManage&&order.status==="draft"&&<><Button kind="secondary" icon="edit" onClick={edit} disabled={busy}>Editar</Button><Button icon="arrowRightCircle" onClick={()=>changeStatus("pending_approval")} disabled={busy} loading={pending==="pending_approval"}>{pending==="pending_approval"?"Enviando…":"Enviar a aprobación"}</Button></>}{order.status==="pending_approval"&&<>{canManage&&<Button kind="ghost" icon="chevronLeft" onClick={()=>changeStatus("draft")} disabled={busy} loading={pending==="draft"}>{pending==="draft"?"Volviendo a borrador…":"Volver a borrador"}</Button>}{canApprove&&<Button icon="check" onClick={approve} disabled={busy} loading={pending==="approve"}>{pending==="approve"?"Aprobando…":"Aprobar"}</Button>}</>}{canReceive&&receivable&&<Button kind="primary" icon="stock" onClick={receive} disabled={busy}>{order.status==="partially_received"?"Continuar en Recepciones":"Ir a Recepciones"}</Button>}</div>}</ModalFooter></Dialog></div>;
}
const historyMeta:Record<PurchaseOrderEvent["kind"],{label:string;icon:"stock"|"undo"|"truck"}>={
  receipt:{label:"Recepción",icon:"stock"},
  receipt_correction:{label:"Corrección de recepción",icon:"undo"},
  supplier_return:{label:"Devolución al proveedor",icon:"truck"},
};
function ReceiptHistoryDetail({receipt,canManage,close,startReturn}:{receipt:PurchaseReceiptDetail;canManage:boolean;close:()=>void;startReturn:()=>void}){
 const{location}=useSession();
 const money=useMoney();
 const returnable=receipt.items.some(i=>Number(i.returnableQuantity)>0);
 const totalReturned=receipt.items.reduce((sum,i)=>sum+Number(i.returnedQuantity),0);
 const receiptTotal=receipt.items.reduce((sum,i)=>sum+Number(i.quantity)*Number(i.unitCost),0);
 const packagedItems=receipt.items.filter(i=>i.presentationType!=="unit"&&Number(i.stockQuantity)>0);
 const receiptStatus=!returnable
  ?{tone:"gray" as const,label:"Devuelta o corregida"}
  :totalReturned>0
   ?{tone:"orange" as const,label:"Parcialmente devuelta"}
   :{tone:"green" as const,label:"Recibida"};
 const quantity=(value:string)=>formatRegionalNumber(Number(value),location?.country,{maximumFractionDigits:3});
 const receivedAt=formatRegionalDateTime(receipt.createdAt,{country:location?.country,timeZone:location?.timezone},{dateStyle:"medium",timeStyle:"short"});
 return <div className="modal-backdrop modal-overlay-in" role="presentation"><Dialog onResponseClose={close} className="crud-modal purchase-detail-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="receipt-history-title">
  <ModalHeader title="Recepción de compra" titleId="receipt-history-title" onClose={close} closeLabel="Cerrar"/>
  <div className="purchase-detail-body">
   <section className="purchase-detail-summary">
    <div className="purchase-detail-identity">
     <IconTile name="stock" tone="brand" appearance="vivid" size="lg"/>
     <div className="purchase-receipt-supplier">
      <b>{receipt.supplierName}</b>
      <p className="purchase-receipt-meta-line">
       <span>Recibida {receivedAt}</span>
       <span>Registrada por {receipt.createdByName}</span>
      </p>
     </div>
    </div>
    <div className="purchase-detail-total"><small>Total recibido</small><strong>{money(receiptTotal)}</strong><span>{receipt.items.length} {receipt.items.length===1?"artículo":"artículos"}</span></div>
   </section>
   {receipt.notes&&<div className="purchase-detail-note-bar"><div><small>Notas</small><p>{receipt.notes}</p></div></div>}
   <section className="purchase-detail-section" aria-labelledby="receipt-items-title">
    <header className="purchase-detail-section-head"><h3 id="receipt-items-title">Artículos recibidos</h3><span className="purchase-section-count">{receipt.items.length} {receipt.items.length===1?"artículo":"artículos"}</span></header>
    <div className="purchase-detail-lines">
     <DataTable label="Artículos de la recepción" containerClassName="hover-scroll purchase-detail-table-wrap" className="purchase-receipt-progress-table">
      <thead><tr><th>Artículo</th><th>Presentación</th><th className="numeric-col">Recibido</th><th className="numeric-col">Devuelto / corregido</th><th className="numeric-col">Disponible</th><th className="numeric-col">Costo</th><th className="numeric-col">Total</th></tr></thead>
      <tbody>{receipt.items.map((i,index)=>{const lineTotal=Number(i.quantity)*Number(i.unitCost);return <tr className={index%2?"alternate":""} key={i.id}><td><b>{i.itemName}</b></td><td className="purchase-presentation-cell">{presentationName(i.presentationType,i.unitsPerPresentation,undefined,i.presentationName)}</td><td className="numeric-col"><b className="purchase-received-qty">{quantity(i.quantity)}</b></td><td className="numeric-col"><b className={Number(i.returnedQuantity)>0?"purchase-pending-qty":""}>{quantity(i.returnedQuantity)}</b></td><td className="numeric-col"><b>{quantity(i.returnableQuantity)}</b></td><td className="numeric-col purchase-money">{money(i.unitCost)}</td><td className="numeric-col"><b className="table-amount">{money(lineTotal)}</b></td></tr>})}</tbody>
     </DataTable>
     <ul className="purchase-detail-mobile-items">{receipt.items.map(i=>{const lineTotal=Number(i.quantity)*Number(i.unitCost);return <li key={i.id}>
      <div className="purchase-mobile-item-head"><b>{i.itemName}</b><strong className="purchase-money">{money(lineTotal)}</strong></div>
      <p className="purchase-mobile-item-meta">{presentationName(i.presentationType,i.unitsPerPresentation,undefined,i.presentationName)} · {money(i.unitCost)} c/u</p>
      <dl className="purchase-mobile-item-stats">
       <div><dt>Recibido</dt><dd><b className="purchase-received-qty">{quantity(i.quantity)}</b></dd></div>
       <div><dt>Devuelto</dt><dd><b className={Number(i.returnedQuantity)>0?"purchase-pending-qty":""}>{quantity(i.returnedQuantity)}</b></dd></div>
       <div><dt>Disponible</dt><dd><b>{quantity(i.returnableQuantity)}</b></dd></div>
      </dl>
     </li>})}</ul>
    </div>
    {packagedItems.length>0&&<div className="purchase-detail-equivalences"><small>Ingreso a inventario</small><ul>{packagedItems.map(i=><li key={i.id}><span><b>{i.itemName}</b> · {quantity(i.quantity)} × {presentationName(i.presentationType,i.unitsPerPresentation,undefined,i.presentationName)}</span><strong>Total: {quantity(i.stockQuantity)}</strong></li>)}</ul></div>}
   </section>
  </div>
  <ModalFooter status={<Status tone={receiptStatus.tone}>{receiptStatus.label}</Status>} statusLabel="Estado de la recepción">{canManage&&returnable&&<div className="purchase-detail-actions"><Button kind="danger-outline" icon="undo" onClick={startReturn}>Corregir / devolver</Button></div>}</ModalFooter>
 </Dialog></div>;
}

function PurchaseDetailError({message,close}:{message:string;close:()=>void}){return <div className="modal-backdrop modal-overlay-in" role="presentation"><Dialog onResponseClose={close} className="crud-modal purchase-detail-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="purchase-detail-error-title"><ModalHeader title="No pudimos cargar el detalle" titleId="purchase-detail-error-title" onClose={close} closeLabel="Cerrar"/><ErrorState title="Detalle no disponible" text={message}/></Dialog></div>}

function PurchaseEditorError({message,close,retry}:{message:string;close:()=>void;retry:()=>void}){return <div className="modal-backdrop modal-overlay-in" role="presentation"><Dialog onResponseClose={close} className="crud-modal purchase-order-modal modal-panel-in" role="dialog" aria-modal="true" aria-labelledby="purchase-editor-error-title"><ModalHeader title="No pudimos preparar el formulario" titleId="purchase-editor-error-title" onClose={close} closeLabel="Cerrar"/><ErrorState title="Catálogos no disponibles" text={message} onRetry={retry}/></Dialog></div>}

function presentationName(type:string,factor:string,unit?:string,name?:string){
  if(type==="unit")return unit??name??type;
  const formatted=formatRegionalNumber(Number(factor),undefined,{maximumFractionDigits:3});
  const content=unit?unitQuantityLabel(formatted,unit):formatted;
  return `${name??type} de ${content}`;
}
function nextStepLabel(status:PurchaseStatus){if(status==="draft")return"Completa la orden y envíala para aprobación.";if(status==="pending_approval")return"Revisa el total y aprueba antes de recibir.";if(status==="approved")return"Registra lo que realmente llegó; la orden no movió stock.";if(status==="partially_received")return"Completa las cantidades que aún están pendientes.";return"Sin acciones pendientes."}

