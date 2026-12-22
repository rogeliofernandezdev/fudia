import {confirmedQueryStub,orderCacheStub} from "./helpers/confirmed-query-stub.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url);
const root=new URL("../src/modules/operations/pos/presentation/",import.meta.url);
const tipCalculation={};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../src/modules/operations/tips/domain/calculation.ts",import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:tipCalculation});
const orderMetaExports={};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../src/modules/operations/orders/presentation/order-meta.ts",import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:orderMetaExports,require:()=>({formatRegionalDateTime:()=>""})});
const serviceFlowExports={};
vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../src/modules/operations/orders/domain/service-flow.ts",import.meta.url),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS}}).outputText,{exports:serviceFlowExports});
const detail={order:{waiterId:"waiter",billClosedAt:"2026-10-07T13:00:00Z",id:"order-1",code:"PED-001",channel:"salon",status:"entregado",tableName:"Mesa 04",customerName:"",total:"40",createdAt:"2026-10-07T12:00:00Z",items:[]},paidAmount:"10",remainingAmount:"30",paymentStatus:"partial",payments:[]};
const primitives=Object.fromEntries(["Button","MoneyInput","FormDisclosure","InlineNotice","IconTile","EmptyState","ErrorState","FormField","Icon","Input","PageHeader","Pagination","RowActionButton","SearchField","Select","Status","Textarea","ModalHeader","ModalForm","ModalBody","ModalFooter","ModalWorkspace","ModalItemList","DetailHero","DetailContact","DetailFacts","DetailTimeline","Tabs","Skeleton"].map(name=>[name,name]));
const paymentFormHooks={useState:value=>[typeof value==="function"?value():value,()=>{}],useRef:current=>({current}),useEffect:()=>{}};
function nodes(tree){const result=[];function visit(node){if(!node||typeof node!=="object")return;if(Array.isArray(node)){node.forEach(visit);return}result.push(node);visit(node.props?.children);visit(node.props?.action);visit(node.props?.summary);visit(node.props?.status);visit(node.props?.steps?.map?.(step=>step.aside))}visit(tree);return result}
function compile(file,resolve,extra=""){
 const exports={};
 const source=readFileSync(new URL(file,root),"utf8")+extra;
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:name=>name==="./payment-items-picker"?{PaymentItemsPicker:"PaymentItemsPicker"}:name==="../domain/payment-items"?compile("../domain/payment-items.ts",require):resolve(name)});
 return exports;
}
function mountPage({canManage=true,shift=true,busy=false,initialOrderId="order-1",listed=[],access,selected,userId="waiter",refreshing=false,fetchedAfterMount=true}={}){
 const queries=[],mutations=[],changes=[],sent=[],invalidations=[],notices=[];let stateIndex=0,dynamicIndex=0;
 const resolve=name=>{
  if(name==="@/shared/live/confirmed-queries")return confirmedQueryStub;
  if(name.endsWith("/order-cache"))return orderCacheStub;

  if(name==="next/dynamic")return{default:()=>["RefundDialog","PaymentTicketDialog"][dynamicIndex++]};
  if(name==="./pos-dialogs")return{PaymentForm:"PaymentForm"};
  if(name==="next/link")return{default:"Link"};
  if(name==="react")return{...require(name),useState:value=>{const index=stateIndex++;return[index===0&&selected?selected:value,next=>changes.push({index,next})]}};
  if(name==="@tanstack/react-query")return{
   useQueryClient:()=>({invalidateQueries:options=>invalidations.push(options.queryKey)}),
   useQuery:options=>{queries.push(options);return{isLoading:false,isPending:false,isFetching:refreshing,isFetchedAfterMount:fetchedAfterMount,isError:false,refetch:()=>{},data:options.queryKey[0]==="pos-cash-access"?(access??{shift:shift?{cashRegisterName:"Caja principal",code:"CAJ-001",openedByName:"Ana"}:null}):options.queryKey[0]==="pos-orders"?{items:listed,total:listed.length}:options.queryKey[0]==="payment-methods"?{items:catalog}:options.enabled?detail:undefined}},
   useMutation:options=>{mutations.push(options);return{isPending:busy,mutate:input=>sent.push(input)}},
  };
  if(name.endsWith("/tips"))return tipCalculation;
   if(name==="@/design-system")return primitives;
  if(name==="@/design-system/dialog")return{Dialog:"Dialog"};
  if(name==="@/providers")return{useCurrency:()=>({symbol:"S/",position:"before",decimals:2}),useFeedback:()=>({notify:value=>notices.push(value)}),useMoney:()=>value=>`S/ ${value}`,useSession:()=>({can:()=>canManage,user:{id:userId},location:{country:"PE",timezone:"America/Lima"}})};
  if(name==="@/providers/settings-context")return{useSettings:()=>({currencySymbol:"S/",currencyDecimals:2,currencyPosition:"before"})};
  if(name==="@/shared/i18n/regional-format")return{formatRegionalNumber:value=>String(value),formatRegionalDateTime:()=>"Hoy"};
  if(name==="@/shared/hooks/use-debounced-value")return{useDebouncedValue:value=>value};
  if(name==="@/shared/routing/page-routes")return{pageRoutes:{cash:"/cash"}};
  if(name.endsWith("collection-shift"))return compile("../domain/collection-shift.ts",require);
  if(name==="../domain/types")return compile("../domain/types.ts",require);
  if(name.endsWith("service-flow"))return serviceFlowExports;
  if(name.endsWith("order-meta"))return orderMetaExports;
  if(name.endsWith("order-channel"))return{OrderChannel:"OrderChannel"};
  if(name.endsWith("shift-attribution"))return{cashShiftAttribution:()=>({name:"Ana"})};
  if(name==="@/modules/einvoicing")return{useCheckoutOptions:()=>({isLoading:false,isFetchedAfterMount:true,data:undefined}),fiscalStatusView:{ACCEPTED:{label:"Aceptado"},PENDING:{label:"Emitiendo"}}};
  if(name.startsWith("@/")||name.startsWith("../")||name.startsWith("./"))return{};
  return require(name);
 };
 const compiled=compile("pos-page.tsx",resolve,"\nexport {POSPaymentEntry,POSPaymentLoading,POSDetailDialog};\n");
 const tree=compiled.POSPage({initialOrderId});
 const entry=nodes(tree).find(node=>node.type===compiled.POSPaymentEntry);
 return{...compiled,entry,queries,mutations,changes,sent,invalidations,notices,tree};
}
const catalog=[{code:"cash",name:"Efectivo",affectsCash:true},{code:"card",name:"Tarjeta",affectsCash:false},{code:"yape",name:"Yape",affectsCash:false},{code:"plin",name:"Plin",affectsCash:false}];
test("un colaborador asignado cobra sin cash.manage; al perder el turno se bloquea",()=>{
 const assigned=mountPage({canManage:false,shift:true});
 assert.equal(assigned.entry.props.canCollect,true);
 assert.ok(nodes(assigned.POSPaymentEntry(assigned.entry.props)).some(node=>node.type==="PaymentForm"));
 assigned.entry.props.save({method:"cash",amount:"30",reference:""});
 assert.equal(assigned.sent.length,1);
 const revoked=mountPage({canManage:false,shift:false});
 assert.equal(revoked.entry.props.canCollect,false);
 revoked.entry.props.save({method:"cash",amount:"30",reference:""});
 assert.equal(revoked.sent.length,0);
});

