import test from "node:test";
import assert from "node:assert/strict";
import {existsSync, readFileSync} from "node:fs";
import {createRequire} from "node:module";
import {join} from "node:path";
import vm from "node:vm";
import ts from "typescript";

const require = createRequire(import.meta.url);
const root = process.cwd();
const srcRoot = new URL("../src/", import.meta.url);
const read = (p) => readFileSync(join(root, p), "utf8");

function compile(relPath, resolve) {
  const exports = {};
  const source = readFileSync(new URL(relPath, srcRoot), "utf8");
  const code = ts.transpileModule(source, {
    compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022},
  }).outputText;
  const fn = vm.runInThisContext(`(function(exports, require) { ${code}\n })`, {filename: relPath});
  fn(exports, resolve);
  return exports;
}

const regionalFormat = compile("shared/i18n/regional-format.ts", (name) => require(name));
const reportCatalogMod = compile("modules/reports/domain/report-catalog.ts", (name) => {
  if (name.startsWith("@/design-system/")) return {};
  return require(name);
});
const reportExportMod = compile("modules/reports/domain/report-export.ts", (name) => {
  if (name === "@/shared/i18n/regional-format") return regionalFormat;
  if (name === "@/shared/export/xlsx-export") return {};
  if (name === "./report-catalog") return reportCatalogMod;
  return require(name);
});

const {canAccessReport, reportCatalog, reportPeriodRange, visibleReportCatalog} = reportCatalogMod;
const {buildReportExportSpec, buildReportXlsxSheets} = reportExportMod;

test("el modulo de informes expone su barrel publico, ruta /reports y carga PDF en diferido", () => {
  assert.equal(existsSync(join(root, "src/modules/reports/index.ts")), true);
  assert.equal(existsSync(join(root, "src/app/(admin)/reports/page.tsx")), true);
  const page = read("src/app/(admin)/reports/page.tsx");
  assert.ok(page.includes("@/modules/reports"));

  const view = read("src/modules/reports/presentation/reports-page.tsx");
  assert.ok(view.includes("dynamic(") && view.includes("report-pdf-dialog") && view.includes("ssr: false"));
  assert.equal(view.includes("jspdf"), false, "jsPDF debe cargarse solo al abrir la vista previa PDF");

  const api = read("src/modules/reports/infrastructure/reports-api.ts");
  assert.ok(api.includes("`reports/${encodeURIComponent(reportKey)}"));
  assert.equal(api.includes("/v1/admin/"), false, "apiFetch ya antepone /api/admin -> /v1/admin");
});

test("navegacion y backend mantienen paridad de acceso para la pantalla informes", () => {
  const nav = read("src/shell/navigation.ts");
  assert.ok(nav.includes('name:"Informes"') && nav.includes('access:"informes"') && nav.includes('permission:"dashboard.read"'));

  const routes = read("src/shared/routing/page-routes.ts");
  assert.ok(routes.includes('reports:"/reports"'));
  assert.ok(routes.includes('legacy:"/informes"'));

  const adminGo = read("../foods-backend/internal/modules/identity/domain/administration.go");
  assert.ok(adminGo.includes('{"value": "informes", "label": "Informes"}'));
  assert.ok(adminGo.includes('case "dashboard", "ventas", "informes":'));

  const reqGo = read("../foods-backend/internal/modules/identity/domain/role_requirements.go");
  assert.ok(reqGo.includes('"informes":'));

  const actionsGo = read("../foods-backend/internal/modules/identity/domain/screen_actions.go");
  assert.ok(actionsGo.includes('"informes":'));
});

