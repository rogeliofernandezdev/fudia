import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");

test("POS muestra un único botón Beneficios con Descuentos, Incentivos y autorización de supervisor", () => {
  const checkout = read("src/modules/benefits/presentation/checkout-benefits.tsx");
  assert.ok(checkout.includes(">\n        Beneficios\n      </Button>") || checkout.includes("Beneficios"));
  assert.ok(checkout.includes("Descuento"));
  assert.ok(checkout.includes("Cortesía"));
  assert.ok(!checkout.includes("Total por cobrar"), "el resumen del cobro ya muestra el saldo a cobrar");

  const dialog = read("src/modules/benefits/presentation/benefit-dialog.tsx");
  assert.ok(dialog.includes('label: "Descuentos"'));
  assert.ok(dialog.includes('label: "Cortesía"'));
  assert.ok(dialog.includes("<Tabs"));
  assert.ok(dialog.includes("<SummaryTiles"));
  assert.ok(dialog.includes("<NumberStepper"));
  assert.ok(dialog.includes("Revisé la credencial de la empresa externa"));
  assert.ok(dialog.includes("Todo el pedido"));
  assert.ok(dialog.includes("Correo del supervisor"));
  assert.ok(dialog.includes("Contraseña del supervisor"));
  assert.ok(dialog.includes('preview.isPending ? "Validando…" : "Aplicar"'));
  assert.ok(dialog.includes("const [voidReason, setVoidReason]"), "motivo de anulación separado de observaciones");
  assert.ok(dialog.includes("const [voidKey, setVoidKey]"), "idempotency key de anulación separada");
});

test("POS mantiene el beneficio como borrador hasta confirmar el cobro", () => {
  const posPage = read("src/modules/operations/pos/presentation/pos-page.tsx");
  assert.ok(posPage.includes("Cuenta cerrada por cortesía"));
  assert.ok(posPage.includes("benefit:benefitDraft.input"));
  const dialog = read("src/modules/benefits/presentation/benefit-dialog.tsx");
  assert.match(dialog, /previewBenefit\(data\.order\.id, input\)/);
  assert.doesNotMatch(dialog, /\bapplyBenefit\b/);

  const posDialogs = read("src/modules/operations/pos/presentation/pos-dialogs.tsx");
  assert.ok(posDialogs.includes("previousBalance"));
  assert.ok(posDialogs.includes('setValue("amount",remaining.toFixed(decimals)'));
  assert.match(
    posDialogs,
    /<aside className="pos-checkout-summary"[\s\S]*className="pos-checkout-benefits"[\s\S]*\{benefits\}[\s\S]*<\/aside>/,
    "Beneficios se ubica en la columna izquierda de resumen del cobro",
  );
});

test("Beneficios asocia empresas del maestro y mantiene historial y reportes con desgloses", () => {
  const page = read("src/modules/benefits/presentation/benefits-page.tsx");
  assert.ok(page.includes('label: "Grupos"'));
  const members = read("src/modules/benefits/presentation/group-members-dialog.tsx");
  assert.ok(members.includes('label: "Empresas externas"'));
  assert.ok(members.includes("getBenefitCompanies(filters, signal)"));
  assert.ok(page.includes('label: "Historial"'));
  assert.ok(page.includes('label: "Reporte"'));
  assert.ok(page.includes("Descuentos comerciales"));
  assert.ok(page.includes("Valor comercial de cortesías"));
  assert.ok(page.includes("Costo real de cortesías"));
  assert.ok(page.includes("Por grupo"));
  assert.ok(page.includes("Por beneficiario"));
  assert.ok(page.includes("Por cajero"));
  assert.ok(page.includes("Productos con más cortesías"));
  assert.ok(page.includes("Motivos frecuentes"));
  const directory = read("src/modules/external-companies/presentation/external-companies-page.tsx");
  assert.ok(directory.includes('label: "Empresas"'));
  assert.ok(directory.includes('label: "Clasificaciones"'));
});

test("Personal ubica el registro sin acceso dentro de TabsBar y protege la edición de usuarios con acceso", () => {
  const manager = read("src/modules/identity/presentation/users-roles-manager.tsx");
  const headerIndex = manager.indexOf("<PageHeader");
  const basicBtnIndex = manager.indexOf("Registrar sin acceso ni asistencia");
  assert.ok(headerIndex > -1 && basicBtnIndex > headerIndex, "botón debe ir dentro de TabsBar, debajo de PageHeader");
  assert.ok(
    manager.includes("if(!m.hasAccess&&m.employeeId&&!m.employment?.terms.length)"),
    "usuarios con acceso no deben abrir BasicPersonDialog",
  );
  const assignment = read("src/modules/benefits/presentation/beneficiary-assignment.tsx");
  assert.ok(assignment.includes('import "./benefits.css"'));
});

test("Tickets y notas de venta reflejan descuentos y cortesías", () => {
  const ticket = read("src/modules/sales/domain/payment-ticket.ts");
  assert.ok(ticket.includes("Descuento"));
  assert.ok(ticket.includes("Cortesía"));
  const note = read("src/modules/sales/domain/sales-note.ts");
  assert.ok(note.includes("DESCUENTO"));
  assert.ok(note.includes("CORTESÍA"));
});

test("Colaboradores temporales de caja también ven y usan Beneficios al cobrar", () => {
  const checkout = read("src/modules/benefits/presentation/checkout-benefits.tsx");
  assert.ok(checkout.includes("cashCollection && !can(\"cash.manage\")"));
  assert.ok(checkout.includes('can("benefits.discount") || temporaryCollector'));
  assert.ok(checkout.includes('can("benefits.courtesy") || temporaryCollector'));

  const dialog = read("src/modules/benefits/presentation/benefit-dialog.tsx");
  assert.ok(dialog.includes("cashCollection && !can(\"cash.manage\")"));
  assert.ok(dialog.includes('can("benefits.courtesy") || temporaryCollector'));
  assert.ok(dialog.includes('can("benefits.discount") || temporaryCollector'));
});
