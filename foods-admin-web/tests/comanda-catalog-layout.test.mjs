import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
import postcss from "postcss";
import {resolveTokens} from "./helpers/design-tokens.mjs";
const require=createRequire(import.meta.url);
const read=file=>readFileSync(new URL(`../${file}`,import.meta.url),"utf8");
const source=read("src/modules/operations/salon/presentation/comanda-catalog.tsx");
const exports={};
vm.runInNewContext(ts.transpileModule(source+"\nexport {CategoryFilters,MenuItem,ComboItem,categoryTone};",{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:name=>{
 if(name==="@/design-system")return Object.fromEntries(["Button","EmptyState","ErrorState","Icon","IconButton","IconTile","Modal","ModalBody","ModalFooter","NumberStepper","SearchField","Skeleton"].map(name=>[name,name]));
 if(name==="@/design-system/tooltip")return {Tooltip:"Tooltip"};
 if(name==="@/shared/format/plain-text")return {plainText:value=>String(value??"").replace(/<[^>]*>/g,"").trim()};
 if(name.startsWith(".")||name.startsWith("@/"))return {};
 return require(name);
}});
function nodes(tree,result=[]){if(Array.isArray(tree))tree.forEach(node=>nodes(node,result));else if(tree&&typeof tree==="object"){result.push(tree);nodes(tree.props?.children,result);}return result;}
const categories=["Entradas","Segundos","Bebidas","Postres"].map((name,index)=>({id:`c${index}`,name}));
const base={categories,category:"",loading:false,error:false,retrying:false,onRetry:()=>{},onChange:()=>{}};
test("categorías deslizables incluyen menús y acceso persistente a la lista completa",()=>{
 const changes=[];const view=nodes(exports.CategoryFilters({...base,onChange:id=>changes.push(id)}));
 const chips=view.find(node=>node.props.className==="cmd-chips");
 assert.equal(nodes(chips).filter(node=>node.type==="button").length,6);
 const combo=view.find(node=>node.props.className?.includes("cmd-chip-combos"));
 assert.equal(nodes(chips).includes(combo),true,"menús precede a las categorías del API");
 assert.ok(view.some(node=>node.props["aria-label"]==="Ver todas las categorías"));
 for(const button of view.filter(node=>node.type==="button"))button.props.onClick();
 assert.deepEqual(changes,["","__combos",...categories.map(item=>item.id)]);
 for(const category of ["",...categories.map(item=>item.id),"__combos"]){
  const selected=nodes(exports.CategoryFilters({...base,category})).filter(node=>node.type==="button"&&node.props["aria-pressed"]);
  assert.equal(selected.length,1);
 }
});
test("lista completa muestra todas las categorías y cierra explícitamente",()=>{
 let opened=0,closed=0;const changes=[];
 const view=nodes(exports.CategoryFilters({...base,expanded:true,onExpand:()=>opened++,onDismiss:()=>closed++,onChange:id=>changes.push(id)}));
 view.find(node=>node.props["aria-label"]==="Ver todas las categorías").props.onClick();assert.equal(opened,1);
 const modal=view.find(node=>node.type==="Modal");assert.equal(modal.props.title,"Categorías de la carta");modal.props.onClose();assert.equal(closed,1);
 const options=nodes(modal).filter(node=>node.props.className==="cmd-category-option");assert.equal(options.length,6);
 for(const option of options)option.props.onClick();assert.deepEqual(changes,["","__combos",...categories.map(item=>item.id)]);
});
test("categorías conservan carga, error recuperable y menús aun cuando el catálogo está vacío",()=>{
 const loading=nodes(exports.CategoryFilters({...base,loading:true,categories:[]}));
 assert.ok(loading.some(node=>node.props["aria-label"]==="Cargando categorías"));
 let retries=0;const error=nodes(exports.CategoryFilters({...base,error:true,categories:[],onRetry:()=>retries++}));
 assert.ok(error.some(node=>node.props.role==="alert"));error.find(node=>node.type==="Button"&&node.props.children==="Reintentar").props.onClick();assert.equal(retries,1);
 assert.equal(error.filter(node=>node.type==="button").length,2);
});
test("tarjeta vertical: «+ Agregar» pasa a contador en la línea simple; con opciones pide «Elegir»; foto rota deja el icono",()=>{
 const money=value=>`S/ ${value}`;const picks=[];const changes=[];
 const p={id:"p",name:"Plato de prueba",price:"18",imageUrl:"/broken-image",description:"Plato del día con guarnición."};
 const text=view=>view.flatMap(node=>[node.props.children].flat()).filter(child=>typeof child==="string").join(" ");
 const view=nodes(exports.MenuItem({p,qty:2,money,onPick:item=>picks.push(item)}));
 assert.ok(view.some(node=>node.props.className==="cmd-item-price"&&node.props.children==="S/ 18"));
 assert.ok(view.some(node=>node.props.className==="cmd-item-description"&&node.props.children==="Plato del día con guarnición."),"la descripción se lee en la tarjeta");
 assert.ok(view.some(node=>node.type==="Icon"&&node.props.name==="dish"));
 const image={hidden:false};view.find(node=>node.type==="img").props.onError({currentTarget:image});assert.equal(image.hidden,true);
 assert.match(view.find(node=>node.type==="article").props.className,/picked/);
 assert.equal(view.some(node=>node.type==="NumberStepper"),false,"sin línea simple no hay contador");
 const buttons=view.filter(node=>node.type==="button");assert.equal(buttons.length,1);
 assert.match(text(buttons),/Agregar/);buttons[0].props.onClick();buttons[0].props.onClick();assert.deepEqual(picks,[p,p]);
 const counting=nodes(exports.MenuItem({p:{...p,remaining:5},qty:3,lineQty:2,money,onPick:()=>{},onSetQty:(item,qty)=>changes.push([item.id,qty])}));
 assert.ok(counting.some(node=>node.props.className==="cmd-item-badge available"&&node.props.children==="Quedan 5"),"con stock disponible controlado siempre muestra cuánto queda");
 assert.equal(view.some(node=>node.props.className?.includes("cmd-item-badge")),false,"sin control de cantidad no inventa etiqueta de stock");
 const low=nodes(exports.MenuItem({p:{...p,availabilityStatus:"low",remaining:2},qty:0,money,onPick:()=>{}}));
 assert.ok(low.some(node=>node.props.className==="cmd-item-badge low"&&node.props.children==="Quedan 2"),"stock bajo conserva la píldora ámbar");
 const stepper=counting.find(node=>node.type==="NumberStepper");
 assert.ok(stepper,"la línea simple muestra el contador en la tarjeta");
 assert.equal(counting.filter(node=>node.type==="button").length,0,"el contador reemplaza a «+ Agregar»");
 assert.equal(stepper.props.value,2);assert.equal(stepper.props.min,1);assert.equal(stepper.props.max,4,"el + solo suma lo que queda por vender");
 stepper.props.onChange(3);stepper.props.onChange(1);stepper.props.onRemove();assert.deepEqual(changes,[["p",3],["p",1],["p",0]]);
 const free=nodes(exports.MenuItem({p,qty:2,lineQty:2,money,onPick:()=>{},onSetQty:()=>{}})).find(node=>node.type==="NumberStepper");assert.equal(free.props.max,undefined,"sin control no se inventa un máximo");
 const soldOut=nodes(exports.MenuItem({p:{...p,availabilityStatus:"sold_out"},qty:2,lineQty:2,money,onPick:()=>{},onSetQty:()=>{}}));
 assert.equal(soldOut.find(node=>node.type==="NumberStepper").props.max,2,"agotado bloquea aumentar y deja reducir");
 assert.ok(soldOut.some(node=>node.props.className==="cmd-item-badge blocked"&&node.props.children==="Agotado"));
 for(const availabilityStatus of ["sold_out","unavailable"]){
  const props={p:{...p,availabilityStatus},money,onPick:()=>{}};
  assert.equal(nodes(exports.MenuItem({...props,qty:0})).find(node=>node.type==="button").props.disabled,true);
  const selected=nodes(exports.MenuItem({...props,qty:2})).find(node=>node.type==="button");assert.equal(selected.props.disabled,true);
 }
 const options=nodes(exports.MenuItem({p:{...p,hasModifiers:true},qty:2,lineQty:0,money,onPick:()=>{},onSetQty:()=>{}}));
 assert.equal(options.some(node=>node.type==="NumberStepper"),false,"con opciones no se resta desde la carta");
 const choose=options.find(node=>node.type==="button");assert.match(choose.props.className,/choose/);assert.match(text(options.filter(node=>node.type==="button")),/Elegir/);
 assert.ok(options.some(node=>node.props.className==="cmd-item-count"&&node.props.children===2));
 let configured=0;const combo=nodes(exports.ComboItem({combo:{id:"combo",name:"Menú",price:"25",groupCount:2},qty:0,money,onConfigure:()=>configured++}));combo.find(node=>node.type==="button").props.onClick();assert.equal(configured,1);
});
test("el ojo consulta un plato agotado o un combo sin activar su acción de venta",()=>{
 const opened=[];
 const p={id:"plato",name:"Ají de gallina",price:"18",availabilityStatus:"sold_out"};
 const product=nodes(exports.MenuItem({p,qty:0,money:String,onPick:()=>assert.fail("el ojo no agrega platos"),onPreview:()=>opened.push(p.id)}));
 const combo=nodes(exports.ComboItem({combo:{id:"combo",name:"Menú familiar",price:"25",groupCount:2},qty:0,money:String,onConfigure:()=>assert.fail("el ojo no elige opciones"),onPreview:()=>opened.push("combo")}));
 for(const [view,name] of [[product,p.name],[combo,"Menú familiar"]]){
  const eye=view.find(node=>node.type==="IconButton"&&node.props.icon==="eye");
  assert.equal(eye.props.label,`Ver detalle de ${name}`);
  assert.equal(eye.props["aria-haspopup"],"dialog");
  assert.ok(!eye.props.disabled);
  assert.ok(view.filter(node=>node.type==="button").every(button=>!nodes(button).includes(eye)));
  eye.props.onClick();
 }
 assert.deepEqual(opened,["plato","combo"]);
});
test("categorías y carta se deslizan sin barras visibles; el resumen muestra barra fina solo en desktop",()=>{
 const css=postcss.parse(read("src/modules/operations/styles/salon-comanda.css"));const seen=new Set();
 css.walkRules(rule=>{for(const selector of rule.selectors){const key=`${rule.parent.type==="atrule"?rule.parent.params:"root"}|${selector}`;assert.equal(seen.has(key),false,key);seen.add(key);}});
 const chips=css.nodes.find(node=>node.type==="rule"&&node.selector===".cmd-chips");const declarations=Object.fromEntries(chips.nodes.filter(node=>node.type==="decl").map(node=>[node.prop,node.value]));
 assert.equal(declarations["flex-wrap"],undefined);assert.equal(declarations["overflow-y"],"hidden");assert.equal(declarations["scrollbar-width"],"none");assert.equal(declarations["overflow-x"],"auto");
 assert.ok(css.nodes.some(node=>node.selectors?.includes(".cmd-chips::-webkit-scrollbar")));
 for(const selector of [".cmd-list-scroll",".cmd-summary-scroll"]){const rule=css.nodes.find(node=>node.selector===selector);assert.equal(rule.nodes.find(node=>node.prop==="scrollbar-width").value,"none");assert.equal(rule.nodes.find(node=>node.prop==="overflow-y").value,"auto");}
 const desktop=css.nodes.find(node=>node.type==="atrule"&&node.params==="(width>900px)");const summaryDesktop=desktop.nodes.find(node=>node.selector===".cmd-summary-scroll");assert.equal(summaryDesktop.nodes.find(node=>node.prop==="scrollbar-width").value,"thin");assert.equal(desktop.nodes.some(node=>node.selector===".cmd-list-scroll"),false);
 const selected=css.nodes.find(node=>node.selector===".cmd-chip[aria-pressed=true]");assert.equal(selected.nodes.find(node=>node.prop==="background").value,"var(--surface)","Zillo: el activo sigue blanco");assert.equal(selected.nodes.find(node=>node.prop==="border-color").value,"var(--primary-600)","Zillo: contorno naranja");assert.equal(selected.nodes.find(node=>node.prop==="color").value,"var(--primary-800)");
 assert.match(source,/queryFn:listOrderCategories/);
});

test("carta: el + respeta el máximo real, las reservas y cero existencias",()=>{
 const p={id:"p",name:"Plato",price:"10",remaining:3};
 const base={p,qty:3,money:String,onPick:()=>{}};
 assert.equal(nodes(exports.MenuItem(base)).find(node=>node.type==="button").props.disabled,true);
 assert.equal(nodes(exports.MenuItem({...base,qty:2})).find(node=>node.type==="button").props.disabled,false);
 const editing=nodes(exports.MenuItem({...base,p:{...p,remaining:2},qty:4,reserved:4})).find(node=>node.type==="button");
 assert.equal(editing.props.disabled,false);
 assert.equal(nodes(exports.MenuItem({...base,p:{...p,remaining:2},qty:6,reserved:4})).find(node=>node.type==="button").props.disabled,true);
 const zero=nodes(exports.MenuItem({...base,p:{...p,remaining:.5},qty:0})).find(node=>node.type==="button");
 assert.equal(zero.props.disabled,true);
 const uncontrolled=nodes(exports.MenuItem({...base,p:{...p,remaining:null}})).find(node=>node.type==="button");
 assert.equal(uncontrolled.props.disabled,false);
});

test("chips con contorno: todos neutros, la selección solo cambia contorno y texto; la lista completa conserva su acento por UUID",()=>{
 assert.equal(exports.categoryTone(""),"indigo");assert.equal(exports.categoryTone("__combos"),"violet");
 const original=new Map(categories.map(item=>[item.id,exports.categoryTone(item.id)]));
 assert.equal(new Set(original.values()).size,4);
 const reordered=categories.toReversed().map(item=>({...item,name:"Nombre actualizado"}));
 for(const item of reordered)assert.equal(exports.categoryTone(item.id),original.get(item.id));
 for(const category of ["","__combos",...categories.map(item=>item.id)]){
  const view=nodes(exports.CategoryFilters({...base,category,categories:reordered,expanded:true}));
  const chips=view.filter(node=>node.type==="button"&&node.props.className?.startsWith("cmd-chip"));
  assert.ok(chips.every(node=>!node.props.className.includes("cmd-tone-")),"los chips no se recolorean por categoría");
  const selected=chips.filter(node=>node.props["aria-pressed"]);assert.equal(selected.length,1);
  assert.equal(nodes(selected[0]).some(node=>node.type==="Icon"&&node.props.name==="check"),false,"sin marca: como la referencia aprobada");
  for(const option of view.filter(node=>node.props.className==="cmd-category-option"))assert.ok(nodes(option).some(node=>node.props.className==="cmd-category-dot"&&node.props["aria-hidden"]));
 }
});

test("chips de categoría cumplen contraste AA en reposo y seleccionados",()=>{
 const css=postcss.parse(read("src/modules/operations/styles/salon-comanda.css"));
 const declarations=selector=>Object.fromEntries(css.nodes.find(node=>node.selector===selector).nodes.filter(node=>node.type==="decl").map(node=>[node.prop,node.value]));
 function luminance(value){const hex=resolveTokens(value).replace("#","");return [0,2,4].map(index=>parseInt(hex.slice(index,index+2),16)/255).map(channel=>channel<=.04045?channel/12.92:((channel+.055)/1.055)**2.4).reduce((sum,channel,index)=>sum+channel*[.2126,.7152,.0722][index],0);}
 function contrast(foreground,background){const values=[luminance(foreground),luminance(background)].sort((a,b)=>b-a);return (values[0]+.05)/(values[1]+.05);}
 const rest=declarations(".cmd-chip"),selected=declarations(".cmd-chip[aria-pressed=true]");
 assert.ok(contrast(rest.color,rest.background)>=4.5,"reposo");
 assert.ok(contrast(selected.color,selected.background)>=4.5,"selección");
 assert.ok(contrast(selected["border-color"],rest.background)>=3,"el contorno naranja distingue al chip seleccionado");
 const badgeBase=declarations(".cmd-item-badge");
 assert.equal(badgeBase.background,"var(--surface-alpha-92)");
 assert.equal(badgeBase["font-size"],"var(--font-size-badge)");
 assert.equal(badgeBase["font-weight"],"var(--weight-bold)");
 assert.equal(badgeBase["font-variant-numeric"],"tabular-nums");
 assert.equal(badgeBase["box-shadow"],"var(--elevation-1)");
 for(const tone of [".cmd-item-badge.available",".cmd-item-badge.low",".cmd-item-badge.blocked"]){
  assert.ok(contrast(declarations(tone).color,"var(--surface)")>=4.5,`${tone} cumple contraste AA sobre la píldora blanca`);
 }
});
test("las tarjetas de la carta no llevan tooltip: la foto es decorativa y la descripción se lee en la tarjeta",()=>{
 const money=value=>`S/ ${value}`;
 const p={id:"p",name:"Ají de pollo",price:"22",imageUrl:"/aji.jpg",description:"Pollo deshilachado en crema de ají amarillo.",allergens:["Leche","Gluten"]};
 const view=nodes(exports.MenuItem({p,qty:0,money,onPick:()=>{}}));
 assert.equal(view.some(node=>node.type==="Tooltip"),false,"el tooltip vive solo en el resumen del pedido (2026-12-04)");
 const visual=view.find(node=>node.props.className==="cmd-item-visual");
 assert.equal(visual.props["aria-hidden"],"true");
 assert.ok(nodes(visual.props.children).some(node=>node.type==="img"),"la foto del plato sigue en la tarjeta");
 assert.equal(view.filter(node=>node.type==="button").length,1,"el + sigue siendo el único botón nativo de la tarjeta");
});
test("el detalle de solo lectura de plato y menú sigue el estándar de detalles (DetailHero, SummaryTiles, DetailFacts) con imagen visible y sin métricas de ventas",()=>{
 const detailSource=read("src/modules/operations/salon/presentation/comanda-catalog-detail.tsx");
 let queryResult={isPending:false,isError:false,isFetching:false,data:null,error:null,refetch:()=>{}};
 const detailExports={};
 vm.runInNewContext(ts.transpileModule(detailSource,{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports:detailExports,require:name=>{
  if(name==="react")return {...require("react"),useState:initial=>[typeof initial==="function"?initial():initial,()=>{}]};
  if(name==="@tanstack/react-query")return {useQuery:options=>({...queryResult,options})};
  if(name==="@/design-system")return Object.fromEntries(["DetailFacts","DetailHero","EmptyState","ErrorState","Icon","IconTile","Modal","ModalBody","ModalError","ModalLoading","Skeleton","Status","SummaryTiles","Tag"].map(key=>[key,key]));
  if(name==="@/providers")return {useMoney:()=>value=>`S/ ${Number(value).toFixed(2)}`};
  if(name==="@/shared/format/plain-text")return {plainText:value=>String(value??"").replace(/<[^>]*>/g,"").trim()};
  if(name==="../infrastructure/catalog-api")return {orderComboQuery:id=>({queryKey:["order-combo",id]}),orderProductModifiersQuery:id=>({queryKey:["order-product-modifiers",id]})};
  return require(name);
 }});
 const expand=tree=>{
  if(Array.isArray(tree))return tree.flatMap(expand);
  if(!tree||typeof tree!=="object")return [];
  if(typeof tree.type==="function")return expand(tree.type(tree.props));
  return [tree,...expand(tree.props?.children)];
 };
 assert.equal(detailExports.ProductCatalogDetail({id:"p",name:"Plato",open:false,onClose:()=>{}}),null);
 queryResult={isPending:true,isError:false,isFetching:true,data:null,error:null,refetch:()=>{}};
 const comboLoading=expand(detailExports.ComboCatalogDetail({id:"c",name:"Menú familiar",open:true,onClose:()=>{}}));
 assert.equal(comboLoading.some(node=>node.type==="ModalLoading"),true);
 assert.equal(comboLoading.some(node=>node.type==="ModalBody"),false,"ModalLoading ya aporta modal-body");
 queryResult={isPending:false,isError:true,isFetching:false,data:null,error:new Error("Sin red"),refetch:()=>{}};
 const comboError=expand(detailExports.ComboCatalogDetail({id:"c",name:"Menú familiar",open:true,onClose:()=>{}}));
 assert.equal(comboError.some(node=>node.type==="ModalError"),true);
 assert.equal(comboError.some(node=>node.type==="ModalBody"),false,"ModalError ya aporta modal-body");
 queryResult={isPending:false,isError:false,isFetching:false,data:{id:"c",name:"Menú familiar",description:"<p>Para compartir.</p>",price:"45",imageUrl:"/combo.jpg",availableDays:[1,2,3,4,5],availableUntilTime:"15:00:00",groups:[{id:"g1",name:"Entrada",required:true,minSelections:1,maxSelections:1,options:[{productId:"w",name:"Wantán",quantity:4,surcharge:"0",available:true,remaining:12,quotaRemaining:6},{productId:"a",name:"Ají",quantity:1,surcharge:"3",available:false}]}]},error:null,refetch:()=>{}};
 const comboLoaded=expand(detailExports.ComboCatalogDetail({id:"c",name:"Menú familiar",open:true,onClose:()=>{}}));
 assert.equal(comboLoaded.find(node=>node.type==="Modal").props.title,"Detalle del menú");
 assert.equal(comboLoaded.filter(node=>node.type==="ModalBody").length,1);
 assert.ok(comboLoaded.some(node=>node.type==="DetailHero"&&node.props.title==="Menú familiar"),"usa DetailHero con el nombre del menú");
 const comboTiles=comboLoaded.find(node=>node.type==="SummaryTiles");
 assert.ok(comboTiles&&comboTiles.props.items.some(item=>item.label==="Precio base"&&item.value==="S/ 45.00"),"usa SummaryTiles con el precio base");
 assert.ok(comboLoaded.some(node=>node.type==="img"&&node.props.src==="/combo.jpg"&&node.props.alt==="Menú familiar"),"muestra foto real cuando existe");
 const comboFacts=comboLoaded.find(node=>node.type==="DetailFacts");
 assert.ok(comboFacts&&comboFacts.props.items.some(item=>item.label==="Horario de venta"&&expand(item.value).some(child=>child.props?.children==="Hasta 15:00")),"muestra horario de venta del combo cuando está restringido");
 assert.ok(comboLoaded.some(node=>node.type==="IconTile"&&node.props.name==="salad"&&node.props.tone==="brand"));
 assert.ok(comboLoaded.some(node=>node.type==="Status"&&node.props.children==="No disponible"));
 assert.ok(comboLoaded.some(node=>node.type==="strong"&&node.props.children?.join?.("")==="+ S/ 3.00"));
 assert.ok(comboLoaded.some(node=>node.props.className==="cmd-detail-included"&&node.props.children==="Incluido"));
 const richProduct=expand(detailExports.ProductCatalogDetail({id:"p",name:"Ají de gallina",open:true,product:{id:"p",name:"Ají de gallina",price:"32",imageUrl:null,categoryId:"c1",categoryName:"Criollos",description:"<p>Cremoso.</p>",serviceDestination:"kitchen",quantityControl:"portions",portionQuantity:20,soldQuantity:8,remaining:12,prepMinutes:15,featured:true,note:"Sale con yuca hoy."},onClose:()=>{}}));
 assert.equal(richProduct.find(node=>node.type==="Modal").props.title,"Detalle del producto");
 assert.equal(richProduct.find(node=>node.type==="Modal").props.size,"md");
 const hero=richProduct.find(node=>node.type==="DetailHero");
 assert.ok(hero&&hero.props.title==="Ají de gallina"&&hero.props.meta===undefined,"usa DetailHero sin repetir categoría ni preparación en meta");
 assert.ok(expand(hero.props.status).some(node=>node.type==="Tag"&&node.props.children==="Recomendado"));
 assert.ok(richProduct.some(node=>node.props.className?.includes("cmd-detail-thumb")),"siempre presenta la miniatura proporcional del producto");
 assert.ok(richProduct.some(node=>node.props.className==="cmd-detail-thumb-empty"&&expand(node).some(child=>child.type==="Icon"&&child.props.name==="dish")&&expand(node).some(child=>child.props?.children==="Sin foto")),"sin foto muestra el marcador compacto");
 assert.ok(richProduct.some(node=>node.props.className==="cmd-detail-description"&&node.props.children==="Cremoso."),"muestra la descripción una sola vez en la identidad");
 const productTiles=richProduct.find(node=>node.type==="SummaryTiles");
 assert.ok(productTiles&&productTiles.props.items.some(item=>item.label==="Precio"&&item.value==="S/ 32.00"),"usa SummaryTiles con el precio del producto");
 assert.ok(richProduct.some(node=>node.props.className?.includes("cmd-detail-notes")&&expand(node).some(child=>child.props?.children==="Sale con yuca hoy.")));
 const productFacts=richProduct.find(node=>node.type==="DetailFacts");
 assert.ok(productFacts,"usa DetailFacts para la ficha del producto");
 assert.equal(productFacts.props.items.some(item=>["Vendidas hoy","Control de stock","Horario de venta","Disponibilidad","Descripción"].includes(item.label)),false,"no repite datos ya mostrados ni incluye métricas de ventas");
 assert.ok(productFacts.props.items.some(item=>item.label==="Tiempo estimado"&&item.value==="15 min"),"muestra tiempo de preparación");
 assert.ok(productFacts.props.items.some(item=>item.label==="Alérgenos"&&expand(item.value).some(child=>child.props?.children==="No registra alérgenos.")));
 const photoProduct=expand(detailExports.ProductCatalogDetail({id:"p2",name:"Estofado de pollo",open:true,product:{id:"p2",name:"Estofado de pollo",price:"15",imageUrl:"/estofado.jpg",categoryId:"c1",categoryName:"Segundos",serviceDestination:"kitchen"},onClose:()=>{}}));
 assert.ok(photoProduct.some(node=>node.type==="img"&&node.props.src==="/estofado.jpg"&&node.props.alt==="Estofado de pollo"),"muestra la imagen real del plato cuando existe");
 queryResult={isPending:true,isError:false,isFetching:true,data:null,error:null,refetch:()=>{}};
 const productLoading=expand(detailExports.ProductCatalogDetail({id:"p",name:"Chaufa",open:true,categoryName:"Fondos",product:{id:"p",name:"Chaufa",price:"20",imageUrl:null,categoryId:"c1",description:"<p>Salteado.</p>",allergens:["Soja"],hasModifiers:true,availabilityStatus:"low",remaining:3,serviceDestination:"kitchen"},onClose:()=>{}}));
 assert.equal(productLoading.filter(node=>node.type==="ModalBody").length,1);
 assert.equal(productLoading.some(node=>node.type==="ModalLoading"),false,"el cargador de opciones no anida otro modal-body");
 assert.ok(expand(productLoading.find(node=>node.type==="DetailHero").props.status).some(node=>node.type==="Status"&&node.props.tone==="orange"&&node.props.children==="Quedan 3"));
 assert.ok(expand(productLoading.find(node=>node.type==="DetailFacts").props.items.find(item=>item.label==="Alérgenos").value).some(node=>node.type==="Tag"&&node.props.children==="Soja"));
 queryResult={isPending:false,isError:true,isFetching:false,data:null,error:new Error("Error"),refetch:()=>{}};
 const productError=expand(detailExports.ProductCatalogDetail({id:"p",name:"Chaufa",open:true,product:{id:"p",name:"Chaufa",price:"20",imageUrl:null,categoryId:null,hasModifiers:true},onClose:()=>{}}));
 assert.equal(productError.some(node=>node.type==="ModalError"),false,"el error de opciones no anida otro modal-body");
 assert.equal(productError.some(node=>node.type==="ErrorState"),true);
 const missingProduct=expand(detailExports.ProductCatalogDetail({id:"p",name:"Chaufa",open:true,onClose:()=>{}}));
 assert.equal(missingProduct.some(node=>node.type==="EmptyState"),true);
 assert.doesNotMatch(detailSource,/ModalFooter|ModalWorkspace|Button[^>]*>Cerrar</,"detalle de producto sin pie ni barra inferior de resumen");
});
