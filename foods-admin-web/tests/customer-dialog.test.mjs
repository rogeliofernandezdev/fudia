import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import postcss from "postcss";

const root=new URL("../",import.meta.url);
const read=file=>readFileSync(new URL(file,root),"utf8");

test("Nuevo cliente organiza identidad, preferencias visibles y dirección opcional plegable sin duplicar iconos",()=>{
  const source=read("src/modules/customers/presentation/customers-manager.tsx");
  const dialog=source.slice(source.indexOf("function CustomerDialog"),source.indexOf("function CustomerDetail("));
  const css=read("src/modules/customers/presentation/customers.css");
  const mapCss=read("src/design-system/styles/location-map.css");

  // Usa useWatch (sin warning de React Compiler), confirmación de descarte al tener cambios e inert mientras guarda.
  assert.match(dialog,/useWatch\(\{control,name:"addresses\.0"\}\)/);
  assert.match(dialog,/useWatch\(\{control,name:"documentType"\}\)/);
  assert.doesNotMatch(dialog,/\bwatch\(/);
  assert.match(dialog,/<ModalHeader title=\{initial\.id\?"Editar cliente":"Nuevo cliente"\} titleId="customer-dialog-title" onClose=\{requestClose\} busy=\{busy\}/);
  assert.match(dialog,/<ModalForm onSubmit=\{submit\} noValidate inert=\{busy\}>/);
  assert.match(dialog,/title="¿Descartar los cambios\?"/);

  // Cabecera de sección vivid, documento sin icono duplicado, sin autoFocus en táctil e icono semántico en Nombre/Razón social.
  assert.match(dialog,/<FormSection icon="user" title="Datos del cliente" appearance="vivid" bare>/);
  assert.match(dialog,/<FormField label="Documento" icon=\{false\}>/);
  assert.doesNotMatch(dialog,/\bautoFocus\b/);
  assert.match(dialog,/icon=\{isCompany\?"building":"user"\}/);

  // Preferencias (VIP y WhatsApp) salen de Dirección de entrega y usan tonos semánticos del sistema.
  assert.match(dialog,/<section className="customer-preferences" aria-label="Preferencias del cliente">/);
  assert.match(dialog,/<IconTile name="star" tone="warning" size="sm"\/>/);
  assert.match(dialog,/<IconTile name="whatsapp" tone="digital" size="sm"\/>/);

  // Dirección de entrega es progresiva con FormDisclosure, pasa addressError a LocationMap y permite limpiarla.
  assert.match(dialog,/<FormDisclosure className="customer-address-disclosure" title="Dirección de entrega" summary=\{addressSummary\} open=\{showAddress\}/);
  assert.match(dialog,/addressError=\{addressError\?\.address\?\.message\}/);
  assert.match(dialog,/onClick=\{clearAddress\}/);
  assert.ok(dialog.indexOf("customer-preferences")<dialog.indexOf("customer-address-disclosure"),"las preferencias aparecen antes de la dirección opcional");

  // CSS: tokens oficiales, ancla relativa para checkboxes ocultos y skeleton del mapa por delante de los controles de zoom.
  const rules=[];
  postcss.parse(css).walkRules(rule=>rules.push(rule));
  const find=selector=>rules.find(rule=>rule.parent?.type==="root"&&rule.selectors.includes(selector));
  const decl=(rule,prop)=>rule?.nodes.find(node=>node.type==="decl"&&node.prop===prop)?.value;
  assert.equal(decl(find(".customer-modal"),"width"),"min(var(--size-680),100%)");
  assert.equal(decl(find(".customer-toggle"),"position"),"relative");

  const mapRules=[];
  postcss.parse(mapCss).walkRules(rule=>mapRules.push(rule));
  const skeletonRule=mapRules.find(rule=>rule.selectors.includes(".location-map-canvas-skeleton"));
  assert.equal(decl(skeletonRule,"z-index"),"var(--z-sticky)","el skeleton cubre los controles +/− mientras carga el mapa");
});
