import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
const require=createRequire(import.meta.url);
function compile(path,resolve=require){const exports={};vm.runInNewContext(ts.transpileModule(readFileSync(new URL("../src/"+path,import.meta.url),"utf8"),{compilerOptions:{target:ts.ScriptTarget.ES2020,module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:resolve,URLSearchParams});return exports}
const unitsApi=compile("shared/units/measurement-unit.ts");
const units=[
 {code:"kg",name:"Kilogramo",family:"mass",referenceFactor:"1000",inventoryDefault:true,recipeDefault:false},
 {code:"g",name:"Gramo",family:"mass",referenceFactor:"1",recipeDefault:true},
 {code:"l",name:"Litro",family:"volume",referenceFactor:"1000",inventoryDefault:true},
 {code:"ml",name:"Mililitro",family:"volume",referenceFactor:"1",recipeDefault:true},
 {code:"und",name:"Unidad",family:"count",referenceFactor:"1",inventoryDefault:true,recipeDefault:true},
 {code:"botella",name:"Botella",family:"count",referenceFactor:"1"},
 {code:"personalizada",name:"Personalizada",family:"custom",referenceFactor:"1"},
];
const find=code=>units.find(unit=>unit.code===code);
const reference=compile("modules/menu/recipes/presentation/recipe-cost-panel.tsx",name=>{
 if(name==="@/shared/units/measurement-unit")return unitsApi;
 if(name.startsWith("@/")||name==="@tanstack/react-query"||name==="../infrastructure/recipes-api"||name.endsWith(".css"))return{};
 return require(name);
}).calculateRecipeReference;

test("referencia de receta: costo por porción con merma por rendimiento y precio manual intacto",()=>{
 const draft={productId:"dish",yieldQuantity:"2",items:[{inventoryItemId:"meat",quantity:"200",consumptionUnit:"g",wastePercent:"10"}]};
 const source={price:"10",items:[{id:"meat",name:"Carne",unit:"kg",averageUnitCost:"20"}]};
 const result=reference(draft,source,units,35,2);
 const expectedGross=2/0.9;
 assert.equal(result.complete,true);
 assert.ok(Math.abs(result.baseCost-2)<1e-9);
 assert.ok(Math.abs(result.wasteCost-(expectedGross-2))<1e-9);
 assert.ok(Math.abs(result.portionCost-expectedGross)<1e-9);
 assert.ok(Math.abs(result.margin-(10-expectedGross))<1e-9);
 assert.equal(result.suggestedPrice,6.35);
 assert.equal(source.price,"10");
 const small=reference({...draft,yieldQuantity:"1",items:[{...draft.items[0],quantity:"0.5"}]},{...source,items:[{...source.items[0],averageUnitCost:"100"}]},units,50,2);
 assert.ok(Math.abs(small.portionCost-0.05/0.9)<1e-9);
 assert.equal(small.suggestedPrice,0.12);
});

test("referencia de receta: costos desconocidos o porcentajes inválidos no inventan una sugerencia",()=>{
 const draft={productId:"dish",yieldQuantity:"1",items:[{inventoryItemId:"meat",quantity:"100",consumptionUnit:"g",wastePercent:"0"}]};
 const source={price:"10",items:[{id:"meat",name:"Carne",unit:"kg",averageUnitCost:"20"}]};
 const missing=reference(draft,{...source,items:[{...source.items[0],averageUnitCost:"0"}]},units,35,2);
 assert.equal(missing.complete,false);assert.equal(missing.margin,null);assert.equal(missing.suggestedPrice,null);
 for(const target of [0,101,-1,NaN]){assert.equal(reference(draft,source,units,target,2).suggestedPrice,null)}
 assert.equal(reference(draft,source,units,100,2).suggestedPrice,2);
 assert.equal(reference({...draft,yieldQuantity:"0"},source,units,35,2).complete,false);
});

test("referencia de receta: consulta únicamente datos existentes con GET",async()=>{
 const calls=[];
 const api=compile("modules/menu/recipes/infrastructure/recipes-api.ts",name=>name==="@/shared/api/client"?{apiFetch:(path,options)=>{
  calls.push({path,method:options?.method??"GET"});
  return Promise.resolve(path.startsWith("products/")?{price:"10"}:{items:[{id:"meat",name:"Carne",unit:"kg",averageUnitCost:"20"}],total:1});
 }}:require(name));
 const data=await api.loadRecipeCostSource("dish",[{id:"meat",name:"Carne"}]);
 assert.equal(data.price,"10");assert.equal(data.items[0].averageUnitCost,"20");
 assert.equal(calls.length,2);assert.ok(calls.every(call=>call.method==="GET"));
});

test("recetas: el porcentaje general se guarda y se comparte mediante la consulta de la empresa",async()=>{
 let draft=null,data={foodCostPercent:35};const writes=[];
 const api=compile("modules/menu/recipes/infrastructure/recipes-api.ts",name=>name==="@/shared/api/client"?{apiFetch:async(path,options)=>{writes.push({path,body:JSON.parse(options.body)});return JSON.parse(options.body)}}:require(name));
 const settings=compile("modules/menu/recipes/presentation/recipe-pricing-settings.tsx",name=>{
  if(name==="react")return{useState:()=>[draft,value=>{draft=value}]};
  if(name==="@/providers")return{useSession:()=>({organization:{id:"restaurant"}})};
  if(name==="@tanstack/react-query")return{useQuery:()=>({data}),useQueryClient:()=>({setQueryData:(key,value)=>{assert.deepEqual(Array.from(key),["recipe-pricing-settings","restaurant"]);data=value},invalidateQueries:({queryKey})=>assert.equal(queryKey[0],"recipes")})};
  if(name==="../infrastructure/recipes-api")return api;
  if(name==="@/design-system")return{};
  return require(name);
 });
 const render=()=>settings.useRecipePricingSettings(true);
 assert.equal(render().value,"35");assert.equal(render().dirty,false);
 render().change("40");assert.equal(render().dirty,true);await render().persist();
 assert.equal(render().value,"40");assert.equal(render().dirty,false);
 assert.deepEqual(writes,[{path:"recipes/pricing-settings",body:{foodCostPercent:40}}]);
 for(const value of ["","0","100.01","35.555"]){render().change(value);assert.equal(render().invalid,true);await assert.rejects(render().persist());}
 render().reset();assert.equal(render().value,"40");
});
test("receta: unidades compatibles y sugerencia salen del catálogo remoto",()=>{
 for(const [base,expected,suggested]of[["kg",["kg","g"],"g"],["l",["l","ml"],"ml"],["botella",["botella"],"botella"],["personalizada",["personalizada"],"personalizada"]]){
  assert.deepEqual(Array.from(unitsApi.compatibleMeasurementUnits(units,base),unit=>unit.code),expected);
  assert.equal(unitsApi.suggestedRecipeUnit(units,base),suggested);
 }
 assert.deepEqual(Array.from(unitsApi.compatibleMeasurementUnits([],"kg")),[]);
});
test("receta: cambiar gramos por kilos conserva la cantidad exacta y admite medio gramo",()=>{
 for(const [value,from,to,expected]of[["200","g","kg","0.2"],["0.2","kg","g","200"],["0.5","g","kg","0.0005"],["0.0005","kg","g","0.5"],["40","ml","l","0.04"],["0.001","g","kg","0.000001"]]){
  assert.equal(unitsApi.convertMeasurementQuantity(value,find(from),find(to)),expected);
 }
 assert.equal(unitsApi.convertMeasurementQuantity("1",find("kg"),find("l")),"");
 assert.equal(unitsApi.convertMeasurementQuantity("1",find("botella"),find("und")),"");
});
test("receta: guardar transmite cantidad y unidad elegidas sin confiar la conversión al cliente",async()=>{
 const requests=[];const api=compile("modules/menu/recipes/infrastructure/recipes-api.ts",name=>name==="@/shared/api/client"?{apiFetch:(path,options)=>{requests.push({path,body:options?.body?JSON.parse(options.body):null});return Promise.resolve({})}}:require(name));
 await api.listRecipeUnits();
 assert.equal(requests[0].path,"inventory/units");
 await api.saveRecipe({productId:"product",yieldQuantity:"1",notes:"",active:true,items:[{inventoryItemId:"item",quantity:"0.5",consumptionUnit:"g",wastePercent:"10"}]});
 assert.deepEqual(requests[1].body.items,[{inventoryItemId:"item",consumptionUnit:"g",consumptionQuantity:0.5,wastePercent:10}]);
 await api.saveRecipe({productId:"product",yieldQuantity:"1",notes:"",active:true,items:[{inventoryItemId:"item",quantity:"0.0005",wastePercent:"0"}]});
 assert.deepEqual(requests[2].body.items,[{inventoryItemId:"item",quantity:0.0005,wastePercent:0}]);
});

function mount({unitError=false,emptyUnits=false}={}){
 const state=[],saved=[],notices=[];let cursor=0;
 const recipe={id:"recipe",productId:"product",productName:"Plato de prueba",yieldQuantity:"1.000",notes:"",active:true,suggestedPrice:"6.29",items:[{inventoryItemId:"meat",name:"Carne",unit:"kg",quantity:"0.200000",consumptionUnit:"g",consumptionQuantity:"200.000000",wastePercent:"0.0000"}]};
 const page=compile("modules/menu/recipes/presentation/recipes-page.tsx",name=>{
  if(name==="react")return{useState:initial=>{const index=cursor++;if(!(index in state))state[index]=initial;return[state[index],value=>{state[index]=typeof value==="function"?value(state[index]):value}]}};
  if(name==="next/dynamic")return{default:()=>"AsyncSelect"};
  if(name==="@/providers")return{useMoney:()=>value=>`S/ ${value}`,useSession:()=>({can:()=>true,organization:{id:"org"}}),useFeedback:()=>({notify:value=>notices.push(value)})};
  if(name.startsWith("@/design-system"))return Object.fromEntries(["Button","ConfirmDialog","EmptyState","ErrorState","FieldLabel","Icon","InlineNotice","Input","Select","PageHeader","RowActionButton","Status","Textarea","ModalHeader","ModalFooter","ModalForm","Skeleton","DataTable","Dialog"].map(key=>[key,key]).concat([["createLookupSelectStyles",()=>({})]]));
  if(name==="./recipes.css")return{};
  if(name==="@/shared/hooks/use-debounced-value")return{useDebouncedValue:value=>value};
  if(name==="@/shared/stock-status")return{stockStatus:(quantity,minimum)=>{if(!(quantity>0))return{key:"out",tone:"gray",label:"Sin stock",hint:""};if(minimum>0&&quantity<=minimum)return{key:"low",tone:"orange",label:"Stock bajo",hint:""};return{key:"ok",tone:"green",label:"Saludable",hint:""}}};
  if(name==="@/shared/api/client")return{isPermissionError:()=>false,missingPermissionLabel:()=>""};
  if(name==="@/shared/units/measurement-unit")return unitsApi;
  if(name==="../domain/recipe-capacity")return compile("modules/menu/recipes/domain/recipe-capacity.ts",dep=>dep==="@/shared/units/measurement-unit"?unitsApi:require(dep));
  if(name==="../infrastructure/recipes-api")return{getRecipe:async()=>recipe,getRecipeProductAvailability:async()=>null,saveRecipe:draft=>{saved.push(draft)},listRecipeInventory:()=>{},listRecipes:()=>{},listRecipeUnits:()=>{}};
  if(name==="@tanstack/react-query")return{useQueryClient:()=>({invalidateQueries:()=>{}}),useMutation:options=>({isPending:false,mutate:async draft=>options.mutationFn(draft)}),useQuery:({queryKey})=>queryKey[0]==="recipes"?{data:{items:[recipe],total:1},isLoading:false,isError:false}:queryKey[0]==="recipe-units"?{data:{items:emptyUnits?[]:units},isLoading:false,isError:unitError,error:new Error("Sin conexión"),refetch:()=>{}}:queryKey[0]==="recipe-product-availability"?{data:null,isLoading:false,isError:false}:{data:{items:[]},isLoading:false,isError:false}};
  return require(name);
 });
 const nodes=tree=>{const result=[];function visit(node){if(Array.isArray(node)){node.forEach(visit);return}if(node&&typeof node==="object"){result.push(node);visit(node.props?.children);visit(node.props?.action)}}visit(tree);return result};
 const render=()=>{cursor=0;return nodes(page.RecipesPage())};
 return{render,saved,open:async()=>{render().find(node=>node.type==="RowActionButton"&&node.props.action==="edit").props.onClick();await new Promise(resolve=>setImmediate(resolve));assert.equal(notices.length,0,JSON.stringify(notices))}};
}

test("receta: editar muestra 200 g sin relleno y cambiar a kg conserva 0.2",async()=>{
 const ui=mount();
 assert.ok(ui.render().some(node=>node.type==="th"&&node.props.children==="Precio sugerido"));
 assert.ok(ui.render().some(node=>node.type==="td"&&node.props.children?.props?.children?.[0]==="S/ 6.29"));
 await ui.open();
 const quantity=()=>ui.render().find(node=>node.type==="Input"&&node.props["aria-label"]==="Cantidad del insumo 1");
 const unit=()=>ui.render().find(node=>node.type==="Select"&&node.props["aria-label"]==="Unidad de consumo del insumo 1");
 assert.equal(quantity().props.value,"200");assert.equal(unit().props.value,"g");
 unit().props.onChange({target:{value:"kg"}});assert.equal(quantity().props.value,"0.2");
 unit().props.onChange({target:{value:"g"}});assert.equal(quantity().props.value,"200");
 ui.render().find(node=>node.type==="ModalForm").props.onSubmit({preventDefault(){}});
 assert.equal(ui.saved[0].items[0].quantity,"200");assert.equal(ui.saved[0].items[0].consumptionUnit,"g");
});

test("receta: error o catálogo vacío bloquean guardar sin perder lo cargado",async()=>{
 for(const options of [{unitError:true},{emptyUnits:true}]){
  const ui=mount(options);await ui.open();const tree=ui.render();
  assert.equal(tree.find(node=>node.type==="Button"&&node.props.type==="submit").props.disabled,true);
  assert.equal(tree.find(node=>node.type==="Input"&&node.props["aria-label"]==="Cantidad del insumo 1").props.value,"200");
  assert.ok(tree.some(node=>node.type===(options.unitError?"ErrorState":"EmptyState")));
 }
});
