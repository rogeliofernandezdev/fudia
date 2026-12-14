import test from "node:test";
import assert from "node:assert/strict";
import {readdirSync,readFileSync,statSync} from "node:fs";
import {join,relative} from "node:path";

const root=new URL("../src/",import.meta.url).pathname.replace(/^\/([A-Za-z]:)/,"$1");
const read=file=>readFileSync(join(root,file),"utf8");
function walk(dir){
  return readdirSync(dir).flatMap(name=>{
    const path=join(dir,name);
    return statSync(path).isDirectory()?walk(path):/\.(ts|tsx)$/.test(name)?[path]:[];
  });
}
const files=walk(root).map(path=>({path:relative(root,path).replaceAll("\\","/"),source:readFileSync(path,"utf8")}));

/**
 * Librerías pesadas (medidas en el build del 2026-11-29: Mapbox 1,7 MB, TipTap 394 KB,
 * jsPDF 352 KB sin comprimir) y el único módulo que puede importarlas de forma estática.
 * Ese módulo, a su vez, solo se alcanza con `import()` o `next/dynamic`.
 */
const heavy=[
  {library:/from "mapbox-gl"/,owners:[]},
  {library:/from "@tiptap\//,owners:["design-system/rich-text-editor.tsx"]},
  {library:/from "jspdf(-autotable)?"/,owners:["modules/operations/cash/infrastructure/cash-report-pdf.ts","modules/reports/infrastructure/report-pdf.ts","shared/ticket/ticket-80mm.ts"]},
];

test("carga diferida: Mapbox, TipTap y jsPDF nunca entran en el JS inicial de una ruta (FE-11)",()=>{
  for(const {library,owners} of heavy){
    const importers=files.filter(({source})=>library.test(source.replace(/import type [^;]*;/g,""))).map(({path})=>path).sort();
    assert.deepEqual(importers,[...owners].sort(),`${library} solo se importa en su módulo diferido`);
  }
  for(const map of ["design-system/maps/mapbox-location-provider.tsx","design-system/maps/mapbox-route-provider.tsx"]){
    assert.match(read(map),/void import\("mapbox-gl"\)/,`${map} carga Mapbox al montar el mapa`);
  }
  assert.match(read("modules/menu/products/presentation/catalog-manager.tsx"),/dynamic\(\(\)=>import\("\.\/product-dialog"\)/,"el editor de texto llega con el diálogo del producto");
  assert.match(read("modules/operations/cash/presentation/cash-report-dialog.tsx"),/import\("\.\.\/infrastructure\/cash-report-pdf"\)/);
  assert.match(read("modules/reports/presentation/report-pdf-dialog.tsx"),/import\("\.\.\/infrastructure\/report-pdf"\)/);
  assert.match(read("modules/sales/presentation/payment-ticket-dialog.tsx"),/import\("\.\.\/infrastructure\/payment-ticket-pdf"\)/);
  assert.match(read("modules/einvoicing/presentation/fiscal-print-dialog.tsx"),/import\("\.\.\/infrastructure\/fiscal-printout-pdf"\)/);
  // Los constructores de PDF solo se importan con import() desde sus diálogos.
  for(const builder of ["cash-report-pdf","report-pdf","payment-ticket-pdf","fiscal-printout-pdf"]){
    const statics=files.filter(({path,source})=>!path.endsWith(`${builder}.ts`)&&new RegExp(`from "[^"]*${builder}"`).test(source.replace(/import type [^;]*;/g,""))).map(({path})=>path);
    assert.deepEqual(statics,[],`${builder} no se importa de forma estática`);
  }
});

test("peticiones: Recetas pagina en el servidor y espera a que termine de escribirse la búsqueda",()=>{
  const api=read("modules/menu/recipes/infrastructure/recipes-api.ts");
  assert.match(api,/export function listRecipes\(\{q="",page=1,pageSize=10\}/);
  assert.doesNotMatch(api,/recipes\?q=\$\{encodeURIComponent\(q\)\}&page=1&pageSize=100/,"pedir 100 de una vez ocultaba la receta 101");
  const page=read("modules/menu/recipes/presentation/recipes-page.tsx");
  assert.match(page,/const debouncedQ=useDebouncedValue\(q\);/);
  assert.match(page,/queryKey:\["recipes",organization\?\.id,location\?\.id,debouncedQ,page,size\],queryFn:\(\)=>listRecipes\(\{q:debouncedQ,page,pageSize:size\}\),placeholderData:keepPreviousData/);
  assert.match(page,/<Pagination page=\{page\} size=\{size\} total=\{recipes\.data\?\.total\?\?0\}/,"el total viene del servidor");
  assert.match(page,/if\(recipes\.data&&page>lastPage\)setPage\(lastPage\)/,"una página vacía tras desactivar vuelve a la última");
  assert.doesNotMatch(page,/useClientPagination/);
});

test("peticiones: la paginación en el navegador queda solo para listas acotadas",()=>{
  const users=files.filter(({source})=>/useClientPagination\(/.test(source)).map(({path})=>path).sort();
  assert.deepEqual(users,[
    // El workspace ya entrega el catálogo completo de grupos para las asociaciones.
    "modules/benefits/presentation/benefits-page.tsx",
    "modules/delivery/presentation/failed-deliveries.tsx",
    "modules/platform/presentation/platform-concierge-usage.tsx",
    "modules/platform/presentation/platform-subscription-page.tsx",
    "modules/reports/presentation/profitability-report.tsx",
    "modules/reports/presentation/reports-tables.tsx",
  ]);
  assert.match(read("modules/benefits/presentation/benefits-page.tsx"),/useClientPagination\(groups\)/,"solo se pagina el catálogo de grupos, no el directorio de beneficiarios");
});

test("Recetas: buscador con nombre accesible y búsqueda vacía distinta de lista vacía (FE-12)",()=>{
  const page=read("modules/menu/recipes/presentation/recipes-page.tsx");
  assert.match(page,/<SearchField label="Buscar recetas por plato"/,"el buscador tiene nombre accesible, no solo placeholder");
  assert.match(page,/!items\.length&&debouncedQ\?\s*<EmptyState icon="search" title="Sin coincidencias"/,"una búsqueda sin resultados no dice que no hay recetas");
  assert.ok(page.indexOf('title="Sin coincidencias"')<page.indexOf('title="Aún no hay recetas"'));
  assert.match(page,/onRetry=\{isPermissionError\(recipes\.error\)\?undefined:\(\)=>void recipes\.refetch\(\)\}/,"el error se puede reintentar salvo si falta un permiso");
});
