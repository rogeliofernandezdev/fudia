import test from "node:test";
import {resolveDesignScales} from "./helpers/design-tokens.mjs";
import assert from "node:assert/strict";
import {existsSync,readFileSync,readdirSync,statSync} from "node:fs";
import {join} from "node:path";
import {execFileSync} from "node:child_process";

const root=process.cwd();
const forbiddenRegionalLocale=["es","PE"].join("-");
const normalize=p=>p.replaceAll("\\","/");
const read=p=>readFileSync(join(root,p),"utf8").replaceAll("\r\n","\n");
const readCss=p=>resolveDesignScales(read(p));
const walk=dir=>readdirSync(join(root,dir)).flatMap(name=>{
  const p=normalize(join(dir,name));return statSync(join(root,p)).isDirectory()?walk(p):[p];
});

test("la arquitectura no usa un contenedor generico de features",()=>{
  assert.equal(existsSync(join(root,"src/components")),false);
  for(const moduleName of ["auth","configuration","context","customers","dashboard","identity","menu","modules","operations","organizations","platform","reports","sales","supply"]){
    assert.equal(existsSync(join(root,`src/modules/${moduleName}/index.ts`)),true,`falta index publico: ${moduleName}`);
  }
});

test("app no contiene CSS de negocio",()=>{
  const css=walk("src/app").filter(p=>p.endsWith(".css"));
  assert.deepEqual(css,[]);
});

test("todo CSS tiene owner explicito",()=>{
  const css=walk("src").filter(p=>p.endsWith(".css"));
  const invalid=css.filter(p=>![
    "src/styles/","src/design-system/styles/","src/shell/styles/","src/providers/styles/","src/modules/"
  ].some(prefix=>p.startsWith(prefix)));
  assert.deepEqual(invalid,[]);
});

