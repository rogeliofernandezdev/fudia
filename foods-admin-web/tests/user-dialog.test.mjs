import test from "node:test";
import assert from "node:assert/strict";
import {readFileSync} from "node:fs";
import postcss from "postcss";

const root=new URL("../",import.meta.url);
const read=file=>readFileSync(new URL(file,root),"utf8");

test("Personal y Nuevo/Editar integrante siguen el estándar vivid homologado sin tarjetas anidadas",()=>{
  const source=read("src/modules/identity/presentation/users-roles-manager.tsx");
  const dialog=source.slice(source.indexOf("function StaffDialog"),source.indexOf("function RoleDialog("));
  const css=read("src/modules/identity/presentation/users-roles.css");

  // Tabla: búsqueda con debounce, recuperación al limpiar, cupo del plan, chips neutros y etiqueta gris para sin acceso.
  assert.match(source,/useDebouncedValue\(q\)/);
  assert.match(source,/Buscar por nombre, correo, documento o cargo…/);
  assert.match(source,/Limpiar búsqueda/);
  assert.match(source,/className="assignment-chip"/);
  assert.match(source,/className="assignment-role"/);
  assert.match(source,/className="assignment-location"/);
  assert.match(source,/<Tag>Sin acceso a FudIA<\/Tag>/);

  // Modal: ModalForm + ModalBody + ModalFooter, confirmación de descarte, inert y estado real al editar.
  assert.match(dialog,/<ModalHeader title=\{editing\?"Editar integrante":"Nuevo integrante"\} titleId="user-dialog-title" onClose=\{requestClose\} busy=\{busy\}/);
  assert.match(dialog,/<ModalForm onSubmit=\{submit\} noValidate inert=\{busy\}>/);
  assert.match(dialog,/<ModalBody className="access-modal-body">/);
  assert.match(dialog,/title="¿Descartar los cambios\?"/);
  assert.match(dialog,/<Button action="cancel" onClick=\{requestClose\} disabled=\{busy\}>Cancelar<\/Button>/);
  assert.match(dialog,/status=\{editing&&typeof active==="boolean"\?<Status active=\{active\}>/);

  // Secciones vivid diferenciadas (primary + brand + success para condiciones laborales).
  assert.match(dialog,/<FormSection icon="user" tone="primary" appearance="vivid" title=\{attendanceEnabled\?"Datos del integrante":"Datos de acceso"\} bare>/);
  assert.match(dialog,/<IconTile name="key" tone="brand" appearance="vivid" size="sm"\/>/);
  assert.match(dialog,/<Button kind="secondary" icon="plus"[^>]*>Agregar acceso<\/Button>/);
  assert.match(dialog,/<FormSection icon="calendar" tone="primary" appearance="vivid" title="Condiciones laborales" bare>/);
  assert.match(dialog,/Permitir acceso a FudIA/);
  assert.match(dialog,/Incluir en Asistencias y planilla/);
  assert.match(dialog,/label="Tipo de documento"/);
  assert.match(dialog,/label="Número de documento"/);

  // Campos: sin autoFocus en táctil, icono de usuario en Nombre completo, contraseña plegable al editar y descripción viva del rol.
  assert.doesNotMatch(dialog,/\bautoFocus\b/);
  assert.match(dialog,/<FormField className=\{!attendanceEnabled&&existingUser\?"":"span-2"\} label="Nombre completo"[\s\S]*?<Input icon="user"/);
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

test("Asistencias mantiene únicamente pestañas operativas y enlaza a Personal y roles",()=>{
  const attendance=read("src/modules/attendance/presentation/attendance-page.tsx");
  const editors=read("src/modules/attendance/presentation/editors.tsx");

  assert.match(attendance,/type Tab="marks"\|"schedules"\|"reports"/);
  assert.match(attendance,/value:"marks",label:"Marcaciones"/);
  assert.match(attendance,/value:"schedules",label:"Horarios"/);
  assert.match(attendance,/value:"reports",label:"Reportes"/);
  assert.doesNotMatch(attendance,/label:"Colaboradores"|EmployeeEditor|EmployeeList|Nuevo colaborador/);
  assert.doesNotMatch(editors,/export function EmployeeEditor/);
  assert.doesNotMatch(attendance,/Gestionar personal/);
  assert.match(attendance,/Ir a Personal y roles/);
  assert.match(attendance,/pageRoutes\.usersSettings/);

  // Políticas simplificadas: solo los 6 parámetros prácticos del local, sin herencia confusa de empresa.
  const policy=editors.slice(editors.indexOf("export function PolicyEditor"),editors.indexOf("const markLabels"));
  assert.match(policy,/Radio GPS \(m\)/);
  assert.match(policy,/Tolerancia \(min\)/);
  assert.match(policy,/Descanso fijo \(min\)/);
  assert.match(policy,/Adicional por hora extra/);
  assert.match(policy,/Adicional por hora en feriado/);
  assert.match(policy,/Ausencias no remuneradas/);
  assert.doesNotMatch(policy,/Heredar de empresa|Precisión máxima GPS|Regla mensual|Operación en feriados|Pago de personal desde Caja/);

  // Feriados visuales por filas Fecha + Nombre, sin exigir URL HTTPS ni textarea con punto y coma.
  const holidays=editors.slice(editors.indexOf("export function HolidayEditor"));
  assert.match(holidays,/label="Fecha"/);
  assert.match(holidays,/label="Nombre del feriado"/);
  assert.doesNotMatch(holidays,/Fuente oficial|AAAA-MM-DD;/);

  // Horario semanal con selector de días (Lun–Vie, Lun–Sáb, Todos) y refrigerio opcional.
  const schedule=editors.slice(editors.indexOf("export function ScheduleEditor"),editors.indexOf("export function PolicyEditor"));
  assert.match(schedule,/Lun – Vie/);
  assert.match(schedule,/Horario de refrigerio/);
  assert.match(schedule,/Inicio de refrigerio/);
  assert.match(schedule,/Fin de refrigerio/);
  assert.match(attendance,/function SchedulesTable/);
  assert.match(editors,/export function EmployeeScheduleDetail/);
});
