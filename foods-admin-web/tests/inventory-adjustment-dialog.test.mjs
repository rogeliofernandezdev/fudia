import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import postcss from "postcss";

const root=new URL("../",import.meta.url);
const read=file=>readFileSync(new URL(file,root),"utf8");

test("Registrar ajuste equilibra las pestañas a todo el ancho, agrupa campos sin huérfanos y usa tonos semánticos",()=>{
  const dialog=read("src/modules/supply/inventory/presentation/inventory-adjustment-dialog.tsx");
  const css=read("src/modules/supply/inventory/presentation/inventory.css");

  // Pestañas semánticas (Entrada verde, Salida ámbar, Costo azul) ocupando todo el carril.
  assert.match(dialog,/\{value:"entry",label:"Entrada",icon:"plus",tone:"green"\}/);
  assert.match(dialog,/\{value:"exit",label:"Salida",icon:"minus",tone:"orange"\}/);
  assert.match(dialog,/\{value:"cost_adjustment",label:"Costo",icon:"tag",tone:"primary"\}/);
  assert.match(dialog,/className="span-2 inventory-adjustment-tabs"/);

  // En entrada, Motivo ocupa todo el ancho para emparejar Cantidad + Costo unitario en la fila siguiente.
  assert.match(dialog,/className=\{isEntry\?"span-2":undefined\} label="Motivo"/);
  assert.match(dialog,/label=\{selected\?`Cantidad \(\$\{selected\.unit\}\)`:?"Cantidad"\} icon="box"/);

  // Ficha rápida del artículo seleccionado con stock actual y costo promedio.
  assert.match(dialog,/className="inventory-adjustment-snapshot span-2"/);
  assert.match(dialog,/Stock actual[\s\S]*Costo promedio/);

  // Resultado en vivo con tonos semánticos (verde entrada, ámbar salida, rojo excedente, azul costo).
  assert.match(dialog,/const resultTone=exceedsStock\?"danger":isEntry\?"brand":"warning"/);
  assert.match(dialog,/Supera el stock disponible/);
  assert.match(dialog,/className="inventory-adjustment-result is-primary span-2"/);

  // CSS: ancho limpio, aire bajo cabecera y distribución equitativa en escritorio y móvil.
  const rules=[];
  postcss.parse(css).walkRules(rule=>rules.push(rule));
  const find=selector=>rules.find(rule=>rule.parent?.type==="root"&&rule.selectors.includes(selector));
  const decl=(rule,prop)=>rule?.nodes.find(node=>node.type==="decl"&&node.prop===prop)?.value;
  assert.equal(decl(find(".inventory-adjustment-modal"),"width"),"min(var(--size-620),100%)");
  assert.equal(decl(find(".inventory-adjustment-tabs"),"width"),"100%");
  assert.equal(decl(find(".inventory-adjustment-tabs button"),"flex"),"1 1 0");
  assert.equal(decl(find(".inventory-adjustment-modal .modal-body"),"padding-top"),"var(--space-5)");
});