test("catalogo de informes cubre los 7 reportes y respeta permisos y modulos activos", () => {
  assert.equal(reportCatalog.length, 7);
  const allKeys = reportCatalog.map((item) => item.key);
  assert.deepEqual(allKeys, [
    "sales",
    "products",
    "waiters",
    "cash",
    "cancellations",
    "inventory",
    "customers_fiscal",
  ]);

  const admin = visibleReportCatalog({
    platformAdmin: true,
    modules: {},
    can: () => false,
  });
  assert.equal(admin.length, 7);

  const basicSalesOnly = visibleReportCatalog({
    platformAdmin: false,
    modules: {reportes: true},
    can: (perm) => perm === "dashboard.read",
  });
  assert.deepEqual(
    basicSalesOnly.map((item) => item.key),
    ["sales"],
  );

  assert.equal(
    canAccessReport("inventory", {
      platformAdmin: false,
      modules: {reportes: true, kardex: true},
      can: (perm) => perm === "inventory.read",
    }),
    true,
  );
  assert.equal(
    canAccessReport("customers_fiscal", {
      platformAdmin: false,
      modules: {reportes: true, facturacion: true},
      can: (perm) => perm === "orders.read",
    }),
    true,
  );
});

test("reportPeriodRange calcula rangos calendario consistentes sin desfase de zona", () => {
  assert.deepEqual(reportPeriodRange("today", "2026-11-15"), {from: "2026-11-15", to: "2026-11-15"});
  assert.deepEqual(reportPeriodRange("yesterday", "2026-11-01"), {from: "2026-10-31", to: "2026-10-31"});
  assert.deepEqual(reportPeriodRange("7d", "2026-11-15"), {from: "2026-11-09", to: "2026-11-15"});
  assert.deepEqual(reportPeriodRange("month", "2026-11-15"), {from: "2026-11-01", to: "2026-11-15"});
  assert.deepEqual(reportPeriodRange("previousMonth", "2026-03-10"), {from: "2026-02-01", to: "2026-02-28"});
});

test("exportacion de caja oculta esperado y diferencia en cierre ciego y respeta regla de no codigos internos", () => {
  const baseMeta = {
    reportKey: "cash",
    from: "2026-11-01",
    to: "2026-11-10",
    timezone: "America/Lima",
    country: "PE",
    currency: "PEN",
    currencySymbol: "S/",
    currencyPosition: "before",
    currencyDecimals: 2,
    organizationName: "Cevichería Central",
    locationName: "Sede Miraflores",
    generatedAt: "2026-11-10T18:00:00Z",
  };

  const blindEnvelope = {
    meta: baseMeta,
    cash: {
      summary: {
        shiftsCount: 1,
        openShifts: 0,
        closedShifts: 1,
        openingTotal: "200.00",
        expectedTotal: null,
        countedTotal: "1500.00",
        varianceTotal: null,
        expensesTotal: "120.00",
        expensesCount: 1,
        cashExpectedVisible: false,
        expensesAvailable: true,
      },
      shifts: [
        {
          id: "shift-1",
          registerName: "Caja Principal",
          openedByName: "Andrés Flores",
          closedByName: "Andrés Flores",
          businessDate: "2026-11-10",
          status: "closed",
          openingAmount: "200.00",
          incomeAmount: "1420.00",
          expenseAmount: "120.00",
          expectedAmount: null,
          countedAmount: "1500.00",
          varianceAmount: null,
          openedAt: "2026-11-10T13:00:00Z",
          closedAt: "2026-11-10T23:00:00Z",
        },
      ],
      expensesByCategory: [
        {categoryName: "Insumos diarios", count: 1, total: "120.00", sharePercent: 100},
      ],
      expenses: [
        {
          id: "exp-1",
          businessDate: "2026-11-10",
          categoryName: "Insumos diarios",
          description: "Compra de limones",
          paymentMethodName: "Efectivo",
          createdByName: "Andrés Flores",
          amount: "120.00",
        },
      ],
    },
  };

  const spec = buildReportExportSpec(blindEnvelope);
  assert.equal(spec.sections[0].headers.includes("Esperado"), false);
  assert.equal(spec.sections[0].headers.includes("Diferencia"), false);
  assert.ok(spec.notes.some((n) => n.toLowerCase().includes("cierre ciego")));

  const sheets = buildReportXlsxSheets(blindEnvelope);
  assert.equal(sheets.length, 4);
  const serialized = JSON.stringify(sheets);
  assert.equal(serialized.includes("CAJ-"), false);
  assert.equal(serialized.includes("OC-"), false);
});
