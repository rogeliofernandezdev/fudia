import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import test from "node:test";
import postcss from "postcss";
import {resolveTokens,tokens} from "./helpers/design-tokens.mjs";

const read=path=>readFileSync(new URL(path,import.meta.url),"utf8");
const css=postcss.parse(read("../src/styles/globals.css"));
const rules=new Map();
css.walkRules(rule=>{
 const declarations=new Map();
 rule.each(node=>{if(node.type==="decl")declarations.set(node.prop,node.value);});
 rules.set(rule.selector,declarations);
});
function luminance(hex){
 const values=hex.slice(1).match(/../g).map(channel=>parseInt(channel,16)/255)
  .map(value=>value<=.04045?value/12.92:((value+.055)/1.055)**2.4);
 return values[0]*.2126+values[1]*.7152+values[2]*.0722;
}
// Sistema visual Dinely (aprobado por el usuario el 2026-12-04): `Status` tiene una sola variante,
// píldora suave con el color de su familia sobre su propio tinte al 12 % (14 % en naranja), sin
// punto ni icono. Dinely usa a propósito texto de color sobre su tinte aunque algunas familias
// (verde, celeste, azul petróleo, rojo, violeta, índigo) queden bajo 4.5:1; por eso esas familias
// fijan el par exacto color/fondo en lugar del contraste. Las que siguen cumpliendo AA lo conservan.
// [tono, token del texto, hex del texto, fondo esperado, cumple AA]
const tint=(token,percent=12)=>`color-mix(in srgb,var(--${token}) ${percent}%,transparent)`;
const soft=[
 ["green","brand-600","#10b981",tint("brand-600"),false],
 ["blue","indigo-600","#6366f1",tint("indigo-600"),false],
 ["sky","sky-500","#0ea5e9",tint("sky-500"),false],
 ["orange","warning-600","#b45309",tint("warning-500",14),true],
 ["gray","ink-600","#475569","var(--cloud-100)",true],
 ["red","danger-500","#ef4444",tint("danger-500"),false],
 ["violet","digital-500","#8b5cf6",tint("digital-500"),false],
 ["purple","purple-600","#681a92",tint("purple-600"),true],
 ["teal","teal-500","#0e9aab",tint("teal-500"),false],
 ["navy","navigation-900","#1e293b","var(--cloud-100)",true],
];
// Fondo efectivo de un tinte `color-mix(... N%, transparent)` sobre la superficie blanca.
function effectiveBackground(value){
 const mixed=value.match(/^color-mix\(in srgb,(var\(--[\w-]+\)) (\d+)%,transparent\)$/);
 if(!mixed)return resolveTokens(value);
 const [color,percent]=[resolveTokens(mixed[1]),Number(mixed[2])/100];
 return "#"+color.slice(1).match(/../g).map(channel=>Math.round(parseInt(channel,16)*percent+255*(1-percent)).toString(16).padStart(2,"0")).join("");
}
for(const [tone,fgToken,fg,background,aa] of soft){
 test(`Status ${tone}: píldora suave con el color de su familia sobre su tinte${aa?" y contraste 4.5:1":""}`,()=>{
  const rule=rules.get(tone==="green"?".status":`.status.${tone}`);
  assert.equal(rule.get("color"),`var(--${fgToken})`);
  assert.equal(rule.get("background"),background);
  assert.equal(resolveTokens(rule.get("color")),fg);
  if(background.startsWith("color-mix"))assert.match(background,/var\(--(\w+)-\d+\)/,"el tinte es de la misma familia del texto");
  const bg=effectiveBackground(rule.get("background"));
  const ratio=(Math.max(luminance(bg),luminance(fg))+.05)/(Math.min(luminance(bg),luminance(fg))+.05);
  if(aa)assert.ok(ratio>=4.5,`${tone}: ${ratio.toFixed(2)}`);
 });
}
test("Status tiene una sola apariencia: sin variantes sólida ni enfatizada, sin punto ni icono",()=>{
 const base=rules.get(".status");
 assert.equal(base.get("font-size"),"var(--font-size-badge)");
 assert.equal(base.get("font-weight"),"var(--weight-bold)");
 assert.equal(base.get("border-radius"),"var(--radius-pill)");
 assert.equal(rules.get(".status i,.status-icon").get("display"),"none");
 for(const selector of rules.keys())assert.doesNotMatch(selector,/\.status\.(?:solid|emphasized)/,`${selector}: solid y emphasis se ven igual que la variante suave`);
 assert.equal(rules.get(".tag").get("background"),"var(--cloud-100)");
 assert.equal(rules.get(".tag").get("color"),"var(--ink-600)");
 assert.equal(rules.get(".tag").get("border-radius"),"var(--radius-pill)");
 const source=read("../src/design-system/page-header.tsx");
 assert.match(source,/solid=false/,"`solid` sigue existiendo en la API del componente");
 // 2026-11-25: los estados del pedido son suaves en todas las pantallas; `solid` queda solo como variante del componente.
 for(const file of ["../src/modules/operations/orders/presentation/orders-manager.tsx","../src/modules/operations/orders/presentation/order-detail-dialog.tsx","../src/modules/operations/salon/presentation/salon-manager.tsx","../src/modules/delivery-panel/presentation/courier-panel.tsx"])assert.doesNotMatch(read(file),/<Status [^>]*solid/,`${file} usa el estado suave`);
 assert.doesNotMatch(read("../src/modules/operations/pos/presentation/pos-page.tsx"),/<Status [^>]*solid/,"Cobros muestra solo el estado de cobro; la preparación vive en Pedidos");
 assert.doesNotMatch(read("../src/modules/menu/products/presentation/catalog-manager.tsx"),/<Status tone=\{p\.quantityControl/,"el control de cantidad es atributo, no estado");
});
test("la documentación canónica describe la variante única y conserva la matriz semántica",()=>{
 const standard=read("../docs/02_DESIGN_SYSTEM.md");
 assert.match(standard,/\| Estados \(`Status`\) y `Tag` \| Una sola variante: píldora 11 \/ 700 \(`--font-size-badge`\)/);
 assert.match(standard,/\| Cuenta \| Cuenta abierta \| `sky`/);
 assert.match(standard,/\| Pedido \| Confirmado \| `blue`/);
 assert.notEqual(tokens.get("--sky-500"),tokens.get("--indigo-600"));
});
