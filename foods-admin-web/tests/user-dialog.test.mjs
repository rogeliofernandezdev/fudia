import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import postcss from "postcss";

const root=new URL("../",import.meta.url);
const read=file=>readFileSync(new URL(file,root),"utf8");

test("Usuarios y Nuevo/Editar usuario siguen el estándar vivid homologado sin tarjetas anidadas",()=>{
  const source=read("src/modules/identity/presentation/users-roles-manager.tsx");
  const dialog=source.slice(source.indexOf("function UserDialog"),source.indexOf("function RoleDialog("));
  const css=read("src/modules/identity/presentation/users-roles.css");

  // Tabla: búsqueda con debounce, recuperación al limpiar, cupo del plan y chips neutros de rol · local.
  assert.match(source,/useDebouncedValue\(q\)/);
  assert.match(source,/placeholder="Buscar por nombre o correo…"/);
  assert.match(source,/Limpiar búsqueda/);
  assert.match(source,/className="assignment-chip"/);
  assert.match(source,/className="assignment-role"/);
  assert.match(source,/className="assignment-location"/);

  // Modal: ModalForm + ModalBody + ModalFooter, confirmación de descarte, inert y estado real al editar.
  assert.match(dialog,/<ModalHeader title=\{initial\.id\?"Editar usuario":"Nuevo usuario"\} titleId="user-dialog-title" onClose=\{requestClose\} busy=\{busy\}/);
  assert.match(dialog,/<ModalForm onSubmit=\{submit\} noValidate inert=\{busy\}>/);
  assert.match(dialog,/<ModalBody className="access-modal-body">/);
  assert.match(dialog,/title="¿Descartar los cambios\?"/);
  assert.match(dialog,/<Button action="cancel" onClick=\{requestClose\} disabled=\{busy\}>Cancelar<\/Button>/);
  assert.match(dialog,/status=\{editing&&typeof active==="boolean"\?<Status active=\{active\}>/);

  // Secciones vivid diferenciadas (primary + brand), como Medios de pago y Perfil fiscal.
  assert.match(dialog,/<FormSection icon="user" tone="primary" appearance="vivid" title="Datos de acceso" bare>/);
  assert.match(dialog,/<IconTile name="key" tone="brand" appearance="vivid" size="sm"\/>/);
  assert.match(dialog,/<Button kind="secondary" icon="plus"[^>]*>Agregar acceso<\/Button>/);

  // Campos: sin autoFocus en táctil, icono de usuario en Nombre completo, contraseña plegable al editar y descripción viva del rol.
  assert.doesNotMatch(dialog,/\bautoFocus\b/);
  assert.match(dialog,/<FormField className=\{editing\?"":"span-2"\} label="Nombre completo"[\s\S]*?<Input icon="user"/);
  assert.match(dialog,/<FormDisclosure className="access-password-disclosure" title="Cambiar contraseña"/);
  assert.match(dialog,/aria-label=\{showPassword\?"Ocultar contraseña":"Mostrar contraseña"\}/);
  assert.match(dialog,/className="assignment-role-summary"/);
  assert.match(dialog,/\{removable&&<RowActionButton className="assignment-remove" action="remove"/);

  // CSS: ancho homologado (640 px), ayuda en 12 px, sin tarjetas anidadas ni fila punteada local.
  const rules=[];
  postcss.parse(css).walkRules(rule=>rules.push(rule));
  const find=selector=>rules.find(rule=>rule.parent?.type==="root"&&rule.selectors.includes(selector));
  const decl=(rule,prop)=>rule?.nodes.find(node=>node.type==="decl"&&node.prop===prop)?.value;
  assert.equal(decl(find(".access-modal"),"width"),"min(var(--size-640),100%)");
  assert.equal(decl(find(".access-modal .field-help"),"font-size"),"var(--font-size-label)");
  assert.equal(decl(find(".assignment-chip"),"background"),"var(--cloud-50)");
  assert.equal(decl(find(".assignment-item"),"background"),undefined);
  assert.equal(decl(find(".assignment-item"),"border"),undefined);
  assert.equal(decl(find(".assignment-row"),"align-items"),"start");
  assert.doesNotMatch(css,/100vw|access-add-row/);
});
