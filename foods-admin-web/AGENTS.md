# AGENTS — Administración web

Frontend administrativo oficial. Aplicar el `AGENTS.md` raíz.

Regla obligatoria: leer el `README.md` de este proyecto y todos los documentos
de `docs/` antes de implementar cambios relevantes.

La autoridad visual exclusiva de este proyecto es
`docs/02_DESIGN_SYSTEM.md`. No importar reglas visuales desde otro proyecto.

## Stack

- Next.js App Router, TypeScript estricto y Tailwind CSS.
- TanStack Query, React Hook Form y Zod.
- Monolito modular por vertical slices.

## Reglas

- Cambios en vivo: aplicar la regla 18 del `AGENTS.md` raíz. Firestore es el único
  canal; no usar SSE ni polling para peticiones recurrentes, ni activar un
  respaldo por configuración ausente o desconexión. Las renovaciones técnicas
  del canal no releen los datos de las pantallas.
- `src/app` se limita a routing, layouts y BFF; no aloja features ni CSS de negocio.
- Toda vertical nueva vive en `src/modules/<vertical>` y expone una API pública desde `index.ts`.
- `src/components` no se usa como contenedor genérico de features.
- CSS global/base vive en `src/styles`; CSS de negocio pertenece al módulo que lo consume.

- Navegación: Control, Venta, Cocina, Abastecimiento y Configuración.
- Separar KPI ejecutivos de señales operativas accionables.
- La presentación no construye URLs ni interpreta DTO crudos.
- Inputs y tablas provienen del design system.
- Los estados usan `Status` y la matriz obligatoria «Colores de operación:
  pedido, preparación y cuenta» de `docs/02_DESIGN_SYSTEM.md`. Desde el
  2026-12-04 (sistema visual Dinely) `Status` tiene una sola apariencia: píldora
  suave 11 px / 700 sin punto ni icono; `solid` y `emphasis` no cambian el aspecto.
  `Tag` es la píldora gris para atributos.
  Sin colores locales por pantalla.
  Cuenta abierta (`sky`) no comparte tono con Confirmado (`blue`), ni Pagada
  (`green`) con Finalizada (`gray`). Reutilizar `orderStatus`, `serviceStatusTone`
  y `accountTone`; cualquier cambio semántico requiere aprobación y actualizar
  juntos documentación, tokens, mapeos y pruebas.
- Todo catálogo de negocio se obtiene del API.
- Cada selector CSS se declara una sola vez por contexto. No reescribir una
  clase en bloques posteriores ni depender de la cascada para corregirla;
  estados y breakpoints deben usar variantes explícitas.
- Modales de contenido: `ModalHeader` y `ModalFooter` compartidos; header
  blanco (Dinely, 2026-12-04) solo con título y X: ningún modal lleva icono antes del título (2026-11-12), ni
  información adicional debajo del título. Acciones
  contiguas a la derecha, Cancelar antes de Guardar, separación de 10 px; sin
  márgenes automáticos que las distribuyan entre extremos. Estados reales en el
  resumen o footer, sin inventar estados para formularios. Se exceptúan
  `ConfirmDialog` y respuestas success/error/warning de `FeedbackProvider`.
- Los modales de solo lectura (detalle, vista previa) no llevan botón
  "Cerrar" en el footer: el botón X del header es el único cierre.
- Botones: como máximo una acción primaria por superficie para completar la
  tarea; consultar es secundario aunque sea la única acción (por ejemplo,
  «Ver resumen de pago», icono `eye`). Salir sin guardar y Anterior son neutros. Los
  botones de texto usan 10 px en escritorio y `radius-pill` en móvil (≤600 px)
  desde el estilo compartido (se mantiene con Dinely, 2026-12-04); no cambia la
  geometría de campos ni la X. Autoridad y ejemplos:
  `docs/02_DESIGN_SYSTEM.md` › Jerarquía de acciones y botones móviles.
- Colores por intención, nunca por pantalla: Cancelar para salir sin guardar
  usa `Button action="cancel"` (neutro); cancelar un pedido/orden persistido
  usa `action="cancel-record"` (rojo tenue) y pide confirmación. La confirmación
  destructiva usa rojo sólido; su botón seguro Cancelar sigue neutro. Anterior
  usa `action="back"`; Continuar usa `action="continue"` (índigo, flecha a la
  derecha del texto). No recolorear estas acciones en CSS de módulos ni inferir
  intención desde la etiqueta. Variantes y hover pertenecen a `globals.css`.
- Distribución móvil del pie: dos acciones de la misma fila comparten el ancho
  por igual si caben; un botón solo en su fila ocupa todo el ancho útil, también
  Cancelar. Si las acciones se apilan, cada una ocupa el 100 %, sin huecos de
  media columna. Reutilizar `modal-action-layout` para grupos anidados;
  `modal-action-main` permite la acción principal en una fila propia. No aplica
  a iconos, confirmaciones ni feedback.
- Jerarquía obligatoria de modales: etiquetas de datos 12 px / 600, valores 14 px / 400 y
  títulos de sección 16 px / 700 en caja normal, también en móvil (`modal-section-title`: `ink-950`, sin mayúsculas; `modal-section-rule` es una línea fina de 1 px `line`; el título del resumen del pie usa el mismo estilo). Los detalles (pedido, venta, cobro, turno, gasto, cliente) se organizan con `DetailHero`, `DetailContact`, `Tabs`, `DetailFacts` y `DetailTimeline` (ver «Detalles al estilo de la referencia» en `docs/02_DESIGN_SYSTEM.md`). Reservar el tamaño móvil
  de control (16 px) para campos editables, no para datos informativos.
  Usar los roles de `modal.css`; no invertir pesos
  por pantalla. Totales principales, estados, productos y acciones conservan
  su énfasis semántico. La etiqueta identifica el dato: «Mesa», «Cliente» o
  «Venta», nunca «Cliente / Mesa» en un detalle. No afecta los avisos ni el PDF.
- Excepción explícita para franjas de lectura en línea: `modal-inline-metadata`
  usa etiqueta y valor de 14 px con el mismo interlineado (etiqueta 600, valor
  400). Responsable a la izquierda y `modal-inline-date` al extremo derecho;
  si falta espacio, la fecha baja a otra fila conservando la alineación derecha.
  No cambiar la escala de formularios ni de `modal-record-data`.

<!-- BEGIN:nextjs-agent-rules -->

# This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
