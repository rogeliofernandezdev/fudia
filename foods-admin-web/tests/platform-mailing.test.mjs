import {liveResponseStub} from "./helpers/live-response-stub.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url),root=new URL("../",import.meta.url);
const read=file=>readFileSync(new URL(file,root),"utf8");
function compile(file,resolve,context={}){const exports={};vm.runInNewContext(ts.transpileModule(read(file),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:resolve,...context});return exports;}
const idempotency={newOperationKey:()=>"test-operation-key",idempotencyHeader:key=>({"Idempotency-Key":key}),beginPendingOperation:(slot,payload,key)=>key,endPendingOperation:()=>{},settlePendingOperation:()=>{}};
const sessionStub=()=>({location:{country:"PE",timezone:"America/Lima"},user:{platformAdmin:true}});

test("correos: la API usa las rutas de plataforma del contrato",async()=>{
 const calls=[];
 const api=compile("src/modules/platform/infrastructure/platform-api.ts",name=>{
  if(name==="@/shared/live/live-responses")return liveResponseStub;
  if(name==="@/shared/api/client")return{ApiClientError:class extends Error{},apiFetch:async()=>({})};
  if(name==="@/shared/session/expire-session")return{expireBrowserSession(){}};
  if(name==="@/shared/api/idempotency")return idempotency;
  if(name==="../domain/concierge-usage")return{};
  return require(name);
 },{URLSearchParams,fetch:async(url,init={})=>{calls.push({method:init.method??"GET",url,body:init.body?JSON.parse(init.body):undefined});return{status:200,ok:true,headers:{get:()=>null},text:async()=>"{}"}},});
 await api.listMailingSettings();
 await api.setMailingSettingActive("signup",false);
 await api.listMailingMessages({status:"dead",q:"ops",page:2,pageSize:5});
 assert.deepEqual(calls.map(call=>call.method),["GET","PATCH","GET"]);
 assert.equal(calls[0].url,"/api/platform/mailing/settings");
 assert.equal(calls[1].url,"/api/platform/mailing/settings/signup");
 assert.deepEqual(calls[1].body,{active:false});
 const params=new URL(`http://x${calls[2].url}`).searchParams;
 assert.deepEqual([params.get("status"),params.get("q"),params.get("page"),params.get("pageSize")],["dead","ops","2","5"]);
});

function mountPage({settings,messages,settingsError=false,messagesError=false,loading=false}={}){
 const queries=[],mutations=[],notices=[],state=[];let mutationIndex=0,stateIndex=0;
 const compiled=compile("src/modules/platform/presentation/platform-mailing-page.tsx",name=>{
  if(name==="react")return{useState:initial=>{const slot=stateIndex++;if(!(slot in state))state[slot]=typeof initial==="function"?initial():initial;return[state[slot],value=>{state[slot]=value}]}};
  if(name==="@tanstack/react-query")return{
   useQueryClient:()=>({invalidateQueries:query=>queries.push(query)}),
   useQuery:options=>{queries.push(options);const key=options.queryKey[0];
    if(key==="platform-mailing-settings"){if(loading)return{isLoading:true,isError:false,isFetching:false,data:undefined,refetch:()=>{}};if(settingsError)return{isLoading:false,isError:true,isFetching:false,error:{message:"Sin conexión"},data:undefined,refetch:()=>{}};return{isLoading:false,isError:false,isFetching:false,data:settings,refetch:()=>{}}}
    if(loading)return{isLoading:true,isError:false,isFetching:false,data:undefined,refetch:()=>{}};
    if(messagesError)return{isLoading:false,isError:true,isFetching:false,error:{message:"Sin conexión"},Data:undefined,data:undefined,refetch:()=>{}};
    return{isLoading:false,isError:false,isFetching:false,data:messages,refetch:()=>{}}},
   useMutation:options=>{mutations[mutationIndex++]=options;return{isPending:false,mutate:async input=>{try{const result=await mutations[0].mutationFn(input);mutations[0].onSuccess?.(result,input)}catch{}}}},
  };
  if(name==="@/providers")return{useFeedback:()=>({notify:value=>notices.push(value)}),useSession:()=>sessionStub()};
  if(name==="@/shared/i18n/regional-format")return{formatRegionalDateTime:()=>"29/11/26 10:00"};
  if(name==="../infrastructure/platform-api")return{
   listMailingSettings:()=>({enabled:true,items:[]}),
   setMailingSettingActive:async(type,active)=>({type,active}),
   listMailingMessages:async input=>({items:[],total:0,page:input.page,pageSize:input.pageSize}),
  };
  if(name.endsWith(".css"))return{};
  if(name==="@/design-system/data-table")return{DataTable:"DataTable"};
  if(name==="@/design-system"||name==="@/design-system/icons")return new Proxy({},{get:(_,key)=>{
   if(key==="PageHeader")return props=>({props,children:props.children});
   if(key==="ConfirmDialog")return props=>({props,children:props.children});
   if(key==="ErrorState"||key==="EmptyState"||key==="TableSkeleton"||key==="Status"||key==="InlineNotice"||key==="Pagination"||key==="SearchField"||key==="Select"||key==="Icon"||key==="Button")return props=>({props,children:props.children});
   if(key==="RowActionButton")return props=>({props,children:props.children});
   return key;
  }});
  return require(name);
 },{crypto:{randomUUID:()=>"test-key"}});
 const render=()=>{stateIndex=0;mutationIndex=0;queries.length=0;return nodes(compiled.PlatformMailingPage())};
 return{render,state,queries,mutations,notices};
}
function nodes(tree,out=[]){if(Array.isArray(tree)){tree.forEach(node=>nodes(node,out));return out}if(tree&&typeof tree==="object"){out.push(tree);nodes(tree.props?.children,out)}return out}