test("el colaborador no abre el cobro ni muestra la acción para la atención de otro mozo",()=>{
 const foreign=mountPage({canManage:false,userId:"other",listed:[{...detail.order,paymentStatus:"partial"}]});
 assert.equal(foreign.entry.props.canCollect,false);
 assert.equal(nodes(foreign.tree).some(node=>node.type==="RowActionButton"&&node.props.action==="charge"),false);
 foreign.entry.props.save({payments:[{method:"cash",amount:30}]});
 assert.equal(foreign.sent.length,0);
 const own=mountPage({canManage:false,listed:[{...detail.order,paymentStatus:"partial"}]});
 assert.ok(nodes(own.tree).some(node=>node.type==="RowActionButton"&&node.props.action==="charge"));
 const cashier=mountPage({canManage:true,userId:"other",listed:[{...detail.order,paymentStatus:"partial"}]});
 assert.ok(nodes(cashier.tree).some(node=>node.type==="RowActionButton"&&node.props.action==="charge"));
});
function entryProps(changes={}){return{loading:false,data:detail,shiftLoading:false,shiftName:"Caja principal",methodsLoading:false,methods:catalog,retryMethods:()=>{},canCollect:true,busy:false,formatMoney:value=>`S/ ${value}`,close:()=>{},retryOrder:()=>{},retryShift:()=>{},save:()=>{},...changes}}

test("Cobrar saldo abre el formulario real, no el detalle, sin registrar pagos al abrir",()=>{
 const view=mountPage();
 assert.ok(view.entry);
 assert.equal(nodes(view.tree).some(node=>node.type===view.POSDetailDialog),false);
 const query=view.queries.find(options=>options.queryKey[1]==="order-1");
 assert.equal(query.enabled,true);
 assert.equal(query.staleTime,0);
 assert.equal(query.refetchOnMount,"always");
 assert.equal(query.refetchOnWindowFocus,false);
 assert.equal(view.sent.length,0);
 const form=nodes(view.POSPaymentEntry(view.entry.props)).find(node=>node.type==="PaymentForm");
 assert.equal(form.type,"PaymentForm");
 assert.equal(form.props.order.id,"order-1");
 assert.equal(form.props.order.paidAmount,"10");
 assert.equal(form.props.order.remainingAmount,"30");
 const draft={method:"cash",amount:"30",reference:""};
 form.props.save(draft);
 assert.equal(view.sent.length,1);
 assert.equal(view.sent[0].orderId,"order-1");
 assert.equal(view.sent[0].draft,draft);
 view.mutations[0].onSuccess({method:"cash",id:"payment-1"},{orderId:"order-1"});
 assert.ok(view.changes.some(change=>change.next===null));
 for(const key of ["pos-orders","pos-order","orders","salon-floor","cash-shift","sales","dashboard"])assert.ok(view.invalidations.some(queryKey=>queryKey[0]===key));
});

test("el ticket abre después del aviso y de la respuesta de pago, nunca en error ni al enviar",()=>{
 const view=mountPage();assert.equal(view.notices.length,0);assert.equal(view.mutations[0].retry,false);
 view.mutations[0].onSuccess({id:"payment-1"},{orderId:"order-1"});
 assert.equal(view.changes.some(change=>change.next?.paymentId),false);
 view.notices[0].onClose();assert.ok(view.changes.some(change=>change.next?.paymentId==="payment-1"&&change.next.orderId==="order-1"));
 const failed=mountPage();failed.mutations[0].onError(new Error("Rechazado"));assert.equal(failed.notices[0].onClose,undefined);assert.equal(failed.changes.length,0);
});

test("Cobrar y Ver detalle de la tabla abren destinos independientes",()=>{
 const view=mountPage({initialOrderId:"",listed:[{...detail.order,paidAmount:detail.paidAmount,remainingAmount:detail.remainingAmount,paymentStatus:detail.paymentStatus}]});
 assert.equal(view.entry,undefined);
 const actions=nodes(view.tree).filter(node=>node.type==="RowActionButton");
 actions.find(node=>node.props.action==="charge").props.onClick();
 actions.find(node=>node.props.action==="view").props.onClick();
 assert.equal(view.changes.filter(change=>change.next==="order-1").length,2);
 assert.equal(view.sent.length,0);
});

