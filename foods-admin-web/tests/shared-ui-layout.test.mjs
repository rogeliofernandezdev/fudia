import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {createRequire} from "node:module";
import vm from "node:vm";
import ts from "typescript";
import postcss from "postcss";
import test from "node:test";

const require=createRequire(import.meta.url);
const read=file=>readFileSync(new URL(`../src/${file}`,import.meta.url),"utf8");
const sheet=file=>postcss.parse(read(file));
function declaration(ast,selector,prop,context="root"){
 let value;
 ast.walkRules(rule=>{
  const parent=rule.parent.type==="atrule"?rule.parent.params:"root";
  if(rule.selectors.includes(selector)&&parent===context)rule.walkDecls(prop,d=>{value=d.value;});
 });return value;
}
test("los botones usan 10 px en escritorio y píldora en móvil; la X usa el radio de botón de icono",()=>{
 const css=sheet("styles/globals.css");
 assert.equal(declaration(css,".button","border-radius"),"var(--radius-control)");
 assert.equal(declaration(css,".button","border-radius","(width<=600px)"),"var(--radius-pill)","los botones conservan la píldora en móvil");
 const modal=sheet("design-system/styles/modal.css");
 assert.equal(declaration(modal,".modal-close","border-radius"),"var(--radius-tile)");
 for(const [file,selector] of [["modules/menu/availability/presentation/product-availability.css",".availability-actions .button"]])assert.equal(declaration(sheet(file),selector,"border-radius"),undefined,"el módulo hereda la forma del botón compartido");
});
test("franjas de lectura igualan etiqueta y valor y alinean la fecha al extremo derecho",()=>{
 const css=sheet("design-system/styles/modal.css");
 assert.equal(declaration(css,".modal-inline-metadata :is(dt,dd)","font-size"),"var(--font-size-base)");
 assert.equal(declaration(css,".modal-inline-metadata :is(dt,dd)","line-height"),"var(--line-height-normal)");
 assert.equal(declaration(css,".modal-inline-date","margin-inline-start"),"auto");
 assert.equal(declaration(css,".modal-inline-date","text-align"),"right");
 assert.equal(declaration(css,".modal-inline-metadata","flex-wrap"),"wrap");
 const source=read("modules/operations/orders/presentation/order-detail-dialog.tsx");
 assert.doesNotMatch(source,/order-detail-facts|value:"details"/,"sin pestaña Detalles: mesa, cliente, teléfono y fecha ya están en cabecera, tarjeta e identidad");
 assert.match(source,/<OrderAttribution [^>]*\/>\s*<\/div>/,"los responsables completan la identidad");
 assert.equal(declaration(sheet("modules/operations/orders/presentation/order-detail.css"),".order-attribution dt","font-size"),undefined);
});

test("acciones móviles aprovechan toda su fila sin huecos en grupos anidados",()=>{
 const css=sheet("design-system/styles/modal.css"),context="(width<=600px)";
 assert.equal(declaration(css,".modal-action-layout","width",context),"100%");
 assert.equal(declaration(css,".modal-action-layout","flex-wrap"),"wrap");
 assert.equal(declaration(css,".modal-action-layout>.modal-action-subgroup","display",context),"contents");
 assert.equal(declaration(css,".modal-footer .modal-action-layout .button","flex",context),"1 1 var(--size-150)");
 assert.equal(declaration(css,".modal-footer .modal-action-layout .modal-action-main","flex-basis",context),"100%");
 const local=read("modules/operations/orders/presentation/order-detail.css");
 assert.doesNotMatch(local,/\.order-detail-buttons\{[^}]*grid-template-columns/);
 assert.match(read("modules/operations/orders/presentation/order-detail-dialog.tsx"),/order-detail-secondary-actions modal-action-subgroup/);
});

