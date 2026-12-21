import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url);
const root=new URL("../src/",import.meta.url);

function compile(path,resolve){
 const exports={};
 const source=readFileSync(new URL(path,root),"utf8");
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:resolve});
 return exports;
}

test("El resumen de delivery usa una sola etiqueta y mantiene pendientes y errores explícitos",()=>{
 const {DeliveryPublicationSummary}=compile("modules/delivery-catalog/presentation/delivery-catalog-dialogs.tsx",name=>{
  if(name==="@/design-system")return {Status:"Status"};
  if(name==="@/providers/feedback-provider"||name==="@/shared/live/confirmed-queries"||name==="../infrastructure/api")return {};
  return require(name);
 });
 const summary=DeliveryPublicationSummary({statuses:["published","pending","failed"]});
 assert.equal(summary.type,"Status");
 assert.equal(summary.props.tone,"red");
 assert.equal(summary.props.children,"1 de 3 publicados · 1 error · 1 pendiente");
 assert.equal(DeliveryPublicationSummary({statuses:[undefined,undefined]}).props.children,"Sin publicar");
 assert.equal(DeliveryPublicationSummary({statuses:["published","published"]}).props.tone,"green");
 const single=DeliveryPublicationSummary({statuses:["published"]});
 assert.equal(single.type(single.props).props.children,"Publicado");
});

function mount({publication,product={id:"prod-1",name:"Risotto Italiano",price:"S/ 10.00",active:true}}={}){
 const calls=[];
 let mutationFn;
 const {PublishDeliveryDialog}=compile("modules/delivery-catalog/presentation/delivery-catalog-dialogs.tsx",name=>{
  if(name==="react")return {useState:v=>[v,()=>{}]};
  if(name==="@tanstack/react-query")return {
   useQueryClient:()=>({}),
   useMutation:options=>{
    mutationFn=options.mutationFn;
    return {isPending:false,error:null,data:undefined,mutate:()=>options.mutationFn()};
   },
  };
  if(name==="@/design-system")return Object.fromEntries(["Button","FormField","InlineNotice","Input","Modal","ModalBody","ModalCancel","ModalFooter","ModalForm","Select","Status"].map(k=>[k,k]));
  if(name==="@/providers/feedback-provider")return {useFeedback:()=>({notify:()=>{}})};
  if(name==="@/shared/live/confirmed-queries")return {refreshQueriesAfterWrite:async()=>{}};
  if(name==="../infrastructure/api")return {
   deliveryCatalogKey:["delivery-integrations"],
   deliveryCandidatesKey:["delivery-integration-candidates"],
   connectDeliveryProvider:async()=>({}),
   publishDeliveryProduct:async(...args)=>{calls.push(args);return {id:"pub-1",connectionId:"conn-1",productId:"prod-1",appPrice:"10.00",status:"pending"}},
  };
  return require(name);
 });
 const targets=[{
  connection:{id:"conn-1",companyId:"comp-1",provider:"warigoo",businessName:"Negocio Dev",verification:{level:"declared",code:"ok",checkedAt:"2026-12-21T00:00:00Z",contract:{version:"1.0.0",operations:["connections.confirm","catalog.publish","catalog.price"]}}},
  provider:{code:"warigoo",name:"WariGoo",priceStepCents:10},
 }];
 const dialog=PublishDeliveryDialog({targets,product,publications:publication?[publication]:[],currencySymbol:"S/",close:()=>{}});
 // Render inner PublicationForm function component directly.
 const tree=typeof dialog.type==="function"?dialog.type(dialog.props):dialog;
 const nodes=[];
 function visit(node){
  if(!node||typeof node!=="object")return;
  if(Array.isArray(node)){node.forEach(visit);return}
  nodes.push(node);
  visit(node.props?.children);
 }
 visit(tree);
 return {nodes,calls,triggerPublish:()=>mutationFn()};
}