test("el cobro espera el pedido y el turno con skeleton, sin formulario con saldo cacheado",()=>{
 const view=mountPage();
 for(const changes of [{loading:true},{shiftLoading:true}]){
  const tree=view.POSPaymentEntry(entryProps(changes));
  assert.equal(nodes(tree).some(node=>node.type==="PaymentForm"),false);
  assert.ok(nodes(tree).some(node=>node.type===view.POSPaymentLoading));
 }
 const skeleton=view.POSPaymentLoading();
 assert.equal(skeleton.props["aria-busy"],"true");
 assert.equal(skeleton.props["aria-label"],"Cargando formulario de cobro");
});
test("la lectura de apertura espera saldo actual; una relectura posterior mantiene montado el formulario",()=>{
 const opening=mountPage({refreshing:true,fetchedAfterMount:false});
 assert.equal(opening.entry.props.loading,true);
 assert.equal(nodes(opening.POSPaymentEntry(opening.entry.props)).some(node=>node.type==="PaymentForm"),false);
 const refreshing=mountPage({refreshing:true});
 assert.equal(refreshing.entry.props.loading,false);
 assert.ok(nodes(refreshing.POSPaymentEntry(refreshing.entry.props)).some(node=>node.type==="PaymentForm"));
});

test("carga y formulario conservan el mismo modal y el formulario no depende de un chunk dinámico",()=>{
 const view=mountPage();
 const loading=view.POSPaymentEntry(entryProps({loading:true,data:undefined}));
 const ready=view.POSPaymentEntry(entryProps());
 const before=nodes(loading).find(node=>node.type==="Dialog"),after=nodes(ready).find(node=>node.type==="Dialog");
 assert.equal(loading.type,ready.type);
 assert.equal(before.type,after.type);
 assert.equal(before.props["aria-labelledby"],after.props["aria-labelledby"]);
 assert.equal(before.props.className,after.props.className);
 assert.equal(nodes(ready).filter(node=>node.type==="Dialog").length,1);
 const source=readFileSync(new URL("pos-page.tsx",root),"utf8");
 assert.match(source,/import \{PaymentForm\} from "\.\/pos-dialogs"/);
});

test("errores de pedido o caja tienen reintento y la caja ausente ofrece ir a Caja",()=>{
 const view=mountPage();let retries=0;
 for(const changes of [{error:"Pedido inaccesible",retryOrder:()=>retries++},{shiftError:"Caja inaccesible",retryShift:()=>retries++}]){
  const tree=view.POSPaymentEntry(entryProps(changes));
  const retry=nodes(tree).find(node=>node.type==="ErrorState"&&node.props.onRetry);
  assert.ok(retry);retry.props.onRetry();
  assert.equal(nodes(tree).some(node=>node.type==="PaymentForm"),false);
 }
 assert.equal(retries,2);
 const missing=nodes(view.POSPaymentEntry(entryProps({shiftName:null})));
 assert.ok(missing.some(node=>node.type==="Link"&&node.props.href==="/cash"));
 assert.equal(missing.some(node=>node.type==="PaymentForm"),false);
});

test("el formulario no permite cobrar sin permiso, pedidos pagados, cancelados o con cuenta abierta",()=>{
 const view=mountPage();
 for(const changes of [{canCollect:false},{data:{...detail,paymentStatus:"paid",remainingAmount:"0"}},{data:{...detail,order:{...detail.order,completedAt:"2026-10-07T14:00:00Z"}}},{data:{...detail,order:{...detail.order,status:"cancelado"}}},{data:{...detail,order:{...detail.order,billClosedAt:undefined,status:"preparando"}}},{data:{...detail,order:{...detail.order,channel:"delivery",status:"preparando"}}},...["confirmado","preparando","listo"].map(status=>({data:{...detail,order:{...detail.order,status}}})),{data:{...detail,order:{...detail.order,serviceItems:[{status:"listo",destination:"bar"}]}}}]){
  assert.equal(nodes(view.POSPaymentEntry(entryProps(changes))).some(node=>node.type==="PaymentForm"),false);
 }
 assert.ok(nodes(view.POSPaymentEntry(entryProps())).some(node=>node.type==="PaymentForm"));
 for(const status of ["listo","en_camino","entregado"])assert.ok(nodes(view.POSPaymentEntry(entryProps({data:{...detail,order:{...detail.order,channel:"delivery",status}}}))).some(node=>node.type==="PaymentForm"));
});

test("el envío se bloquea durante el cobro y conserva separados los detalles de consulta",()=>{
 for(const options of [{busy:true},{canManage:false,shift:false},{shift:false}]){
  const view=mountPage(options);
  view.entry.props.save({method:"cash",amount:"30",reference:""});
  assert.equal(view.sent.length,0);
 }
 const view=mountPage();
 const readonly=view.POSDetailDialog({loading:false,data:detail,canManage:true,hasShift:true,formatMoney:String,formatDateTime:String,close:()=>{},refund:()=>{}});
 assert.equal(nodes(readonly).some(node=>node.type==="PaymentForm"||node.props.type==="submit"),false);
 const route=readFileSync(new URL("../src/app/(admin)/pos/page.tsx",import.meta.url),"utf8");
 assert.match(route,/key=\{params\.orderId\?\?""\}/);
});

