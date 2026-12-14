import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";

const root = process.cwd();
const read = (p) => readFileSync(join(root, p), "utf8").replaceAll("\r\n", "\n");

test("preparaciones expone ruta, navegacion y cliente API sin prefijo duplicado", () => {
  const routes = read("src/shared/routing/page-routes.ts");
  const nav = read("src/shell/navigation.ts");
  const api = read("src/modules/menu/preparations/infrastructure/preparations-api.ts");
  const page = read("src/modules/menu/preparations/presentation/preparations-page.tsx");

  assert.ok(routes.includes('preparations:"/preparations"'));
  assert.ok(routes.includes('{legacy:"/preparaciones",canonical:pageRoutes.preparations}'));
  assert.ok(nav.includes('href:pageRoutes.preparations,name:"Preparaciones",icon:"flame",module:"recetas",access:"preparaciones",permission:"menu.read"'));

  assert.ok(api.includes('"preparations/recipes"'));
  assert.ok(api.includes("`preparations?${params.toString()}`"));
  assert.ok(api.includes('"preparations"'));
  assert.ok(api.includes("/close"));
  assert.ok(api.includes("/void"));
  assert.equal(api.includes("/v1/admin/"), false, "apiFetch ya antepone /api/admin -> /v1/admin");

  assert.ok(page.includes("Registrar lote"));
  assert.ok(page.includes("Cerrar lote"));
  assert.ok(page.includes("Anular lote"));
  assert.ok(page.includes("Merma"));
  assert.ok(page.includes("Consumo de personal"));
  assert.ok(page.includes("Guardar para mañana"));
  assert.ok(page.includes("pendingPreviousDaysCount"));
});

test("recetas, disponibilidad, kardex e informes integran el flujo por lote", () => {
  const recipesApi = read("src/modules/menu/recipes/infrastructure/recipes-api.ts");
  const recipesPage = read("src/modules/menu/recipes/presentation/recipes-page.tsx");
  const availability = read("src/modules/menu/availability/presentation/product-availability-manager.tsx");
  const kardex = read("src/modules/supply/inventory/presentation/kardex-page.tsx");
  const reportExport = read("src/modules/reports/domain/report-export.ts");
  const reportTables = read("src/modules/reports/presentation/reports-tables.tsx");

  assert.ok(recipesApi.includes('RecipeConsumptionMode="on_sale"|"batch"'));
  assert.ok(recipesApi.includes("consumptionMode:draft.consumptionMode"));
  assert.ok(recipesPage.includes("Por lote preparado (Preparaciones)"));
  assert.ok(recipesPage.includes("Al vender (a la carta)"));

  assert.ok(availability.includes("Por lotes preparados"));
  assert.ok(availability.includes("Registra un lote"));

  assert.ok(kardex.includes('production:"Preparación"'));
  assert.ok(kardex.includes('production_reversal:"Anulación de preparación"'));
  assert.ok(kardex.includes('value="kitchen_batch"'));

  assert.ok(reportExport.includes("Pérdidas de cocina por plato"));
  assert.ok(reportExport.includes("Merma de cocina"));
  assert.ok(reportTables.includes('label: "Pérdidas de cocina"'));
  assert.ok(reportTables.includes('label="Merma de cocina"'));
  assert.ok(reportTables.includes('label="Consumo de personal"'));
});

test("los resúmenes de lotes usan SummaryTiles: stock verde (rojo si no alcanza), costos celeste y naranja; destinos de cierre sin color", () => {
  const page = read("src/modules/menu/preparations/presentation/preparations-page.tsx");
  const css = read("src/modules/menu/preparations/presentation/preparations.css");
  assert.match(page, /<SummaryTiles label="Resumen del lote" items=/);
  assert.match(page, /tone:exceedsStock\|\|selected\.maxPreparable===0\?"danger":"brand"/);
  assert.match(page, /label:"Costo por porción",value:money\(selected\.estimatedUnitCost\),icon:"tag",tone:"sky"/);
  assert.match(page, /label:"Costo del lote",value:money\(estimatedTotal\),icon:"cash",tone:"primary"/);
  assert.match(page, /<SummaryTiles label="Resumen del lote por cerrar" items=/);
  assert.match(page, /label:"Porciones por cerrar".*icon:"hourglass",tone:"primary"/);
  assert.doesNotMatch(page, /prep-preview|prep-close-hero/, "sin franjas grises propias");
  assert.doesNotMatch(css, /prep-preview|prep-close-hero/);
  assert.doesNotMatch(css, /prep-close-card/, "los destinos del sobrante son campos normales, sin tarjeta tintada");
  assert.equal((page.match(/className="prep-close-field"/g) || []).length, 3);
  assert.match(page, /<ChoiceGroup name="prep-close-target" label="Asignación rápida" appearance="radio" value=\{quickTarget\}/, "asignación rápida como selección única");
  assert.doesNotMatch(page, /prep-quick-actions|onClick=\{\(\)=>assignAll/, "sin botones de asignación");
  assert.doesNotMatch(css, /\.prep-close-field[^{]*\{[^}]*(background|border:)/, "sin fondo ni borde propio");
});

test("SummaryTiles: tarjeta tintada por tono, icono suave y etiqueta de una línea", () => {
  const css = read("src/design-system/styles/summary-tiles.css");
  const tsx = read("src/design-system/summary-tiles.tsx");
  assert.match(tsx, /<IconTile name=\{item\.icon\} tone=\{item\.tone\} size="sm"\/>/);
  assert.match(css, /\.summary-tile dt\{[^}]*white-space:nowrap/);
  for (const tone of ["primary", "brand", "sky", "danger", "warning", "indigo", "purple", "neutral"]) assert.ok(css.includes(`.summary-tile.tone-${tone}{`), tone);
  assert.match(css, /@media\(width<=680px\)\{\.summary-tiles\{grid-auto-flow:row\}\}/);
  assert.ok(read("src/design-system/index.ts").includes('export {SummaryTiles, type SummaryTile, type SummaryTileTone} from "./summary-tiles";'));
});

test("ChoiceGroup radio: cuadro con check circular naranja, a todo el ancho y 44 px", () => {
  const tsx = read("src/design-system/form-section.tsx");
  const css = read("src/design-system/styles/form-section.css");
  assert.ok(tsx.includes('appearance==="radio"&&<ChoiceMark/>'));
  assert.ok(tsx.includes('<i className="choice-radio" aria-hidden="true"><Icon name="check" size={14}/></i>'));
  assert.match(css, /\.choice-group\.is-radio\{display:grid;grid-auto-columns:minmax\(0,1fr\);grid-auto-flow:column;/, "a todo el ancho");
  assert.match(css, /\.choice-group\.is-radio \.choice-option\{[^}]*min-height:var\(--size-44\)/);
  assert.doesNotMatch(css, /\.choice-group\.is-radio \.choice-option\{[^}]*border:0/, "conserva el cuadro");
  assert.match(css, /\.choice-radio\{[^}]*width:var\(--size-20\);height:var\(--size-20\)/);
  assert.match(css, /\.choice-option:has\(input:checked\) \.choice-radio\{border-color:var\(--primary-600\);background:var\(--primary-600\);color:var\(--surface\)\}/, "check blanco sobre círculo naranja");
});
