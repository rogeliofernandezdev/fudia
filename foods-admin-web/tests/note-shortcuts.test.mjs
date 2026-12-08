import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import {join} from "node:path";
import vm from "node:vm";
import ts from "typescript";

const root = process.cwd();
const read = (p) => readFileSync(join(root, p), "utf8").replaceAll("\r\n", "\n");
function compile(p) {
  const exports = {};
  vm.runInNewContext(
    ts.transpileModule(read(p), {compilerOptions: {module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022}}).outputText,
    {exports},
  );
  return exports;
}

const shortcuts = compile("src/modules/menu/products/domain/note-shortcuts.ts");

test("atajos de nota: toggle agrega y quita sin distinguir tildes ni mayusculas y conserva texto libre", () => {
  assert.equal(shortcuts.toggleNoteShortcut("", "Sin ají"), "Sin ají");
  assert.equal(shortcuts.toggleNoteShortcut("Sin ají", "Con limón"), "Sin ají, Con limón");
  assert.equal(shortcuts.hasNoteShortcut("sin aji, con limon", "Sin ají"), true);
  assert.equal(shortcuts.toggleNoteShortcut("traer tibio, sin aji, con limón", "Sin ají"), "traer tibio, con limón");
  assert.equal(shortcuts.toggleNoteShortcut("Sin ají", "sin aji"), "");
});

test("atajos de nota: filtra por destino y sugiere guardar solo texto nuevo valido", () => {
  const catalog = [
    {id: "1", label: "Sin ají", scope: "kitchen", sortOrder: 0, active: true},
    {id: "2", label: "Sin hielo", scope: "bar", sortOrder: 0, active: true},
    {id: "3", label: "Para llevar", scope: "all", sortOrder: 1, active: true},
    {id: "4", label: "Inactivo", scope: "all", sortOrder: 2, active: false},
  ];
  assert.deepEqual(Array.from(shortcuts.shortcutsForDestination(catalog, "kitchen"), (x) => x.label), ["Sin ají", "Para llevar"]);
  assert.deepEqual(Array.from(shortcuts.shortcutsForDestination(catalog, "bar"), (x) => x.label), ["Sin hielo", "Para llevar"]);
  assert.deepEqual(Array.from(shortcuts.shortcutsForDestination(catalog, "direct"), (x) => x.label), ["Sin hielo", "Para llevar"]);
  assert.equal(shortcuts.defaultScopeForDestination("kitchen"), "kitchen");
  assert.equal(shortcuts.defaultScopeForDestination("bar"), "bar");
  assert.equal(shortcuts.defaultScopeForDestination(undefined), "all");

  assert.equal(shortcuts.suggestNewShortcut("Sin ají, sin cebolla", catalog), "sin cebolla");
  assert.equal(shortcuts.suggestNewShortcut("sin aji", catalog), null);
  assert.equal(shortcuts.suggestNewShortcut("a", catalog), null);
});

test("atajos de nota: API sin prefijo duplicado, pestaña en Carta y chips con boton + en Comanda", () => {
  const api = read("src/modules/menu/products/infrastructure/note-shortcuts-api.ts");
  assert.ok(api.includes('"note-shortcuts"'));
  assert.ok(api.includes('"note-shortcuts?activeOnly=true"'));
  assert.equal(api.includes("/v1/admin/"), false);

  const catalog = read("src/modules/menu/products/presentation/catalog-manager.tsx");
  assert.ok(catalog.includes('value:"shortcuts",label:"Atajos de nota"'));
  assert.ok(catalog.includes("NoteShortcutsPanel"));

  const comanda = read("src/modules/operations/orders/presentation/comanda-view.tsx");
  assert.ok(comanda.includes('queryKey:["note-shortcuts",organization?.id,"active"]'));
  assert.ok(comanda.includes("<ComandaNoteShortcuts"));
  assert.equal(comanda.includes('className="cmd-line-note"'), false);
  assert.ok(comanda.includes('can?.("orders.manage")||can?.("menu.manage")'));

  const bar = read("src/modules/operations/orders/presentation/comanda-note-shortcuts.tsx");
  assert.ok(bar.includes('enterKeyHint="done"'));
  assert.ok(bar.includes('aria-label="Nuevo atajo de nota"'));
});