test("el formulario de pago tiene Cobrar y envía solo al confirmar",()=>{
 for(const busy of [false,true]){
  let defaults,saved=0;
  const {PaymentForm}=compile("pos-dialogs.tsx",name=>{
   if(name.endsWith("/tips"))return tipCalculation;
   if(name==="@/design-system")return primitives;
   if(name==="@/design-system/dialog")return{Dialog:"Dialog"};
   if(name==="@/shared/i18n/regional-format")return{formatRegionalNumber:String};
   if(name==="@/shared/api/idempotency")return{newOperationKey:()=>"test-operation-key",idempotencyHeader:key=>({"Idempotency-Key":key})};
   if(name==="react-hook-form")return{useForm:options=>{defaults=options.defaultValues;return{register:()=>({}),handleSubmit:save=>()=>save(defaults),formState:{errors:{}}}},useWatch:({name})=>({method:"cash",amount:"30.00"})[name]??""};
   if(name==="react")return{...require(name),...paymentFormHooks};
   if(name==="@/modules/einvoicing")return{CheckoutFiscalSection:"CheckoutFiscalSection",blankFiscalDraft:()=>({documentType:"none",customerDocumentType:"",customerDocumentNumber:"",customerName:"",customerAddress:""}),fiscalRequest:()=>undefined,validateFiscalDraft:()=>({})};
   if(name.endsWith("pos-schema"))return compile("../domain/pos-schema.ts",name=>name.endsWith("tips/domain/calculation")?tipCalculation:require(name));
   if(name.startsWith("../"))return{};
   return require(name);
  });
  const props={order:{...detail.order,paidAmount:detail.paidAmount,remainingAmount:detail.remainingAmount,paymentStatus:detail.paymentStatus},methods:catalog,shiftName:"Caja principal",currency:{symbol:"S/",position:"before"},busy,formatMoney:String,close:()=>{},save:()=>saved++};
  const tree=PaymentForm(props);
  const all=nodes(tree),submit=all.find(node=>node.type==="Button"&&node.props.type==="submit"),form=all.find(node=>node.type==="ModalForm");
  assert.ok(submit);
  assert.equal(submit.props.children,busy?"Cobrando…":"Cobrar","el importe ya está en el visor: el botón no lo repite");
  assert.equal(submit.props.disabled,busy);
  assert.equal(form.props.inert,busy);
  assert.equal(tree.type,"ModalForm","el formulario compartido evita padding heredado y márgenes negativos del pie");
  assert.equal(tree.props.children[0].type,"ModalBody","solo el cuerpo se desplaza");
  assert.equal(tree.props.children[1].type,"ModalFooter","el footer es hermano del cuerpo, no parte del scroll");
  assert.equal(defaults.amount,"30.00");
  assert.equal(saved,0);
  if(!busy){
   const shifts=[{id:"shift-1",cashRegisterName:"Caja principal",openedByName:"Ana"},{id:"shift-2",cashRegisterName:"Caja auxiliar",openedByName:"Rosa"}];
   const unselected=PaymentForm({...props,shiftOptions:shifts});
   const shiftSelect=nodes(unselected).find(node=>node.type==="FormField"&&node.props.label==="Caja para este cobro");
   assert.equal(shiftSelect.props.error,undefined);
   assert.equal(nodes(unselected).find(node=>node.type==="Button"&&node.props.type==="submit").props.disabled,false);
   let prevented=false,focused=false;
   shiftSelect.props.children.props.ref.current={focus:()=>{focused=true}};
   unselected.props.onSubmit({preventDefault:()=>{prevented=true}});
   assert.equal(prevented,true);
   assert.equal(focused,true);
   assert.equal(saved,0);
   form.props.onSubmit();
   assert.equal(saved,1);
  }
 }
});

test("detalle de cobro sigue el patrón del pedido: cabecera con mesa, identidad, pestañas y resumen fijo",()=>{
 const {POSDetailDialog}=mountPage();
 const view=nodes(POSDetailDialog({loading:false,data:{...detail,order:{...detail.order,waiterName:"Daniel Machaca Rojasa",items:[{id:"line-1",name:"Puca picante con chicharrón",qty:"1",unitPrice:"40",note:"Sin sal"}]}},canManage:false,hasShift:false,formatMoney:String,formatDateTime:()=>"7 oct. 2026",close:()=>{},refund:()=>{}}));
 const header=view.find(node=>node.type==="ModalHeader");assert.equal(header.props.title,"Mesa 04");assert.equal(header.props.icon,undefined,"la cabecera no lleva icono");assert.equal(header.props.subtitle,undefined);
 assert.equal(view.some(node=>node.type==="DetailFacts"||node.type==="DetailHero"),false,"sin pestaña Detalles ni datos repetidos");
 assert.deepEqual(Array.from(view.find(node=>node.type==="Tabs").props.items,item=>item.label),["Productos","Pagos"]);
 const identity=nodes(view.find(node=>node.props.className==="pos-detail-identity"));
 assert.equal(identity.find(node=>node.type==="Status").props.tone,"orange");
 assert.ok(identity.some(node=>node.type==="span"&&node.props.children==="PED-001"),"en POS el código solo aparece en el detalle");
 assert.ok(identity.some(node=>node.type==="time"&&node.props.children==="7 oct. 2026"));
 assert.ok(identity.some(node=>node.type==="span"&&node.props.children==="Salón · Atendido por Daniel Machaca Rojasa"));
 assert.equal(view.some(node=>node.type==="DetailContact"),false,"sin cliente no hay tarjeta");
 const workspace=view.find(node=>node.type==="ModalWorkspace");assert.equal(workspace.props.summary.props.className,"modal-summary pos-detail-totals is-band");
 assert.ok(nodes(workspace.props.summary).some(node=>node.props.children==="Pagado neto"));
 assert.ok(nodes(workspace.props.summary).some(node=>node.props.children==="Saldo pendiente"));
 assert.equal(nodes(workspace.props.summary).some(node=>node.type==="Status"),false,"el estado encabeza el cuerpo y no se repite en el resumen");
 assert.equal(view.filter(node=>node.type==="ModalItemList").length,1);
 assert.ok(view.some(node=>node.props.className==="modal-item-quantity"));
 assert.ok(view.some(node=>node.props.children==="Sin pagos registrados."));
 assert.equal(view.some(node=>node.props.className==="pos-detail-summary"),false);
 const paid=nodes(POSDetailDialog({loading:false,data:{...detail,order:{...detail.order,customerName:"Ana"},paidAmount:"40",remainingAmount:"0",paymentStatus:"paid"},canManage:false,hasShift:false,formatMoney:String,formatDateTime:String,close:()=>{},refund:()=>{}}));
 const paidSummary=paid.find(node=>node.type==="ModalWorkspace").props.summary;
 assert.equal(paidSummary.props.className,"modal-summary pos-detail-totals is-band is-paid","el total es una franja a todo el ancho");
 assert.ok(nodes(paidSummary).some(node=>node.props.children==="Total pagado"));
 assert.equal(nodes(paidSummary).some(node=>node.props?.className==="modal-summary-lines"),false,"no repite el total como Total ni Pagado neto");
 assert.equal(nodes(paid).find(node=>node.type==="Status").props.children,"Pagada","mismo nombre de estado que la venta");
 assert.deepEqual(Array.from(view.find(node=>node.type==="Tabs").props.items,item=>item.tone),["primary","primary"],"Productos y Pagos en azul, como en la venta");
 const tipped=nodes(POSDetailDialog({loading:false,data:{...detail,tip:{amount:"4",directToStaff:false},paidAmount:"44",remainingAmount:"0",paymentStatus:"paid"},canManage:false,hasShift:false,formatMoney:String,formatDateTime:String,close:()=>{},refund:()=>{}}));
 const tippedLines=Array.from(nodes(tipped.find(node=>node.type==="ModalWorkspace").props.summary).filter(node=>/^modal-summary-line( |$)/.test(node.props?.className??"")),node=>node.props.children[0].props.children);
 assert.deepEqual(tippedLines,["Total","Propina cobrada"],"la propina cobrada se explica con el total del pedido");
 assert.ok(nodes(tipped.find(node=>node.type==="ModalWorkspace").props.summary).some(node=>node.props.children==="Total pagado con propina"));
 assert.equal(paid.find(node=>node.type==="DetailContact").props.name,"Ana");
 assert.match(readFileSync(new URL("pos-page.tsx",root),"utf8"),/<h3 id="pos-detail-payments-title" className="sr-only">/,"cada panel conserva su título accesible");
});

