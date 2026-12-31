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
 vm.runInNewContext(ts.transpileModule(readFileSync(new URL(path,root),"utf8"),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:resolve});
 return exports;
}

class FakeApiClientError extends Error{
 constructor(message,code){super(message);this.code=code;}
}

const regional=compile("shared/i18n/regional-format.ts",require);
const inventoryLabels=compile("modules/supply/inventory/presentation/inventory-item-labels.tsx",name=>name==="@/design-system"?{Status:"Status",Tag:"Tag"}:require(name));
function nodes(tree,result=[]){
 if(Array.isArray(tree)){tree.forEach(node=>nodes(node,result));return result;}
 if(tree&&typeof tree==="object"){
  result.push(tree);
  if(Array.isArray(tree.props?.items))tree.props.items.forEach(entry=>nodes(entry?.value,result));
  nodes(tree.props?.children,result);
 }
 return result;
}

const baseItem={
 inventoryItemId:"item-1",
 productId:null,
 productName:null,
 name:"Carne de Res",
 unit:"kg",
 unitName:"Kilogramo",
 unitCountable:false,
 active:true,
 status:"ok",
 serviceAreaLabels:[],
 quantity:"250",
 averageUnitCost:"0",
 stockValue:"0",
 minimumStock:"10",
 optimalStock:"10",
 hasHistory:false,
 recipes:[],
 otherLocations:[],
 presentations:[],
 canDeactivate:true,
 deactivateBlockers:[],
};

function mount(queryState,listedItem){
 const {InventoryItemDetailDialog}=compile("modules/supply/inventory/presentation/inventory-item-detail-dialog.tsx",name=>{
  if(name==="@tanstack/react-query")return {useQuery:()=>queryState};
  if(name==="@/design-system")return Object.fromEntries(["DetailFacts","EmptyState","ErrorState","IconTile","ModalBody","ModalHeader","Skeleton","SummaryTiles","Tag"].map(key=>[key,key]));
  if(name==="@/design-system/dialog")return {Dialog:"Dialog"};
  if(name==="@/providers")return {useCurrency:()=>({symbol:"S/",position:"before",decimals:2}),useMoney:()=>value=>`S/ ${Number(value).toFixed(2)}`};
  if(name==="@/providers/session-context")return {useSession:()=>({location:{id:"local-1",country:"PE"}})};
  if(name==="@/shared/api/client")return {ApiClientError:FakeApiClientError};
  if(name==="@/shared/i18n/regional-format")return regional;
  if(name==="./inventory-item-labels")return inventoryLabels;
  if(name.startsWith("../"))return {};
  return require(name);
 });
 return nodes(InventoryItemDetailDialog({itemId:"item-1",listedItem,close:()=>{}}));
}

test("detalle del artículo equilibra un hero suave de existencia, datos planos y SummaryTiles de costos sin pie",()=>{
 const view=mount({data:baseItem,isPending:false,isError:false,isFetching:false,refetch:()=>{}});
 const dialog=view.find(node=>node.type==="Dialog");
 assert.ok(dialog);
 assert.match(dialog.props.className,/\binventory-item-detail\b/);
 assert.equal(view.some(node=>node.type==="ModalFooter"),false);

 const header=view.find(node=>node.type==="ModalHeader");
 assert.equal(header.props.title,"Carne de Res");

 const hero=view.find(node=>node.type==="section"&&node.props.className?.includes("inventory-detail-hero"));
 assert.equal(hero.props.className,"inventory-detail-hero is-healthy");
 const heroIcon=view.find(node=>node.type==="IconTile");
 assert.equal(heroIcon.props.name,"package");
 assert.equal(heroIcon.props.tone,"brand");
 const heroValue=view.find(node=>node.type==="strong"&&node.props.className==="inventory-detail-hero-value");
 assert.equal(heroValue.props.children,"250 kg");
 assert.ok(view.some(node=>node.type===inventoryLabels.InventoryStockStatus));

 const headings=view.filter(node=>node.type==="h3").map(node=>node.props.children);
 assert.deepEqual(headings,["Datos del artículo","Costos"]);

 const facts=view.find(node=>node.type==="DetailFacts");
 assert.deepEqual(Array.from(facts.props.items,item=>item.label),["Tipo","Unidad","Área"]);
 assert.equal(facts.props.items[0].value.type,"Tag");
 assert.equal(facts.props.items[0].value.props.children,"Insumo");
 assert.equal(facts.props.items[1].value,"Kilogramo");

 const costs=view.find(node=>node.type==="SummaryTiles");
 assert.deepEqual(Array.from(costs.props.items,item=>[item.label,item.value,item.tone,item.icon]),[
  ["Costo promedio por unidad","S/ 0.00 por kg","sky","tag"],
  ["Valor total del stock","S/ 0.00","primary","cash"],
 ]);
});

test("el hero adapta su tono e icono según el estado del stock y costos no disponibles quedan neutros",()=>{
 const lowView=mount({data:{...baseItem,status:"low",quantity:"5"},isPending:false,isError:false,isFetching:false,refetch:()=>{}});
 assert.equal(lowView.find(node=>node.type==="section"&&node.props.className?.includes("inventory-detail-hero")).props.className,"inventory-detail-hero is-warning");
 assert.equal(lowView.find(node=>node.type==="IconTile").props.tone,"warning");
 assert.equal(lowView.find(node=>node.type==="IconTile").props.name,"alert");

 const outView=mount({data:{...baseItem,status:"out",quantity:"0"},isPending:false,isError:false,isFetching:false,refetch:()=>{}});
 assert.equal(outView.find(node=>node.type==="section"&&node.props.className?.includes("inventory-detail-hero")).props.className,"inventory-detail-hero is-danger");
 assert.equal(outView.find(node=>node.type==="IconTile").props.tone,"danger");

 const inactiveView=mount({data:{...baseItem,active:false,averageUnitCost:null,stockValue:null},isPending:false,isError:false,isFetching:false,refetch:()=>{}});
 assert.equal(inactiveView.find(node=>node.type==="section"&&node.props.className?.includes("inventory-detail-hero")).props.className,"inventory-detail-hero");
 assert.equal(inactiveView.find(node=>node.type==="IconTile").props.tone,"neutral");
 const costs=inactiveView.find(node=>node.type==="SummaryTiles");
 assert.deepEqual(Array.from(costs.props.items,item=>[item.value,item.tone]),[
  ["No disponible","neutral"],
  ["No disponible","neutral"],
 ]);
});

test("carga, vacío y error conservan cabecera estable, skeletons y recuperación explícita",()=>{
 const loading=mount({data:undefined,isPending:true,isError:false,isFetching:true,refetch:()=>{}},{name:"Carne de Res",status:"ok",serviceAreaLabels:[]});
 assert.equal(loading.find(node=>node.type==="ModalHeader").props.title,"Carne de Res");
 assert.ok(loading.filter(node=>node.type==="Skeleton").length>=5);

 const empty=mount({data:undefined,isPending:false,isError:true,error:new FakeApiClientError("No existe","inventory_item_not_found"),isFetching:false,refetch:()=>{}});
 assert.equal(empty.find(node=>node.type==="EmptyState").props.title,"Artículo no disponible");

 const errored=mount({data:undefined,isPending:false,isError:true,error:new Error("Sin conexión"),isFetching:false,refetch:()=>{}});
 assert.equal(errored.find(node=>node.type==="ErrorState").props.title,"No pudimos cargar el artículo");
});