test("no quedan imports a components ni CSS antiguo de app",()=>{
  const source=walk("src").filter(p=>/\.(ts|tsx)$/.test(p));
  const bad=[];
  for(const p of source){
    const c=read(p);
    if(c.includes("@/components/")||/from ["'][.]{1,2}\/app\//.test(c)||/import ["'][^"']*\/app\/[^"']*\.css["']/.test(c))bad.push(p);
  }
  assert.deepEqual(bad,[]);
});

test("ninguna vista fija el locale regional de Peru",()=>{
  const source=walk("src").filter(p=>/\.(ts|tsx|js|jsx)$/.test(p));
  const bad=source.filter(p=>read(p).includes(forbiddenRegionalLocale));
  assert.deepEqual(bad,[]);
});

test("presentation no construye transporte HTTP",()=>{
  const presentation=walk("src/modules").filter(p=>p.includes("/presentation/")&&/\.(ts|tsx)$/.test(p));
  const bad=[];
  for(const p of presentation){
    const source=read(p);
    if(/\bapiFetch\b/.test(source)||/\bfetch\s*\(/.test(source))bad.push(p);
  }
  assert.deepEqual(bad,[]);
});

test("providers shell y pages no construyen transporte HTTP",()=>{
  const source=[
    ...walk("src/providers").filter(p=>/\.(ts|tsx)$/.test(p)),
    ...walk("src/shell").filter(p=>/\.(ts|tsx)$/.test(p)),
    ...walk("src/app").filter(p=>p.endsWith("/page.tsx")),
  ];
  const bad=[];
  for(const p of source){
    const content=read(p);
    if(/\bapiFetch\b/.test(content)||/\bfetch\s*\(/.test(content))bad.push(p);
  }
  assert.deepEqual(bad,[]);
});

test("los estilos especializados se cargan desde su owner",()=>{
  const owners={
    "src/shell/admin-shell.tsx":"./styles/shell.css",
    "src/shell/admin-session-error.tsx":"./styles/session-error.css",
    "src/providers/feedback-provider.tsx":"./styles/feedback.css",
    "src/design-system/confirm-dialog.tsx":"./styles/confirm-dialog.css",
    "src/design-system/remote-modal-skeleton.tsx":"./styles/remote-modal-skeleton.css",
    "src/design-system/maps/mapbox-location-provider.tsx":"../styles/location-map.css",
    "src/modules/dashboard/presentation/dashboard-view.tsx":"./dashboard.css",
    "src/modules/configuration/presentation/configuration-home-page.tsx":"./configuration.css",
    "src/modules/modules/presentation/modules-view.tsx":"./modules.css",
    "src/modules/platform/presentation/platform-onboarding-page.tsx":"./platform-onboarding.css",
    "src/modules/platform/presentation/platform-shell.tsx":"./platform-shell.css",
  };
  for(const [p,css] of Object.entries(owners))assert.ok(read(p).includes(css),`${p} no carga ${css}`);
});

test("los modales remotos muestran skeleton mientras esperan datos",()=>{
  const contracts={
    "src/modules/customers/presentation/customers-manager.tsx":["CustomerDetailSkeleton","RemoteModalSkeleton","draftLoading"],
    "src/modules/operations/orders/presentation/orders-manager.tsx":["OrderDetailSkeleton","aria-busy={loading}"],
    "src/modules/operations/salon/presentation/salon-manager.tsx":["OrderDetailSkeleton","aria-busy={loading}"],
    "src/modules/menu/combos/presentation/combos-page.tsx":["ComboDetailSkeleton","RemoteModalSkeleton","loadForEdit.isPending"],
    "src/modules/menu/products/presentation/catalog-manager.tsx":["RemoteModalSkeleton","categories.isLoading"],
    "src/modules/identity/presentation/users-roles-manager.tsx":["RemoteModalSkeleton","roles.isLoading||locations.isLoading","permissions.isLoading"],
    "src/modules/organizations/presentation/organization-admin.tsx":["RemoteModalSkeleton","profiles.isLoading"],
    "src/modules/supply/inventory/presentation/inventory-page.tsx":["RemoteModalSkeleton","locations.isLoading"],
    "src/design-system/maps/mapbox-location-provider.tsx":["mapLoading","location-map-canvas-skeleton","location-map-suggestions-loading"],
  };
  for(const [p,needles] of Object.entries(contracts)){
    const source=read(p);
    for(const needle of needles)assert.ok(source.includes(needle),`${p} debe incluir ${needle}`);
  }
});

test("producto e inventario mantienen una sola fuente de verdad",()=>{
  const productTypes=read("src/modules/menu/products/domain/types.ts");
  assert.ok(productTypes.includes('ProductType="prepared"|"retail"'));
  assert.ok(productTypes.includes('productType:ProductType'));
  assert.ok(productTypes.includes('QuantityControl="none"|"portions"|"inventory"'));
  for(const legacy of ["stockMode","defaultDailyQuota","dailyQuota"])assert.equal(productTypes.includes(legacy),false,legacy);

  const productDialog=read("src/modules/menu/products/presentation/product-dialog.tsx");
  for(const label of ["Sin control","Cupo del día","Inventario físico"])assert.ok(productDialog.includes(label),label);
  assert.equal(productDialog.includes("Cupo diario predeterminado"),false);

  assert.equal(existsSync(join(root,"src/modules/supply/presentation/inventory-page.tsx")),false);
  const inventory=read("src/modules/supply/inventory/presentation/inventory-page.tsx");
  assert.ok(inventory.includes("Registrar ajuste"),"Inventario expone únicamente la acción de ajuste manual");
  assert.ok(inventory.includes("listInventory"),"Inventario consulta las existencias reales del local");
  assert.ok(inventory.includes("createInventoryAdjustment"),"Inventario registra ajustes mediante su endpoint específico");
  assert.equal(inventory.includes("Nueva entrada"),false,"Inventario ya no presenta el flujo genérico de entradas");
  assert.equal(inventory.includes("Nuevo producto"),false,"Inventario no crea productos vendibles");
  assert.equal(inventory.includes("Nuevo insumo"),false,"Inventario no crea insumos");
  assert.equal(inventory.includes("listInventoryCategories"),false,"Inventario no consulta categorías para altas rápidas");

  assert.equal(existsSync(join(root,"src/modules/supply/inventory/presentation/inventory-entry-dialog.tsx")),false,"Se elimina el formulario anterior de entradas");
  assert.equal(existsSync(join(root,"src/modules/supply/inventory/domain/inventory-entry-schema.ts")),false,"Se elimina el esquema anterior de entradas");

  const dialog=read("src/modules/supply/inventory/presentation/inventory-adjustment-dialog.tsx");
  const adjustmentSchema=read("src/modules/supply/inventory/domain/inventory-adjustment-schema.ts");
  assert.ok(dialog.includes("useForm<InventoryAdjustmentDraft>"),"El ajuste usa React Hook Form");
  assert.ok(dialog.includes("resolver:inventoryAdjustmentResolver"),"El ajuste delega validación al resolver Zod");
  assert.ok(dialog.includes("Stock actual"),"El formulario muestra la existencia actual");
  assert.ok(dialog.includes("`Cantidad (${selected.unit})`"),"La unidad de inventario acompaña a la cantidad, sin un dato aparte");
  assert.equal(/FormSection|ChoiceGroup|<ModalHeader[^>]* icon=/.test(dialog),false,"El ajuste agrupa por proximidad: sin secciones ni icono de título");
  assert.ok(dialog.includes("<ModalForm")&&dialog.includes("<ModalBody>")&&dialog.includes("<Tabs "),"El ajuste usa los contenedores y pestañas compartidos");
  assert.ok(dialog.includes("Tipo de movimiento"),"El ajuste solicita tipo de movimiento");
  assert.ok(dialog.includes('value:"entry"'),"El ajuste permite entrada");
  assert.ok(dialog.includes('value:"exit"'),"El ajuste permite salida");
  assert.ok(dialog.includes('value:"cost_adjustment"'),"El ajuste permite ajuste de costo");
  assert.ok(inventory.includes("listInventoryAdjustmentReasons"),"Los motivos de ajuste provienen del catálogo del backend");
  assert.ok(dialog.includes("La salida no puede superar el stock actual."),"La interfaz evita saldos negativos antes de enviar");
  assert.ok(dialog.includes('label="Observación" optional'),"La observación usa FormField optional según el motivo");
  assert.ok(dialog.includes('busy?"Guardando…":"Guardar"'),"El footer conserva el texto estándar de guardado");
  assert.ok(adjustmentSchema.includes('movementType:z.enum(["entry","exit","cost_adjustment"])'),"El esquema restringe los tipos de ajuste");
  assert.ok(adjustmentSchema.includes("selectedReason?.requiresObservation"),"El esquema exige observación cuando el motivo del catálogo lo requiere");

  assert.equal(inventory.includes("Buscar producto o SKU"),false,"El buscador visible de Inventario no expone SKU");
  assert.equal(inventory.includes("item.categoryName"),false,"Inventario no repite la categoría debajo del artículo");
  assert.equal(inventory.includes("Actualizado"),false,"Inventario no muestra metadatos de fecha en la tabla principal");

  const kardex=read("src/modules/supply/inventory/presentation/kardex-page.tsx");
  const regionalFormat=read("src/shared/i18n/regional-format.ts");
  const sessionApi=read("src/shared/session/session-api.ts");
  assert.ok(kardex.includes("formatRegionalDateTime"),"Kárdex usa el formateador regional compartido");
  assert.ok(kardex.includes("location?.country"),"Kárdex toma el país del local activo");
  assert.ok(kardex.includes("location?.timezone"),"Kárdex toma la zona horaria del local activo");
  assert.equal(kardex.includes(forbiddenRegionalLocale),false,"Kárdex no fija Perú como región");
  for(const column of ["Motivo","Stock anterior","Stock resultante","Usuario"])assert.ok(kardex.includes(column),column);
  assert.ok(kardex.includes("item.reason"),"Kárdex expone el motivo del ajuste");
  assert.ok(kardex.includes("item.balanceBefore"),"Kárdex expone el saldo anterior");
  assert.ok(kardex.includes("item.balanceAfter"),"Kárdex expone el saldo resultante");
  assert.ok(kardex.includes("{item.unitName}"),"Kárdex muestra la unidad del artículo en cada celda de cantidad y stock");
  assert.ok(kardex.includes("useCurrency()"),"Kárdex toma el símbolo de moneda de la empresa");
  assert.ok(kardex.includes("por {item.unitName}"),"Costo u. indica la moneda y la unidad del artículo");
  assert.ok(kardex.includes("item.createdByName"),"Kárdex expone el usuario que registró el movimiento");
  assert.equal(kardex.includes("item.sourceId.slice"),false,"Kárdex no expone fragmentos de UUID");
  assert.equal(kardex.includes("item.productId.slice"),false,"Kárdex no expone UUID de producto");
  assert.ok(kardex.includes("item.itemName"),"Kárdex funciona también para insumos sin ProductId");
  assert.equal(inventory.includes(forbiddenRegionalLocale),false,"Inventario no fija Perú como región");
  assert.ok(regionalFormat.includes("timeZone:context.timeZone||options.timeZone"),"El formateador aplica la zona horaria operativa");
  assert.ok(sessionApi.includes("country:string;timezone:string"),"La sesión expone país y zona horaria del local");

  const inventoryApi=read("src/modules/supply/inventory/infrastructure/inventory-api.ts");
  assert.ok(inventoryApi.includes('"inventory/adjustments"'),"Inventario usa el endpoint de ajustes");
  assert.equal(inventoryApi.includes('"inventory/entries"'),false,"El frontend ya no usa el endpoint de entradas");
  assert.ok(inventoryApi.includes("movementType:draft.movementType"),"El ajuste envía el tipo de movimiento");
  assert.ok(inventoryApi.includes("reason:draft.reason"),"El ajuste envía el motivo");
  assert.ok(inventoryApi.includes('"inventory/adjustment-reasons"'),"Inventario consulta el catálogo de motivos de ajuste");
  assert.ok(inventoryApi.includes("quantity:isCost?0:Number(draft.quantity)"),"El ajuste envía cantidad numérica (0 en ajuste de costo)");
  assert.ok(inventoryApi.includes("observation:draft.observation.trim()"),"El ajuste envía la observación");
  const availability=read("src/modules/menu/availability/presentation/product-availability-manager.tsx");
  assert.ok(availability.includes('quantityControl==="portions"'));
  assert.ok(availability.includes('quantityControl==="inventory"'));
  assert.ok(availability.includes("Desde Inventario"));
  assert.equal(availability.includes("availability-control"),false,"La identidad no repite el control bajo el nombre");
  assert.equal(availability.includes("item.categoryName"),false,"La identidad no repite la categoría filtrada");
  for(const notice of ["Sube el cupo","Registra una entrada","Revisa el horario","Falta un componente"])assert.ok(availability.includes(`"${notice}"`),`Aviso corto: ${notice}`);
  assert.ok(availability.includes("Se actualiza con las entradas y ventas."),"La aclaración de inventario sigue visible en la celda de cupo");
  assert.ok(availability.includes('can("menu.read")'),"Disponibilidad respeta permiso de lectura");
  assert.ok(availability.includes('can("menu.manage")'),"Disponibilidad separa permiso de escritura");
  assert.ok(availability.includes("function saveQuota"),"Guardar cupo tiene un flujo explícito");
  assert.ok(availability.includes("function setManualStatus"),"Cambiar estado no reutiliza el borrador de cupo");
  assert.ok(availability.includes("portionQuantity:null,kind:\"status\""),"El cambio de estado no persiste un cupo pendiente");
  assert.ok(availability.includes("Math.max(1,item.soldQuantity)"),"El cupo nunca baja de lo ya vendido");

  const recipes=read("src/modules/menu/recipes/presentation/recipes-page.tsx");
  const recipesApi=read("src/modules/menu/recipes/infrastructure/recipes-api.ts");
  assert.ok(recipes.includes('AsyncSelect=dynamic(()=>import("react-select/async")'),"Recetas reutiliza el autocomplete asíncrono existente, cargado al abrir el modal");
  assert.ok(recipes.includes("loadOptions={loadRecipeProductOptions}"),"Plato preparado busca opciones de forma asíncrona");
  assert.ok(recipes.includes("cacheOptions"),"El autocomplete reutiliza resultados recientes");
  assert.equal(recipes.includes('<Select value={draft.productId}'),false,"Plato preparado no vuelve a un select nativo");
  assert.ok(recipesApi.includes('products?status=active&q='),"La búsqueda de productos se delega al backend");
  assert.ok(recipesApi.includes('products?status=active&page=1&pageSize=10'),"La apertura inicial carga solo 10 productos");
  assert.ok(recipesApi.includes("pageSize=100"),"Las búsquedas usan páginas amplias para reunir coincidencias");
  assert.ok(recipesApi.includes("Math.ceil(first.total/100)"),"La búsqueda recorre todas las páginas hasta reunir todas las coincidencias");
  assert.ok(recipesApi.includes("rest.flatMap(page=>page.items)"),"La búsqueda combina todas las páginas del API");
  assert.ok(recipes.includes("search.length>0&&search.length<3"),"El autocomplete no consulta con uno o dos caracteres");
  assert.ok(recipes.includes("Escribe al menos 3 caracteres"),"La UI comunica el umbral mínimo de búsqueda");
  assert.ok(recipes.includes("label:product.name"),"El autocomplete muestra únicamente el nombre del producto");
  assert.equal(recipes.includes("product.sku?product.name"),false,"El autocomplete no muestra SKU");
  assert.ok(recipesApi.includes('inventory/products?page=1&pageSize=10'),"Insumos carga solo 10 opciones al abrir");
  assert.ok(recipesApi.includes('inventory/products?q='),"La búsqueda de insumos se delega al backend");
  assert.ok(recipesApi.includes("Math.ceil(first.total/100)"),"La búsqueda de insumos recorre todas las páginas necesarias");
  assert.ok(recipes.includes("loadRecipeIngredientOptions"),"Cada insumo usa búsqueda remota");
  assert.ok(recipes.includes('placeholder="Buscar insumo..."'),"La fila de insumo usa autocomplete");
  assert.ok(recipes.includes('inventoryItemId:""'),"Agregar insumo crea una fila vacía sin depender del catálogo cargado");
  assert.equal(recipes.includes("draft.items.length>=(inventory.data?.items.length??0)"),false,"No existe un máximo ligado al tamaño del catálogo cargado");
  assert.ok(recipes.includes('className="recipe-skeleton-table"'),"El skeleton de recetas usa la misma geometría de tabla");
  assert.ok(recipes.includes("<th>Producto</th><th>Porciones</th><th>Insumos</th><th>Precio sugerido</th><th>Estado</th><th>Acciones</th>"),"El skeleton conserva las columnas reales");
  assert.equal(recipes.includes("recipe-list-skeleton-head"),false,"El skeleton no usa barras genéricas como cabecera");
});

test("compras concentra orden recepcion y altas de abastecimiento",()=>{
  const purchases=read("src/modules/supply/purchases/presentation/purchases-page.tsx");
  const purchasesCss=readCss("src/modules/supply/purchases/presentation/purchases.css");
  const itemDialog=read("src/modules/supply/purchases/presentation/purchase-item-dialog.tsx");
  const receiptDialog=read("src/modules/supply/purchases/presentation/purchase-receipt-dialog.tsx");
  const api=read("src/modules/supply/purchases/infrastructure/purchases-api.ts");
  const productApi=read("src/modules/menu/products/infrastructure/products-api.ts");
  const productImageApi=read("src/shared/api/product-image.ts");
  const inventory=read("src/modules/supply/inventory/presentation/inventory-page.tsx");

  assert.ok(purchases.includes("PurchaseItemDialog"),"La alta de artículo vive dentro del flujo existente de Compras");
  assert.ok(purchasesCss.includes(".purchase-order-modal>.modal-busy{inset:0"),"Guardar una OC bloquea todo el modal");
  assert.ok(purchases.includes('inert={busy}'),"Guardar una OC desactiva interacción de teclado y puntero en el formulario");
  assert.ok(purchasesCss.includes(".purchase-order-modal{display:flex;flex-direction:column"),"El scroll de la OC no desplaza el overlay de guardado");
  assert.ok(purchasesCss.includes("overflow-y:auto;overscroll-behavior:contain"),"El scroll queda contenido en el cuerpo de la OC");
  assert.ok(purchases.includes("PurchaseReceiptDialog"),"La recepción vive dentro del mismo módulo Compras");
  assert.ok(purchases.includes('openDetail(order.id,"view")'),"El ojo abre el detalle en modo solo lectura");
  assert.ok(purchases.includes('openDetail(order.id,"review")'),"Revisar orden abre un modo operativo distinto");
  assert.ok(purchases.includes('mode==="review"&&(canManage||canApprove||canReceive)'),"Las acciones de workflow solo existen en modo revisión");
  assert.ok(purchases.includes('mode==="view"?"Detalle de orden":"Revisar orden"'),"El modal comunica claramente si es consulta o revisión");
  assert.ok(purchases.includes("Ir a Recepciones"),"Una orden aprobada deriva al workspace de Recepciones");
  assert.ok(purchases.includes('tab==="receipts"'),"Compras tiene una vista independiente de Recepciones");
  assert.ok(purchases.includes('queryKey:["purchase-orders","receivable-summary"]'),"El contador de Recepciones se consulta aunque la pestaña no esté activa");
  assert.ok(purchases.includes('status:"receivable",page:1,pageSize:1'),"El contador usa la cola de órdenes recibibles");
  assert.ok(purchases.includes('invalidateQueries({queryKey:["purchase-orders","receipts"]})'),"Entrar a Recepciones refresca su listado");
  assert.ok(purchases.includes('label:"Recepciones"'),"La navegación expone Recepciones como workspace propio");
  assert.ok(purchases.includes('"receivable"'),"La cola de Recepciones consulta solo órdenes recibibles");
  assert.ok(purchases.includes("No hay mercadería pendiente de recibir"),"Recepciones tiene estado vacío propio");
  assert.ok(purchases.includes("Solo aparecen órdenes aprobadas con cantidades pendientes."),"Recepciones explica su responsabilidad");
  assert.equal(purchases.includes("listPurchaseReceipts"),false,"Recepciones es la bandeja de pendientes; no duplica un historial global de recepciones");
  assert.ok(purchases.includes("Recepciones y correcciones")&&purchases.includes("order.history"),"El historial de recepción vive en el detalle de la orden");
  assert.ok(purchases.includes("viewReceipt={id=>void openReceiptDetail(id)}"),"Cada recepción del historial abre su detalle para corregir o devolver");
  assert.equal(purchases.includes("PurchaseFlowSteps"),false,"La navegación por pestañas evita repetir un stepper dentro del módulo");
  assert.equal(receiptDialog.includes("PurchaseFlowSteps"),false,"El modal de recepción no repite el flujo completo");
  assert.ok(purchases.includes("partially_received"),"Compras representa una recepción parcial sin cerrar la orden");
  for(const column of ["Solicitado","Recibido","Pendiente"])assert.ok(purchases.includes(column),column);
  assert.ok(purchases.includes("Agregar artículo"),"La OC expone un único punto claro para agregar artículos");
  assert.equal((purchases.match(/>Agregar artículo</g)??[]).length,1,"La OC tiene un único punto para agregar artículos, al final de la lista");
  assert.ok(purchases.includes('className="purchase-add-row"'),"Agregar artículo es la fila punteada índigo, no otra acción primaria");
  assert.ok(purchases.includes('titleId="purchase-order-title" onClose={close}'),"La cabecera de la OC no repite el título en un subtítulo");
  assert.equal(purchases.includes("Agregar primer artículo"),false,"El estado vacío no duplica el CTA con otra etiqueta");
  assert.ok(purchases.includes("Guardar borrador"),"Guardar la OC comunica que aún no hay recepción ni movimiento de stock");
  assert.ok(purchases.includes("Busca un artículo existente o crea uno nuevo para incluirlo en la orden."),"La OC usa una ayuda breve en el estado vacío");
  assert.equal(purchases.includes("Aún no agregaste artículos"),false,"El estado vacío no repite el título de la sección");
  assert.equal(purchases.includes("Cambiar artículo"),false,"La OC evita una acción redundante que podría conservar datos del artículo anterior");
  assert.ok(purchases.includes("purchase-line-remove"),"Cada línea conserva una única acción explícita para quitar el artículo");

  assert.ok(itemDialog.includes('useState<View>({kind:"search"})'),"Agregar artículo abre directamente en la búsqueda");
  assert.ok(itemDialog.includes("Escribe el nombre del producto o insumo"),"La búsqueda de artículos vive dentro del selector");
  assert.ok(itemDialog.includes("Crear artículo nuevo"),"Crear es una salida explícita desde la búsqueda");
  assert.ok(itemDialog.includes("Se vende a clientes"),"Un interruptor decide si el artículo nuevo se vende o queda como insumo");
  assert.equal(itemDialog.includes("Nuevo producto vendible"),false,"Las tres tarjetas de tipo de artículo no vuelven");
  assert.ok(itemDialog.includes("En tu carta, sin inventario")&&itemDialog.includes("listLinkableProducts"),"La búsqueda muestra productos de la carta sin inventario para vincularlos sin duplicarlos");
  assert.ok(itemDialog.includes("Vincular y agregar"),"Vincular un producto existente es una acción explícita");
  assert.ok(itemDialog.includes("Stock inicial: 0"),"Crear el artículo desde Compras no mueve inventario");
  assert.equal(itemDialog.includes("quantityControl"),false,"El formulario no expone detalles técnicos de control de cantidad");
  assert.equal(itemDialog.includes('type="file"'),false,"Imagen y descripción se completan en Productos, no al comprar");

  assert.ok(receiptDialog.includes("Registra únicamente lo que llegó."),"Recepción registra cantidades reales");
  assert.equal(receiptDialog.includes("actualizará Inventario y quedarán registradas"),false,"El modal evita mensajes redundantes al final");
  assert.ok(receiptDialog.includes("pendingQuantity"),"Recepción parte de lo pendiente por línea");
  assert.ok(receiptDialog.includes("Confirmar recepción"),"Solo confirmar recepción dispara la entrada real");

  assert.ok(api.includes('"purchase-inventory-items"'),"Compras usa su propio límite para crear artículos");
  assert.ok(api.includes("purchase-orders/"),"Recepción permanece vinculada a la orden existente");
  assert.ok(api.includes("purchaseOrderItemId"),"La recepción identifica cada línea de la orden");
  assert.equal(api.includes("uploadProductImage"),false,"Compras no sube imágenes: el registro comercial vive en Productos");
  assert.ok(productApi.includes("prepareProductImage"),"Productos usa la misma carga directa compartida antes de guardar");
  assert.ok(productImageApi.includes("/api/admin/products/"),"La carga de imagen mantiene un solo endpoint compartido");
  assert.equal(api.includes('"inventory/entries"'),false,"Compras no usa la antigua entrada manual de Inventario");

  assert.equal(inventory.includes("Nuevo producto vendible"),false,"Inventario no recupera creación de productos");
  assert.equal(inventory.includes("Nuevo insumo"),false,"Inventario no recupera creación de insumos");
});

test("caja separa cajas fisicas de sus turnos",()=>{
  const page=read("src/modules/operations/cash/presentation/cash-page.tsx");
  const dialogs=read("src/modules/operations/cash/presentation/cash-dialogs.tsx");
  const advancedDialogs=read("src/modules/operations/cash/presentation/cash-advanced-dialogs.tsx");
  const api=read("src/modules/operations/cash/infrastructure/cash-api.ts");
  const schema=read("src/modules/operations/cash/domain/cash-schema.ts");
  const types=read("src/modules/operations/cash/domain/types.ts");
  const route=read("src/app/(admin)/cash/page.tsx");

  assert.ok(route.includes("CashPage"),"/caja compone el módulo operativo real");
  assert.ok(page.includes(">Cajas<"),"La vista principal administra cajas registradas");
  assert.ok(page.includes(">Turnos<"),"Caja expone historial de turnos");
  assert.ok(page.includes("Aún no hay cajas registradas"),"Sin cajas se explica que primero debe registrarse una");
  assert.ok(page.includes("Registrar caja"),"El primer paso funcional es registrar una caja");
  assert.ok(page.includes("Iniciar turno"),"El turno se inicia desde una caja existente");
  assert.ok(page.includes("cash-overview"),"Cajas muestra un resumen operativo");
  assert.ok(page.includes("Efectivo esperado"),"El resumen agrega el efectivo esperado de turnos abiertos");
  assert.ok(page.includes("Editar caja"),"Las cajas pueden renombrarse sin perder historial");
  assert.ok(page.includes("toggleStatus"),"Las cajas pueden activarse o desactivarse");
  assert.ok(page.includes("businessDate(item.businessDate)"),"El historial usa día operativo");
  assert.ok(page.includes("shiftTarget"),"El turno conserva como objetivo la caja elegida");
  assert.ok(page.includes("cashRegisterName"),"El historial identifica la caja de cada turno");
  assert.ok(page.includes('movement(shift,"income")'),"Un turno abierto permite ingresos manuales");
  assert.ok(page.includes('movement(shift,"expense")'),"Un turno abierto permite egresos manuales");
  assert.ok(page.includes("CashClosingDialog"),"El cierre carga el resumen antes del arqueo");
  assert.ok(read("src/modules/operations/cash/presentation/cash-closing-dialog.tsx").includes("CloseCashShiftDialog"),"El resumen conserva el arqueo compartido");
  assert.ok(page.includes('RowActionButton action="view"'),"El historial abre detalle solo lectura");

  assert.ok(dialogs.includes("CashRegisterDialog"),"Registrar caja tiene un formulario propio");
  assert.ok(dialogs.includes("Estás iniciando un turno en"),"El modal de turno deja clara la caja seleccionada");
  assert.ok(dialogs.includes('title={<>{"Iniciar turno"} · {cashRegister.name}</>}'),"El turno muestra el nombre de su caja en el título");
  assert.ok(dialogs.includes("Efectivo esperado"),"El arqueo muestra el esperado antes de cerrar");
  assert.ok(dialogs.includes("Efectivo contado"),"El arqueo solicita el efectivo contado");
  assert.ok(dialogs.includes("Diferencia"),"El cierre calcula sobrante o faltante");
  assert.ok(dialogs.includes("cashMovementSourceLabel(item.sourceType)"),"El detalle de turno muestra el origen de cada movimiento");
  assert.ok(dialogs.includes("Cierre ciego activo"),"El arqueo soporta cierre ciego real");
  assert.ok(dialogs.includes("Por denominaciones"),"El arqueo permite conteo por denominaciones");
  assert.ok(dialogs.includes("denominationsForCurrency"),"Las denominaciones se adaptan a la moneda configurada");
  assert.ok(advancedDialogs.includes("CashTeamDialog"),"Caja administra el equipo asignado al turno");
  assert.ok(advancedDialogs.includes("CashOperationDialog"),"Caja separa retiros depósitos y transferencias de movimientos manuales");
  assert.ok(advancedDialogs.includes('<input type="radio" value="transfer" {...register("operationType")}/><span>Transferencia</span>'),"Las transferencias de efectivo tienen un flujo explícito en el grupo segmentado");

  assert.ok(api.includes('"cash-registers"'),"Frontend consulta y crea cajas del local");
  assert.ok(api.includes("updateCashRegister"),"Frontend permite renombrar cajas");
  assert.ok(api.includes("setCashRegisterActive"),"Frontend administra disponibilidad de cajas");
  assert.ok(api.includes("cashRegisterId"),"Abrir turno envía explícitamente la caja seleccionada");
  assert.ok(api.includes("/movements"),"Caja registra movimientos contra el turno");
  assert.ok(api.includes("/close"),"Caja cierra el turno mediante endpoint dedicado");
  assert.ok(api.includes("listCashShiftUsers"),"Caja consulta el equipo de cada turno");
  assert.ok(api.includes("assignCashShiftUser"),"Caja asigna usuarios al turno");
  assert.ok(api.includes("createCashOperation"),"Caja registra operaciones especiales atómicas");
  assert.ok(schema.includes("cashRegisterResolver"),"El alta de caja valida su formulario");
  assert.ok(schema.includes("cashMovementResolver"),"Movimientos usan validación de formulario");
  assert.ok(schema.includes("closeCashShiftResolver"),"El arqueo usa validación de formulario");
  assert.ok(types.includes("openShift:CashShift|null"),"Cada caja conoce si tiene un turno abierto");
  assert.ok(types.includes("businessDate:string"),"El turno conserva día operativo");
  assert.ok(types.includes('sourceType:"manual"'),"Los movimientos están preparados para orígenes automáticos");
  assert.ok(types.includes("expectedVisible:boolean"),"El backend controla si el esperado puede mostrarse");
  assert.ok(types.includes("blindClose:boolean"),"Cada caja conserva su configuración de cierre ciego");
  assert.ok(types.includes("CashShiftUser"),"El turno soporta múltiples usuarios");
  assert.ok(types.includes("CashCountLine"),"El cierre conserva conteo por denominaciones");
});

test("pos cobra pedidos y sincroniza efectivo con caja",()=>{
  const page=read("src/modules/operations/pos/presentation/pos-page.tsx");
  const dialogs=read("src/modules/operations/pos/presentation/pos-dialogs.tsx");
  const api=read("src/modules/operations/pos/infrastructure/pos-api.ts");
  const route=read("src/app/(admin)/pos/page.tsx");

  assert.ok(route.includes("POSPage"),"/pos ya no es un placeholder");
  assert.equal(route.includes("ComingSoonPage"),false,"Cobros tiene implementación operativa");
  assert.ok(page.includes('<option value="partial">Pago parcial</option>'),"POS conserva pagos parciales en la cola de cobro");
  assert.equal(page.includes("Con saldo pendiente"),false,"el filtro no repite Sin pagos + Pago parcial en otra opción");
  assert.ok(page.includes('useState<"unpaid"|"pending"|"partial">("unpaid")'),"Cobros abre en la cola de lo que falta cobrar");
  assert.ok(page.includes('<option value="unpaid">Todos</option>'),"«Todos» en Cobros son los pedidos con saldo");
  assert.equal(page.includes('<option value="paid">'),false,"lo pagado se consulta en Ventas, no en Cobros");
  assert.equal(page.includes("<th>Preparación</th>"),false,"Cobros no repite el estado de preparación de Pedidos");
  assert.ok(page.includes('<PageHeader title="Cobros"'),"la pantalla se llama como el menú");
  assert.ok(page.includes("getPOSCollectionAccess"),"POS exige un turno asignado sin consultar saldos administrativos");
  assert.ok(page.includes("No estás asignado a una caja abierta"),"POS explica claramente cuando falta turno");
  assert.ok(page.includes("PaymentForm"),"POS registra cobros desde la bandeja dentro del modal estable");
  assert.ok(page.includes("RefundDialog"),"POS permite devolver pagos existentes");
  assert.equal(dialogs.includes("incrementará automáticamente el efectivo esperado"),false,"El cobro no repite un aviso sobre la caja ya elegida");
  assert.ok(dialogs.includes("La devolución saldrá del efectivo esperado"),"La devolución en efectivo comunica su impacto en Caja");
  assert.ok(api.includes('apiFetch<Payment>("payments"'),"POS registra pagos en el límite oficial");
  assert.ok(api.includes("/refund"),"POS registra devoluciones ligadas al pago original");
});

test("combos conserva la misma tabla en movil y el shell no desborda",()=>{
  const combos=read("src/modules/menu/combos/presentation/combos-page.tsx");
  assert.ok(combos.includes('<DataTable label="Listado de menús y combos"'),"Combos reutiliza la tabla informativa responsive");
  assert.equal(combos.includes("combo-mobile-cards"),false);
  assert.equal(combos.includes("\\n    {draft&&<ComboWizard"),false);
  const comboCss=readCss("src/modules/menu/combos/presentation/combo-editor.css");
  assert.ok(comboCss.includes("container-name: combo-list"));
  assert.ok(comboCss.includes("@container combo-list (width <= 820px)"));
  assert.ok(comboCss.includes(".standardized-management.combo-list .table-wrap"));
  assert.ok(comboCss.includes("overflow-x: auto"));
  assert.ok(comboCss.includes("min-width: 720px"));
  const shell=readCss("src/shell/styles/shell.css");
  assert.ok(shell.includes("height:100dvh"));
  assert.ok(shell.includes(".sidebar.open{z-index:90"));
  assert.ok(shell.includes(".sidebar-scrim{backdrop-filter:blur(2px);z-index:80"));
  assert.ok(shell.includes(".sidebar{z-index:90"));
  assert.ok(shell.includes("container-name:admin-main"));
  assert.ok(shell.includes("@container admin-main (width<=1040px)"));
  assert.ok(shell.includes(".platform-link{width:44px"));
  const context=readCss("src/modules/context/presentation/context-switcher.css");
  assert.ok(context.includes("@container admin-main (width<=1040px)"));
  assert.ok(context.includes("text-overflow:ellipsis"));
  const account=readCss("src/shell/styles/account-menu.css");
  assert.ok(account.includes("@container admin-main (width<=1040px)"));
  assert.ok(account.includes(".account-popover>header small{overflow:hidden"));
  assert.ok(account.includes("@media(max-width:820px)"));
  assert.ok(account.includes(".account-trigger-copy,.account-trigger>svg{display:none!important}"));
  assert.ok(account.includes(".account-menu{width:44px;min-width:44px;max-width:44px"));
  const globals=readCss("src/styles/globals.css");
  assert.ok(globals.includes(".page-header-actions .button{white-space:nowrap}"));
  const nav=readCss("src/shell/styles/navigation-state.css");
  assert.ok(nav.includes(".admin-shell[data-sidebar=collapsed] .sidebar{width:min(320px,86vw)"));
});

test("cocina mantiene jerarquia KDS y semantica de color",()=>{
  const kitchen=read("src/modules/operations/kitchen/presentation/kitchen-board.tsx");
  const css=readCss("src/modules/operations/kitchen/presentation/kitchen.css");
  assert.ok(kitchen.includes("function formatElapsed"),"Cocina formatea tiempos largos en unidades legibles");
  for(const label of ["A tiempo","Por vencer","Con demora","Por entregar"])assert.ok(kitchen.includes(label),label);
  assert.ok(kitchen.includes('kind="primary"'),"Las transiciones de cocina usan la acción primaria");
  assert.equal(kitchen.includes('kind={next==="listo"?"success":"primary"}'),false,"Verde queda reservado al estado listo");
  assert.ok(kitchen.includes("kitchen-skeleton-head"),"El skeleton reproduce la tarjeta de comanda");
  assert.ok(kitchen.includes("kitchen-skeleton-items"),"El skeleton conserva líneas de productos");
  assert.ok(kitchen.includes('status:"preparando",label:"EN PREPARACIÓN",shortLabel:"Preparando",description:"Trabajo activo",icon:"cookingPot"'),"En preparación usa una olla humeante como señal visual, en caja normal (Dinely)");
  assert.ok(kitchen.includes('<span className="kitchen-lane-copy"><h2>{lane.label}</h2><small>{lane.description}</small></span>'),"Cada carril conserva su descripción bajo el título («Pedidos nuevos»)");
  assert.ok(kitchen.includes('icon={next==="listo"?"check":"cookingPot"}'),"La acción Iniciar usa la misma metáfora de preparación");
  assert.ok(css.includes('.kitchen-lane{min-width:0;border:1px solid var(--line);border-radius:16px;background:var(--surface)'),"Cada carril es una columna con el radio de tarjeta (16 px)");
  assert.ok(css.includes('.kitchen-lane>header h2{overflow:hidden;margin:0;color:var(--surface);'),"El título del carril va en blanco sobre la cabecera sólida");
  assert.ok(css.includes('.kitchen-lane>header small{overflow:hidden;color:var(--surface-alpha-80)'),"La descripción del carril va en blanco suave bajo el título");
  assert.ok(css.includes('.kitchen-lane-icon{')&&css.includes('background:var(--surface-alpha-16);color:var(--surface)'),"El icono del carril usa blanco translúcido sobre la cabecera sólida");
  assert.ok(css.includes('.kitchen-lane>header>b{')&&css.includes('background:var(--surface-alpha-24);color:var(--surface)'),"El contador del carril usa blanco translúcido sobre la cabecera sólida");
  // Cada carril conserva el color de su `Status` en las tablas (globals.css): cabecera sólida, cuerpo tono 50 y cabecera de comanda tintada.
  const globals=read("src/styles/globals.css");
  for(const [status,token,ink,mix,tone] of [["confirmado","indigo-600","indigo-600","12%","blue"],["preparando","warning-500","warning-600","14%","orange"],["listo","purple-600","purple-600","12%","purple"]]){
    assert.ok(globals.includes(`.status.${tone}{color:var(--${ink});background:color-mix(in srgb,var(--${token}) ${mix},transparent)}`),`el Status ${tone} usa la misma receta`);
    const headerRule=css.split("\n").find(line=>line.startsWith(`.kitchen-lane[data-status="${status}"]>header{`));
    assert.ok(headerRule&&headerRule.includes(`var(--${token})`),`la cabecera sólida de ${status} usa el color de su Status`);
    assert.ok(css.includes(`.kitchen-lane[data-status="${status}"] .kitchen-lane-list{background:color-mix(in srgb,var(--${token}) `),`el cuerpo de ${status} usa el tono 50 de su familia (Dinely)`);
    assert.ok(css.includes(`.kitchen-lane[data-status="${status}"] :is(.kitchen-ticket-head,.kitchen-skeleton-head){background:color-mix(in srgb,var(--${token}) `),`la cabecera de la comanda en ${status} lleva el tinte de su estado`);
  }
  assert.equal(css.includes("border-left:4px solid transparent"),false,"Los carriles no usan barra lateral de color");
  assert.equal(css.includes(".kitchen-lane::before"),false,"Los carriles no usan franja superior de color");
  assert.equal(kitchen.includes("toUpperCase()"),false,"Los nombres de mesa conservan su escritura (Dinely, 2026-12-05)");
  assert.match(css,/\.kitchen-progress-track\{[^}]*background:var\(--cloud-100\)\}/,"La pista del progreso es gris; solo el avance lleva el naranja del carril");
  assert.ok(read("src/styles/variables.css").replace(/\s+/g,"").includes("--kds-cooking:var(--warning-500)"),"En preparación usa el ámbar vivo de advertencia");
  assert.ok(read("src/styles/variables.css").replace(/\s+/g,"").includes("--kds-cooking-dark:var(--warning-600)"),"El acento de preparación usa ámbar legible");
  assert.ok(read("src/styles/variables.css").replace(/\s+/g,"").includes("--kds-cooking-soft:var(--warning-100)"),"El fondo de preparación usa crema suave");
  assert.ok(css.includes(".kitchen-ticket-time.late{background:var(--danger-100);border-color:var(--danger-100);color:var(--danger-700)}"),"Con demora: píldora roja suave; el naranja pertenece a En preparación");
  assert.ok(css.includes(".kitchen-ticket-time.warning{background:var(--surface);border-color:var(--danger-500);color:var(--danger-700)}"),"Por vencer: solo contorno rojo, distinto de Con demora");
  assert.match(css,/\.kitchen-ticket-head\{[^}]*justify-content:space-between;[^}]*border-bottom:1px solid var\(--line\)/,"la cabecera de la comanda separa identidad y tiempo, con línea inferior");
  const lateRules=css.split("\n").filter(line=>/\.(?:late|warning)\b/.test(line));
  assert.equal(lateRules.some(line=>line.includes("warning-")),false,"La urgencia no reutiliza el naranja del carril");
  assert.ok(css.includes(".kitchen-attention{")&&/\.kitchen-attention\{[^}]*background:var\(--danger-100\);color:var\(--danger-700\)/.test(css),"«N con demora» es una píldora roja suave (Dinely)");
  assert.ok(kitchen.includes('<Tabs className="kitchen-channel-tabs" label="Origen del pedido"'),"El origen del pedido usa las Tabs compartidas");
  assert.ok(kitchen.includes('<ChoiceGroup name="kitchen-station" label="Estación de preparación" value={destination}'),"La estación usa los botones de opción del sistema, no pestañas");
  assert.equal(/kitchen-area-tabs|kitchen-filter-label/.test(kitchen+css),false,"La estación no lleva etiqueta visible ni Tabs que la confundan con el origen");
  assert.equal(kitchen.includes("filter-pill"),false,"Cocina ya no usa filter-pill");
  assert.ok(kitchen.includes('icon:"cookingPot",tone:"orange"'),"La pestaña móvil de En preparación usa el tono naranja del carril");
  const tabsCss=read("src/design-system/styles/tabs.css");
  assert.ok(read("src/modules/operations/kitchen/presentation/kitchen.css").includes(".ds-tabs.kitchen-mobile-tabs button.tone-orange>b{background:var(--warning-500)}"),"En Cocina el contador toma el color vivo de su carril");
  assert.ok(tabsCss.includes(".ds-tabs button.tone-orange>b{color:var(--warning-600);background:color-mix(in srgb,var(--warning-500) 14%,transparent)}"),"Fuera de Cocina el contador con tono usa el tinte suave de su familia (Dinely, 2026-12-04)");
  assert.ok(tabsCss.includes(".ds-tabs button.active{color:var(--primary-600);border-bottom-color:var(--primary-600)}"),"La pestaña activa es naranja con barra inferior en todos los tonos");
  assert.equal(/button\[class\*=tone-\]\.active|button\.tone-[\w-]+\.active/.test(tabsCss),false,"El tono no recolorea la etiqueta activa");
  assert.equal(css.includes("digital-"),false,"El violeta no aparece en Cocina: identifica WhatsApp");
  assert.equal(css.includes("#"),false,"Cocina no introduce colores hexadecimales directos");
  assert.equal(css.includes("rgba("),false,"Cocina no introduce colores rgba directos");
});

test("el root layout carga la base y los estilos compartidos del design system, sin estilos de features",()=>{
  const c=read("src/app/layout.tsx");
  const cssImports=[...c.matchAll(/import ["']([^"']+\.css)["']/g)].map(m=>m[1]);
  assert.deepEqual(cssImports.slice(0,2),["@/styles/globals.css","@/design-system/styles/data-table.css"]);
  // Los barrels se podan (sideEffects), así que las hojas compartidas se registran una vez aquí.
  for(const sheet of ["modal","pagination","table-actions","skeleton","tabs","confirm-dialog","form-controls","form-field","remote-modal-skeleton","full-screen-loader"])assert.ok(cssImports.includes(`@/design-system/styles/${sheet}.css`),sheet);
  assert.ok(cssImports.every(path=>path==="@/styles/globals.css"||path.startsWith("@/design-system/styles/")),"Sin estilos de features en el root layout");
  for(const heavy of ["location-map","rich-text-editor"])assert.equal(cssImports.includes(`@/design-system/styles/${heavy}.css`),false,`${heavy} se carga con su componente`);
});

test("las rutas principales componen modulos",()=>{
  const expected={
    "src/app/(admin)/orders/page.tsx":"@/modules/operations",
    "src/app/(admin)/dining-room/page.tsx":"@/modules/operations",
    "src/app/(admin)/kitchen/page.tsx":"@/modules/operations",
    "src/app/(admin)/tables/page.tsx":"@/modules/operations",
    "src/app/(admin)/pos/page.tsx":"@/modules/operations",
    "src/app/(admin)/cash/page.tsx":"@/modules/operations",
    "src/app/(admin)/reservations/page.tsx":"@/modules/operations",
    "src/app/(admin)/products/page.tsx":"@/modules/menu",
    "src/app/(admin)/combos/page.tsx":"@/modules/menu",
    "src/app/(admin)/preparations/page.tsx":"@/modules/menu",
    "src/app/(admin)/customers/page.tsx":"@/modules/customers",
    "src/app/(admin)/locations/page.tsx":"@/modules/organizations",
    "src/app/(admin)/settings/users/page.tsx":"@/modules/identity",
    "src/app/(admin)/inventory/page.tsx":"@/modules/supply",
    "src/app/(admin)/stock-ledger/page.tsx":"@/modules/supply",
    "src/app/(admin)/purchases/page.tsx":"@/modules/supply",
    "src/app/(admin)/reports/page.tsx":"@/modules/reports"
  };
  for(const [p,dependency] of Object.entries(expected))assert.ok(read(p).includes(dependency),p);
});

test("mvp admin no presenta datos simulados como operacion real",()=>{
  const dashboard=read("src/modules/dashboard/presentation/dashboard-view.tsx");
  const sales=read("src/modules/sales/presentation/sales-page.tsx");
  const receipts=read("src/modules/einvoicing/presentation/fiscal-documents-page.tsx");
  const reservations=read("src/modules/operations/reservations/presentation/reservations-page.tsx");
  const configuration=read("src/modules/configuration/presentation/configuration-home-page.tsx");
  assert.ok(dashboard.includes("getDashboard"),"Dashboard consume datos del backend");
  assert.equal(dashboard.includes("12,840.50"),false,"Dashboard no conserva ventas ficticias");
  assert.ok(sales.includes("listSales"),"Ventas consulta pedidos realmente pagados");
  assert.equal(sales.includes("#10482"),false,"Ventas no conserva filas de ejemplo");
  assert.ok(receipts.includes("listFiscalDocuments"),"Comprobantes consulta documentos fiscales reales");
  assert.ok(reservations.includes("saveReservation"),"Reservas persiste altas y ediciones");
  assert.ok(configuration.includes("href:pageRoutes.organizationSettings"),"Configuracion enlaza los datos de empresa");
  assert.equal(configuration.includes("Facturación electrónica"),false,"Facturacion futura no se ofrece en el hub MVP");
});

test("platform admin ve todo el catalogo, pilota modulos en desarrollo y no activa planificados",()=>{
  const shell=read("src/shell/admin-shell.tsx");
  const navigation=read("src/shell/navigation.ts");
  const view=read("src/modules/modules/presentation/modules-view.tsx");
  const types=read("src/modules/modules/domain/types.ts");

  assert.ok(shell.includes("const isPlatformAdmin=Boolean(user?.platformAdmin)"),"El shell identifica explícitamente al admin de plataforma");
  assert.ok(navigation.includes("if(context.user.platformAdmin)return true"),"El admin de plataforma no filtra módulos del sidebar");
  assert.ok(shell.includes("const blockReason=isPlatformAdmin?null"),"El admin de plataforma puede entrar a rutas aunque el módulo esté inactivo");
  assert.ok(types.includes("ModuleAvailability = \"ready\" | \"development\" | \"planned\""),"El frontend modela disponibilidad separada de activación");
  for(const label of ["Disponible","En desarrollo","Planificado"])assert.ok(view.includes(label),label);
  assert.ok(view.includes("const activable=m.availability!==\"planned\""),"Los planificados no se activan");
  assert.ok(view.includes("disabled={!activable||toggle.isPending}"),"El toggle se bloquea para módulos planificados");
  assert.ok(view.includes("module.active||module.availability===\"development\""),"Un piloto se confirma antes de activarse");
  assert.ok(view.includes("Piloto activo en esta empresa."),"La UI distingue un piloto activo");
  assert.ok(view.includes("los que están en desarrollo, solo como piloto"),"La UI explica la regla de activación");
});
test("pantallas completas usan loader FUDIA y cargas internas conservan skeleton",()=>{
  const routeLoading=read("src/app/loading.tsx");
  const loader=read("src/design-system/full-screen-loader.tsx");
  const loaderCss=readCss("src/design-system/styles/full-screen-loader.css");
  const shell=read("src/shell/admin-shell.tsx");
  const platform=read("src/modules/platform/presentation/platform-shell.tsx");

  assert.ok(routeLoading.includes("<FullScreenLoader"),"La transición de ruta usa el loader FUDIA");
  assert.ok(shell.includes('<FullScreenLoader label="Preparando tu espacio"/>'),"El bootstrap de sesión Admin usa el loader de pantalla completa");
  assert.ok(platform.includes('<FullScreenLoader label="Validando acceso de plataforma"/>'),"Plataforma usa el mismo loader de pantalla completa");
  assert.ok(loader.includes("<Logo/>"),"El loader reutiliza el logo oficial del design system");
  assert.ok(loaderCss.includes("full-screen-logo-paint"),"El logo se revela mediante la animación de pintado");
  assert.ok(loaderCss.includes("position:fixed;inset:0"),"El loader cubre la pantalla completa");
  assert.ok(loaderCss.includes("prefers-reduced-motion:reduce"),"El loader respeta reducción de movimiento");
  assert.equal(existsSync(join(root,"src/styles/loading.css")),false,"El skeleton genérico de pantalla completa fue retirado");
  assert.ok(read("src/modules/sales/presentation/sales-page.tsx").includes("<SalesTableSkeleton/>"),"Ventas conserva skeleton interno");
  assert.ok(read("src/modules/dashboard/presentation/dashboard-view.tsx").includes("<DashboardSkeleton/>"),"Reportes conserva skeleton interno");
  assert.ok(read("src/design-system/remote-modal-skeleton.tsx").includes("RemoteModalSkeleton"),"Los modales remotos conservan skeleton interno");
});

test("reportes y ventas usan skeleton con forma final",()=>{
  const dashboard=read("src/modules/dashboard/presentation/dashboard-view.tsx");
  const dashboardCss=readCss("src/modules/dashboard/presentation/dashboard.css");
  const sales=read("src/modules/sales/presentation/sales-page.tsx");
  const salesCss=readCss("src/modules/sales/presentation/sales.css");
  assert.ok(dashboard.includes("<DashboardSkeleton/>"),"Reportes usa skeleton dedicado durante la carga");
  assert.ok(dashboard.includes('aria-label="Cargando reportes"'),"El skeleton de Reportes expone estado accesible");
  for(const shape of ["dashboard-skeleton-kpi","dashboard-skeleton-chart","dashboard-skeleton-review","dashboard-skeleton-product"])assert.ok(dashboard.includes(shape),`Reportes reproduce ${shape}`);
  assert.ok(dashboardCss.includes("@keyframes dashboard-shimmer"),"Reportes anima únicamente la geometría skeleton");
  assert.equal(dashboard.includes("Cargando datos reales…"),false,"Reportes no usa un estado de carga genérico");

  assert.ok(sales.includes("<SalesTableSkeleton/>"),"Ventas usa skeleton dedicado durante la carga");
  assert.equal(sales.split("<th>Pedido</th><th>Cliente / mesa</th><th>Canal</th><th>Medio de pago</th><th>Total</th><th>Acciones</th>").length,3,"Ventas conserva la cabecera final durante la carga");
  assert.ok(sales.includes("sales-skeleton-order")&&sales.includes("sales-skeleton-customer")&&sales.includes("sales-skeleton-tag"),"Ventas reproduce la estructura de las filas reales");
  assert.ok(salesCss.includes("@keyframes sales-shimmer"),"Ventas define shimmer del skeleton");
  assert.equal(sales.includes("Cargando ventas…"),false,"Ventas no usa un estado de carga genérico");
});

test("reservas respeta el contrato de formularios y jerarquia del modal",()=>{
  const page=read("src/modules/operations/reservations/presentation/reservations-page.tsx");
  const schema=read("src/modules/operations/reservations/domain/reservation-schema.ts");
  const css=readCss("src/modules/operations/reservations/presentation/reservations.css");
  assert.ok(page.includes("useForm<ReservationDraft>"),"Reservas usa React Hook Form");
  assert.ok(page.includes("resolver:reservationResolver"),"Reservas delega validacion a Zod");
  assert.ok(schema.includes("function makeReservationSchema")&&schema.includes("z.object("),"Reservas valida con Zod en la zona del local");
  assert.ok(page.includes("<ModalForm")&&page.includes("<ModalBody>"),"La reserva usa cuerpo desplazable y pie fijo estándar, sin márgenes negativos");
  const sharedModal=read("src/design-system/styles/modal.css");
  assert.match(sharedModal,/\.modal-body\{[^}]*overflow-x:hidden/,"El cuerpo del modal nunca crea desplazamiento horizontal por tooltips ocultos");
  assert.doesNotMatch(sharedModal,/\.modal-body \.field-hint\[data-tooltip\]:after/,"Las ayudas de campo viven fuera del recorte del modal");
  assert.ok(read("src/providers/providers.tsx").includes("<TooltipLayer/>"),"La capa global muestra acciones y ayudas sobre los modales");
  const modalStart=page.indexOf("function ReservationDialog");
  const modal=page.slice(modalStart);
  // Formulario corto sin FormSection ni tarjetas por sección (opción B + política centralizada en Locales):
  assert.equal(modal.includes("<FormSection"),false,"La reserva es un formulario corto: no usa FormSection ni iconos de sección");
  assert.ok((modal.match(/<section className="form-section/g)||[]).length===3,"Tres grupos por cercanía sobre cuerpo blanco: cliente, agenda y política/notas");
  assert.match(modal,/label="Nombre"[^>]*><Input icon="user"/,"Nombre usa icono de cliente en vez de lápiz");
  assert.match(modal,/title="¿Descartar los cambios\?"/,"protege cambios sin guardar");
  assert.equal(/<label>\s*\n/.test(modal)||modal.includes("FieldLabel"),false,"Cada campo usa FormField, sin etiquetas sueltas ni ayudas escondidas en la «i»");
  const order=["label=\"Nombre\"","label=\"Teléfono\"","label=\"Fecha\"","label=\"Hora\"","label=\"Personas\"","label=\"Duración de la mesa\"","label=\"Mesa\"","className=\"reservation-policy-summary\"","label=\"Notas\""].map(label=>modal.indexOf(label));
  assert.ok(order.every((index,i)=>index>=0&&(i===0||index>order[i-1])),"Filas de a dos en el orden aprobado");
  assert.match(modal,/label="Fecha" icon=\{false\}[^>]*><Input type="date"/,"La fecha nativa no repite icono propio");
  assert.match(modal,/label="Hora" icon=\{false\}[^>]*error=\{timeError\}[^>]*><Input type="time" step="300"/,"Hora recupera el control nativo con validación de horario pasado");
  assert.equal(modal.includes("Luego pasa a «No asistió»."),false,"Sin ayudas sueltas bajo una sola columna");
  assert.ok(modal.includes("<NumberStepper label=\"Personas\""),"Personas usa NumberStepper táctil");
  assert.ok(modal.includes("reservation-duration-presets"),"Duración ofrece accesos rápidos en un toque");
  assert.ok(modal.includes('symbol="min" position="after"'),"Los minutos van como sufijo del campo");
  assert.doesNotMatch(modal,/register\("toleranceMinutes"\)|register\("depositEnabled"\)|register\("depositAmount"\)/,"Tolerancia y garantía se configuran una sola vez en Locales, no en cada reserva");
  assert.ok(modal.includes("Política del local"),"La reserva informa la política aplicada en solo lectura");
  assert.ok(modal.includes('<SummaryTiles label="Política de reservas del local"'),"Política del local en tarjetas con color (SummaryTiles, 2026-12-05)");
  assert.ok(modal.includes('icon:"clock",tone:"sky"')&&modal.includes('tone:initial.depositEnabled?"warning":"neutral"'),"Tolerancia (sky) y Garantía (warning/neutral) coinciden con Detalle de reserva");
  assert.ok(modal.includes('className="reservation-live-summary"')&&css.includes(".reservation-live-summary-card.is-ready{border-color:var(--primary-200);background:var(--primary-100)"),"Franja de resumen en vivo anclada sobre el pie con horario calculado (patrón Traslado)");
  assert.ok(read("src/modules/operations/reservations/presentation/reservations.css").includes(".reservation-modal{width:min(var(--size-720),100%)}"),"Mismo ancho que «Nuevo gasto»");
  assert.ok(css.includes(".reservation-schedule .form-section-grid{grid-template-columns:repeat(2,minmax(0,1fr))}"),"En móvil Fecha y Hora comparten fila");
  assert.ok(page.includes('{busy?"Guardando…":"Guardar"}'),"El CTA usa el texto estandar Guardar");
  assert.equal(page.includes("Guardar reserva"),false,"El modal no agrega sufijos al CTA Guardar");
  assert.ok(page.includes("availability.isPending")&&page.includes("availability.isError"),"La disponibilidad remota de mesas expone carga y error");
  assert.ok(css.includes("@media (width<=600px)"),"El modal define reorganizacion movil");
});

test("la garantía de reserva se cobra en Caja y se descuenta en Cobros (maqueta 2026-11-26)",()=>{
  const page=read("src/modules/operations/reservations/presentation/reservations-page.tsx");
  const dialog=read("src/modules/operations/reservations/presentation/reservation-deposit-dialog.tsx");
  const api=read("src/modules/operations/reservations/infrastructure/reservations-api.ts");
  const checkout=read("src/modules/operations/pos/presentation/pos-dialogs.tsx");
  const posApi=read("src/modules/operations/pos/infrastructure/pos-api.ts");
  // Calendario único: el detalle conserva la garantía y sus acciones de Caja.
  const detail=read("src/modules/operations/reservations/presentation/reservation-detail-dialog.tsx");
  for(const text of ["Pendiente de cobro en Caja","Cobrada · se descontará de la cuenta","Descontada de la cuenta","Retenida en el local","Devuelta al cliente"])assert.ok(detail.includes(text),`El detalle dice el estado de la garantía: ${text}`);
  assert.ok(detail.includes('reservation.depositStatus==="pending"')&&detail.includes('actions?.onChargeDeposit')&&page.includes("onChargeDeposit:"),"El detalle ofrece cobrar la garantía pendiente");
  assert.ok(detail.includes('(reservation.status==="seated"||reservation.status==="attended")&&reservation.depositStatus==="paid"')&&page.includes("onRefundDeposit:"),"El detalle permite devolver una garantía cobrada sin descontar");
  assert.ok(page.includes('<Tabs label="Qué hacer con la garantía"')&&page.includes('{value:"refund",label:"Devolver"')&&page.includes('{value:"retain",label:"Retener"'),"Cancelar con garantía cobrada decide entre devolverla o retenerla");
  assert.doesNotMatch(page.slice(page.indexOf("function ReservationDialog")),/register\("depositAmount"\)/,"El importe de la garantía viene de la configuración del local y no se edita en la reserva");
  // PostgreSQL manda «+00» sin minutos: «Espera hasta» y Editar leen startsAt con el parser tolerante (2026-11-27).
  assert.equal(page.includes("new Date(item.startsAt)"),false,"startsAt nunca se lee con new Date directo");
  assert.ok(page.includes("parseReservationDate(item.startsAt)"),"Reservas normaliza el desfase horario del API");
  assert.ok(api.includes("reservations/${id}/deposit`")&&api.includes("reservations/${id}/deposit/refund`")&&api.includes("...(options.deposit?{deposit:options.deposit}:{})")&&api.includes("...(options.tableId?{tableId:options.tableId}:{})"),"La API cobra, devuelve, envía la decisión al cancelar y la mesa al ubicar");
  // El modal usa las tarjetas de medio de pago de Cobros, con cabecera solo título y X.
  assert.ok(dialog.includes('<ModalHeader title="Cobrar garantía"')&&dialog.includes("<PaymentMethodPicker methods={options}"),"«Cobrar garantía» reutiliza los medios de pago de Cobros");
  assert.ok(read("src/modules/operations/pos/presentation/payment-method-picker.tsx").includes('import "./pos.css";'),"El selector de medios trae sus estilos aunque lo use otra vertical");
  assert.ok(dialog.includes("ErrorState")&&dialog.includes("Skeleton")&&dialog.includes("Necesitas un turno de caja"),"El modal muestra carga, error y la falta de turno");
  assert.ok(dialog.indexOf('action="cancel"')<dialog.indexOf('"Cobrar garantía"}</Button>'),"Cancelar va antes de la acción principal");
  // Cobros: interruptor «Descontar garantía», línea en el resumen y el pago la envía.
  assert.ok(checkout.includes('className="switch-row pos-deposit-switch"')&&checkout.includes("`Descontar garantía de ${"),"El cobro ofrece descontar la garantía con un interruptor");
  assert.ok(checkout.includes("discount>0&&`Garantía ${formatMoney(discount)} de ${formatMoney(Number(order.total))}`"),"El resumen dice cuánto descuenta la garantía del total");
  assert.ok(checkout.includes("depositPaymentId:deposit?.paymentId")&&posApi.includes("depositPaymentId:draft.depositPaymentId"),"El pago envía la garantía que descuenta");
  assert.ok(checkout.includes("const suggested=usable.find(item=>item.suggested)")&&checkout.includes("useState(Boolean(suggested))"),"La garantía de la mesa del pedido viene encendida");
});

test("no se versionan secretos locales ni artefactos temporales en la raiz admin",()=>{
  const trackedEnv=execFileSync("git",["ls-files","--",".env.local"],{cwd:root,encoding:"utf8"}).trim();
  assert.equal(trackedEnv,"",".env.local no debe estar versionado");
  assert.ok(read("../.gitignore").includes("**/.env.local"),"El repositorio ignora los secretos locales");
  const rootEntries=readdirSync(root);
  assert.deepEqual(rootEntries.filter(name=>/^__(diag|shot|sheet|comanda)/.test(name)),[]);
});

test("se preservan contratos visuales base",()=>{
  const css=read("src/styles/variables.css").replace(/\s+/g,"");
  for(const token of ["--brand-700","--primary-700","--digital-700","--primary-600","--control-height"])assert.ok(css.includes(token),token);
  const navigation=read("src/shell/navigation.ts");
  for(const label of ["Dashboard","Cobros","Carta y productos","Inventario","Compras","CONFIGURACIÓN"])assert.ok(navigation.includes(label),label);
});


test("identidad alinea permisos administracion plataforma y perfil",()=>{
  const identity=read("src/modules/identity/presentation/users-roles-manager.tsx");
  const shell=read("src/shell/admin-shell.tsx");
  const platformLayout=read("src/app/platform/layout.tsx");
  const platformShell=read("src/modules/platform/presentation/platform-shell.tsx");
  const profile=read("src/modules/identity/presentation/profile-page.tsx");
  const identityApi=read("src/modules/identity/infrastructure/identity-api.ts");

  assert.ok(identity.includes('const canManage=can("users.manage")'),"Usuarios distingue lectura de administración");
  assert.ok(identity.includes("canManage&&!u.platformAdmin"),"La UI protege cuentas de plataforma y acciones de escritura");
  assert.ok(identity.includes("canManage&&role.systemKey!==\"administrator\""),"El Administrador no expone acciones de edición o desactivación");
  assert.ok(identity.includes('invalidateQueries({queryKey:["session-context"]})'),"Cambios de identidad refrescan permisos de sesión");

  assert.ok(platformLayout.includes("SessionProvider"),"El área de plataforma carga contexto de sesión");
  assert.ok(platformShell.includes("!user?.platformAdmin"),"El onboarding de empresas tiene guard funcional de platform admin");

  assert.ok(shell.includes("href={pageRoutes.profileSettings}"),"La cuenta enlaza a un perfil funcional");
  assert.equal(shell.includes("?section=preferences"),false,"No se anuncian preferencias inexistentes");
  assert.equal(shell.includes("?section=security"),false,"No se anuncia una pantalla de seguridad inexistente");
  assert.ok(profile.includes("saveMyProfile"),"Perfil guarda datos y contraseña por su endpoint real");
  assert.ok(identityApi.includes('apiFetch<MyProfile>("me"'),"Perfil consulta el endpoint autenticado propio");
});


test("perfil respeta inputs y formularios del design system",()=>{
  const profile=read("src/modules/identity/presentation/profile-page.tsx");
  const css=readCss("src/modules/identity/presentation/profile-page.css");
  const schema=read("src/modules/identity/domain/profile-schema.ts");

  assert.ok(profile.includes("useForm<MyProfileDraft>"),"Perfil usa React Hook Form");
  assert.ok(profile.includes("resolver:profileResolver"),"Perfil delega validación a Zod");
  assert.ok(profile.includes("<Input"),"Perfil reutiliza Input del design system");
  assert.ok(profile.includes('icon="check"'),"La acción de guardar usa el icono homologado");
  assert.ok(profile.includes('save.isPending?"Guardando…":"Guardar"'),"Guardar conserva el texto estándar");
  assert.ok(schema.includes('z.object({'),"Perfil define esquema Zod");
  assert.ok(schema.includes('newPassword.length<8'),"Perfil valida la contraseña nueva");
  assert.equal(css.includes(".profile-field input{"),false,"Perfil no redefine localmente la geometría de Input");
  assert.equal(css.includes(".profile-field .ds-input{"),false,"Perfil no sobrescribe la primitiva Input");
  assert.ok(css.includes(".profile-field .ds-input[readonly]"),"El único estado local del input es el modo solo lectura");
  assert.ok(css.includes("height:var(--control-height)"),"El skeleton de controles sigue el token de altura");
});


test("mesas conserva edición inline dentro de la tabla",()=>{
  const page=read("src/modules/operations/tables/presentation/tables-manager.tsx");
  const api=read("src/modules/operations/tables/infrastructure/tables-api.ts");
  assert.ok(page.includes('RowActionButton action="edit"'),"Mesas expone una acción explícita de edición");
  assert.ok(page.includes("tableDraft?.id===t.id"),"La fila detecta cuál mesa se está editando");
  assert.ok(page.includes("editing-row table-editing-row"),"La edición ocurre dentro de la misma fila");
  assert.ok(page.includes('IconButton icon="check" label="Guardar"'),"La fila usa una acción estándar para guardar");
  assert.ok(page.includes('IconButton icon="close" label="Cancelar"'),"La fila usa una acción estándar para cancelar");
  assert.equal(page.includes("TableDialog"),false,"Editar una mesa no abre un modal");
  assert.equal(page.includes("Mesa activa"),false,"El estado no se duplica dentro de la edición");
  assert.equal(page.includes("QR habilitado"),false,"La edición básica no mezcla configuración de QR");
  assert.ok(page.includes('RowActionButton action="activate"'),"Una mesa inactiva se reactiva desde la acción de fila");
  assert.ok(page.includes('RowActionButton action="deactivate"'),"Una mesa activa se desactiva desde la acción de fila");
  assert.ok(page.includes("persistTable"),"La vista conecta la edición con su API");
  assert.ok(api.includes('method:"PATCH"'),"La edición persiste con PATCH");
  assert.ok(api.includes('tables/${draft.id}'),"La edición usa el endpoint específico de la mesa");
  assert.equal(page.includes('style={{flexWrap:"wrap"}}'),false,"Mesas no introduce estilos inline para composición");
});

test("solo el pedido muestra un código generado; caja y turnos se identifican por nombre",()=>{
  const cash={
    page:read("src/modules/operations/cash/presentation/cash-page.tsx"),
    content:read("src/modules/operations/cash/presentation/cash-report-content.tsx"),
    dialog:read("src/modules/operations/cash/presentation/cash-report-dialog.tsx"),
    advanced:read("src/modules/operations/cash/presentation/cash-advanced-dialogs.tsx"),
    pdf:read("src/modules/operations/cash/infrastructure/cash-report-pdf.ts"),
    pos:read("src/modules/operations/pos/presentation/pos-page.tsx"),
  };
  for(const [name,source] of Object.entries(cash)){
    for(const code of ["shift.code","openShift!.code","s.code"])assert.equal(source.includes(code),false,`${name} no muestra ${code} (CJ-/CAJ-)`);
    if(name!=="pos")assert.equal(source.includes("{item.code}</small>"),false,`${name} no muestra códigos de caja`);
  }
  assert.ok(cash.dialog.includes("shift.cashRegisterName??\"Vista previa del cierre\""),"El informe se titula con el nombre de la caja");
  assert.ok(cash.pos.includes("data.order.code"),"El pedido conserva su código");
});

test("abastecimiento no muestra códigos internos y sigue el modelo de botones",()=>{
  const files={
    purchases:read("src/modules/supply/purchases/presentation/purchases-page.tsx"),
    receipt:read("src/modules/supply/purchases/presentation/purchase-receipt-dialog.tsx"),
    returns:read("src/modules/supply/purchases/presentation/purchase-return-dialog.tsx"),
    inventory:read("src/modules/supply/inventory/presentation/inventory-page.tsx"),
  };
  for(const [name,source] of Object.entries(files)){
    for(const code of ["order.number","receipt.number","receipt.code","event.code","result.code","result.number","item.sku"])assert.equal(source.includes(code),false,`${name} no muestra ${code}`);
  }
  assert.ok(files.purchases.includes('const orderColumns=["Proveedor"'),"Las órdenes se identifican por proveedor");
  assert.ok(files.purchases.includes('const receiptColumns=["Proveedor"'),"Las recepciones se identifican por proveedor");
  assert.equal(files.purchases.includes('kind="primary" icon="stock" disabled={loading}'),false,"Recibir por fila no repite acciones primarias");
  assert.equal(files.inventory.includes("inventory-header-actions"),false,"Las acciones de Inventario son hijas directas de page-header-actions");
  const supply=["inventory/presentation/inventory-adjustment-dialog.tsx","inventory/presentation/inventory-settings-dialog.tsx","inventory/presentation/inventory-transfer-dialog.tsx","purchases/presentation/purchase-item-dialog.tsx","purchases/presentation/purchase-presentation-dialog.tsx","purchases/presentation/purchase-presentations-field.tsx","purchases/presentation/purchase-receipt-dialog.tsx","purchases/presentation/purchase-return-dialog.tsx","purchases/presentation/purchase-unit-field.tsx","purchases/presentation/purchases-page.tsx"];
  for(const path of supply){
    const source=read("src/modules/supply/"+path);
    assert.equal(/kind="ghost"[^>]*>Cancelar</.test(source),false,path+" usa action=\"cancel\" para salir sin guardar");
  }
});

test("inventario busca artículos en el servidor y valoriza las entradas",()=>{
  const api=read("src/modules/supply/inventory/infrastructure/inventory-api.ts");
  const lookup=read("src/modules/supply/inventory/presentation/inventory-item-lookup.tsx");
  const adjustment=read("src/modules/supply/inventory/presentation/inventory-adjustment-dialog.tsx");
  const transfer=read("src/modules/supply/inventory/presentation/inventory-transfer-dialog.tsx");
  const kardex=read("src/modules/supply/inventory/presentation/kardex-page.tsx");
  const page=read("src/modules/supply/inventory/presentation/inventory-page.tsx");
  assert.equal(api.includes("listInventoryProducts"),false,"No queda una lista de artículos truncada por la paginación");
  assert.ok(api.includes('pageSize:"20"'),"La búsqueda pide una página explícita");
  assert.ok(lookup.includes("react-select/async")&&lookup.includes("searchInventoryProducts"),"El selector busca en el servidor");
  assert.ok(lookup.includes("createLookupSelectStyles"),"El selector reutiliza los estilos compartidos de búsqueda");
  for(const [name,source] of [["ajuste",adjustment],["transferencia",transfer],["Kárdex",kardex]])assert.ok(source.includes("<InventoryItemLookup"),name+" usa el buscador de artículos");
  assert.doesNotMatch(page,/useQuery\s*\([^;]*["']inventory-products["']/,"Inventario no precarga artículos para los diálogos; invalidar su caché después de editar sí está permitido");
  assert.ok(adjustment.includes("Costo unitario"),"El ajuste de entrada pide costo unitario");
  assert.ok(adjustment.includes("el artículo todavía no tiene costo promedio"),"El costo es obligatorio sin promedio");
  assert.ok(api.includes('draft.movementType==="entry"&&draft.unitCost.trim()!==""'),"Solo las entradas envían costo");
});

test("empresa y kardex respetan no duplicación y patrón de gestión",()=>{
  const company=read("src/modules/organizations/presentation/organization-admin.tsx");
  const companyCss=readCss("src/modules/organizations/presentation/organization-admin.css");
  const kardex=read("src/modules/supply/inventory/presentation/kardex-page.tsx");
  const inventoryCss=readCss("src/modules/supply/inventory/presentation/inventory.css");
  assert.equal(company.includes("organization-summary"),false,"Empresa no repite los datos del formulario en una tarjeta resumen");
  const companySettings=company.slice(company.indexOf("export function CompanySettings"),company.indexOf("const blankLocation"));
  assert.ok(companySettings.includes('title="Datos del restaurante"'),"Mi restaurante reúne logo y datos en un solo panel antes de Carta virtual");
  assert.match(companySettings,/label="Nombre comercial"[^>]*><Input icon="store"/,"Nombre comercial usa icono de local en vez de lápiz");
  assert.match(companySettings,/label="Fecha de fundación" optional icon=\{false\}><Input type="date"/,"Fecha de fundación no duplica el calendario nativo");
  assert.match(companySettings,/label="Razón social"[^>]*><Input icon="building"/,"Razón social usa icono de empresa distinto al de identificación fiscal");
  assert.equal(companySettings.includes("TimezoneSelect"),false,"La zona horaria se configura por local, no en Mi restaurante");
  assert.equal(/help="/.test(company.slice(company.indexOf("export function CompanySettings"),company.indexOf("const blankLocation"))),false,"Mi restaurante no agrega textos de ayuda a campos autoexplicativos");
  assert.equal(company.split('organization-savebar"').length-1,1,"Mi restaurante tiene un único pie de guardado para empresa e identidad");
  assert.equal(read("src/modules/organizations/presentation/restaurant-profile-settings.tsx").includes("<Button"),false,"La identidad no agrega un segundo Guardar");
  assert.ok(companyCss.includes(".organization-savebar")&&companyCss.includes(".organization-panel.tone-primary")&&companyCss.includes(".organization-panel.tone-digital")&&companyCss.includes(".organization-panel.tone-brand"),"Empresa combina la tríada oficial de FudIA en sus paneles y conserva la barra de guardado");
  const profileCss=readCss("src/modules/organizations/presentation/restaurant-profile.css");
  assert.ok(profileCss.includes(".restaurant-menu-pages.is-empty{grid-template-columns:minmax(0,1fr)}")&&profileCss.includes("var(--digital-50)"),"Carta virtual vacía usa zona de carga amplia en violeta digital");
  assert.equal(read("src/modules/organizations/presentation/restaurant-profile-fields.tsx").includes('type="file"'),false,"Logo y carta usan ImageDropTile, no el control de archivo nativo");
  for(const path of ["src/modules/menu/products/presentation/product-image-field.tsx","src/modules/organizations/presentation/restaurant-profile-fields.tsx"]){
    const source=read(path);
    assert.equal(/>Cambiar<|icon="trash"/.test(source),false,`${path}: las imágenes no usan botones Cambiar ni papelera`);
    assert.ok(/onRemove=|ImageRemoveButton/.test(source),`${path}: quitar una imagen usa la X estándar`);
  }
  assert.ok(kardex.includes('className="panel standardized-management inventory-panel"'),"Kárdex usa el panel estándar de gestión");
  assert.ok(kardex.includes("inventory-toolbar kardex-toolbar"),"Kárdex reutiliza la barra de Inventario");
  assert.ok(kardex.includes("management-cards kardex-cards"),"Kárdex ofrece tarjetas equivalentes en móvil");
  assert.ok(kardex.includes("<th>Artículo</th><th>Fecha</th>"),"Kárdex presenta primero la entidad gestionada");
  assert.ok(kardex.includes('className="inventory-product-cell"'),"La primera columna reutiliza el patrón de entidad de Inventario");
  assert.equal(kardex.includes("kardex-results-header"),false,"Kárdex no agrega una cabecera redundante de resultados");
  assert.equal(kardex.includes("selectedItem"),false,"Kárdex no repite el artículo seleccionado fuera del filtro");
  assert.equal(kardex.includes('movements.data?.total??0} movimientos'),false,"Kárdex no duplica el total ya mostrado por paginación");
  assert.equal(kardex.includes('style={{flexWrap:"wrap"}}'),false,"Kárdex no depende de estilos inline para el layout");
  assert.ok(inventoryCss.includes(".kardex-toolbar"),"Kárdex mantiene solo estilos complementarios al patrón compartido");
});

test("carta y producción usa iconos semánticos por función",()=>{
  const navigation=read("src/shell/navigation.ts");
  const icons=read("src/design-system/icons.tsx");
  const recipes=read("src/modules/menu/recipes/presentation/recipes-page.tsx");
  const availability=read("src/modules/menu/availability/presentation/product-availability-manager.tsx");
  assert.ok(navigation.includes('name:"Recetas",icon:"cookingPot"'),"Recetas usa cocción/producción, no un rol de chef");
  assert.ok(navigation.includes('name:"Disponibilidad",icon:"availability"'),"Disponibilidad usa un icono específico de plato disponible");
  assert.ok(icons.includes("availability:"),"El design system define el icono semántico de disponibilidad");
  assert.ok(recipes.includes('icon="cookingPot"'),"La página de Recetas conserva la misma semántica visual");
  assert.ok(availability.includes('name="availability"'),"El estado vacío de disponibilidad usa su icono de dominio");
});



test("abastecimiento diferencia inventario de kardex por icono",()=>{
  const navigation=read("src/shell/navigation.ts");
  const icons=read("src/design-system/icons.tsx");
  const kardex=read("src/modules/supply/inventory/presentation/kardex-page.tsx");
  assert.ok(navigation.includes('name:"Inventario",icon:"package"'),"Inventario usa el paquete de Dinely (stock físico)");
  assert.ok(icons.includes("ledger:IconListDetails"),"Kárdex no repite el cuaderno de Carta y productos");
  assert.ok(navigation.includes('name:"Kardex",icon:"ledger"'),"Kárdex usa un icono propio de historial/ledger");
  assert.ok(icons.includes("ledger:"),"El design system define el icono de Kárdex");
  assert.ok(kardex.includes('"search":"ledger"'),"Kárdex reutiliza su semántica visual dentro de la pantalla");
});


test("los nombres del menú evitan redundancias",()=>{
  const navigation=read("src/shell/navigation.ts");
  const recipes=read("src/modules/menu/recipes/presentation/recipes-page.tsx");
  const access=read("src/modules/identity/presentation/users-roles-manager.tsx");
  assert.ok(navigation.includes('name:"Recetas",icon:"cookingPot"'),"El menú usa Recetas dentro de Carta y producción");
  assert.equal(navigation.includes('name:"Recetas y producción"'),false,"El menú no repite el nombre del grupo");
  assert.ok(navigation.includes('name:"Personal y roles",icon:"shieldLock"'),"El menú nombra el equipo y sus roles; el escudo no repite el icono de Clientes");
  assert.ok(recipes.includes('title="Recetas"'),"La página de Recetas usa el mismo nombre");
  assert.ok(access.includes('title="Personal y roles"'),"La página de accesos usa Personal y roles");
});


test("módulos y navegación comparten nombres funcionales",()=>{
  const navigation=read("src/shell/navigation.ts");
  const availability=read("src/modules/menu/availability/presentation/product-availability-manager.tsx");
  assert.ok(navigation.includes('name:"Disponibilidad",icon:"availability"'),"El menú usa el nombre corto Disponibilidad");
  assert.equal(navigation.includes('name:"Disponibilidad de la carta"'),false,"El menú no repite el contexto Carta");
  assert.ok(availability.includes('title="Disponibilidad"'),"La página usa el mismo nombre que el menú");
  assert.equal(availability.includes('title="Disponibilidad de la carta"'),false,"La página no conserva el nombre largo");
});

test("países y WhatsApp tiene acceso completo para plataforma",()=>{
  const routes=read("src/shared/routing/page-routes.ts");
  const navigation=read("src/shell/navigation.ts");
  const platformShell=read("src/modules/platform/presentation/platform-shell.tsx");
  const page=read("src/modules/platform/presentation/platform-global-settings-page.tsx")+read("src/modules/platform/presentation/whatsapp-channel-editor.tsx");
  const route=read("src/app/platform/global-settings/page.tsx");
  const publicApi=read("src/modules/platform/index.ts");

  assert.ok(routes.includes('platformGlobalSettings:"/platform/global-settings"'),"El catálogo central declara la ruta de configuración global");
  assert.ok(routes.includes('{legacy:"/platform/configuracion-global",canonical:pageRoutes.platformGlobalSettings}'),"La ruta anterior en español redirige a la canónica");
  assert.ok(navigation.includes('href:pageRoutes.platformGlobalSettings,name:"Países y WhatsApp",icon:"whatsapp",module:"integraciones",platformAdminOnly:true'),"El menú principal expone el acceso solo al administrador de plataforma");
  assert.ok(platformShell.includes('href={pageRoutes.platformGlobalSettings}'),"La navegación de Plataforma reutiliza la misma ruta");
  assert.ok(platformShell.includes("<span>Países y WhatsApp</span>"),"Ambos accesos usan un nombre funcional y reconocible");
  assert.ok(route.includes('from "@/modules/platform"'),"La ruta consume la API pública del módulo");
  assert.ok(publicApi.includes("PlatformGlobalSettingsPage"),"El módulo de Plataforma exporta la pantalla global");
  assert.ok(page.includes('title="Países y WhatsApp"'),"La pantalla conserva el nombre del menú");
  assert.ok(page.includes("<th>Moneda</th>"),"El listado muestra la moneda predeterminada del país");
  assert.ok(page.includes("RowActionButton"),"La edición usa la acción de tabla homologada");
  assert.ok(page.includes('closeLabel="Cerrar"')&&page.includes("<ModalHeader"),"La cabecera compartida ofrece un cierre accesible");
  assert.ok(page.includes("platform-channel-modal"),"El canal usa un modal de proporciones específicas");
  assert.equal(page.includes("secretRef"),false,"El formulario no expone referencias de credenciales");
  assert.equal(page.includes("META_WHATSAPP"),false,"El formulario no sugiere nombres de secretos");
  assert.ok(page.includes('label="Moneda asociada"'),"El modal muestra la moneda derivada del país");
  assert.equal(/special|Tax|IGV/.test(page),false,"Países y WhatsApp no mezcla impuestos con los canales");
  assert.ok(routes.includes('platformTaxes:"/platform/taxes"')&&platformShell.includes("<span>Impuestos</span>"),"El IGV reducido MYPE vive en Plataforma › Impuestos");
  assert.ok(page.includes("readOnly tabIndex={-1}"),"La moneda asociada no se puede alterar manualmente");
  assert.ok(page.includes('from "react-select"'),"El país usa un selector con autocompletado");
  assert.ok(page.includes("isSearchable"),"El selector de país permite buscar");
  assert.equal(page.includes("phoneNumberId"),false,"El formulario no administra el Phone Number ID del entorno");
  assert.equal(page.includes("Phone Number ID"),false,"La pantalla no solicita configuración técnica de Meta");
  assert.equal(page.includes('type="submit" icon="check"'),false,"Guardar no duplica el icono automático del modal");
});


test("login inicia en la primera ruta realmente accesible",()=>{
  const login=read("src/modules/auth/presentation/login-form.tsx");
  const shell=read("src/shell/admin-shell.tsx");
  const navigation=read("src/shell/navigation.ts");
  const contextSwitcher=read("src/modules/context/presentation/context-switcher.tsx");
  const noAccess=read("src/app/(admin)/no-access/page.tsx");

  assert.ok(login.includes("loadSessionContext"),"Login carga permisos y módulos antes de redirigir");
  assert.ok(login.includes("firstAccessibleRoute(context)"),"Login calcula la ruta inicial desde el contexto real");
  assert.equal(login.includes('router.replace("/dashboard")'),false,"Login no asume que todos pueden ver Reportes");

  assert.ok(navigation.includes("return visibleNavigation(context)[0]?.items[0]?.href??pageRoutes.noAccess"),"La ruta inicial sigue el orden visible del menú");
  assert.ok(navigation.includes("context.menuAccess.includes"),"La ruta exige acceso de menú");
  assert.ok(navigation.includes("context.permissions.includes"),"La ruta exige permiso del endpoint");
  assert.ok(navigation.includes("moduleIsActive(context.modules,item.module)"),"La ruta exige módulo activo");
  assert.ok(navigation.includes('permission:"orders.read"'),"Las rutas operativas declaran su permiso mínimo");
  assert.ok(navigation.includes('permission:"inventory.read"'),"Abastecimiento declara permiso mínimo de lectura");

  assert.ok(shell.includes("href={homeHref}"),"El logo usa la misma ruta inicial accesible");
  assert.ok(shell.includes("router.push(homeHref)"),"El fallback de acceso usa la misma ruta inicial");
  assert.ok(contextSwitcher.includes("firstAccessibleRoute(context)"),"Cambiar de local recalcula la primera ruta accesible");
  assert.ok(noAccess.includes("Sin accesos asignados"),"Existe un destino explícito para roles sin opciones válidas");
});

test("una sesión activa no se reemplaza silenciosamente",()=>{
  const route=read("src/app/api/session/route.ts");
  const login=read("src/modules/auth/presentation/login-form.tsx");
  const session=read("src/providers/session-context.tsx");
  const providers=read("src/providers/providers.tsx");
  const shell=read("src/shell/admin-shell.tsx");
  const apiClient=read("src/shared/api/client.ts");
  const expiration=read("src/shared/session/expire-session.ts");
  const platformApi=read("src/modules/platform/infrastructure/platform-api.ts");
  const imageApi=read("src/shared/api/product-image.ts");

  assert.ok(route.includes('request.cookies.get("foods_session")'),"El BFF detecta la cookie existente antes de autenticar otra cuenta");
  assert.ok(route.includes('code:"session_already_active"'),"El segundo login recibe un conflicto explícito");
  assert.ok(login.includes("Cerrar sesión y cambiar de cuenta"),"Cambiar de cuenta exige cerrar la sesión anterior");
  assert.ok(login.includes('broadcastSessionChange("signed-in")'),"El login avisa a las demás pestañas");
  assert.ok(shell.includes('broadcastSessionChange("signed-out")'),"El logout avisa a las demás pestañas");
  assert.ok(session.includes('refetchOnWindowFocus:false'),"El contexto se mantiene actualizado por Firestore sin lectura al recuperar foco");
  assert.ok(providers.includes("listenForSessionChange"),"Todas las rutas reaccionan al cambio de identidad en otra pestaña");
  assert.ok(session.includes("isUnauthorized"),"Una sesión vencida se diferencia de un error temporal");
  assert.ok(shell.includes("AdminSessionError"),"Los fallos de sesión conservan una presentación completa");
  assert.ok(apiClient.includes("expireBrowserSession"),"Cualquier 401 operativo cierra la sesión");
  assert.ok(platformApi.includes("expireBrowserSession"),"La administración de plataforma también reacciona al 401");
  assert.ok(imageApi.includes("expireBrowserSession"),"La carga de archivos también reacciona al 401");
  assert.ok(expiration.includes('broadcastSessionChange("signed-out")'),"La expiración se comunica entre pestañas");
  assert.ok(expiration.includes('window.location.replace("/login")'),"La expiración siempre termina en el login");
  assert.ok(expiration.includes('fetch("/api/session?scope=local"'),"La expiración solo borra la cookie, sin logout remoto");
  assert.ok(route.includes('searchParams.get("scope")==="local"')&&route.includes("if(!localOnly&&cookie)"),"El BFF omite el logout del backend si la sesión ya venció o no hay cookie");
  assert.ok(session.includes("retry:(failures,error)=>!isUnauthorizedError(error)"),"Un 401 del contexto no se reintenta");
  // Cierre manual rápido: una sola navegación, sin el 401 en cadena ni recarga completa.
  assert.ok(shell.includes("beginSignOut();"),"El cierre manual desactiva la salida por sesión vencida");
  assert.ok(expiration.includes("export function beginSignOut()"),"La salida por 401 se omite durante un cierre manual");
  assert.doesNotMatch(shell,/async function logout\(\)\{[^}]*queryClient\.clear\(\)/,"La caché no se vacía antes de salir del panel: provocaría otro 401");
  assert.ok(shell.includes("useEffect(()=>()=>{if(leaving.current)queryClient.clear()},[queryClient]);"),"La caché se vacía al desmontar el panel");
  assert.ok(route.includes("signal:AbortSignal.timeout(3000)"),"La revocación remota tiene un tope y no bloquea el cierre");
  const loginPage=read("src/app/login/page.tsx");
  assert.ok(loginPage.includes('(await cookies()).get("foods_session")')&&loginPage.includes("hasSession={hasSession}"),"El login sabe en el servidor si existe una cookie de sesión");
  assert.ok(login.includes("useState(hasSession)")&&login.includes("if(!hasSession)return;"),"Sin cookie el login no muestra «Validando sesión» ni consulta el contexto");
});

test("Puesta en marcha no existe en el panel",()=>{
  assert.equal(existsSync(join(root,"src/modules/setup")),false,"No queda el módulo del asistente");
  assert.equal(existsSync(join(root,"src/app/(admin)/settings/getting-started")),false,"No queda la ruta del asistente");
  const navigation=read("src/shell/navigation.ts");
  assert.equal(navigation.includes("Puesta en marcha"),false,"El menú no ofrece Puesta en marcha");
  assert.equal(navigation.includes("setupRequired"),false,"El ingreso no depende de la configuración pendiente");
});


test("performance frontend limita requests y carga diferida",()=>{
  const hook=read("src/shared/hooks/use-debounced-value.ts");
  assert.ok(hook.includes("window.setTimeout"),"El debounce evita consultar en cada pulsación");
  assert.ok(hook.includes("window.clearTimeout"),"El debounce limpia timers anteriores");

  const searchable=[
    "src/modules/customers/presentation/customers-manager.tsx",
    "src/modules/operations/orders/presentation/orders-manager.tsx",
    "src/modules/operations/pos/presentation/pos-page.tsx",
    "src/modules/menu/products/presentation/catalog-manager.tsx",
    "src/modules/supply/inventory/presentation/inventory-page.tsx",
    "src/modules/supply/purchases/presentation/purchases-page.tsx",
  ];
  for(const path of searchable){
    assert.ok(read(path).includes("useDebouncedValue"),path+" debe reutilizar debounce compartido");
  }

  const lazy=[
    "src/modules/menu/products/presentation/catalog-manager.tsx",
    "src/modules/operations/pos/presentation/pos-page.tsx",
    "src/modules/supply/inventory/presentation/inventory-page.tsx",
    "src/modules/supply/purchases/presentation/purchases-page.tsx",
  ];
  for(const path of lazy){
    const source=read(path);
    assert.ok(source.includes('from "next/dynamic"'),path+" debe cargar acciones pesadas bajo demanda");
    assert.ok(source.includes("dynamic(()=>import("),path+" debe separar los diálogos del bundle inicial");
  }
});

test("el POS comparte patrones de tabla, móvil y modales",()=>{
  const page=read("src/modules/operations/pos/presentation/pos-page.tsx");
  const dialogs=read("src/modules/operations/pos/presentation/pos-dialogs.tsx");
  const styles=readCss("src/modules/operations/pos/presentation/pos.css");
  const designSystem=read("docs/02_DESIGN_SYSTEM.md");

  assert.ok(page.includes('className="management-cards pos-order-cards"'),"El POS conserva tarjetas equivalentes en móvil");
  assert.ok(page.includes('action="charge"'),"Cobrar usa la acción iconográfica homologada");
  const detail=page.slice(page.indexOf("function POSDetailDialog("),page.indexOf("function POSLoading("));
  assert.ok(detail.includes('aria-labelledby="pos-detail-title"'),"La comprobación se limita al modal de consulta");
  assert.equal(detail.includes("Cobrar saldo"),false,"El detalle de consulta no duplica la acción de cobro");
  assert.equal(detail.includes('type="submit"'),false,"El detalle de consulta no registra pagos");
  assert.ok(page.includes('className="table-wrap pos-table-wrap pos-table-skeleton"'),"El skeleton reproduce la tabla final");
  assert.ok(page.includes("<POSDetailLoading close={close}"),"El detalle remoto tiene skeleton propio");
  assert.ok(dialogs.includes("FormField"),"Cobro y devolución usan campos compartidos");
  assert.equal(dialogs.includes('type="submit" icon="check"'),false,"El botón primario no duplica el icono aportado por el estilo global");
  assert.equal(dialogs.includes('className="modal-busy"'),false,"La mutación no cubre ni oculta el contexto del formulario");
  assert.ok(styles.includes(".pos-method.active .pos-method-check{opacity:1"),"El método elegido muestra una marca visible además del borde");
  assert.ok(designSystem.includes("Cobros (`/pos`, antes «Punto de venta»"),"El comportamiento queda documentado en la autoridad visual local");
});

test("Pedidos no expone el identificador técnico como información visual",()=>{
  const orders=read("src/modules/operations/orders/presentation/orders-manager.tsx");
  assert.equal(orders.includes("o.code"),false,"La tabla no muestra el código técnico del pedido");
  assert.equal(orders.includes("order.code"),false,"El detalle no repite el código técnico del pedido");
  const detail=read("src/modules/operations/orders/presentation/order-detail-dialog.tsx");
  assert.ok(orders.includes("<OrderDetailContent"),"Pedidos utiliza el detalle compartido");
  assert.ok(detail.includes("<ModalWorkspace summary="),"El resumen y los productos utilizan el mismo workspace");
  assert.ok(detail.includes('className="modal-body order-detail-body"'),"Productos en cuerpo desplazable");
  assert.ok(detail.includes("<time dateTime={order.createdAt}"),"La fecha está dentro del detalle y permite atributos accesibles");
  assert.equal(orders.includes("orders-order-meta"),false,"No conserva el bloque de metadatos retirado");
});


test("el QR de mesa abre Concierge sin una interfaz intermedia",()=>{
  const tables=read("src/modules/operations/tables/presentation/tables-manager.tsx");
  const legacyRedirect=read("src/app/table/[qr]/page.tsx");
  const routes=read("src/shared/routing/page-routes.ts");
  const startProxy=read("src/app/api/public/concierge/[qr]/route.ts");

  assert.ok(routes.includes('publicConcierge:"/api/public/concierge/:qr"'),"El catálogo declara la entrada pública a Concierge");
  assert.ok(tables.includes("publicConciergePath"),"Los QR nuevos apuntan directamente a Concierge");
  assert.equal(tables.includes("publicTablePath"),false,"Los QR nuevos no apuntan a la pantalla retirada");
  assert.ok(legacyRedirect.includes("redirect(publicConciergePath(qr))"),"Los QR antiguos redirigen a Concierge sin renderizar una interfaz");
  assert.equal(tables.includes("wa.me/"),false,"Admin Web no construye enlaces con un número almacenado");
  assert.ok(startProxy.includes("FUDIA_CONCIERGE_URL"),"El BFF delega el deeplink al servicio Concierge");
});

test("las URL públicas usan inglés y conservan compatibilidad al refrescar",()=>{
  const routes=read("src/shared/routing/page-routes.ts");
  const config=read("next.config.ts");
  const navigation=read("src/shell/navigation.ts");

  for(const route of ["/sales","/orders","/dining-room","/kitchen","/tables","/cash","/products","/inventory","/settings/users","/no-access"]){
    assert.ok(routes.includes(`\"${route}\"`),`Falta la ruta canónica ${route}`);
  }
  assert.ok(config.includes("async redirects()"),"Las rutas antiguas redirigen a su URL canónica");
  assert.equal(config.includes("async rewrites()"),false,"Las rutas canónicas existen físicamente y no dependen de rewrites");
  assert.ok(config.includes("legacyPageRedirects"),"Next reutiliza el catálogo central de rutas antiguas");
  assert.ok(navigation.includes('from "@/shared/routing/page-routes"'),"El menú usa el catálogo central");
  assert.equal(navigation.includes('href:"/productos"'),false,"El menú no expone rutas antiguas en español");
  assert.ok(routes.includes('{legacy:"/mesa/:qr",canonical:pageRoutes.publicTable}'),"El QR antiguo conserva compatibilidad dinámica");
  assert.ok(read("src/app/(admin)/products/page.tsx").includes('from "@/modules/menu"'),"La ruta Products existe físicamente para soportar refresh directo");
  assert.ok(read("src/app/(admin)/settings/users/page.tsx").includes('from "@/modules/identity"'),"La configuración de usuarios existe físicamente en inglés");
});

test("el menú usa los glifos Tabler de Dinely en las secciones equivalentes",()=>{
  const navigation=read("src/shell/navigation.ts");
  const icons=read("src/design-system/icons.tsx");
  const expected={Dashboard:"dashboard",Informes:"trendingUp",Pedidos:"shoppingBagCheck","Caja y turnos":"cash",Reservas:"calendarEvent","Carta y productos":"menuBook",Inventario:"package",Clientes:"users","Ofertas y descuentos":"speakerphone",Delivery:"truck","Mi restaurante":"store"};
  for(const [name,icon] of Object.entries(expected))assert.ok(navigation.includes(`name:"${name}",icon:"${icon}"`),`${name} usa ${icon}`);
  for(const glyph of ["dashboard:IconDashboard","shoppingBagCheck:IconShoppingBagCheck","menuBook:IconNotebook","calendarEvent:IconCalendarEvent","package:IconPackage","trendingUp:IconTrendingUp","speakerphone:IconSpeakerphone","shieldLock:IconShieldLock"])assert.ok(icons.includes(glyph),glyph);
  const used=[...navigation.matchAll(/icon:"([a-zA-Z]+)"/g)].map(m=>m[1]);
  assert.deepEqual(used.filter((icon,index)=>used.indexOf(icon)!==index&&icon!=="receipt"),[],"ningún icono se repite en el menú salvo el de comprobantes ya existente");
});