test("detalle de cobro conserva permisos de devolución, turno y cierre",()=>{
 const {POSDetailDialog}=mountPage();let refunded=0;
 const payment={id:"p1",method:"cash",methodName:"Efectivo",affectsCash:true,amount:"10",netAmount:"8",refundedAmount:"2",createdAt:detail.order.createdAt,cashRegisterName:"Caja principal",createdByName:"Ana"};
 const render=changes=>nodes(POSDetailDialog({loading:false,data:{...detail,payments:[payment]},canManage:true,hasShift:true,formatMoney:String,formatDateTime:String,close:()=>{},refund:()=>refunded++,...changes}));
 const action=render().find(node=>node.type==="Button"&&node.props.children==="Devolver");action.props.onClick();assert.equal(refunded,1);
 assert.equal(render({canManage:false}).some(node=>node.props.children==="Devolver"),false);
 assert.equal(render({hasShift:false}).find(node=>node.props.children==="Devolver").props.disabled,true);
 for(const order of [{...detail.order,completedAt:"2026-10-10T15:00:00Z"},{...detail.order,status:"cancelado"}])assert.equal(render({data:{...detail,order,payments:[payment]}}).some(node=>node.props.children==="Devolver"),false);
});

test("consultar el resumen de pago es secundario y no repite el cobro",()=>{
 const {POSDetailDialog}=mountPage();let opened=0;
 const props={loading:false,data:detail,canManage:false,hasShift:false,formatMoney:String,formatDateTime:String,close:()=>{},refund:()=>{},ticket:()=>opened++};
 const button=nodes(POSDetailDialog(props)).find(node=>node.type==="Button"&&node.props.children==="Previsualizar");
 assert.equal(button.props.kind,"secondary");assert.equal(button.props.icon,"eye");button.props.onClick();assert.equal(opened,1);
 for(const changes of [{loading:true},{error:"Sin conexión"},{data:undefined},{data:{...detail,paidAmount:"0"}}])assert.equal(nodes(POSDetailDialog({...props,...changes})).some(node=>node.props.children==="Previsualizar"),false);
});

test("el detalle distingue propina cobrada, total recibido y consumo pendiente",()=>{
 const {POSDetailDialog}=mountPage();
 const props={loading:false,canManage:false,hasShift:false,formatMoney:value=>`S/ ${value}`,formatDateTime:String,close:()=>{},refund:()=>{}};
 const data={...detail,paidAmount:"40",remainingAmount:"0",tip:{amount:"5",directToStaff:false}};
 let tree=nodes(POSDetailDialog({...props,data}));
 function text(value){if(Array.isArray(value))return value.map(text).join(" ");if(value&&typeof value==="object")return text(value.props?.children);return typeof value==="string"?value:""}
 assert.ok(tree.some(node=>text(node).includes("Propina cobrada S/ 5")));
 assert.ok(tree.some(node=>text(node).includes("Total pagado con propina S/ 45")));
 tree=nodes(POSDetailDialog({...props,data:{...data,tip:{amount:"5",directToStaff:true}}}));
 assert.ok(!tree.some(node=>text(node).includes("Total pagado con propina")));
});

test("detalle de cobro no muestra importes anteriores en carga, error o ausencia de datos",()=>{
 const {POSDetailDialog}=mountPage();const props={loading:false,data:detail,canManage:false,hasShift:false,formatMoney:String,formatDateTime:String,close:()=>{},refund:()=>{}};
 for(const changes of [{loading:true},{error:"Sin conexión"},{data:undefined}]){
  const tree=POSDetailDialog({...props,...changes}),view=nodes(tree);
  assert.equal(view.some(node=>node.props["aria-labelledby"]==="pos-detail-summary-title"),false);
  if(changes.loading)assert.equal(view.some(node=>node.type?.name==="POSDetailLoading"),true,"skeleton con la geometría final");
 else assert.equal(view.find(node=>node.type==="ModalHeader").props.details,undefined);
  if(changes.loading)assert.equal(view.find(node=>node.type==="Dialog").props["aria-busy"],true);
  if(changes.error)assert.equal(view.find(node=>node.type==="ErrorState").props.text,"Sin conexión");
 }
});

