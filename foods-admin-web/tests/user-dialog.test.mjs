import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import postcss from "postcss";

const root=new URL("../",import.meta.url);
const read=file=>readFileSync(new URL(file,root),"utf8");

test("Usuarios y Nuevo usuario usan chips neutros en una línea, ModalForm homologado y jerarquía coherente",()=>{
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
  assert.match(dialog,/status=\{initial\.id&&typeof active==="boolean"\?<Status active=\{active\}>/);

  // Campos: sin autoFocus en táctil, icono de usuario en Nombre completo, toggle visible de contraseña y tono primary en Roles por local.
  assert.doesNotMatch(dialog,/\bautoFocus\b/);
  assert.match(dialog,/<FormField className="span-2" label="Nombre completo"[\s\S]*?<Input icon="user"/);
  assert.match(dialog,/aria-label=\{showPassword\?"Ocultar contraseña":"Mostrar contraseña"\}/);
  assert.match(dialog,/<IconTile name="key" tone="primary" size="sm"\/>/);
  assert.match(dialog,/<Button kind="secondary" icon="plus"[^>]*>Agregar acceso<\/Button>/);
  assert.match(dialog,/\{removable&&<RowActionButton className="assignment-remove" action="remove"/);

  // CSS: tokens oficiales, ancho homologado sin calc(100vw - N), chips neutros y alineación de filas estable ante errores.
  const rules=[];
  postcss.parse(css).walkRules(rule=>rules.push(rule));
  const find=selector=>rules.find(rule=>rule.parent?.type==="root"&&rule.selectors.includes(selector));
  const decl=(rule,prop)=>rule?.nodes.find(node=>node.type==="decl"&&node.prop===prop)?.value;
  assert.equal(decl(find(".access-modal"),"width"),"min(var(--size-680),100%)");
  assert.equal(decl(find(".assignment-chip"),"background"),"var(--cloud-50)");
  assert.equal(decl(find(".assignment-row"),"align-items"),"start");
  assert.doesNotMatch(css,/100vw/);
});