const settingsData={enabled:false,transport:"sin transporte configurado",items:[
 {type:"signup",label:"Registro de usuario",description:"Bienvenida al crear un usuario en una empresa.",active:true},
 {type:"password_recovery",label:"Recuperación de contraseña",description:"Reservado: se envía cuando exista el flujo de restablecimiento.",active:true},
 {type:"ops_alert",label:"Alertas operativas",description:"Avisa al equipo de plataforma cuando una condición crítica se cumple.",active:false},
]};
const messagesData={items:[
 {id:"m1",type:"signup",recipient:"ana@fudia.app",subject:"Bienvenido a Fudia · Pollería",status:"delivered",attempts:1,lastError:null,createdAt:"2026-11-29T10:00:00Z",deliveredAt:"2026-11-29T10:00:03Z"},
 {id:"m2",type:"ops_alert",recipient:"ops@fudia.app",subject:"Fudia · Bandeja de salida estancada",status:"pending",attempts:1,lastError:"dial failed",createdAt:"2026-11-29T11:00:00Z",deliveredAt:null},
 {id:"m3",type:"ops_alert",recipient:"ops@fudia.app",subject:"Fudia · Eventos agotados",status:"dead",attempts:5,lastError:"dial failed",createdAt:"2026-11-29T12:00:00Z",deliveredAt:null},
],total:3,page:1,pageSize:10};

test("correos: la pantalla muestra el catálogo del API y el estado efectivo",()=>{
 const view=mountPage({settings:settingsData,messages:messagesData});
 const all=view.render();
 const notice=all.find(node=>node.props?.title==="Envío deshabilitado");
 assert.ok(notice,"sin transporte debe explicar por qué no se envía");
 assert.match(String(notice.props.children),/sin transporte configurado/);
 const rows=all.filter(node=>node.props?.stateLabel&&String(node.props.stateLabel).startsWith("Estado de"));
 assert.deepEqual(rows.map(row=>row.props.stateLabel),["Estado de Registro de usuario","Estado de Recuperación de contraseña","Estado de Alertas operativas"],"el catálogo viene del API, no hardcodeado");
 // El switch apagado del tipo se distingue del kill-switch global.
 assert.ok(all.some(node=>String(node.props?.children)==="Inactivo"));
});

test("correos: alternar un tipo pide confirmación y llama al PATCH",async()=>{
 const view=mountPage({settings:settingsData,messages:messagesData});
 const row=view.render().find(node=>String(node.props?.stateLabel)==="Estado de Alertas operativas");
 row.props.onClick();
 const confirm=view.render().find(node=>String(node.props?.title).startsWith("¿Activar"));
 assert.ok(confirm,"el tipo inactivo ofrece activarse");
 await confirm.props.onConfirm();
 assert.equal(view.notices[0].title,"Tipo activado");
 // La confirmación para desactivar usa tono de peligro.
 const active=view.render().find(node=>String(node.props?.stateLabel)==="Estado de Registro de usuario");
 active.props.onClick();
 const deactivation=view.render().find(node=>String(node.props?.title).startsWith("¿Desactivar"));
 assert.equal(deactivation.props.tone,"danger");
});

test("correos: la bandeja lista estados suaves e identifica por destinatario",()=>{
 const view=mountPage({settings:settingsData,messages:messagesData});
 const all=view.render();
 for(const[label,tone]of[["Pendiente","orange"],["Entregado","green"],["Agotado","gray"]]){
  const status=all.find(node=>node.props?.tone!==undefined&&String(node.props?.children)===label);
  assert.ok(status,`falta ${label}`);
  assert.equal(status.props.tone,tone,"estados suaves, sin recolorear por pantalla");
 }
 assert.ok(all.some(node=>String(node.props?.children).includes("ana@fudia.app")));
 assert.ok(all.some(node=>String(node.props?.children).includes("Pollería")));
 assert.ok(all.some(node=>String(node.props?.dateTime).includes("2026-11-29")),"la hora usa dateTime accesible");
});

test("correos: datos remotos presentan skeleton, error explícito y vacío",()=>{
 const loading=mountPage({loading:true});
 assert.ok(loading.render().some(node=>String(node.props?.label).includes("Cargando")));
 const failed=mountPage({settings:settingsData,messagesError:true});
 assert.ok(failed.render().some(node=>String(node.props?.title)==="No pudimos cargar los correos"));
 const empty=mountPage({settings:settingsData,messages:{items:[],total:0,page:1,pageSize:10}});
 assert.ok(empty.render().some(node=>String(node.props?.title)==="Aún no hay correos"));
});

test("correos: navegación y rutas exponen la pantalla de plataforma",()=>{
 assert.match(read("src/shared/routing/page-routes.ts"),/platformMailing:"\/platform\/mailing"/);
 const shell=read("src/modules/platform/presentation/platform-shell.tsx");
 assert.match(shell,/>Correos<\/span>/);
 assert.match(shell,/title="Correos"/);
 assert.match(read("src/app/platform/mailing/page.tsx"),/PlatformMailingPage/);
 assert.match(read("src/modules/platform/index.ts"),/export \{PlatformMailingPage\}/);
 assert.match(read("src/modules/platform/presentation/platform-mailing-page.tsx"),/RowActionButton/);
 assert.doesNotMatch(read("src/modules/platform/presentation/platform-mailing-page.tsx"),/"CJ-|CAJ-|REC-|OC-/,"sin códigos generados por la base");
});