test("Productos y Mesas usan Tabs; no conservan implementación ni CSS de pestañas antiguos",()=>{
 for(const file of ["modules/menu/products/presentation/catalog-manager.tsx","modules/operations/tables/presentation/tables-manager.tsx"]){
  const source=read(file);assert.match(source,/<Tabs label=/);assert.doesNotMatch(source,/className="catalog-tabs"/);
 }
 assert.doesNotMatch(read("styles/globals.css"),/\.catalog-tabs(?!-row)/);
});
test("pestañas subrayadas: línea gris, activa naranja con barra inferior, sin icono y contadores en píldora suave",()=>{
 const css=sheet("design-system/styles/tabs.css");
 assert.equal(declaration(css,".ds-tabs","box-shadow"),"inset 0 calc(var(--stroke-1) * -1) 0 var(--line)","línea gris como sombra interior");
 assert.equal(declaration(css,".ds-tabs","border-bottom"),undefined,"sin borde que recorte la barra activa");
 assert.equal(declaration(css,".ds-tabs button","margin-bottom"),undefined,"la barra de 2 px queda completa dentro de la pista desplazable");
 assert.equal(declaration(css,".ds-tabs","background"),undefined,"sin pista de fondo");
 assert.equal(declaration(css,".ds-tabs","border-radius"),undefined,"sin pista en píldora");
 assert.equal(declaration(css,".ds-tabs","padding"),"0");
 assert.equal(declaration(css,".ds-tabs button","min-height"),"var(--size-44)");
 assert.equal(declaration(css,".ds-tabs button","background"),"transparent");
 assert.equal(declaration(css,".ds-tabs button","border-radius"),"0");
 assert.equal(declaration(css,".ds-tabs button","border-bottom"),"var(--stroke-2) solid transparent");
 assert.equal(declaration(css,".ds-tabs button","color"),"var(--ink-400)");
 assert.equal(declaration(css,".ds-tabs button.active","color"),"var(--primary-600)");
 assert.equal(declaration(css,".ds-tabs button.active","border-bottom-color"),"var(--primary-600)");
 assert.equal(declaration(css,".ds-tabs button.active","background"),undefined,"sin selección blanca");
 assert.equal(declaration(css,".ds-tabs button>svg","display"),"none","el icono sigue en la API pero no se dibuja");
 assert.equal(declaration(css,".ds-tabs b","border-radius"),"var(--radius-pill)");
 assert.equal(declaration(css,".ds-tabs b","font-size"),"var(--font-size-badge)");
 assert.equal(declaration(css,".ds-tabs b","background"),"color-mix(in srgb,var(--ink-600) 10%,transparent)","el contador se distingue del fondo cloud-50 de la página");
 assert.equal(declaration(css,".ds-tabs b","color"),"var(--ink-600)");
 assert.equal(declaration(css,".ds-tabs b[data-empty]","color"),"var(--ink-300)");
 assert.equal(declaration(css,".ds-tabs button.active>b","background"),undefined,"la pestaña activa no recolorea su contador");
 assert.equal(declaration(css,".ds-tabs button.tone-orange>b","background"),"color-mix(in srgb,var(--warning-500) 14%,transparent)","con tono, el contador toma el tinte de su familia");
 assert.equal(declaration(css,".ds-tabs button.tone-orange>b","color"),"var(--warning-600)");
 assert.equal(declaration(css,".ds-tabs button.tone-green>b","color"),"var(--brand-600)");
 assert.doesNotMatch(declaration(css,".ds-tabs button","transition"),/transform|all/);
 assert.equal(declaration(css,".ds-tabs","overscroll-behavior-x"),"contain");
});
test("la barra compartida alinea acciones en escritorio y les da una fila completa en móvil",()=>{
 const css=sheet("design-system/styles/tabs.css");
 assert.equal(declaration(css,".ds-tabs-bar","display"),"flex");
 assert.equal(declaration(css,".ds-tabs-bar","align-items"),"center");
 assert.equal(declaration(css,".ds-tabs-actions","margin-left"),"auto");
 assert.equal(declaration(css,".ds-tabs-bar","flex-direction","(width<=600px)"),"column");
 assert.equal(declaration(css,".ds-tabs-bar>:first-child","width","(width<=600px)"),"100%");
 assert.equal(declaration(css,".ds-tabs-actions","width","(width<=600px)"),"100%");
 assert.equal(declaration(css,".ds-tabs-actions .button","flex","(width<=600px)"),"1 1 var(--size-150)");
 // Pedidos sale de esta lista (2026-12-05): sus pestañas van dentro de la tarjeta y la acción en la cabecera.
 for(const file of ["menu/products/presentation/catalog-manager.tsx","operations/tables/presentation/tables-manager.tsx","operations/cash/presentation/cash-page.tsx","supply/purchases/presentation/purchases-page.tsx","identity/presentation/users-roles-manager.tsx","platform/presentation/platform-plans-page.tsx"]){
  assert.match(read(`modules/${file}`),/<TabsBar (sticky )?action=/);
 }
});
test("con teclado abierto en móvil el modal cede alto al formulario sin perder acciones",()=>{
 const css=sheet("design-system/styles/modal.css");const keyboard="(width<=600px) and (height<=560px)";
 assert.equal(declaration(css,".crud-modal.size-md","max-height",keyboard),"100dvh");
 assert.equal(declaration(css,".modal-header","min-height",keyboard),"var(--size-48)","más compacta que los 64 px habituales");
 assert.equal(declaration(css,".modal-header h2","font-size",keyboard),"var(--font-size-md)");
 assert.equal(declaration(css,".modal-context","display",keyboard),"none");
 assert.equal(declaration(css,".modal-body","padding"),"var(--space-2) var(--space-6) var(--space-6)");
 assert.equal(declaration(css,".modal-body","padding-top",keyboard),undefined,"el teclado no reintroduce espacio superior");
 assert.equal(declaration(css,".modal-footer","display",keyboard),undefined,"el pie sigue visible");
 assert.equal(declaration(css,".modal-footer","padding-block",keyboard),"var(--space-2) calc(var(--space-2) + var(--safe-area-bottom))");
});
test("filtros de listas largas quedan fijos en móvil bajo la barra superior",()=>{
 const tabs=sheet("design-system/styles/tabs.css");
 assert.equal(declaration(tabs,".ds-tabs-bar.is-sticky","display","(width<=600px)"),"contents");
 assert.equal(declaration(tabs,".ds-tabs-bar.is-sticky>.ds-tabs-sticky","position","(width<=600px)"),"sticky");
 assert.equal(declaration(tabs,".ds-tabs-bar.is-sticky>.ds-tabs-sticky","top","(width<=600px)"),"var(--size-64)");
 // Pedidos (Dinely, 2026-12-05): las pestañas de canal encabezan la tarjeta y se fijan en móvil dentro de ella.
 assert.match(read("modules/operations/orders/presentation/orders-manager.tsx"),/<section className="panel management standardized-management orders-panel"[^>]*>\s*\{\/\*[^*]*\*\/\}\s*<div className="orders-card-tabs">/,"pestañas de canal arriba dentro de la tarjeta");
 assert.match(read("modules/operations/orders/presentation/orders-manager.tsx"),/<PageHeader title="Pedidos"[^>]*action=\{canManage\?<Button icon="plus"/,"«Nuevo pedido» va en la cabecera, como Dinely");
 const orders=sheet("modules/operations/styles/orders.css");
 assert.equal(declaration(orders,".orders-card-tabs","position","(max-width:700px)"),"sticky");
 assert.equal(declaration(orders,".orders-card-tabs","top","(max-width:700px)"),"var(--size-64)");
 assert.equal(declaration(orders,".orders-panel","overflow"),"clip","recorta sin crear contenedor de desplazamiento para que el sticky funcione");
 assert.equal(declaration(orders,".orders-panel","min-width"),"0","la tabla no ensancha la página");
 for(const file of ["operations/cash/presentation/cash-page.tsx","menu/products/presentation/catalog-manager.tsx"])assert.doesNotMatch(read(`modules/${file}`),/<TabsBar sticky/,"las pestañas de secciones no se fijan");
 const sales=sheet("modules/sales/presentation/sales.css");
 assert.equal(declaration(sales,".sales-periods","position","(max-width:600px)"),"sticky");
 assert.equal(declaration(sales,".sales-periods","top","(max-width:600px)"),"var(--size-64)");
 assert.equal(declaration(sales,".sales-panel","overflow","(max-width:600px)"),"clip");
 assert.equal(declaration(sheet("design-system/styles/data-table.css"),".table-wrap","isolation"),"isolate");
});
test("pestañas móviles se deslizan en horizontal, sin pares forzados, con etiqueta corta y 44 px táctiles",()=>{
 const css=sheet("design-system/styles/tabs.css");
 assert.equal(declaration(css,".ds-tabs button","flex"),"0 0 auto");
 assert.equal(declaration(css,".ds-tabs button","flex","(width<=600px)"),undefined,"Dinely (2026-12-04): sin pares de 2 por fila");
 let pairs=false;css.walkRules(rule=>{if(/nth-child\(odd\)|::after/.test(rule.selector))pairs=true;});
 assert.equal(pairs,false,"sin relleno ni anclaje de pares");
 assert.equal(declaration(css,".ds-tabs","scroll-snap-type","(width<=600px)"),"x proximity");
 assert.equal(declaration(css,".ds-tabs button","scroll-snap-align","(width<=600px)"),"start");
 assert.equal(declaration(css,".ds-tabs button","white-space"),"nowrap","la etiqueta no se corta: la pista se desliza");
 assert.equal(declaration(css,".ds-tab-label-long","display","(width<=600px)"),"none");
 assert.equal(declaration(css,".ds-tab-label-short","display","(width<=600px)"),"inline");
 assert.equal(declaration(css,".ds-tabs b","display"),"grid");
 assert.equal(declaration(css,".ds-tabs b","display","(width<=600px)"),"none","en móvil las pestañas no muestran contador (2026-12-05)");
 assert.equal(declaration(css,".ds-tabs button","min-height"),"var(--size-44)");
 assert.equal(declaration(css,".ds-tabs button","min-width"),"max-content");
 assert.equal(declaration(css,".ds-tabs","overflow-x"),"auto");
 assert.equal(declaration(css,".ds-tabs","scrollbar-width"),"none");
 assert.equal(declaration(css,".ds-tabs button:focus-visible","outline"),"var(--stroke-2) solid var(--primary-600)");
});
test("cabecera, cuerpo y pie comparten margen y el cierre conserva 44 px en todos los tamaños",()=>{
 const css=sheet("design-system/styles/modal.css");
 assert.equal(declaration(css,".crud-modal>header","padding"),"var(--space-2) var(--space-6)");
 assert.equal(declaration(css,".crud-modal>header","min-height"),"var(--size-64)","cabecera Dinely de 64 px");
 assert.equal(declaration(css,".crud-modal>header","background"),"var(--surface)","cabecera blanca");
 assert.equal(declaration(css,".crud-modal>header","border-bottom"),"var(--stroke-1) solid var(--line)");
 assert.doesNotMatch(read("design-system/styles/modal.css"),/modal-accent/);
 assert.doesNotMatch(read("design-system/modal.tsx"),/modal-accent/);
 assert.equal(declaration(css,".crud-modal>header h2","color"),"var(--ink-950)");
 assert.equal(declaration(css,".crud-modal>header h2","font-size"),"var(--font-size-title)");
 assert.equal(declaration(css,".modal-close","color"),"var(--primary-700)");
 assert.equal(declaration(css,".modal-close:focus-visible","outline"),"var(--stroke-2) solid var(--primary-600)");
 assert.equal(declaration(css,".modal-body","padding"),"var(--space-2) var(--space-6) var(--space-6)");
 assert.equal(declaration(css,".modal-footer","padding"),"var(--space-4) var(--space-6) calc(var(--space-4) + var(--safe-area-bottom))");
 for(const prop of ["width","height"])assert.equal(declaration(css,".modal-close",prop),"var(--size-44)");
 assert.equal(declaration(css,".modal-footer>.modal-footer-note","flex-basis"),"100%");
});
test("la cabecera blanca solo lleva título y X naranja destacada (2026-12-04), sin icono",()=>{
 const css=sheet("design-system/styles/modal.css");
 let titleIcon=false;css.walkRules(rule=>{if(/modal-title-icon|has-icon/.test(rule.selector))titleIcon=true;});
 assert.equal(titleIcon,false,"ningún modal reserva un icono antes del título");
 assert.equal(declaration(css,".modal-close","background"),"var(--primary-50)");
 assert.equal(declaration(css,".modal-close","border"),"var(--stroke-1) solid var(--primary-200)");
 let closeFrame=false;css.walkRules(rule=>{if(rule.selector.includes("modal-close::before"))closeFrame=true;});
 assert.equal(closeFrame,false,"la X no lleva recuadro");
 for(const selector of [".crud-modal>header>button>svg"]){
  for(const prop of ["width","height"])assert.equal(declaration(css,selector,prop),"var(--size-22)","X de 22 px, más visible");
 }
 const hover="(hover:hover) and (pointer:fine)";
 assert.equal(declaration(css,".modal-close:hover:not(:disabled)","background",hover),"var(--primary-600)","el hover solo aparece con puntero fino");
 assert.equal(declaration(css,".modal-close:hover:not(:disabled)","color",hover),"var(--surface)");
 assert.equal(declaration(css,".modal-close:hover:not(:disabled)","background"),undefined,"sin hover pegado en táctil");
 assert.doesNotMatch(declaration(css,".modal-close","transition"),/\ball\b/);
 assert.equal(declaration(css,".modal-close:focus-visible","outline"),"var(--stroke-2) solid var(--primary-600)");
});

test("al guardar la X permanece gris y opaca, y Producto no altera márgenes del modal",()=>{
 const css=sheet("design-system/styles/modal.css");
 assert.equal(declaration(css,".modal-close:disabled","opacity"),"1");
 assert.equal(declaration(css,".modal-close:disabled","cursor"),"not-allowed");
 assert.equal(declaration(css,".modal-close:disabled","color"),undefined);
 const local=read("modules/menu/products/presentation/product-wizard.css");
 assert.doesNotMatch(local,/\.crud-modal\.product-form>form(?:\{|>footer)/);
 assert.doesNotMatch(local,/\.product-form-body\{[^}]*padding/);
});
test("modal completo no agrega espacio fuera del viewport y conserva las áreas seguras",()=>{
 const css=sheet("design-system/styles/modal.css");
 assert.equal(declaration(css,".modal-backdrop","padding","(width<=600px)"),"0");
 assert.equal(declaration(css,".crud-modal.size-lg","height","(width<=600px)"),"100dvh");
 assert.match(declaration(css,".crud-modal.size-lg>header","padding-top","(width<=600px)"),/--safe-area-top/);
 assert.equal(declaration(css,".modal-body","overscroll-behavior"),"contain");
});
test("Tabs conserva flechas, Home, End y un único elemento en el orden de Tab",()=>{
 const focused=[],changed=[];
 const elements=Array.from({length:3},(_,i)=>({focus:()=>focused.push(i)}));
 const exports={};
 vm.runInNewContext(ts.transpileModule(read("design-system/tabs.tsx"),{compilerOptions:{module:ts.ModuleKind.CommonJS,jsx:ts.JsxEmit.ReactJSX}}).outputText,{exports,require:name=>name.endsWith(".css")?{}:name==="react"?{useRef:()=>({current:{querySelectorAll:()=>elements}})}:name==="./icons"?{Icon:"Icon"}:require(name)});
 const view=exports.Tabs({label:"Vista",items:[{value:"a",label:"Productos",icon:"utensils"},{value:"b",label:"Categorías",icon:"layers"},{value:"c",label:"Disponibilidad",icon:"availability"}],value:"b",onChange:value=>changed.push(value)});
 assert.deepEqual(view.props.children.map(node=>node.props.tabIndex),[-1,0,-1]);
 assert.deepEqual(view.props.children.map(node=>node.props.children[0].props.name),["utensils","layers","availability"]);
 assert.ok(view.props.children.every(node=>node.props.children[0].props.size===16));
 for(const [index,key,target] of [[1,"ArrowRight",2],[0,"ArrowLeft",2],[2,"Home",0],[0,"End",2]]){
  let prevented=false;view.props.children[index].props.onKeyDown({key,preventDefault:()=>{prevented=true;}});
  assert.ok(prevented);assert.equal(focused.at(-1),target);assert.equal(changed.at(-1),["a","b","c"][target]);
 }
});
test("todas las pestañas requieren iconos y Cocina no los oculta en móvil",()=>{
 const source=read("design-system/tabs.tsx");
 assert.match(source,/icon:IconName/);
 assert.doesNotMatch(source,/icon\?:IconName|item\.icon&&/);
 assert.doesNotMatch(read("modules/operations/kitchen/presentation/kitchen.css"),/\.ds-tabs\.kitchen-mobile-tabs button svg\{display:none\}/);
 // Excepción documentada: los tres carriles de Cocina se ven a la vez en columnas iguales (sin pares deslizables).
 assert.match(read("modules/operations/kitchen/presentation/kitchen.css"),/\.ds-tabs\.kitchen-mobile-tabs button\{flex:1 1 0;min-width:0;min-height:var\(--size-44\)\}/);
 assert.match(read("modules/operations/kitchen/presentation/kitchen.css"),/\.ds-tabs\.kitchen-mobile-tabs:has\(>button:last-child:nth-child\(odd\):not\(:only-child\)\)::after\{content:none\}/,"sin hueco de relleno junto a la tercera pestaña");
});
test("el modal del QR de mesa no muestra la URL técnica; compartir y descargar la siguen usando",()=>{
 const tables=read("modules/operations/tables/presentation/tables-manager.tsx");
 assert.doesNotMatch(tables,/qr-url/,"sin franja con la URL");
 assert.doesNotMatch(tables,/<span>\{qrUrl\}<\/span>/);
 assert.match(tables,/url:qrUrl/,"Compartir conserva el enlace");
 assert.doesNotMatch(read("modules/operations/styles/table-qr.css"),/\.qr-url/,"sin estilos huérfanos");
});

test("la lista del select usa la paleta del sistema: elegida en naranja y enfocada en naranja suave",()=>{
 const css=read("styles/globals.css");
 const block=css.slice(css.indexOf("@supports (appearance:base-select)"));
 assert.match(block,/option:checked\{color:var\(--surface\);background:var\(--primary-600\)\}/);
 assert.match(block,/option:focus-visible:not\(:checked,:disabled\)\{color:var\(--ink-700\);background:var\(--primary-100\)\}/);
 assert.match(block,/@media \(hover:hover\) and \(pointer:fine\)\{[^}]*option:hover:not\(:checked,:disabled\)\{color:var\(--ink-700\);background:var\(--primary-100\)\}/,"hover solo con puntero fino");
 assert.match(block,/option::checkmark\{display:none\}/,"sin el check propio del navegador");
 assert.match(block,/select:is\(\.ds-select[^{]*\{align-items:center\}/,"el valor queda centrado en el campo");
 assert.match(block,/@media \(pointer:coarse\)\{[^}]*option\{min-height:var\(--size-44\)\}/,"área táctil de 44 px");
});

test("el periodo del Dashboard es un menú de la cabecera con opción activa en naranja tenue",()=>{
 const css=read("modules/dashboard/presentation/dashboard.css");
 assert.match(css,/\.dash-period-popover\{[^}]*z-index:var\(--z-popover\)/);
 assert.match(css,/\.dash-period-popover button\{[^}]*min-height:var\(--size-44\)/,"área táctil de 44 px");
 assert.match(css,/\.dash-period-popover button\.active\{background:var\(--primary-50\);color:var\(--primary-600\)\}/);
 assert.match(css,/\.page-header-actions \.button\.dash-period-trigger\{[^}]*width:100%[^}]*font-size:var\(--font-size-sm\)/,"en móvil el periodo conserva su texto y ocupa el ancho libre");
 assert.doesNotMatch(css,/\.dash-periods/,"sin la fila de pestañas anterior");
 assert.match(css,/\.dash-food-thumb\{[^}]*height:var\(--size-120\);overflow:hidden/,"la foto no se sale de su recuadro");
 assert.match(css,/\.dash-food-thumb img\{position:absolute;inset:0;width:100%;height:100%;object-fit:cover\}/,"la foto llena el recuadro sin empujar el nombre ni el importe");
 assert.match(css,/\.dash-stack\{display:flex;flex-direction:column;gap:var\(--space-4\);min-width:0\}/,"pedidos, categorías y canales se apilan junto a «Ahora mismo»");
 assert.match(css,/\.dash-stack-fill\{flex:1 1 auto\}/,"categorías y canales llenan hasta el pie: sin hueco bajo Pedidos recientes");
 assert.doesNotMatch(css,/\.dash-row\.top\{/,"la fila ya no deja que cada tarjeta termine a su altura");
 assert.match(css,/\.dash-stack\{display:contents\}\s+\.dash-split>\.dash-now\{order:2\}\s+\.dash-stack-fill\{order:3\}/,"en una columna, «Ahora mismo» sigue a Pedidos recientes");
});
