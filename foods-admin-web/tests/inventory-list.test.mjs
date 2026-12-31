import {confirmedQueryStub} from "./helpers/confirmed-query-stub.mjs";
import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
import postcss from "postcss";

const require=createRequire(import.meta.url);
const root=new URL("../src/",import.meta.url);
function compile(path,resolve){
 const exports={};
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path,root),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:resolve});
 return exports;
}
const regional=compile("shared/i18n/regional-format.ts",require);
const inventoryLabels=compile("modules/supply/inventory/presentation/inventory-item-labels.tsx",name=>name==="@/design-system"?{Status:"Status",Tag:"Tag"}:require(name));
function nodes(tree,result=[]){if(Array.isArray(tree)){tree.forEach(node=>nodes(node,result));return result}if(tree&&typeof tree==="object"){result.push(tree);nodes(tree.props?.children,result)}return result}
const base={inventoryItemId:"water",name:"Agua mineral San Luis",kind:"product",unit:"botella",quantity:"0",minimumStock:"2",reorderPoint:"2",optimalStock:"5",averageUnitCost:"0",stockValue:"0",status:"out",serviceAreaLabels:[]};
function mount(items,canManage=true){
 const {InventoryPage}=compile("modules/supply/inventory/presentation/inventory-page.tsx",name=>{
  if(name==="@/shared/live/confirmed-queries")return confirmedQueryStub;
  if(name==="react")return {useState:value=>[value,()=>{}]};
  if(name==="next/dynamic")return {default:()=>"DynamicDialog"};
  if(name==="./inventory-item-detail-dialog")return {InventoryItemDetailDialog:"InventoryItemDetailDialog"};
  if(name==="./inventory-item-labels")return inventoryLabels;
  if(name.endsWith(".css")||name.startsWith("../"))return {};
  if(name==="@tanstack/react-query")return {useQueryClient:()=>({}),useMutation:()=>({}),useQuery:options=>({data:{items:options.queryKey[0]==="inventory"?items:[],total:items.length},isLoading:false,isError:false})};
  if(name==="@/providers")return {useFeedback:()=>({notify:()=>{}}),useCurrency:()=>({symbol:"S/",position:"prefix"})};
  if(name==="@/providers/session-context")return {useSession:()=>({can:()=>canManage,location:{id:"local",country:"PE"}})};
  if(name==="@/shared/hooks/use-debounced-value")return {useDebouncedValue:value=>value};
  if(name==="@/shared/i18n/regional-format")return regional;
  if(name.startsWith("@/design-system"))return Object.fromEntries(["Button","EmptyState","ErrorState","Icon","Input","PageHeader","Pagination","RemoteModalSkeleton","RowActionButton","SearchField","Select","Status","TableSkeleton","Tag","Dialog"].map(key=>[key,key]));
  return require(name);
 });
 return nodes(InventoryPage());
}

test("inventario incluye filtros de Stock bajo y Sin stock",()=>{
 const view=mount([base]);
 const select=view.find(node=>node.type==="Select"&&node.props["aria-label"]==="Filtrar por estado");
 assert.ok(select);
 const options=nodes(select).filter(node=>node.type==="option").map(node=>[node.props.value,node.props.children]);
 assert.deepEqual(options,[["active","Activos"],["low","Stock bajo"],["out","Sin stock"],["inactive","Inactivos"],["all","Todos los estados"]]);
});

test("inventario muestra solo stock mínimo, con cero y cantidades fraccionarias",()=>{
 const items=[base,{...base,inventoryItemId:"cola",minimumStock:"5",reorderPoint:"5"},{...base,inventoryItemId:"zero",minimumStock:"0",reorderPoint:"0"},{...base,inventoryItemId:"fraction",minimumStock:"1.125",reorderPoint:"2.5"}];
 const view=mount(items);
 const rows=view.filter(node=>node.type==="tr"&&node.key!==null);
 assert.equal(rows.length,items.length);
 rows.forEach((row,index)=>{
  const cell=row.props.children[4];
  assert.equal(cell.type,"td");
  assert.equal(cell.props.children.type,"b");
  assert.equal(nodes(cell).some(node=>node.type==="small"||node.type==="br"),false);
  assert.equal(cell.props.children.props.children,regional.formatRegionalNumber(Number(items[index].minimumStock),"PE",{maximumFractionDigits:3}));
  assert.equal(row.props.children.length,9);
 });
 assert.equal(view.filter(node=>node.type==="Pagination").length,1);
 assert.ok(view.some(node=>node.type==="th"&&node.props.children==="Stock mínimo"));
 assert.equal(view.some(node=>node.type==="th"&&String(node.props.children).toLowerCase().includes("reorden")),false);
});

test("inventario muestra el área y ofrece el detalle antes de la edición",()=>{
 const item={...base,active:true,serviceAreaLabels:["Cocina","Barra"]};
 const view=mount([item]);
 const headers=view.filter(node=>node.type==="th").map(node=>node.props.children);
 assert.equal(headers[5],"Área");
 assert.ok(!headers.includes("Costo prom."));
 const areas=view.find(node=>node.type===inventoryLabels.InventoryAreaTags);
 assert.deepEqual(nodes(areas.type(areas.props)).filter(node=>node.type==="Tag").map(node=>node.props.children),["Cocina","Barra"]);
 const actions=tree=>tree.filter(node=>node.type==="RowActionButton").map(node=>node.props.action);
 assert.deepEqual(actions(view),["view","edit","deactivate"]);
 assert.deepEqual(actions(mount([item],false)),["view"]);
 const withoutArea=mount([base]).find(node=>node.type===inventoryLabels.InventoryAreaTags);
 assert.equal(withoutArea.type(withoutArea.props),"Sin área");
});

test("la tabla conserva el nowrap compartido y desplazamiento horizontal en móvil sin sobrescribir textos secundarios",()=>{
 const sharedTable=postcss.parse(readFileSync(new URL("design-system/styles/data-table.css",root),"utf8"));
 const inventory=postcss.parse(readFileSync(new URL("modules/supply/inventory/presentation/inventory.css",root),"utf8"));
 const rules=[];sharedTable.walkRules(rule=>rules.push(rule));inventory.walkRules(rule=>rules.push(rule));
 const value=(selector,prop)=>rules.find(rule=>rule.selector===selector&&rule.parent.type==="root")?.nodes.find(node=>node.prop===prop)?.value;
 assert.equal(value("table","white-space"),"nowrap");
 assert.equal(value("td small","display"),"block");
 assert.equal(value(".inventory-table-wrap","overflow-x"),"auto");
});
