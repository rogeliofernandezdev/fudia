import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
const read = file => readFileSync(new URL(`../${file}`, import.meta.url), "utf8");
const source = read("src/modules/organizations/presentation/organization-admin.tsx");
const dialog = source.slice(source.indexOf("function LocationDialog"), source.indexOf("const blankProfile"));
const css = read("src/modules/organizations/presentation/organization-admin.css");

test("el modal del local es amplio y su carga usa el mismo tamaño", () => {
    assert.match(dialog, /className="crud-modal size-lg location-dialog modal-panel-in"/);
    assert.match(source, /<RemoteModalSkeleton className="size-lg" label="Cargando datos del local"/);
});

test("Datos en 3×2 sin huecos: obligatorios arriba, opcionales abajo, antes de la ubicación", () => {
    const order = ["label=\"Nombre\"", "label=\"Perfil fiscal\"", "label=\"Zona horaria\"", "label=\"Teléfono\"", "label=\"Horario de atención\"", "label=\"Fecha de apertura\"", "title=\"Ubicación\""].map(mark => dialog.indexOf(mark));
    order.forEach(index => assert.ok(index > 0));
    assert.deepEqual([...order].sort((a, b) => a - b), order, "el orden del DOM coincide con el visual");
    assert.doesNotMatch(dialog, /location-field-wide/, "ningún campo ancho deja un hueco en la fila");
    assert.doesNotMatch(dialog, /aria-label="Configuración fiscal"/, "no queda una sección suelta para un solo campo");
});

test("una sola grilla de 3 columnas que pasa a 1 columna en móvil", () => {
    const deliveryCss = read("src/modules/delivery/presentation/delivery.css");
    assert.match(css, /\.form-grid\.location-form-grid\{grid-template-columns:repeat\(3,minmax\(0,1fr\)\)\}/);
    assert.match(css, /\.location-dialog \.geographic-fields-grid\{gap:var\(--space-4\)\}/, "los selectores de zona caen sobre las columnas de la grilla");
    assert.match(css, /@media \(width<=600px\)\{[\s\S]*?\.form-grid\.location-form-grid\{grid-template-columns:minmax\(0,1fr\)\}/);
    assert.match(deliveryCss, /\.delivery-link-content\{display:grid;grid-template-columns:auto minmax\(0,1fr\);align-items:start;/, "el QR enmarcado y el bloque de acciones se alinean arriba");
    assert.match(deliveryCss, /@media\(max-width:600px\)\{[\s\S]*?\.delivery-link-content\{grid-template-columns:minmax\(0,1fr\)\}/, "en móvil el QR y las acciones se apilan");
});

test("Editar local sigue el patrón de Nuevo cliente (Datos y Ubicación visibles, bloques operativos plegables con resumen vivo y controles táctiles)", () => {
    const geo = read("src/modules/organizations/presentation/geographic-fields.tsx");
    const tz = read("src/design-system/timezone-select.tsx");
    const delivery = read("src/modules/delivery/presentation/location-delivery-section.tsx");
    const tips = read("src/modules/operations/tips/presentation/tip-settings-fields.tsx");
    assert.match(dialog, /<FormSection icon="store" tone="primary" title="Datos del local" bare>/);
    assert.match(dialog, /<FormField label="Nombre"[^>]*><Input icon="store"/, "Nombre usa icono de local en vez de lápiz");
    assert.doesNotMatch(dialog, /\bautoFocus\b/, "sin autoFocus que abra teclado táctil");
    assert.match(dialog, /<FormField label="Fecha de apertura" optional icon=\{false\}><Input type="date"/, "la fecha nativa no repite el icono de calendario");
    assert.match(geo, /<FormField label="Distrito" icon=\{false\}/, "los tres selectores geográficos conservan la misma limpieza visual");
    assert.match(dialog, /<FormSection icon="mapPin" tone="brand" title="Ubicación" bare>/, "Ubicación usa verde restaurante de la paleta oficial");
    assert.match(dialog, /className=\{`location-place-bar\$\{hasPin\?" is-located":""\}`\}/, "el mapa muestra la barra de estado en verde restaurante al ubicar el pin");
    assert.match(dialog, /<FormDisclosure className="location-disclosure" title="Reservas" summary=\{reservationsSummary\}/, "Reservas usa FormDisclosure con resumen vivo");
    assert.match(dialog, /className="location-toggle is-warning"/, "la garantía de reservas usa interruptor táctil ámbar coherente con Reservas");
    assert.match(dialog, /Política del local: se aplica automáticamente a todas las reservas nuevas\./, "aclara que Reservas define la política global del local");
    assert.match(dialog, /symbol="min" position="after" \{\.\.\.register\("reservationPreNoticeMinutes"\)\}/, "el preaviso en mesa usa el mismo sufijo en minutos");
    assert.match(dialog, /symbol="min" position="after" \{\.\.\.register\("reservationToleranceMinutes"\)\}/, "los minutos usan el mismo sufijo que Nueva reserva");
    assert.match(dialog, /<FormDisclosure className="location-disclosure" title="Propinas" summary=\{tipsSummary\}/, "Propinas usa FormDisclosure con resumen vivo");
    assert.match(tips, /<ChoiceGroup /, "Propinas elige el funcionamiento con ChoiceGroup");
    assert.match(tips, /<MoneyInput symbol="%" position="after"/, "el porcentaje usa MoneyInput con sufijo %");
    assert.match(delivery, /<FormDisclosure className="location-disclosure" title="QR del local" summary=\{summary\}/, "El QR del local usa FormDisclosure con resumen vivo");
    assert.match(dialog, /className="location-row-schedule"/, "la fila de horario asigna mayor proporción a Horario de atención");
    assert.match(dialog, /<ModalFooter status=\{initial\.id\?<Status active=\{initial\.active\}>/, "el estado real del local vive en ModalFooter");
    assert.match(css, /\.crud-modal\.location-dialog>div\.location-dialog-tabs\{[^}]*border-bottom:var\(--stroke-1\) solid var\(--line\);background:var\(--cloud-50\)/, "las pestañas fijas se enmarcan en cloud-50 igual que el pie");
    assert.match(css, /\.location-dialog-tabs \.ds-tabs\{width:fit-content;max-width:100%\}/, "la pista de pestañas se ajusta a su contenido en escritorio");
    assert.match(css, /\.location-row-identity\{[^}]*minmax\(0,\.78fr\)/, "la tercera columna de la fila superior alinea Zona horaria");
    assert.match(css, /\.location-row-schedule\{[^}]*minmax\(0,\.78fr\)/, "la tercera columna de la fila inferior alinea Fecha de apertura con Zona horaria");
    assert.match(css, /\.location-dialog-body,\.location-devices-body\{[^}]*background:var\(--surface\)/, "el cuerpo de formulario permanece blanco sin contenedores excesivos");
    assert.doesNotMatch(css, /\.location-form-flow>\.form-section\{/, "las secciones no se envuelven en tarjetas dentro del modal");
    assert.match(dialog, /action="cancel" onClick=\{requestClose\}/);
    assert.match(dialog, /title="¿Descartar los cambios\?"/);
    assert.match(dialog, /inert=\{busy\}/);
    assert.match(tz, /var\(--ring-focus\)/, "TimezoneSelect comparte el anillo de foco del design system");
    assert.match(tz, /<Icon name="chevron" size=\{16\}\/>/, "TimezoneSelect usa el mismo chevron fino que Select");
});
