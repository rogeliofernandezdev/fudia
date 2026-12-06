import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url);
const source=readFileSync(new URL("../src/modules/dashboard/presentation/dashboard-orders.tsx",import.meta.url),"utf8");
const row=(index)=>({id:`o-${index}`,code:`PED-${index}`,channel:"delivery",status:"preparando",total:"35",createdAt:"2026-12-05T10:00:00Z",attention:{reason:"overdue",label:"Preparación atrasada",since:"2026-12-06T10:00:00Z"}});
const text=node=>node==null?"":typeof node==="object"?Array.isArray(node)?node.map(text).join(""):text(node.props?.children):String(node);
function render(data,overrides={}){
 const exports={},queries=[],requests=[];
 const resolve=name=>{
  if(name==="next/link")return{default:"Link"};
  if(name==="@tanstack/react-query")return{useQuery:options=>{queries.push(options);return{data,isLoading:false,isError:false,...overrides}}};
  if(name==="@/design-system/data-table")return{DataTable:"DataTable"};
  if(name==="@/design-system/icons")return{Icon:"Icon"};
  if(name==="@/design-system/page-header")return{Status:"Status"};
  if(name==="@/providers")return{useMoney:()=>value=>`S/ ${value}`};
  if(name==="@/shared/routing/page-routes")return{pageRoutes:{orders:"/orders"}};
  if(name==="@/modules/operations/orders")return{listOrders:(...args)=>requests.push(args),parseIsoDate:iso=>new Date(iso),serviceChannel:value=>value,orderStatus:()=>({tone:"orange",label:"Preparando"}),channelIcons:{delivery:"delivery"}};
  return require(name);
 };
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:resolve});
 const nodes=[];const visit=node=>{if(!node||typeof node!=="object")return;if(Array.isArray(node)){node.forEach(visit);return}nodes.push(node);visit(node.props?.children)};
 visit(exports.AttentionOrders({}));return{nodes,queries,requests};
}

test("el dashboard pide seis prioridades en una sola lectura y conserva el orden del servidor",()=>{
 const items=[row(9),row(2),row(5),row(1),row(7),row(3)];
 const {nodes,queries,requests}=render({items,total:20,channelOptions:[]});
 const signal={};queries[0].queryFn({signal});
 assert.equal(queries.length,1);assert.equal(requests.length,1);
 assert.equal(requests[0][0].attention,true);assert.equal(requests[0][0].pageSize,6);assert.equal(requests[0][0].page,1);assert.equal(requests[0][1],signal);
 assert.deepEqual(nodes.filter(node=>node.props?.className==="dash-order-code").map(text),items.map(item=>item.code));
 assert.equal(nodes.find(node=>node.props?.className?.includes("dash-card-action")).props.href,"/orders?attention=true");
 assert.equal(text(nodes.find(node=>node.props?.className?.includes("dash-card-action"))),"Ver todos (20)");
 assert.equal(nodes.find(node=>node.props?.className?.includes("dash-order-view")).props.href,"/orders?attention=true&orderId=o-9");
 assert.ok(nodes.some(node=>text(node)==="Preparación atrasada"));
 assert.equal(nodes.find(node=>node.type==="time").props.dateTime,items[0].attention.since,"El reloj es el de la prioridad, no el registro del pedido");
 assert.equal(queries[0].meta.liveThrottle,5000);assert.ok(queries[0].meta.live.includes("catalog"));
});

test("muestra solo los pendientes disponibles y contempla carga, error y todo al día",()=>{
 const short=render({items:[row(1),row(2),row(3)],total:3,channelOptions:[]});
 assert.equal(short.nodes.filter(node=>node.props?.className==="dash-order-code").length,3);
 const empty=render({items:[],total:0,channelOptions:[]});assert.ok(empty.nodes.some(node=>node.type==="b"&&text(node)==="Todo al día"));
 assert.ok(render(undefined,{isLoading:true}).nodes.some(node=>String(node.props?.["aria-busy"])==="true"));
 let retries=0;const failed=render(undefined,{isError:true,error:new Error("Sin conexión"),refetch:()=>retries++});
 assert.ok(failed.nodes.some(node=>node.type==="p"&&text(node)==="Sin conexión"));failed.nodes.find(node=>node.type==="button").props.onClick();assert.equal(retries,1);
});