test("Publicación en delivery envía el precio de Fudia sin pedir un precio manual para WariGoo",async()=>{
 const {nodes,calls,triggerPublish}=mount();
 assert.equal(nodes.some(node=>node.type==="Input"),false,"no debe pedir un precio manual de WariGoo");
 const publishButton=nodes.find(node=>node.type==="Button"&&node.props.children==="Publicar");
 assert.ok(publishButton);
 assert.equal(publishButton.props.disabled,false,"Publicar está habilitado directamente si el producto está activo");
 await triggerPublish();
 assert.deepEqual(calls,[["conn-1","prod-1"]]);
});

test("Publicación confirmada informa estado de sincronización de precio sin input manual",()=>{
 const {nodes}=mount({
  publication:{id:"pub-1",connectionId:"conn-1",productId:"prod-1",appPrice:"10.00",pendingAppPrice:"12.00",priceSyncStatus:"pending",status:"published"},
 });
 assert.equal(nodes.some(node=>node.type==="Input"),false);
 assert.equal(nodes.some(node=>node.type==="Button"&&node.props.children==="Actualizar precio"),false);
 const status=nodes.find(node=>node.type==="Status"&&node.props.children==="Pendiente de confirmación");
 assert.ok(status);
});

test("Publicación masiva selecciona empresas y envía un lote por destino según su elegibilidad",async()=>{
 const calls=[];
 let pending;
 let savedSelection;
 const targets=[
  {connection:{id:"conn-1",provider:"warigoo",businessName:"Restaurante Centro"},provider:{code:"warigoo",name:"WariGoo",priceStepCents:10}},
  {connection:{id:"conn-2",provider:"other",businessName:"Restaurante Centro"},provider:{code:"other",name:"Otro operador",priceStepCents:1}},
 ];
 let stateIdx=0;
 const products=[
  {productId:"prod-1",name:"Risotto Italiano",categoryName:"Pastas",price:"10.00",eligible:true,status:""},
  {productId:"prod-2",name:"Lomo Saltado",categoryName:"Fondos",price:"28.00",eligible:true,status:"failed"},
  {productId:"prod-3",name:"Ceviche",categoryName:"Entradas",price:"30.00",eligible:true,status:"published"},
  {productId:"prod-4",name:"Combo Dúo",categoryName:"Combos",price:"40.00",eligible:false,reason:"Combos y platos con opciones aún no están disponibles.",status:""},
  {productId:"prod-5",name:"Chaufa",categoryName:"Fondos",price:"25.00",eligible:true,status:"pending"},
 ];
 const other=products.map(item=>item.productId==="prod-1"?{...item,status:"published"}:item.productId==="prod-3"?{...item,status:""}:item);
 const pageItems=products.map((item,index)=>({productId:item.productId,name:item.name,price:item.price,categoryName:item.categoryName,destinations:[{...item,connectionId:"conn-1"},{...other[index],connectionId:"conn-2"}]}));
 const stateValues=[["conn-1","conn-2"],"","","all",pageItems.slice(0,4).map(item=>({...item,destinations:item.destinations.map(destination=>({target:targets.find(({connection})=>connection.id===destination.connectionId),item:destination}))}))];
 let queryOptions;
 const {BulkPublishDeliveryDialog,deliverySearchTerm}=compile("modules/delivery-catalog/presentation/bulk-publish-dialog.tsx",name=>{
  if(name.endsWith(".css"))return {};
  if(name==="react")return {useState:initial=>{const index=stateIdx++;return [stateValues[index]??initial,value=>{if(index===4)savedSelection=value}]},useEffect:()=>{},useRef:()=>({current:null})};
  if(name==="@tanstack/react-query")return {
   useQueryClient:()=>({}),
   useInfiniteQuery:options=>{
    queryOptions=options;
    return {isPending:false,isError:false,isFetching:false,refetch:async()=>{},data:{pages:[{items:pageItems,page:1,hasMore:false}]}};
   },
   useMutation:options=>({isPending:false,error:null,mutate:batches=>{pending=options.mutationFn(batches).then(async results=>{await options.onSuccess(results);return results})}}),
  };
  if(name==="@/design-system")return Object.fromEntries(["Button","EmptyState","ErrorState","FormField","InlineNotice","Modal","ModalBody","ModalCancel","ModalFooter","ModalForm","RadioCheck","SearchField","Select","Skeleton","Status"].map(k=>[k,k]));
  if(name==="@/providers/feedback-provider")return {useFeedback:()=>({notify:()=>{}})};
  if(name==="@/shared/i18n/regional-format")return {formatRegionalNumber:v=>Number(v).toFixed(2)};
  if(name==="@/shared/hooks/use-debounced-value")return {useDebouncedValue:value=>value};
  if(name==="@/shared/live/confirmed-queries")return {refreshQueriesAfterWrite:async()=>{}};
  if(name==="./delivery-catalog-dialogs")return {DeliveryPublicationStatus:"DeliveryPublicationStatus"};
  if(name==="../infrastructure/api")return {
   deliveryCatalogKey:["delivery-integrations"],
   deliveryCandidatesKey:["delivery-integration-candidates"],
   listDeliveryCandidates:async()=>({items:[]}),
   publishDeliveryProductsBatch:async(connectionId,ids)=>{
    calls.push([connectionId,Array.from(ids)]);
    if(connectionId==="conn-2")throw Error("Conexión interrumpida");
    return {publications:ids.map(productId=>({productId,status:"pending"})),skipped:[]};
   },
  };
  return require(name);
 });
 assert.deepEqual(["","l","lom"," lom ","lomo"," lomo saltado "].map(deliverySearchTerm),["","","","","lomo","lomo saltado"],"solo busca desde 4 letras");
 const tree=BulkPublishDeliveryDialog({
  targets,categories:[],currencySymbol:"S/",currencyPosition:"before",currencyDecimals:2,country:"PE",close:()=>{},
 });
 const nodes=[];
 function visit(node){
  if(!node||typeof node!=="object")return;
  if(Array.isArray(node)){node.forEach(visit);return}
  nodes.push(node);
  visit(node.props?.children);
 }
 visit(tree);
 assert.equal(queryOptions.initialPageParam,1);
 assert.equal(queryOptions.gcTime,0);
 assert.equal(queryOptions.meta?.live,undefined,"buscar platos no registra lecturas en vivo");
 assert.equal(queryOptions.getNextPageParam({page:1,hasMore:true}),2);
 assert.equal(queryOptions.getNextPageParam({page:2,hasMore:false}),undefined);
 assert.deepEqual(Array.from(queryOptions.queryKey[1].connectionIds),["conn-1","conn-2"]);
 const checks=nodes.filter(node=>node.type==="RadioCheck");
 assert.deepEqual(checks.slice(0,2).map(node=>node.props.label),["WariGoo","Otro operador"]);
 assert.equal(checks.length,7);
 assert.equal(checks[2].props.disabled,false,"disponible en el primer operador");
 assert.equal(checks[3].props.disabled,false,"fallido es seleccionable para reintento");
 assert.equal(checks[4].props.disabled,false,"publicado en un operador puede enviarse al otro");
 assert.equal(checks[5].props.disabled,true,"no elegible queda deshabilitado");
 assert.equal(checks[6].props.disabled,true,"pendiente de confirmación evita duplicar envío");
 assert.ok(nodes.some(node=>node.props.children===products[3].reason));
 const submit=nodes.find(node=>node.type==="Button"&&node.props.type==="submit");
 assert.equal(submit.props.disabled,false);
 nodes.find(node=>node.type==="ModalForm").props.onSubmit({preventDefault(){}});
 const results=await pending;
 assert.deepEqual(calls,[["conn-1",["prod-1","prod-2"]],["conn-2",["prod-2","prod-3"]]]);
 assert.equal(results[0].sent,2);
 assert.deepEqual(Array.from(results[1].retry),["prod-2","prod-3"]);
 assert.deepEqual(Array.from(savedSelection,product=>[product.productId,Array.from(product.destinations,({target})=>target.connection.id)]),[["prod-2",["conn-2"]],["prod-3",["conn-2"]]]);
});
