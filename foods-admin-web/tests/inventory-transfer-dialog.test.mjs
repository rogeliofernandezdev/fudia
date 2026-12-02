import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import postcss from "postcss";

const root=new URL("../",import.meta.url);
const read=file=>readFileSync(new URL(file,root),"utf8");

test("Transferir a otro local respeta la paleta oficial, organiza ruta en hero y ofrece resumen anclado",()=>{
  const dialog=read("src/modules/supply/inventory/presentation/inventory-transfer-dialog.tsx");
  const css=read("src/modules/supply/inventory/presentation/inventory.css");
  const rteCss=read("src/design-system/styles/rich-text-editor.css");

  // Los iconos dentro de IconTile vivid no son sobreescritos por la regla heredada de rich-text-editor.css.
  assert.doesNotMatch(rteCss,/\.form-section-title svg\{/);
  assert.match(rteCss,/\.form-section-title>svg\{/);

  // Usa los primitivos compartidos de modal (scroll fino, dvh e inert mientras guarda).
  assert.match(dialog,/<ModalForm onSubmit=\{handleSubmit\(submit\)\} noValidate inert=\{busy\}>/);
  assert.match(dialog,/<ModalBody className="inventory-transfer-body">/);

  // Sin verde decorativo sobre secciones pendientes; ruta en hero y estado vacío limpio sin otros locales activos.
  assert.doesNotMatch(dialog,/tone="brand" appearance="vivid"/);
  assert.match(dialog,/className="inventory-transfer-hero"/);
  assert.match(dialog,/className="inventory-transfer-empty-state"/);

  // Lista estructurada con cabecera clara, botón rápido Máx, saldo restante y resumen anclado sobre el pie.
  assert.match(dialog,/className="inventory-transfer-box-head"/);
  assert.match(dialog,/className="inventory-transfer-max"/);
  assert.match(dialog,/className="inventory-transfer-add"/);
  assert.match(dialog,/Quedarán \{amount\(Math\.max\(0,availableNum-qtyNum\)\)\}/);
  assert.match(dialog,/className=\{`inventory-transfer-summary\$\{anyExceeds\?" is-danger":""\}`\}/);

  // CSS: paleta FudIA (cloud-50, surface, primary-600/100/50), sin max-height en vh.
  assert.doesNotMatch(css,/68vh/);
  const rules=[];
  postcss.parse(css).walkRules(rule=>rules.push(rule));
  const find=selector=>rules.find(rule=>rule.parent?.type==="root"&&rule.selectors.includes(selector));
  const decl=(rule,prop)=>rule?.nodes.find(node=>node.type==="decl"&&node.prop===prop)?.value;
  assert.equal(decl(find(".inventory-transfer-modal"),"width"),"min(var(--size-760),100%)");
  assert.equal(decl(find(".inventory-transfer-hero"),"background"),"var(--cloud-50)");
  assert.equal(decl(find(".inventory-transfer-bridge"),"background"),"var(--primary-600)");
  assert.equal(decl(find(".inventory-transfer-box-head"),"background"),"var(--cloud-50)");
  assert.equal(decl(find(".inventory-transfer-summary-card.is-ready"),"background"),"var(--primary-100)");
});
