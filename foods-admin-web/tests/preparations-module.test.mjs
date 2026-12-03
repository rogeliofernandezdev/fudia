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
