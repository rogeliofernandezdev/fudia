import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url);
const source=readFileSync(new URL("../src/modules/dashboard/presentation/dashboard-spotlight.tsx",import.meta.url),"utf8");

function render(props){
 const exports={};
 const resolve=name=>name==="next/link"?{default:"Link"}:name==="@/design-system/icons"?{Icon:"Icon"}:name.startsWith(".")?{}:require(name);
 vm.runInNewContext(ts.transpileModule(source,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:resolve});
 const nodes=[];
 const visit=node=>{if(!node||typeof node!=="object")return;if(Array.isArray(node)){node.forEach(visit);return}nodes.push(node);visit(node.props?.children)};
 visit(exports.DashboardSpotlight({money:value=>`S/ ${Number(value).toFixed(2)}`,units:value=>String(Number(value)),...props}));
 return {nodes,exports};
}
const text=node=>typeof node==="string"||typeof node==="number"?String(node):Array.isArray(node)?node.map(text).join(""):node&&typeof node==="object"?text(node.props?.children):"";
const product=(name,extra={})=>({name,qty:"3",revenue:"105",productId:`id-${name}`,imageUrl:null,...extra});

test("Destacados muestra cinco platos con foto, posición, importe y unidades",()=>{
 const products=[product("Ceviche",{imageUrl:"https://signed/ceviche"}),product("Lomo"),product("Ají"),product("Causa"),product("Chicha"),product("Sexto")];
 const {nodes}=render({title:"Destacados de hoy",products,menuHref:"/products"});
 const cards=nodes.filter(node=>node.props?.className==="dash-food");
 assert.equal(cards.length,5,"Los cinco más vendidos que entrega el backend");
 const image=nodes.find(node=>node.type==="img");
 assert.equal(image.props.src,"https://signed/ceviche");
 assert.equal(image.props.alt,"Ceviche");
 assert.equal(nodes.filter(node=>node.props?.className==="dash-food-placeholder").length,4,"Sin foto, recuadro neutro con icono");
 assert.deepEqual(nodes.filter(node=>node.props?.className==="dash-food-rank").map(text),["#1","#2","#3","#4","#5"]);
 assert.equal(text(nodes.find(node=>node.props?.className==="dash-food-revenue")),"S/ 105.00");
 assert.equal(text(nodes.find(node=>node.props?.className==="dash-food-units")),"3 und.");
 assert.equal(nodes.find(node=>node.type==="Link")?.props.href,"/products");
});

test("Destacados sin ventas muestra su estado vacío y sin acceso a la carta no enlaza",()=>{
 const {nodes}=render({title:"Destacados de hoy",products:[]});
 assert.ok(nodes.some(node=>node.type==="b"&&text(node)==="Sin productos vendidos todavía"));
 assert.equal(nodes.some(node=>node.type==="Link"),false);
});
