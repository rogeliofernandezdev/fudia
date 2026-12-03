import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";

const require=createRequire(import.meta.url);
const root=new URL("../src/",import.meta.url);
function compile(path,resolve=require){
 const exports={};
 vm.runInNewContext(
  ts.transpileModule(readFileSync(new URL(path,root),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,
  {exports,require:resolve,URLSearchParams},
 );
 return exports;
}
function nodes(tree){
 const out=[];
 function visit(node){
  if(Array.isArray(node)){node.forEach(visit);return}
  if(node&&typeof node==="object"){out.push(node);visit(node.props?.children);visit(node.props?.action)}
 }
 visit(tree);
 return out;
}
function words(tree){
 if(Array.isArray(tree))return tree.map(words).join("");
 if(tree&&typeof tree==="object")return words(tree.props?.children);
 return typeof tree==="boolean"?"":String(tree??"");
}

const unitsApi=compile("shared/units/measurement-unit.ts");
const capacityApi=compile("modules/menu/recipes/domain/recipe-capacity.ts",dep=>dep==="@/shared/units/measurement-unit"?unitsApi:require(dep));
const regional=compile("shared/i18n/regional-format.ts");
const units=[
 {code:"kg",name:"Kilogramo",family:"mass",familyLabel:"Peso",referenceFactor:"1000",inventoryDefault:true,recipeDefault:false},
 {code:"g",name:"Gramo",family:"mass",familyLabel:"Peso",referenceFactor:"1",inventoryDefault:false,recipeDefault:true},
];

test("capacidad de receta: 100 g de carne por plato con 500 g en inventario permite hasta 5 y rechaza 6",()=>{
 const cap=capacityApi.evaluateDraftRecipeCapacity(
  "1",
  [{inventoryItemId:"carne",quantity:"100",consumptionUnit:"g",wastePercent:"0"}],
  {carne:{label:"Carne",unit:"kg",stockQuantity:"0.5"}},
  units,
 );
 assert.equal(cap.complete,true);
 assert.equal(cap.maxPortions,5);
 assert.equal(cap.limitingIngredient,"Carne");
 assert.equal(cap.check(5),null);
 const shortage=cap.check(6);
 assert.ok(shortage);
 assert.equal(shortage.ingredientName,"Carne");
 assert.equal(shortage.maxPortions,5);
 assert.equal(shortage.required,"600");
 assert.equal(shortage.available,"500");
 assert.equal(shortage.unit,"g");
});

test("capacidad de receta: considera merma por rendimiento y multi-porción",()=>{
 const cap=capacityApi.evaluateDraftRecipeCapacity(
  "2",
  [{inventoryItemId:"carne",quantity:"200",consumptionUnit:"g",wastePercent:"10"}],
  {carne:{label:"Carne",unit:"kg",stockQuantity:"0.5"}},
  units,
 );
 // 200 g / 2 platos = 100 g netos/plato ÷ (1 - 0.10) = 111.111... g brutos/plato -> 500 g / 111.111... g = 4 platos
 assert.equal(cap.maxPortions,4);
 assert.equal(cap.check(4),null);
 const shortage=cap.check(5);
 assert.ok(shortage);
 assert.equal(shortage.required,"555.556");
 assert.equal(shortage.available,"500");

 // 100 g netos con 50% de merma requieren 200 g brutos/plato -> 500 g alcanzan para 2 platos
 const palta=capacityApi.evaluateDraftRecipeCapacity(
  "1",
  [{inventoryItemId:"palta",quantity:"100",consumptionUnit:"g",wastePercent:"50"}],
  {palta:{label:"Palta",unit:"kg",stockQuantity:"0.5"}},
  units,
 );
 assert.equal(palta.maxPortions,2);
 assert.equal(palta.check(2),null);
 assert.equal(palta.check(3)?.required,"600");
});

test("Disponibilidad: bloquea subir cupo por encima del stock de insumos y muestra máximo según receta",()=>{
 const state=[];let cursor=0;
 const ds=Object.fromEntries(["Button","EmptyState","ErrorState","Dialog","FormField","Icon","IconButton","Input","Textarea","PageHeader","Pagination","SearchField","Select","Status","Modal","ModalBody"].map(name=>[name,name]));
 const lomo={
  productId:"lomo",name:"Lomo saltado",quantityControl:"portions",
  portionQuantity:5,soldQuantity:0,remaining:5,status:"available",manualStatus:"available",
  source:"portions",note:"",businessDate:"2026-12-01",
  hasRecipe:true,recipeMaxPortions:5,recipeLimitingIngredient:"Carne",
 };
 const secoSinControl={
  productId:"seco",name:"Seco de res",quantityControl:"none",
  portionQuantity:null,soldQuantity:1,remaining:3,status:"low",manualStatus:"available",
  source:"recipe",note:"",businessDate:"2026-12-01",
  hasRecipe:true,recipeMaxPortions:3,recipeLimitingIngredient:"Carne",
 };
 const {ProductAvailabilityManager}=compile("modules/menu/availability/presentation/product-availability-manager.tsx",name=>{
  if(name.endsWith(".css"))return {};
  if(name==="react")return {useState(initial){const key=cursor++;if(!(key in state))state[key]=initial;return [state[key],next=>{state[key]=typeof next==="function"?next(state[key]):next}];}};
  if(name==="@/providers/session-context")return {useSession:()=>({organization:{id:"org"},location:{id:"local",country:"PE",timezone:"America/Lima"},can:()=>true,isLoading:false})};
  if(name==="@/providers")return {useFeedback:()=>({notify:()=>{}})};
  if(name==="@tanstack/react-query")return {
   useQuery:options=>options.queryKey[0]==="product-availability"?{data:{items:[lomo,secoSinControl],total:2,businessDate:"2026-12-01",soldOutReasons:[],quotaReasons:[]}}:{data:{items:[]}},
   useQueryClient:()=>({invalidateQueries:()=>{}}),
   useMutation:()=>({isPending:false,mutateAsync:async()=>{}}),
  };
  if(name==="@/design-system")return ds;
  if(name==="@/shared/i18n/regional-format")return regional;
  if(name==="../infrastructure/availability-api")return {updateAvailability:async()=>{},listAvailability(){},listAvailabilityCategories(){}};
  if(name==="./availability-reason-dialog")return {AvailabilityReasonDialog:"Reason"};
  if(name==="./availability-history-dialog")return {AvailabilityHistoryDialog:"History"};
  return require(name);
 });
 const render=()=>{cursor=0;return nodes(ProductAvailabilityManager())};
 let tree=render();
 assert.ok(tree.some(n=>n.props.className==="availability-recipe-hint"&&/Máx\. por insumos: 5 \(Carne\)/.test(words(n))));
 assert.ok(tree.some(n=>n.props.className==="availability-inventory-source"&&/Según receta/.test(words(n))));

 // Intentar subir Lomo saltado a 6 cuando carne solo alcanza para 5 -> error y Guardar deshabilitado
 tree.find(n=>n.type==="Input"&&n.props.type==="number").props.onChange({target:{value:"6"}});
 tree=render();
 const input=tree.find(n=>n.type==="Input"&&n.props.type==="number");
 assert.equal(input.props["aria-invalid"],true);
 const errorNode=tree.find(n=>n.props.id==="quota-error-lomo"&&n.props.role==="alert");
 assert.ok(errorNode);
 assert.match(words(errorNode),/Carne.*5 porciones adicionales/);
 const saveBtn=tree.find(n=>n.type==="Button"&&n.props["aria-label"]==="Guardar cupo de Lomo saltado");
 assert.equal(saveBtn.props.disabled,true);
});

test("Recetas: avisa en el formulario si el plato tiene hoy más porciones pendientes que el stock de insumos",async()=>{
 const state=[];let cursor=0;
 const recipe={id:"r1",productId:"lomo",productName:"Lomo saltado",yieldQuantity:"1.000",notes:"",active:true,suggestedPrice:null,items:[{inventoryItemId:"carne",name:"Carne",unit:"kg",quantity:"0.100000",consumptionUnit:"g",consumptionQuantity:"100.000000",wastePercent:"0.0000"}]};
 const page=compile("modules/menu/recipes/presentation/recipes-page.tsx",name=>{
  if(name==="react")return{useState:initial=>{const index=cursor++;if(!(index in state))state[index]=initial;return[state[index],value=>{state[index]=typeof value==="function"?value(state[index]):value}]}};
  if(name==="next/dynamic")return{default:()=>"AsyncSelect"};
  if(name==="@/providers")return{useMoney:()=>v=>`S/ ${v}`,useSession:()=>({can:()=>true,organization:{id:"org"},location:{id:"loc"}}),useFeedback:()=>({notify:()=>{}})};
  if(name.startsWith("@/design-system"))return Object.fromEntries(["Button","ConfirmDialog","EmptyState","ErrorState","FieldLabel","Icon","InlineNotice","Input","Select","PageHeader","RowActionButton","Status","Textarea","ModalHeader","ModalFooter","ModalForm","Skeleton","DataTable","Dialog"].map(key=>[key,key]).concat([["createLookupSelectStyles",()=>({})]]));
  if(name==="./recipes.css")return{};
  if(name==="@/shared/hooks/use-debounced-value")return{useDebouncedValue:v=>v};
  if(name==="@/shared/stock-status")return{stockStatus:()=>({key:"ok",tone:"green",label:"Saludable",hint:""})};
  if(name==="@/shared/api/client")return{isPermissionError:()=>false,missingPermissionLabel:()=>""};
  if(name==="@/shared/units/measurement-unit")return unitsApi;
  if(name==="../domain/recipe-capacity")return capacityApi;
  if(name==="../infrastructure/recipes-api")return{
   getRecipe:async()=>recipe,
   getRecipeProductAvailability:async()=>({productId:"lomo",quantityControl:"portions",manualStatus:"available",portionQuantity:6,soldQuantity:0,remaining:6}),
   saveRecipe:async()=>({}),
   listRecipeInventory:async()=>({items:[{id:"carne",name:"Carne",unit:"kg",quantity:"0.5",minimumStock:"0"}]}),
   listRecipes:async()=>({items:[recipe],total:1}),
   listRecipeUnits:async()=>({items:units}),
  };
  if(name==="@tanstack/react-query")return{
   useQueryClient:()=>({invalidateQueries:()=>{}}),
   useMutation:()=>({isPending:false,mutate:()=>{}}),
   useQuery:({queryKey})=>queryKey[0]==="recipes"?{data:{items:[recipe],total:1},isLoading:false,isError:false}
    :queryKey[0]==="recipe-units"?{data:{items:units},isLoading:false,isError:false}
    :queryKey[0]==="recipe-product-availability"?{data:{productId:"lomo",quantityControl:"portions",manualStatus:"available",portionQuantity:6,soldQuantity:0,remaining:6},isLoading:false,isError:false}
    :{data:{items:[]},isLoading:false,isError:false},
  };
  return require(name);
 });
 const render=()=>{cursor=0;return nodes(page.RecipesPage())};
 render().find(n=>n.type==="RowActionButton"&&n.props.action==="edit").props.onClick();
 await new Promise(resolve=>setImmediate(resolve));
 const tree=render();
 const notice=tree.find(n=>n.type==="InlineNotice"&&n.props.tone==="danger");
 assert.ok(notice,"debe mostrar aviso de incoherencia entre cupo e insumos");
 assert.match(words(notice),/6 porciones pendientes.*Carne.*500 g.*para 5.*600 g/);
});