test("detalle POS usa el tamaño y la hoja móvil del pedido; el cobro conserva pantalla completa",()=>{
 const css=readFileSync(new URL("pos.css",root),"utf8");
 const order=readFileSync(new URL("../../orders/presentation/order-detail.css",root),"utf8");
 const rule=(sheet,selector)=>sheet.match(new RegExp(`(?:^|\\n)${selector.replace(/[.()]/g,"\\$&")}\\{([^}]*)\\}`))?.[1];
 assert.equal(rule(css,".crud-modal.pos-detail-modal"),rule(order,".crud-modal.order-detail"),"mismo ancho, alto y columna que el pedido");
 assert.match(css,/@media\(max-width:600px\)\{\s*\.crud-modal\.pos-payment-modal\{width:100%;height:100dvh;max-height:100dvh/);
 assert.match(css,/\.modal-backdrop:has\(\.pos-detail-modal\)\{padding:0\}/);
 assert.match(css,/ \.crud-modal\.pos-detail-modal\{width:100%;max-height:calc\(100dvh - var\(--space-4\) - var\(--safe-area-top\)\)\}/);
 assert.equal(css.includes("width:100vw"),false);
 assert.doesNotMatch(css,/\.pos-detail-context/);
 assert.doesNotMatch(css,/\.pos-detail-tabs/,"pestañas compartidas a 12 px del contenido");
});

test("detalle de cobro usa la línea compartida del modal y muestra su barra",()=>{
 const css=readFileSync(new URL("pos.css",root),"utf8");
 assert.doesNotMatch(css,/\.pos-order-lines/,"las líneas de producto usan la línea compartida del modal");
 const shared=readFileSync(new URL("../src/design-system/styles/modal.css",import.meta.url),"utf8");
 assert.match(shared,/\.modal-item-name\{[^}]*font-weight:var\(--weight-semibold\)/);
 // Los modales muestran la barra siempre que hay más contenido; hover-scroll (oculta hasta el hover) queda para vistas como el menú.
 assert.match(shared,/\.modal-body\{[^}]*overflow-y:auto[^}]*scrollbar-width:thin/);
 for(const file of ["pos-page.tsx","../../../sales/presentation/sale-detail-dialog.tsx"])assert.doesNotMatch(readFileSync(new URL(file,root),"utf8"),/modal-body[^"]*hover-scroll/,`${file}: el cuerpo del modal no oculta su barra`);
});

test("el detalle identifica mesa, cliente o venta directa una sola vez",()=>{
 const {POSDetailDialog}=mountPage();
 for(const [order,title] of [
  [{...detail.order,tableName:"10",customerName:"Ana"},"Mesa 10"],
  [{...detail.order,channel:"delivery",tableName:"",customerName:"Ana"},"Ana"],
  [{...detail.order,channel:"pickup",tableName:"",customerName:""},"Venta directa"],
 ]){
  const view=nodes(POSDetailDialog({loading:false,data:{...detail,order},canManage:false,hasShift:false,formatMoney:String,formatDateTime:()=>"Hoy",close:()=>{},refund:()=>{}}));
  assert.equal(view.find(node=>node.type==="ModalHeader").props.title,title);
  assert.equal(view.some(node=>node.type==="DetailFacts"||node.props?.children==="Cliente / mesa"),false);
 }
});

test("el cobro usa el catálogo de medios de pago y la nota de caja sigue a Impacta caja",()=>{
 for(const watched of ["cash","yape"]){
  let defaults;
  const {PaymentForm}=compile("pos-dialogs.tsx",name=>{
   if(name.endsWith("/tips"))return tipCalculation;
   if(name==="@/design-system")return primitives;
   if(name==="@/design-system/dialog")return{Dialog:"Dialog"};
   if(name==="@/shared/i18n/regional-format")return{formatRegionalNumber:String};
   if(name==="@/shared/api/idempotency")return{newOperationKey:()=>"test-operation-key",idempotencyHeader:key=>({"Idempotency-Key":key})};
   if(name==="react-hook-form")return{useForm:options=>{defaults=options.defaultValues;return{register:()=>({}),handleSubmit:save=>()=>save(defaults),formState:{errors:{}}}},useWatch:()=>watched};
   if(name==="react")return{...require(name),...paymentFormHooks};
   if(name==="@/modules/einvoicing")return{CheckoutFiscalSection:"CheckoutFiscalSection",blankFiscalDraft:()=>({documentType:"none",customerDocumentType:"",customerDocumentNumber:"",customerName:"",customerAddress:""}),fiscalRequest:()=>undefined,validateFiscalDraft:()=>({})};
   if(name.endsWith("pos-schema"))return compile("../domain/pos-schema.ts",name=>name.endsWith("tips/domain/calculation")?tipCalculation:require(name));
   if(name.startsWith("../"))return{};
   return require(name);
  });
  const all=nodes(PaymentForm({order:{...detail.order,paidAmount:detail.paidAmount,remainingAmount:detail.remainingAmount,paymentStatus:detail.paymentStatus},methods:catalog,shiftName:"Caja principal",currency:{symbol:"S/",position:"before"},busy:false,formatMoney:String,close:()=>{},save:()=>{}}));
  const labels=all.filter(node=>node.type==="span"&&node.props.className==="pos-method-name").map(node=>node.props.children);
  assert.deepEqual(labels,["Efectivo","Tarjeta","Yape","Plin"],"las opciones vienen del catálogo, en su orden");
  assert.equal(defaults.method,"cash","el primer medio activo queda seleccionado");
  assert.equal(all.some(node=>node.props?.className==="pos-cash-impact"),false,"el cobro no repite un aviso sobre la caja que ya se eligió");
  assert.equal(all.some(node=>node.type==="FormField"&&node.props.label==="Número de operación"),watched!=="cash");
 }
 const source=readFileSync(new URL("pos-dialogs.tsx",root),"utf8");
 assert.equal(source.includes('["cash","card","transfer","other"]'),false,"el cobro no fija los medios en el frontend");
});

test("el cobro espera el catálogo y explica errores o ausencia de medios",()=>{
 const view=mountPage();
 const loading=nodes(view.POSPaymentEntry(entryProps({methodsLoading:true,methods:undefined})));
 assert.ok(loading.some(node=>node.type===view.POSPaymentLoading));
 const failed=nodes(view.POSPaymentEntry(entryProps({methodsError:"Sin conexión",methods:undefined}))).find(node=>node.type==="ErrorState");
 assert.equal(failed.props.title,"No pudimos cargar los medios de pago");
 const empty=nodes(view.POSPaymentEntry(entryProps({methods:[]}))).find(node=>node.type==="EmptyState");
 assert.equal(empty.props.title,"Sin medios de pago para ventas");
 assert.ok(view.queries.some(options=>options.queryKey[0]==="payment-methods"&&options.queryKey[1]==="sales"));
});


test("el administrador usa una caja automáticamente y elige si hay varias, sin asignación",()=>{
 const one={id:"one",cashRegisterName:"Caja Madison",openedByName:"Madison"};
 const two={id:"two",cashRegisterName:"Caja secundaria",openedByName:"Otro cajero"};
 const single=mountPage({access:{canChooseShift:true,shifts:[one],shift:one,assignedShift:null}});
 assert.equal(single.entry.props.shiftName,"Caja Madison");single.entry.props.save({method:"cash",amount:"30",reference:""});assert.equal(single.sent[0].draft.shiftId,"one");
 const multiple=mountPage({access:{canChooseShift:true,shifts:[one,two],shift:null}});
 assert.equal(multiple.entry.props.shiftOptions.length,2);assert.ok(nodes(multiple.POSPaymentEntry(multiple.entry.props)).some(node=>node.type==="PaymentForm"));
 multiple.entry.props.save({method:"cash",amount:"30",reference:""});assert.equal(multiple.sent.length,0);
 const chosen=mountPage({access:{canChooseShift:true,shifts:[one,two],shift:null},selected:{scope:"::waiter",id:"two"}});
 chosen.entry.props.save({method:"cash",amount:"30",reference:""});assert.equal(chosen.sent[0].draft.shiftId,"two");
 const wrongScope=mountPage({access:{canChooseShift:true,shifts:[one,two],shift:null},selected:{scope:"other-local",id:"two"}});
 wrongScope.entry.props.save({method:"cash",amount:"30",reference:""});assert.equal(wrongScope.sent.length,0);
 const noBoxes=mountPage({access:{canChooseShift:true,shifts:[],shift:null}});
 assert.equal(nodes(noBoxes.POSPaymentEntry(noBoxes.entry.props)).some(node=>node.type==="PaymentForm"),false);
});

test("venta por mostrador: la bandeja muestra origen, número y productos sin repetir la preparación, y se cobra antes de prepararse",()=>{
 const counter={id:"counter-1",code:"PED-7A9A049D",channel:"recojo",origin:"counter",status:"confirmado",customerName:"Ana",tableName:"",itemsText:"2 × Ceviche, 1 × Chicha",total:"55",paidAmount:"0",remainingAmount:"55",paymentStatus:"pending",createdAt:"2026-11-02T12:00:00Z"};
 const view=mountPage({initialOrderId:"",listed:[counter]});
 const text=JSON.stringify(nodes(view.tree).map(node=>node.props?.children).filter(child=>typeof child==="string"||Array.isArray(child)));
 assert.ok(nodes(view.tree).some(node=>node.type==="OrderChannel"&&node.props.channel==="recojo"&&node.props.origin==="counter"),"origen «Mostrador» con el canal compartido");
 assert.ok(text.includes("PED-7A9A049D · 2 × Ceviche, 1 × Chicha"),"número del pedido y productos");
 assert.equal(nodes(view.tree).some(node=>node.type==="Status"&&node.props.children==="Confirmado"),false,"la preparación se sigue en Pedidos, no en Cobros");
 const charge=nodes(view.tree).find(node=>node.type==="RowActionButton"&&node.props.action==="charge");
 assert.ok(charge&&!charge.props.disabled,"preparación y pago son independientes");
 assert.equal(serviceFlowExports.canChargeAccount({...counter,origin:"counter",status:"cancelado"}),false);
 assert.equal(serviceFlowExports.canChargeAccount({...counter,origin:undefined}),false,"recojo sigue esperando que esté listo");
});

test("la misma mesa distingue sus atenciones por número de pedido sin agregar fechas ni duplicar el número",()=>{
 const listed=["PED-101","PED-102"].map((code,index)=>({...detail.order,id:`order-${index}`,code,tableName:"Mesa 3",paidAmount:"10",remainingAmount:"0",paymentStatus:"paid"}));
 const view=mountPage({initialOrderId:"",listed});
 const rows=nodes(view.tree).filter(node=>node.type==="tr"&&node.props.children?.some?.(cell=>cell?.type==="td"));
 assert.equal(rows.length,2);
 assert.deepEqual(rows.map(row=>nodes(row).find(node=>node.props.className==="pos-order-reference").props.children),["PED-101","PED-102"]);
 for(const row of rows)assert.equal(nodes(row).some(node=>node.type==="time"),false,"solo el número, sin fecha ni hora");
 const unnamed=mountPage({initialOrderId:"",listed:[{...listed[0],tableName:"",customerName:""}]});
 assert.equal(nodes(unnamed.tree).filter(node=>node.props.className==="pos-order-reference").length,0,"si el número ya es el título no se repite");
});

test("montos rápidos de efectivo: exacto y redondeos 1-2-5 sin catálogo de billetes",()=>{
 const {cashSuggestions}=compile("../domain/pos-schema.ts",name=>name.endsWith("tips/domain/calculation")?tipCalculation:require(name));
 assert.deepEqual([...cashSuggestions(10)],[10,20,50,100]);
 assert.deepEqual([...cashSuggestions(19.85)],[19.85,20,50,100]);
 assert.deepEqual([...cashSuggestions(37.5)],[37.5,40,50,100]);
 assert.deepEqual([...cashSuggestions(8.5)],[8.5,9,10,20]);
 assert.deepEqual([...cashSuggestions(0)],[]);
});

test("cobro en dos paneles: el visor muestra falta o vuelto y el pago parcial queda plegado",()=>{
 for(const [received,label,result] of [["","Vuelto","—"],["20","Falta","10"],["50","Vuelto","20"]]){
  const {PaymentForm}=compile("pos-dialogs.tsx",name=>{
   if(name.endsWith("/tips"))return tipCalculation;
   if(name==="@/design-system")return primitives;
   if(name==="@/design-system/dialog")return{Dialog:"Dialog"};
   if(name==="@/shared/i18n/regional-format")return{formatRegionalNumber:String};
   if(name==="@/shared/api/idempotency")return{newOperationKey:()=>"test-operation-key",idempotencyHeader:key=>({"Idempotency-Key":key})};
   if(name==="react-hook-form")return{useForm:()=>({register:()=>({}),setValue:()=>{},handleSubmit:()=>()=>{},formState:{errors:{}}}),useWatch:({name})=>({method:"cash",amount:"30.00",receivedAmount:received})[name]??""};
   if(name==="react")return{...require(name),...paymentFormHooks};
   if(name==="@/modules/einvoicing")return{CheckoutFiscalSection:"CheckoutFiscalSection",blankFiscalDraft:()=>({}),fiscalRequest:()=>undefined,validateFiscalDraft:()=>({})};
   if(name.endsWith("pos-schema"))return compile("../domain/pos-schema.ts",name=>name.endsWith("tips/domain/calculation")?tipCalculation:require(name));
   if(name.startsWith("../"))return{};
   return require(name);
  });
  const all=nodes(PaymentForm({order:{...detail.order,paidAmount:detail.paidAmount,remainingAmount:detail.remainingAmount,paymentStatus:detail.paymentStatus},methods:catalog,shiftName:"Caja principal",currency:{symbol:"S/",position:"before"},busy:false,formatMoney:String,close:()=>{},save:()=>{}}));
  const summary=all.find(node=>node.type==="aside"&&node.props.className==="pos-checkout-summary");
  assert.ok(summary,"el resumen vive en el visor lateral");
  const box=all.find(node=>String(node.props?.className).split(" ").includes("pos-checkout-result"));
  assert.deepEqual(Array.from(box.props.children).filter(child=>["span","strong"].includes(child?.type)).map(child=>child.props.children),[label,result]);
  const partial=all.find(node=>node.type==="FormDisclosure");
  assert.equal(partial.props.open,false,"el monto parcial no distrae en el cobro completo");
  assert.equal(all.some(node=>String(node.props?.className).includes("pos-keypad")),false,"sin teclado en pantalla: se escribe directo en el campo");
 }
});

test("cada medio de pago tiene color propio sin depender de su nombre",()=>{
 const {paymentMethodTones}=compile("pos-dialogs.tsx",name=>name==="@/design-system"?primitives:name.endsWith("pos-schema")?{}:name==="react-hook-form"?{}:name==="@/modules/einvoicing"?{}:name.endsWith("/tips")?tipCalculation:name.startsWith("@/")||name.startsWith("../")?{}:require(name));
 const tones=paymentMethodTones([{code:"a",name:"Efectivo",affectsCash:true},{code:"b",name:"Tarjeta",affectsCash:false},{code:"c",name:"Yape",affectsCash:false},{code:"d",name:"Plin",affectsCash:false}]);
 assert.equal(tones.a,"brand","el efectivo es verde");
 assert.equal(new Set([tones.b,tones.c,tones.d]).size,3,"los demás medios no comparten tono");
 assert.equal([tones.b,tones.c,tones.d].includes("brand"),false);
});

test("un pedido pagado en la app solo ofrece registrar ese pago, sin propina, garantías ni descuentos",()=>{
 const view=mountPage();
 const extras={tipPolicy:{mode:"collect"},deposits:[{paymentId:"d"}],payableItems:[{orderItemId:"i"}]};
 const formFor=order=>nodes(view.POSPaymentEntry({...view.entry.props,methods:catalog,data:{...detail,...extras,order:{...detail.order,...order}}})).find(node=>node.type==="PaymentForm").props;
 const prepaid=formFor({externalPrepaid:true,externalProviderName:"WariGoo"});
 assert.equal(prepaid.prepaid,true);
 assert.deepEqual(Array.from(prepaid.methods,method=>[method.code,method.name,method.affectsCash]),[["delivery_platform","Pagado en WariGoo",false]]);
 for(const key of ["benefits","tipPolicy","deposits","payableItems"])assert.equal(prepaid[key],undefined,key);
 const courier=formFor({externalOrderId:"e1",externalProviderName:"WariGoo"});
 assert.equal(courier.fullOnly,true,"el repartidor paga el pedido completo");
 assert.equal(courier.payableItems,undefined,"sin «Solo algunos productos»");
 assert.equal(courier.benefits,undefined,"sin descuentos ni cortesías");
 extras.benefits=[{id:"b",voided:true}];
 assert.equal(formFor({externalOrderId:"e1"}).benefits,undefined,"un beneficio anulado no lo vuelve a mostrar");
 extras.benefits=[{id:"b",voided:false}];
 assert.ok(formFor({externalOrderId:"e1"}).benefits,"uno ya aplicado se puede anular");
 delete extras.benefits;
 assert.equal(courier.methods.length,catalog.length,"conserva los medios de pago del local");
 const normal=formFor({});
 assert.equal(normal.prepaid,false);
 assert.equal(normal.fullOnly,false);
 assert.equal(normal.methods.length,catalog.length);
 for(const key of ["benefits","tipPolicy","deposits","payableItems"])assert.ok(normal[key],key);
});

test("el cobro por monto parcial solo se oculta cuando el pedido se paga completo",()=>{
 const source=readFileSync(new URL("pos-dialogs.tsx",root),"utf8");
 assert.match(source,/!fullOnly&&!byItems&&!hasItemPayments&&<FormDisclosure title="Cobrar solo una parte"/);
});
