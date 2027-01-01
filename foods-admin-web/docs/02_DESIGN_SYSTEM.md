# Sistema de diseño administrativo

Este documento es la autoridad visual de `foods-admin-web` y no depende de
documentos externos. La primera parte fija los fundamentos (tokens, tipografía,
color, forma, movimiento y plataforma) que toda pantalla consume; la segunda
recoge las especificaciones de cada pantalla. Cuando una especificación de
pantalla contradiga un fundamento, prevalece el fundamento y la especificación
se corrige.

## Dirección

fudIA es una herramienta de operación para restaurantes peruanos: el mozo con
el celular en plena hora punta, el cajero en escritorio, el administrador
revisando el cierre. La interfaz se juzga por lo rápido que se completa la
tarea, no por la decoración.

- **Modo Operar.** Familiaridad, densidad útil, una acción dominante por
  superficie y estados siempre visibles. La identidad vive en los detalles
  precisos (color, forma, movimiento), no en adornos.
- **Identidad cromática Dinely (2026-12-04).** Naranja vivo en degradado
  para acción y selección, menú y barra superior blancos, verde esmeralda para
  éxito confirmado, violeta para canales digitales y neutros pizarra. Ver
  «Sistema visual Dinely».
- **Firma de marca.** La franja existente se conserva en el acceso.
  Los modales no tienen franja ni degradado: la cabecera es blanca con una
  línea fina inferior.
- **Sin elementos de plantilla.** Prohibido: eyebrows en mayúsculas sobre los
  títulos, numeración decorativa de secciones, barras laterales de color en
  tarjetas o avisos, texto con degradado, sombras de halo sin desplazamiento,
  tarjetas dentro de tarjetas y monoespaciada como disfraz de dato técnico.

## Sistema visual Dinely (aprobado 2026-12-04)

Por decisión del usuario, toda la administración adopta tal cual el sistema
visual de la plantilla de referencia Dinely, sin copiar su marca, logotipo,
nombre, imágenes ni código. Esta sección prevalece sobre cualquier mención
anterior de este documento a sidebar marino, cabeceras marinas de tablas y
modales, acción azul, pestañas en pista con selección blanca, `Status solid` o una sola familia
tipográfica. Los botones de texto siguen en píldora en móvil (≤600 px), por
decisión del usuario del 2026-12-04.

| Pieza | Especificación |
| --- | --- |
| Color de acción | Naranja `primary-600` `#FF5B1F`; la acción primaria usa `--primary-gradient` (135°, `#FF5B1F` → `#F97316`) con halo `--elevation-primary` (0 6 px 16 px al 30 %). Hover: degradado de `primary-700` a `primary-600` |
| Neutros | Fondo `cloud-50` `#F5F6FA`, líneas `line` `#E5E7EB`, títulos `ink-950` `#1A202C`, texto `ink-700` `#4A5568`, secundario `ink-600` `#475569`, apagado `ink-400` `#64748B`, decorativo `ink-300` `#94A3B8` |
| Semánticos | Éxito `brand-600` `#10B981`, advertencia `warning-500` `#F59E0B` (texto `warning-600` `#B45309`), error `danger-500` `#EF4444`, información `sky-500` `#0EA5E9`, índigo `indigo-600` `#6366F1`, violeta `digital-500` `#8B5CF6` |
| Tipografía | Inter (`--font-sans`) para texto y controles; Plus Jakarta Sans (`--font-display`) para `h1`–`h4`, marca y títulos. Título de página 22 / 800, título de modal 20 / 700 (`--font-size-title`), título de panel 16 / 700 |
| Forma | `radius-control` 10 px (botones, campos, opciones del menú), `radius-tile` 12 px (buscador y botones de icono), `radius-card` 16 px (paneles), `radius-chip` 6 px |
| Elevación | Paneles con borde `line` y sombra `--elevation-1` (0 1 px 2 px al 6 %) |
| Menú lateral | Blanco, 260 px (230 px hasta 1100 px; 78 px contraído), borde derecho `line`. Marca en franja de 70 px con línea inferior: `fud` en `ink-950` y `IA` en `primary-600`, Plus Jakarta 22 / 800. Grupos en mayúsculas 10 / 700 `ink-300` con espaciado 0,12 em. Opción 14 / 500 `ink-600`, 10 × 12 px de relleno, icono de 18 px; hover `cloud-100`; activa en `--primary-gradient` con texto blanco y halo |
| Barra superior | Blanca, 70 px (64 px hasta 820 px), línea inferior `line`, relleno lateral 24 px. Buscador de 42 px sobre `cloud-100` con radio 12 px; campana, selector de local y menú de apertura en mosaicos `cloud-100` de 44 px (área táctil mínima) |
| Menú de perfil | Referencia [Dinely](https://demo.mycreativetemplates.com/dinely/orders-list.html): opción sobre blanco, hover sutil `cloud-25` (`#F8FAFC`), texto de acción `primary-700` e iconos neutros `ink-400`. Solo con puntero fino; foco de teclado con el mismo fondo y contorno global visible |
| Encabezado de página | `PageHeader`: título 22 / 800 y descripción opcional debajo. Sin ruta `Inicio › grupo › página` (retirada por decisión del usuario, 2026-12-05): repetía el menú y el título sin ofrecer navegación útil. Acciones a la derecha, centradas verticalmente |
| Botones | 13 / 600, radio 10 px en escritorio y píldora en móvil (≤600 px). Primario en degradado naranja; secundario y neutro en contorno `line` con texto `ink-600` |
| Tablas | Cabecera `cloud-25` `#F8FAFC` con texto `ink-600` 12 / 700 en mayúsculas (0,06 em) y línea inferior; filas de 52 px (56 px en táctil), celdas con 16 px laterales y separador inferior `line` |
| Pestañas | Subrayadas: pista con línea inferior `line`, opción 13 / 600 `ink-400`, activa en `primary-600` con barra de 2 px, siempre visible completa en toda pestaña activa (2026-12-05): la línea gris es una sombra interior de la pista (`box-shadow: inset`), no un borde, para que el desplazamiento horizontal no recorte la mitad de la barra. Sin icono visible. Contador en píldora 11 / 700 con tinte `ink-600` al 10 % (2026-12-05: `cloud-100` no se distinguía del fondo `cloud-50` y el número parecía suelto); con `tone` el contador toma el tinte suave de su familia |
| Estados (`Status`) y `Tag` | Una sola variante: píldora 11 / 700 (`--font-size-badge`) con el color de la familia sobre su tinte al 12 % (14 % en naranja), sin punto ni icono. `solid` y `emphasis` se aceptan pero se ven igual. La matriz semántica (qué tono tiene cada estado) no cambia. `Tag` es la píldora gris `cloud-100` |
| Modales | Cabecera blanca de 64 px con línea inferior `line`, título 20 / 700 `ink-950` y X destacada en naranja: cuadro de 44 px `primary-50` con borde `primary-200` e icono `primary-700` de 22 px (hover relleno `primary-600` con X blanca); fondo `navigation-950` al 55 % con desenfoque |
| Paginación | Página activa y navegación fuerte en degradado naranja; navegación normal en contorno `line` |
| Confirmaciones y avisos | `ConfirmDialog` y `FeedbackProvider` siguen las insignias Dinely: icono suave con el color de su familia sobre su tinte al 12 % (ámbar al 14 %), sin relleno sólido ni borde. `tone` danger (destructivo) en rojo `#EF4444`, warning (advertencia reversible) en ámbar `#B45309` y success (confirmación) en el naranja de acción. Título `ink-950`, texto `ink-700` y el registro afectado en negrita del mismo tamaño. Cancelar en contorno gris; el botón destructivo en rojo `danger-500` con sombra roja `--elevation-danger` (como la sombra naranja del primario) y el de advertencia o confirmación en el degradado naranja |
| Acciones de fila | Botón de icono con contorno `line`, icono `ink-600` sobre blanco (hover `cloud-25` / `line-strong`); eliminar con icono `danger-500`. Interruptor de estado 40 × 22, apagado `line-strong`, encendido `primary-600`, perilla blanca de 16 px |

Pantallas con estilos propios (Pedidos, Cocina, Caja, Dashboard, Combos,
Compras e Inventario) se alinean en una segunda fase.

### Comanda/POS y Salón al estilo Zillo (2026-12-04)

Inspiración aprobada solo para estas dos pantallas, con los tokens de Dinely:

| Pieza | Especificación |
| --- | --- |
| Fondo | Durazno `primary-100` bajo la carta y el resumen; ambos flotan como tarjetas blancas (radio 16, `--elevation-1`) |
| Buscador y chips | Bloque blanco redondeado; buscador en píldora `cloud-100`. Chips de 36 px (área táctil 44) blancos con contorno `line-strong` y texto `ink-700` 13 / 500; el activo cambia contorno a `primary-600` y texto a `primary-800` (AA) |
| Tarjeta de plato | Blanca sin borde, radio 12, foto a sangre arriba (4 : 3), nombre 16 / 700, descripción 13 / 400 `ink-500` en 2 líneas, precio grande `ink-950` |
| Agregar y contador | «Agregar» píldora naranja sólida de 32 px (área táctil 44). Contador: píldora blanca con contorno `line`, «−» sin relleno y «+» en círculo negro `ink-950` |
| Resumen | Línea con miniatura del alto del bloque de texto (nombre, importe y Nota) y «Nota» en naranja. Sin «1x»: la cantidad solo vive en el contador. El nombre va en una línea con «…» y la miniatura abre un `Tooltip` con el nombre completo (cursor o toque). Pie con sombra hacia arriba `--elevation-up` para que la lista se note pasando por debajo: «Total» e importe en una fila y la acción final («Enviar a cocina») a todo el ancho en naranja de acción `primary-600`, en píldora |
| Cabecera | Franja naranja `primary-600` con el título («Mesa 5») en blanco y la X; el contexto (zona, personas, cliente) queda en la franja blanca de abajo. X blanca sin recuadro (área táctil de 44 px); con cursor, un tinte blanco translúcido |
| Móvil | Barra inferior blanca con «Ver comanda» negro en píldora y contador naranja; la hoja conserva el radio de hoja |
| Mesas | Casetón `cloud-50` con plato naranja (degradado) en ocupadas y casetón blanco con plato punteado gris en libres. Tiempo de atención en píldora blanca con reloj en la esquina, en horas totales y minutos también desde las 24 horas, igual que el dashboard (p. ej. `33 h 51 min`); desde un día pasa a advertencia. «Abrir mesa» con disco naranja |

## Asistencias y Personal unificado (2026-12-09)

El alta y edición de personas se centraliza en **Configuración › Personal y roles**
(`/settings/users`, pestañas Personal y Roles): cada integrante se registra una sola
vez con un interruptor opcional «Permitir acceso a FudIA» (consume cupo `maxUsers`
del plan) y, cuando el módulo `personal` está activo, el bloque «Condiciones
laborales» para control de asistencias y remuneraciones. Las personas sin acceso a
FudIA muestran la etiqueta gris `Tag` «Sin acceso a FudIA» y no consumen cupo de
usuarios.

La entrada **Negocio › Asistencias** (`/staff`) es estrictamente operativa y
presenta tres pestañas, en orden: Marcaciones, Horarios y Reportes (con enlace
directo «Gestionar personal» hacia Personal y roles). Sin submenús, pestañas
anidadas ni tab Pagos. Extiende Dinely con `PageHeader`, `TabsBar`, filtros, tablas
y tarjetas móviles, modales y controles existentes. Horarios muestra una tabla
compacta por colaborador (días, horario y horas semanales) y abre el calendario
individual en un modal de detalle (sin desbordar el viewport en móvil). Reportes
usa el local activo y no añade otro selector de locales.

`modules/attendance/domain/status.ts` centraliza los estados nuevos y reutiliza
la apariencia única de `Status`: puntual, validado, aprobado y pagado en verde;
pendiente, tardanza, incompleta, revisión, en curso y pago parcial en naranja;
programado, justificada y corregida en azul; ausente y rechazado en rojo;
finalizado y cancelado en gris. La etiqueta siempre es explícita. «Estimación
disponible» no implica una validación administrativa. Feriado, jornal y atributo
remunerado/no remunerado usan `Tag` gris y pueden coexistir con incidencias.

Los formularios no presuponen tolerancia, radio, descansos ni tasas legales.
La política muestra ámbito y herencia, y los reportes separan habitual, ajustes,
adicionales, jornales, estimado, validado, pagado y saldo. La revisión diaria
presenta originales e historial con responsable, fecha y motivo.

Caja mantiene su identidad y formularios: Gastos ofrece «Pago de personal» y
Egresos «Pago de jornal», con listas de pendientes buscables antes de confirmar.
Se reutiliza `PaymentMethodPicker` y los controles monetarios existentes. Una
solicitud aprobada sigue pendiente de desembolso; un rechazo no muestra pago.

## Tokens

`src/styles/variables.css` es la única fuente de valores y `globals.css` la
importa una vez, después de Tailwind. Los nombres describen un rol o un paso de
escala, nunca un valor en píxeles. Las hojas de componentes y módulos consumen
`var(...)`; `tests/design-tokens.test.mjs` impide valores literales (`px`,
hexadecimales, pesos numéricos), redefinir tokens fuera de la hoja, colores
duplicados, referencias inexistentes y ciclos.

Tailwind se mantiene. El bloque `@theme inline` de `variables.css` hace que sus
utilidades resuelvan a los mismos tokens: `bg-primary-600`, `text-ink-500`,
`p-4` (16 px), `gap-3`, `rounded-lg` (tarjeta), `rounded-sm` (control),
`shadow-sm`, `text-sm`, `font-semibold`, `tracking-tight`, `ease-out`. Usar
utilidades para composición y espaciado puntual; el CSS del módulo queda para la
personalización que una utilidad no expresa con claridad. No se escriben
valores arbitrarios (`p-[13px]`).

## Color

| Rol | Tokens | Uso |
| --- | --- | --- |
| Superficie | `surface`, `cloud-25`, `cloud-50`, `cloud-100`, `cloud-150` | Paneles en blanco; fondo de página `cloud-50`; superficies hundidas y filas alternas en `cloud-25`/`primary-25` |
| Líneas | `line`, `line-strong` | Bordes de 1 px; `line-strong` en hover de campos |
| Texto e iconos | `ink-950`, `ink-800`, `ink-700`, `ink-600`, `ink-500`, `ink-400`, `ink-300` | `ink-950` títulos y datos; `ink-600` texto secundario; `ink-500` metadatos; `ink-400` es el mínimo legible (4.5:1 sobre blanco); `ink-300` solo para iconos deshabilitados |
| Naranja de acción | `primary-25` … `primary-800`, `primary-gradient-end`, `--primary-gradient` | `primary-600` (`#FF5B1F`) selección, foco y texto de acción; el degradado viste la acción primaria, la opción activa del menú y la página activa; `primary-100`/`primary-50` fondos de selección |
| Índigo de estados | `indigo-100`, `indigo-600`, `indigo-700` | Conserva el tono aprobado de Confirmado y Por preparar; independiente del azul de las acciones |
| Pizarra oscura | `navigation-900`, `navigation-950`, `navigation-text` | Ya no viste el menú, las tablas ni los modales (2026-12-04): tono `navy` de «Para llevar», marcas neutras y fondo del backdrop (`navigation-950` al 55 %) |
| Verde restaurante | `brand-50` … `brand-800` | Éxito confirmado, activo, pagado y Entregado; `brand-600` (verde vivo) en la franja de marca y los estados de cierre |
| Morado Por entregar | `purple-100`, `purple-200`, `purple-600` | «Por entregar» en `Status`, carril de Cocina, icono por plato, seguimiento, Dashboard y avisos |
| Violeta digital | `digital-50` … `digital-700` | WhatsApp e integraciones, en exclusiva: no marca estados de preparación |
| Petróleo | `teal-100`, `teal-500`, `teal-700` | Acento de identidad (categorías, bebidas); ya no representa Entregado. Finalizada usa gris neutro |
| Cuenta abierta | `sky-100`, `sky-800` | Celeste tenue, distinto del índigo de Confirmado |
| Naranja / advertencia | `warning-50` … `warning-800`, `note-100`, `note-ink` | «En preparación» (naranja vivo `warning-500` en Cocina y en `Status`); resoluciones pendientes; notas de cocina |
| Error | `danger-50` … `danger-700` | Errores y acciones destructivas |

La referencia cromática aprobada aporta un azul vivo, blancos fríos azulados y
contraste con un marino de la misma familia azul (no índigo). Se adapta a la
identidad existente sin incorporar marcas ni piezas
gráficas de la referencia. La rampa principal es compartida por botones,
pestañas, contadores, campos seleccionados, enlaces y foco; no se recolorea cada
pantalla por separado. El verde restaurante, rojo coral y ámbar dorado se
completan con fondos menta, rosados y crema. Conservan su significado: éxito,
error y advertencia; el violeta digital y los demás estados mantienen sus valores.
Los tonos de texto son más oscuros que el acento para asegurar contraste AA.

Los acentos se verificaron sobre el PNG original `hero-dashboard.png` mediante
histogramas RGB por región, sin cuantización ni elección visual. El registro
[de muestras](visual-references/hero-dashboard-palette.json) conserva el SHA-256,
rectángulos, píxeles de ejemplo, opacidad y valor predominante de cada región.
El archivo tiene degradados, ruido y transparencia: estos son colores exactos
muestreados del raster, no una afirmación sobre los valores de una guía de marca.
Los fondos tenues, hover y tonos oscuros son derivados propios para contraste AA;
no se presentan como colores extraídos del original. El rojo muestreado pertenece
al icono de incidencia; el punto rojo de la campana usa otra tonalidad.

| Muestra | Token | Valor | Aplicación |
| --- | --- | --- | --- |
| Azul vivo | `primary-600` | `#0052FC` | Acción principal, contador seleccionado y foco |
| Azul profundo | `primary-700` | `#0043CF` | Hover y texto de acción |
| Azul tenue | `primary-100` | `#EAF0FF` | Selección e iconos sobre fondo claro |
| Borde azul | `primary-200` | `#CEDCFF` | Acciones secundarias y selección |
| Marino | `navigation-900` | `#052352` | Sidebar, cabeceras de modal y de tabla; ítem activo en `primary-600` sobre él |
| Marino profundo | `navigation-950` | `#041A40` | Bordes de cabecera y backdrop |
| Fondo frío | `cloud-50` | `#F4F7FD` | Fondo general azulado; paneles en blanco |
| Línea | `line` | `#E1E7F2` | Bordes de 1 px de paneles y campos |
| Verde vivo | `brand-600` | `#03C056` | Marca, Entregado y Pagada, con texto blanco |
| Morado | `purple-600` | `#681A92` | «Por entregar» en todo el sistema, con texto blanco |
| Verde legible | `brand-700` | `#007B35` | Texto, contornos e interruptores que requieren contraste |
| Menta suave | `brand-100` | `#E3F8E9` | Fondo de estados positivos |
| Rojo coral vivo | `danger-500` | `#FD3622` | Botón destructivo de `ConfirmDialog` y su icono, aviso «Con demora» de Cocina; siempre con texto o icono blanco |
| Rojo coral legible | `danger-600` | `#BF2817` | Texto de error y hover del botón destructivo |
| Rosado suave | `danger-50` | `#FFF2EF` | Fondo de error o cancelación persistida |
| Ámbar legible | `warning-600` | `#9D5700` | Iconos y mensajes de advertencia |
| Naranja vivo | `warning-500` | `#FD9F0A` | Acento de «En preparación» en Cocina: avance del progreso, aro del plato y tinte de icono, contador y cabecera de comanda (desde 2026-12-05 con la receta del `Status` Preparando, sin cabecera sólida) |
| Crema suave | `warning-100` | `#FFF0D8` | Fondo de estados pendientes o advertencias |

Reglas:

- Una sola acción sólida azul por superficie. Las secundarias van sobre blanco.
- El verde nunca es una acción pendiente: se reserva para estados confirmados.
  No existe botón verde.
- Rojo y naranja comunican significado (error, demora, preparación o pendiente);
  nunca decoran.
- Patrón blanco + color vivo (aprobado 2026-11-05): las superficies siguen en
  blanco y el color sólido se limita a piezas pequeñas o de identidad (cabecera
  de carril, píldora de `Status`, contador, icono, hito del seguimiento, botón
  destructivo). Sobre cualquier relleno sólido vivo (`kds-*`, `warning-500`,
  `brand-600`, `danger-500`, `digital-500`, `sky-500`, `teal-500`) el texto y el
  icono son siempre blancos, nunca tinta oscura; no se mezclan ambos. Los pasos
  vivos no se usan como color de texto. La legibilidad se apoya en peso bold y
  etiqueta explícita. La confirmación destructiva usa `danger-500`.
- Las cabeceras de modal no participan de este patrón: siempre `navigation-900`
  con título y X blancos, sin icono antes del título, círculos ni fondos de
  otro color.
- Los estados combinan color, texto e icono; nunca dependen solo del color.
  En `Status`, el punto o icono decorativo es blanco como el texto, sobre el relleno
  vivo de su familia.
- El verde oscuro no es una paleta anterior: `brand-700` y `brand-800` son
  derivados legibles del acento. Los textos, contornos de controles y chips
  conservan esos tonos; los símbolos de éxito y confirmación positiva usan
  `brand-600` exacto con check blanco, acompañados siempre por un título visible.
- `IconTile appearance="vivid"` reutiliza los acentos exactos en superficies
  pequeñas: azul `primary-600`, verde `brand-600` y rojo `danger-500`. Solo
  contiene un icono, sin cifras ni texto, con trazo blanco. Azul y rojo conservan
  contraste gráfico mínimo 3:1. El verde exacto con trazo blanco es una decisión
  visual explícita: tiene menor contraste, es decorativo (`aria-hidden`) y debe
  acompañar una etiqueta visible; no usarlo solo para comunicar información ni
  como control sin etiqueta. El valor por defecto sigue tenue. Rojo exige una
  intención real de egreso, caída o error.
- Contador de la campana de avisos (naranja desde 2026-12-04; antes rojo
  `danger-600`): píldora `primary-600` con cifra blanca (máximo «99+») y borde
  de 2 px `surface`, solo mientras haya avisos sin leer. Al señalar la campana o
  con el desplegable abierto, cuando la campana se pinta naranja sólido, el
  contador se invierte: fondo `surface` y cifra `primary-600`. Se mantiene el
  número, no el punto de Dinely (confirmado 2026-12-04). No se reutiliza en
  menús, pestañas ni estados. La píldora «N nuevos» del desplegable es la suave
  roja de Dinely.
- Transparencias por paso (`ink-950-alpha-8`, `primary-600-alpha-24`…), no
  porcentajes sueltos.

## Tipografía

Dos familias desde el 2026-12-04 (Dinely), ambas con `next/font`: Inter
(`--font-inter`, alias `--font-sans`) para texto, tablas y controles, y Plus
Jakarta Sans (`--font-jakarta`, alias `--font-display`) para `h1`–`h4`, marca y
títulos. Los importes, cantidades y porcentajes usan cifras tabulares
(`font-variant-numeric: tabular-nums`, clase `.tabular`), nunca monoespaciada.

| Token | Tamaño | Rol |
| --- | --- | --- |
| `--font-size-2xs` | 10 px | Etiquetas en mayúsculas espaciadas (no las cabeceras de tabla) |
| `--font-size-badge` | 11 px | Píldoras de estado, `Tag` y contadores de pestañas |
| `--font-size-xs` (`--font-size-label`) | 12 px | Labels, metadatos y cabeceras de tabla |
| `--font-size-sm` (`--font-size-control`) | 13 px | Controles, celdas, descripción de página (16 px en táctil) |
| `--font-size-base` | 14 px | Cuerpo |
| `--font-size-md` | 16 px | Títulos de panel y estado vacío |
| `--font-size-lg` | 18 px | Títulos de modal, importes secundarios y subtítulos de sección |
| `--font-size-xl` | 22 px | Título de página en móvil, KPI |
| `--font-size-2xl` | 28 px | Título de página |
| `--font-size-3xl` / `--font-size-4xl` | 36 / 48 px | Solo cifras protagonistas (Ventas del dashboard: 36 px) |

- Pesos: `--weight-regular` 400, `--weight-medium` 500, `--weight-semibold`
  600, `--weight-bold` 700, `--weight-heavy` 800. Plus Jakarta Sans no tiene
  pesos superiores a 800. Jerarquía habitual: título 800, encabezado de sección 700,
  botones y labels 600, cuerpo 400–500.
- Interlineado: `none` 1, `tight` 1.2, `snug` 1.35, `normal` 1.5, `relaxed` 1.65.
- Tracking: `--letter-spacing-tight` (−0.02 em) en títulos de 22 px o más,
  `snug` (−0.01 em) en títulos de 16–18 px, `caps` (0.08 em) solo en texto en
  mayúsculas de 10 px. El texto en mayúsculas se escribe en caja normal en el
  JSX y se transforma con CSS.
- Tamaño mínimo 10 px (`tests/type-scale.test.mjs`). Títulos con
  `text-wrap: balance`; párrafos con medida máxima de 72 caracteres.
- Sin medios píxeles ni tamaños fuera de la escala.

## Espaciado y dimensiones

Base de 4 px con medios pasos hasta 14 px: `--space-px` (1), `--space-0-5`
(2), `--space-1` (4), `--space-1-5` (6), `--space-2` (8), `--space-2-5` (10),
`--space-3` (12), `--space-3-5` (14), `--space-4` (16), `--space-5` (20),
`--space-6` (24), `--space-7` (28), `--space-8` (32), `--space-10` (40),
`--space-11` (44), `--space-12` (48), `--space-16` (64), `--space-20` (80).
El índice equivale al de Tailwind (`p-4` = `--space-4`).

- Ritmo: grupos relacionados con 6–12 px, secciones separadas con 20–32 px;
  más espacio encima de un encabezado que debajo.
- `--size-*` se reserva para dimensiones de layout (anchos de columna, alturas
  fijas, iconos), no para padding ni gap.
- `--control-height`: 38 px con puntero fino, 44 px en móvil (≤600 px) y en
  cualquier puntero táctil. Todo control interactivo de una barra o formulario
  usa esa altura.

## Forma

| Token | Valor | Uso |
| --- | --- | --- |
| `--radius-chip` | 4 px | Marcas pequeñas, barras de skeleton |
| `--radius-control` | 6 px | Botones y campos de escritorio |
| `--radius-tile` | 10 px | Iconos contenidos, ítems internos, avisos |
| `--radius-card` | 14 px | Paneles, tarjetas, modales |
| `--radius-sheet` | 20 px | Hojas inferiores en móvil |
| `--radius-pill` | 999 px | Estados, contadores, interruptores y botones de texto en móvil |

Una superficie se separa con borde **o** con elevación, no con ambos a la vez
salvo `--elevation-1`, que es un apoyo mínimo del panel.

## Elevación y anillos

Una sola fuente de luz superior y sombras teñidas de azul operativo:

- `--elevation-1`: panel en reposo.
- `--elevation-2`: tarjeta interactiva, marca, logo.
- `--elevation-3`: popover, menú, tooltip, barra fija.
- `--elevation-4`: modal y drawer.
- `--elevation-up`: barras fijas inferiores; `--elevation-side`/`-side-end`:
  paneles laterales.
- `--elevation-primary`: realce teñido de la acción primaria y la página activa.
- `--elevation-primary-soft`: sombra amplia y suave bajo objetos de color pleno
  (el plato de la mesa en Salón).
- `--elevation-selected`: tarjeta seleccionada (contorno azul + realce).
- Anillos: `--ring-focus` (foco de campos: halo tenue de 3 px al 10 % junto al borde
  `primary-600`, para que no se lea como doble borde), `--ring-danger` (foco con error),
  `--ring-selected`/`--ring-selected-soft` (selección), `--ring-line`
  (contorno interior), `--ring-success`.

El foco de teclado es único: contorno de 2 px `primary-600` con 2 px de
separación en todo control (`:focus-visible`); los campos usan además
`--ring-focus`. En campos compuestos (`ds-input-shell`, buscadores, selectores
con icono y `money-input`) solo el contenedor dibuja borde y anillo mediante
`:focus-within`; el input/select interno no repite sombra ni contorno rectangular,
incluso dentro de `form-grid`. En error, el mismo contenedor usa `ring-danger`.
Los campos independientes conservan su propio foco visible.
El autocompletado nativo de los campos compuestos conserva la superficie del
contenedor y el color del texto del control, sin un rectángulo de fondo interior.

## Movimiento

El movimiento comunica un cambio de estado, nunca adorna.

| Token | Valor | Uso |
| --- | --- | --- |
| `--duration-press` | 120 ms | Respuesta al presionar |
| `--duration-fast` | 160 ms | Hover, color, borde |
| `--duration-base` | 200 ms | Popovers, pestañas, interruptores |
| `--duration-slow` | 280 ms | Modales, hojas, drawers |
| `--duration-dialog` | 520 ms | Scale Punch de confirmaciones |
| `--duration-ambient*` | 750–1600 ms | Skeleton y loader |

- Curvas: `--easing-out` (`cubic-bezier(.23,1,.32,1)`) para entradas y
  respuestas; `--easing-in-out` para movimiento en pantalla; `--easing-drawer`
  para hojas y drawers; `--easing-spring` solo para realces puntuales. Nunca
  `ease-in` en interfaz.
- Todo botón, botón de icono y paso de cantidad responde al presionar
  con `transform: scale(.97)` (`.94` en controles de icono).
- Las pestañas de operación responden con cambio de superficie, sin escalado:
  se usan repetidamente y la selección por teclado debe ser inmediata.
- Pestañas generales: `Tabs` compartido, pista `cloud-150` con margen interior
  de 4 px y `radius-pill`; selección blanca con borde `primary-300` y texto azul
  `primary-700`. Icono semántico obligatorio de 16 px antes de cada etiqueta,
  del set compartido y siempre visible, también en móvil. Contadores de 12 px
  neutros (2026-11-25, como en la referencia): píldora blanca con borde `line` y
  cifra `ink-600`; sin registros, solo la cifra `ink-400`; en la pestaña activa,
  `primary-100` con cifra `primary-700`. El color del canal o carril vive solo en el
  icono; Cocina conserva su contador en el color del carril (se lee a distancia). El mismo
  contador neutro rige los encabezados de lista con cifra (panel de reparto); quedan
  fuera el contador naranja de la campana, su «N nuevos» (rojo suave) y el contador del carrito;
  en móvil (≤600 px) los contadores se ocultan en todas las pestañas para dejar
  el ancho a la etiqueta, que solo se parte con guion si una palabra no cabe sola.
  En móvil: altura mínima de 44 px y dos pestañas completas por grupo, del mismo
  ancho. Desplazamiento horizontal con ajuste al inicio de cada par, sin fragmentos
  de pestañas vecinas. Si el número es impar, la última queda sola en su grupo.
  Etiquetas largas pueden envolver; nunca truncarlas. Si una etiqueta se partiría en
  dos líneas en móvil, `TabItem.shortLabel` da su versión de una línea solo para
  ≤600 px. No convertir la selección en un CTA sólido (las opciones de un mismo
  formulario usan el grupo segmentado de Caja, no `Tabs`).
  Pestañas con significado propio llevan `tone` (`TabTone`, solo la combinación viva
  aprobada: `primary` `#0052FC`, `indigo` `#4654CD`, `orange` `#FD9F0A`, `green`
  `#03C056`, `violet` `#7C3AED`; no se agregan otros): conservan pista y selección
  blanca; el icono y el contador toman el color vivo de su familia (cifra blanca) y
  la activa un borde tenue de ese color con etiqueta `ink-950` en negrita, nunca
  texto de color vivo. Usos: carriles de Cocina (índigo, naranja, verde) y canales
  de Pedidos y del pedido manual (`channelTone`: Todos azul, Salón índigo, Recojo
  naranja, Delivery verde, WhatsApp violeta) y pestañas de los detalles de pedido
  y cobro (Productos y Pagos en azul `primary`, Seguimiento índigo; aprobado
  2026-11-06) y de venta (Productos y Pagos en azul). El diseño de
  `Tabs` no cambia: solo el color de icono, contador y borde activo.
  `TabsBar` mantiene las acciones de la vista alineadas a la derecha en escritorio.
  En móvil, tabs a ancho completo y acciones en una fila debajo, nunca encima en
  `PageHeader`. Una acción llena su fila; dos se reparten en columnas iguales.
- **Excepción Pedidos (Dinely, 2026-12-05):** las pestañas de canal encabezan la
  tarjeta de la lista (`orders-card-tabs`, relleno 18 × 22 px sobre la pista gris)
  y la búsqueda y el estado van debajo dentro de la misma tarjeta (10 px arriba,
  18 px abajo, 22 px a los lados; 16 px en móvil). «Nuevo pedido» sube al
  `PageHeader`, a la derecha del título, como «New order» en Dinely; en móvil
  usa el botón de icono de 44 px del encabezado. En móvil (≤700 px) las
  pestañas quedan fijas bajo la barra superior dentro de la tarjeta; por eso
  `.orders-panel` recorta con `overflow:clip` (no crea contenedor de
  desplazamiento) y `min-width:0` (la tabla de 580 px se desplaza dentro de su
  contenedor sin ensanchar la página).
- Filtros fijos en móvil (≤600 px): solo una fila de chips o pestañas de 44 px que
  filtra una lista larga y se cambia mientras se recorre (zonas del Salón, periodos
  de Ventas, canales de Pedidos). Queda fija bajo la barra superior (`top` igual a
  su altura, `z-raised`); búsqueda, selects, fechas, totales y acciones siguen el
  scroll. Nunca más de una franja fija por pantalla. Pestañas que separan secciones
  (Caja, Catálogo, Compras, configuración), el Dashboard y el Kárdex no se fijan.
  Las tablas aíslan su columna fija (`isolation` en `.table-wrap`) para no pintar
  sobre la franja.
- Los modales entran desde `scale(.98)` y 12 px abajo; en móvil la hoja sube
  desde el borde inferior. Nada aparece desde `scale(0)`.
- Solo se animan `transform`, `opacity`, color y sombra; nunca alto, ancho o
  márgenes. No se usa `transition: all`.
- Las acciones repetidas cientos de veces (teclado, agregar a la comanda,
  pasar de página) no se animan.
- `prefers-reduced-motion: reduce` reduce todo a un fundido instantáneo.

## Microinteracciones y estados

Todo control responde en el mismo cuadro en que se toca y con los mismos
tokens; ninguna respuesta retrasa la operación. Los estados se componen en este
orden de prioridad: **deshabilitado > en curso > error > foco > presionado >
hover > reposo**. Un estado de mayor prioridad nunca se pierde por otro menor
(por ejemplo, el borde rojo de error se mantiene al pasar el puntero).

| Estado | Contrato | Tokens |
| --- | --- | --- |
| Hover | Solo con puntero fino (`@media (hover:hover) and (pointer:fine)`); cambia fondo, borde o color un paso de la escala. Nunca escala ni desplaza un botón | `--transition-surface` (160 ms, `easing-out`) |
| Foco | Teclado: contorno de 2 px `primary-600` con 2 px de separación (`:focus-visible`), también en casillas, radios, rangos y archivos. Campos: borde `primary-600` + `--ring-focus` | `--ring-focus`, `--ring-danger` |
| Presionado | Botones de texto `scale(var(--press-scale))` (.97); iconos, X y pasos de cantidad `scale(var(--press-scale-icon))` (.94). Pestañas, paginación y acciones repetidas cientos de veces responden con superficie (`primary-100`/`primary-200`), sin escala | `--transition-press` (120 ms) |
| En curso | `Button loading`: el `Spinner` compartido (`ds-spinner`: pista tenue al 28 % y arco de 2.5 con extremos redondeados, como el set de iconos) aparece con un fundido de 160 ms y gira en el lugar del icono (no cambia el ancho); la etiqueta pasa al gerundio, el botón queda bloqueado contra doble envío y anuncia `aria-busy`. Conserva su color completo y cursor `progress`: se lee como «trabajando», no como «no disponible». Los controles sin indicador propio usan `--opacity-busy` (.8) | `button-spinner`, `--opacity-busy` |
| Guardado sobre el formulario | Patrón empresarial: **un solo indicador con texto, el botón** que originó la acción (spinner + gerundio). `ModalHeader busy` añade `ModalBusy`: bloquea los clics desde el primer cuadro y atenúa el cuerpo tras 160 ms con velo neutro `surface-alpha-64` sin blur ni texto, de modo que el formulario sigue legible. Solo si la espera supera `--delay-long-wait` (1 s) aparece al centro un círculo blanco de 44 px con `Spinner` azul, sin texto. Nunca verde ni un segundo «Guardando…». Las acciones de un detalle (Aprobar, Enviar a aprobación…) marcan `loading` solo en el botón pulsado. Los módulos no escriben `ModalBusy`; la Comanda, pantalla de tarea completa, usa `busyOverlay={false}` | `ModalHeader busy`, `ModalBusy`, `Spinner`, `--delay-long-wait` |
| Éxito | Se comunica con `FeedbackProvider` (respuesta success) o con el `Status` confirmado del registro. Se notifica en el mismo instante en que el modal se cierra: las recargas (`invalidateQueries`) corren en segundo plano después de `notify`, nunca con `await` antes. La tarjeta aparece en 160 ms y el check a los 120 ms. No existe botón verde ni recoloreo temporal del botón | Matriz de estados |
| Error | Campo con borde `danger` y `--ring-danger` al enfocar; mensaje `field-error`/`form-error` con icono o texto, que aparece con `feedback-reveal` (opacidad + 4 px, 160 ms). Sin sacudidas | `--ring-danger` |
| Deshabilitado | `opacity: var(--opacity-disabled)` (.5), `cursor: not-allowed`, sin sombra, sin hover y sin presión. Los campos usan fondo `cloud-100` y texto `ink-500` | `--opacity-disabled` |

- Las transiciones se declaran con `var(--transition-surface)` y, si el control
  se presiona, `var(--transition-press)`. Prohibido `transition: all` y las
  curvas genéricas `ease`, `ease-in` o `ease-out`; los bucles ambientales
  (skeleton) conservan `ease-in-out`.
- Ningún `:hover` vive fuera de la media de puntero fino, incluidos tooltips,
  tarjetas y enlaces; el equivalente de teclado se declara con `:focus-visible`.
- Las superficies de operación (mesas del Salón, tarjetas de módulo) conservan
  su opacidad de no disponible propia porque comunican ocupación, no bloqueo.
- `tests/microinteractions.test.mjs` hace cumplir este contrato.

## Capas

`--z-raised` 1, `--z-sticky` 10, `--z-header` 20, `--z-popover` 30,
`--z-tour` 60, `--z-drawer` 90, `--z-task` 100 (pantalla completa como la
comanda), `--z-modal` 110, `--z-sheet` 120, `--z-confirm` 130,
`--z-tooltip` 150 (etiquetas y contenido, por delante de modales, hojas y feedback),
`--z-feedback` 140, `--z-loader` 200. No se escriben números sueltos.

## Iconos

Un único set en `design-system/icons.tsx`, dibujado con
[Tabler Icons](https://tabler.io/icons) (`@tabler/icons-react`, licencia MIT):
retícula de 24 × 24, trazo 1.75, extremos y uniones redondeados en todos los
  glifos. Las pantallas usan solo `Icon name="…"` con los nombres de `IconName`.
  `serviceBell`, campana de servicio aprobada el 2026-12-07, es una extensión
  central del mismo set, con idéntica retícula y trazo y sin otra dependencia.
  El glifo de Tabler que corresponde a cada nombre se decide únicamente en ese
archivo, así que cambiar un dibujo no toca las pantallas. No se importan
iconos de Tabler (ni de otra librería) directamente en los módulos.
`IconSize` limita los tamaños: 14 junto a texto de 12–13 px, 16 en chips,
pestañas y pasos de cantidad, 18 en acciones y botones (por defecto en
`Button` e `IconButton`), 20 en navegación y 24 en estados vacíos. El
interruptor de estado ya no es un icono: es un switch dibujado (ver «Tablas»).

El set es **monocromo**: el trazo hereda `currentColor` (`--icon-line`,
`ink-800`, en superficies neutras). El color de identidad no va en el trazo:
lo aporta el contenedor tintado (cuadrito de `--radius-tile` con fondo
tenue y el icono en el tono oscuro de la misma familia), como en la
navegación, los KPI y los mosaicos de categoría. `Status` conserva el color
exacto de la matriz.

Un icono tiene un solo significado en toda la aplicación: `receipt` para
comprobantes y ventas, `invoice` para documentos (orden de compra, contrato,
recepción), `dish` para platos y productos de la carta (y el segundo de un menú), `salad`, `dessert` y `drink` para entrada, postre y bebida de un menú, `tables` para mesas,
`note` para avisos informativos, `alert` solo para advertencias y errores. No
se usan emojis ni glifos Unicode como iconos.

La navegación comparte su selección con los accesos de Configuración mediante
`navigationItemForPath`; la búsqueda y el menú móvil consumen el mismo catálogo.
Iconos de Dinely (2026-12-05): Dinely no trae iconos propios, usa Tabler Icons
(webfont 3.7, MIT), el mismo set de FudIA; no se descarga ni se copia ningún
archivo, solo se eligen los mismos glifos. En el menú, las secciones
equivalentes usan el glifo de Dinely mediante nombres propios de navegación,
sin cambiar el significado de los nombres que ya usan las pantallas:
Dashboard `dashboard` (`IconDashboard`), Pedidos `shoppingBagCheck`, Carta y
productos `menuBook` (`IconNotebook`), Reservas `calendarEvent`, Clientes `users`,
Ofertas y descuentos `speakerphone`, Inventario `package`, Caja y turnos `cash`,
Informes `trendingUp`; Delivery `truck` y Mi restaurante `store` ya coincidían.
Para no repetir glifos, Personal y roles usa `shieldLock` y Kárdex `ledger` pasa a
`IconListDetails`. Las secciones sin equivalente en Dinely (Cobros, Salón, Cocina,
Mesas y zonas, Recetas, etc.) conservan su icono.
Cocina usa `chefHat`, Mesas y zonas `grid`, Delivery `truck` (sus pestañas: Pedidos `orders`, Proveedores `motorbike`, Tarifas `route`, Entregas fallidas `alert`),
Asistencias `userCheck`, Locales `mapPin`, Mi restaurante `store`,
Países y WhatsApp `whatsapp`, Impuestos de plataforma
`tax` (recibo con porcentaje, `IconReceiptTax`) y Concierge `chatbot`.
Los glifos nuevos pertenecen al mismo set Tabler; se mantienen tamaño, trazo y
color compartidos. Los demás accesos conservan su símbolo de dominio.

## Plataforma móvil

Mobile-first desde 390 px, validado en hardware real cuando el cambio afecta
gestos, teclado o áreas seguras.

- `viewport-fit=cover` y `themeColor` marino (`navigation-900`); barras fijas y hojas suman
  `--safe-area-top` y `--safe-area-bottom`.
- Sin destello de toque (`-webkit-tap-highlight-color: transparent`),
  `touch-action: manipulation` en controles y sin selección de texto al
  mantener presionado un botón.
- Todo `:hover` vive en `@media (hover:hover) and (pointer:fine)`: en táctil
  el hover no queda pegado. La respuesta táctil es `:active`.
- Áreas táctiles de 44 × 44 px. Los campos usan 16 px en táctil para que iOS
  no haga zoom.
- Alturas de pantalla con `dvh`, nunca `vh`. Contenedores con scroll propio
  usan `overscroll-behavior: contain`.
- Teclado correcto: `inputMode="decimal"` en importes, `numeric` en códigos,
  `type="tel"` y `type="email"` en sus campos, y sin `autoFocus` que abra el
  teclado al entrar a una pantalla táctil.
- Superficies del navegador con la paleta: selección `primary-200`, cursor de
  texto `primary-600` y scrollbars finas `ink-400-alpha-40`. La Comanda es una
  excepción aprobada: carta, categorías y resumen usan desplazamiento nativo sin
  barra visible, con acceso explícito a todas las categorías y acciones persistentes.

## Componentes base

Los contratos de cada componente viven en `04_COMPONENTS.md` y las plantillas
de página en `03_LAYOUTS.md`. Resumen:

- **Botones**: `primary`, `secondary`, `ghost`, `danger` (solo confirmar en
  `ConfirmDialog`) y `danger-outline` (disparadores destructivos). Altura de
  control, radio de control en escritorio y `radius-pill` en móvil (≤600 px),
  texto 600, icono de 18 px a la izquierda. La X y los campos conservan su radio.
- **Encabezado de página**: título igual al nombre de la navegación,
  descripción de una línea, retorno opcional y como máximo una acción primaria y
  una secundaria. Sin eyebrow.
- **Modales**: `Modal` con tamaños `sm` 480, `md` 640, `lg` 880 y `xl` 1040.
  Cabecera marino `navigation-900` (borde `navigation-950`) y título
  blanco de 18 px que empieza en el borde izquierdo del contenido. **Ningún
  modal lleva icono antes del título** (aprobado 2026-11-12): el único icono de
  la cabecera es la X. Altura mínima 52 px y padding vertical de 4 px;
  puede crecer si el título necesita varias líneas. La X blanca mide 20 px, sin
  recuadro ni contorno, fondo transparente y sin sombra. El área de clic conserva
  44 px también en escritorio.
  No cambia de color con hover; conserva foco blanco visible para teclado.
  El título nombra la acción. La cabecera solo contiene título y X:
  nunca subtítulos, fechas, responsables ni estados debajo del título.
  No hay franja de subtítulo ni padding reservado entre cabecera y cuerpo. El
  título identifica la acción («Nueva reserva», «Editar cliente»); el nombre
  de la caja, proveedor o artículo se integra en ese título cuando es necesario.
  Las descripciones útiles pertenecen al cuerpo desplazable. `meta` y `details`
  se reservan para datos y controles reales, nunca etiquetas genéricas.
  No repetir el título de la cabecera como primera sección del formulario.
  Cuerpo desplazable con solo 8 px de separación superior, sangrías laterales y separación
  inferior; pie fijo. En móvil, hoja inferior (`sm`/`md`) o pantalla
  completa (`lg`/`xl`). Con el teclado abierto (alto útil ≤560 px) la hoja ocupa
  todo el alto, la cabecera baja a 52 px con título de 16 px, el pie compacta su
  relleno y se oculta la franja de contexto, para que el formulario muestre más
  campos sin perder las acciones. Escape y el fondo nunca cierran un modal; con cambios
  sin guardar, cerrar pide confirmar el descarte. Todo modal de contenido usa
  `ModalHeader` y `ModalFooter`; se exceptúan respuestas success/error y
  confirmaciones warning (`ConfirmDialog`/`FeedbackProvider`). El pie usa
  `cloud-50`; acciones contiguas a la derecha con separación `space-2-5`
  (10 px), Cancelar antes de Guardar. Nunca empujar Cancelar al extremo izquierdo.
  En móvil ambas acciones comparten fila cuando caben, con anchos iguales. Un botón
  solo en su fila ocupa todo el ancho útil, también Cancelar; si se apilan,
  cada acción ocupa el 100 %, sin reservar una media columna vacía. El estado real del registro,
  si existe, se presenta con `Status` en el resumen o pie; los formularios
  sin estado no inventan uno.
  `ModalWorkspace` añade resumen persistente solo cuando el detalle lo necesita:
  inferior a ancho completo en todos los tamaños. Los formularios
  sin resumen mantienen su cuerpo normal; no se les impone una columna vacía.
- **Jerarquía de datos en todos los modales de contenido**: etiqueta 12 px / 600
  (seminegrita, `ink-700`, `font-size-label`), valor 14 px / 400 (regular,
  `ink-950`, `font-size-base`) y título de sección 16 px / 700 (`font-size-md`).
- **Desplazamiento en modales**: el cuerpo (`modal-body`) muestra siempre su barra
  fina (`scrollbar-width: thin`, `ink-400-alpha-40`) cuando hay más contenido; no
  espera al hover. Los cuerpos de modal no usan `hover-scroll`, que oculta la barra
  hasta pasar el puntero y queda reservado para vistas como el menú lateral y
  listados. Sin sombras ni degradados de borde como indicador.
  Excepción aprobada: en Detalle de pedido, venta y cobro, los títulos de sección
  del cuerpo («Productos del pedido», «Pagos registrados») usan
  `modal-section-title`: 13 px / 700, mayúsculas por CSS (`text-transform`; el
  DOM conserva el texto normal para lectores de pantalla), `letter-spacing-caps`
  y `ink-800` (tinta neutra: el azul queda para la mesa y el total). Abren la sección con `modal-section-rule` (2 px `primary-200`,
  10 px bajo el texto). En Detalle de pedido la regla va en la cabecera completa,
  junto al estado. El título del pie («Resumen de cobro», «Resumen de venta»,
  «Resumen de cuenta») usa el mismo `modal-section-title`, y `modal-summary-heading`
  dibuja la misma regla de 2 px `primary-200`, para que cuerpo y resumen armonicen.
  Las notas generales conservan su tarjeta.
  Esta escala informativa no crece en móvil: solo los campos editables usan
  16 px para evitar el zoom del navegador. El título del modal conserva 18 px
  y el importe principal su rol destacado. La etiqueta identifica el concepto;
  el valor es su contenido, nunca al revés. `modal.css` es el dueño de los roles
  `dt`/`dd` y `modal-data-label`/`modal-data-value`, con
  `--modal-label-weight` y `--modal-value-weight`. Los estilos locales solo
  organizan el bloque. Los controles del formulario heredan el peso regular
  mediante `--control-value-weight`, sin cambiar la tipografía fuera del modal.
  Nombres de productos y medios de pago usan 14 px / 600, sus importes 14 px / 700;
  precio unitario y datos auxiliares 12 px. Así las secciones de 16 px siguen
  encabezando el bloque, como en el detalle de Pedidos. Totales principales,
  cantidades, estados y acciones conservan su énfasis explícito; no aplicar
  la regla a toda negrita indiscriminadamente.
  En detalles de pedidos y ventas, mostrar «Mesa» si hay mesa, «Cliente» si solo
  hay nombre y «Venta» en venta directa; nunca el rótulo combinado «Cliente / Mesa».
  Se exceptúan confirmaciones, feedback y contenido de PDF/tickets.
- **Franjas de lectura en línea**: `modal-inline-metadata` es la excepción
  explícita a la escala de etiquetas de 12 px: etiqueta y valor usan 14 px y
  el mismo interlineado, con pesos 600/400 y los colores de lectura existentes.
  «Mozo» y «Sin asignar» o el nombre real tienen el mismo tamaño. Responsable
  primero a la izquierda; fecha con icono al extremo derecho mediante
  `modal-inline-date`. Si no caben, la fecha pasa a otra fila y conserva el
  borde derecho, sin recortar nombres. No cambia formularios ni la retícula
  de consulta `modal-record-data`. El dueño de esta regla es `modal.css`.
- **Tablas**: cabecera `primary-600` con texto blanco de 10 px en mayúsculas,
  filas de 56 px, cifras tabulares, hover `primary-25` y tarjetas equivalentes
  en móvil.
- **Estados**: `Status` en píldora con icono o punto semántico y texto.

### Identidad de iconos, indicadores y filtros

- **`IconTile`** (`design-system/icon-tile.tsx`): icono monocromo sobre un
  cuadrito `--radius-tile` tintado. Tonos: `primary`, `brand`, `digital`,
  `teal`, `sky`, `neutral`, los decorativos `peach` y `rose`, y `warning` solo
  para lo que pide atención. Fondo `*-100` y trazo en el tono oscuro de la misma
  familia. Es la única forma de dar color de identidad a un icono (accesos, KPI,
  canales, categorías, secciones). Los tintes `peach-*` y `rose-*` son
  decorativos: nunca representan estados ni acciones.
- **`StatCard`** (`design-system/stat-card.tsx`): indicador homologado con
  `IconTile` y etiqueta arriba, flecha ↗ (`arrowUpRight`, 44 px táctiles en
  móvil) cuando abre el detalle, cifra protagonista de 28 px / 800 (22 px en
  móvil) con cifras tabulares y una línea de contexto de 12 px. `attention`
  tiñe la cifra y el icono en ámbar solo para demoras o vencidos.
- **Campos con icono al inicio**: `Input icon="…"` envuelve el campo en
  `ds-input-shell` con el icono de 16 px en `ink-400`. Se usa en correo
  (`mail`), teléfono (`phone`), dirección (`mapPin`), documento (`badge`),
  búsqueda (`search`) y referencias (`invoice`). Fechas nativas no llevan icono
  propio porque el navegador ya muestra el suyo. Los importes usan el prefijo
  de `MoneyInput`; su campo interno (`.money-input>input.ds-input`) llena
  siempre la altura del contenedor, también cuando un módulo lo agranda a 52 px,
  sin espacio sobrante abajo (corrección 2026-12-05).
- **Filtros en chip**: `Select chip` presenta el filtro con `--control-height`
  y el radio estándar de campos (`--radius-control`, sin píldora), con peso 600. Cuando filtra (opción
  distinta de la primera, normalmente «Todos») se tiñe en `primary-50` con
  borde `primary-200` y texto `primary-700`. Se usa en las barras de filtros
  de los listados; los selectores de formularios conservan su forma.
- **Lista desplegable del select** (2026-12-05, aprobada): todo
  `Select`/`.ds-select` abre su lista con la misma lectura que los buscadores
  `createLookupSelectStyles`: opción elegida en `primary-600` con texto blanco,
  opción enfocada o bajo el cursor en `primary-100` con `ink-700`, opciones
  13 px / 600 con 8 × 10 px de relleno (alto 36 px; 44 px en táctil), lista con
  borde `line`, radio `--radius-control` y `elevation-1`. Nunca el azul del
  sistema operativo. Se logra con `appearance:base-select` dentro de
  `@supports`, sin el icono ni el check propios del navegador (el campo
  conserva su chevron y su valor centrado); donde no hay soporte se mantiene
  la lista nativa.
- **Interruptores de configuración** (`switch-row`): encendidos en azul
  operativo `primary-600`, apagados en `line-strong`, con perilla blanca.
  Representan una selección del formulario («Recomendar en la carta digital»,
  «Obligatorio»), no un éxito confirmado. No cambia el interruptor de estado
  Activar/Desactivar de los registros, que conserva su semántica aprobada.
- **Quitar grupos y opciones de un producto**: `IconButton` con variante
  compartida `danger` (rojo `danger-600`, fondo `danger-50` y borde
  `danger-200`), incluida la papelera del grupo y la X de cada opción.
  Agregar conserva el azul operativo. Estas variantes solo cambian el color,
  no la distribución del formulario ni el comportamiento de sus acciones.

### Formularios por secciones

- **Cuerpo blanco y armonía sin contenedores excesivos (2026-12-02):** los
  modales de formulario usan cuerpo blanco (`surface`) con cabecera marino
  (`navigation-900`) y pie fijo `cloud-50`. **No se envuelve cada sección en
  tarjetas con borde ni fondo `cloud-50`** (evita tarjetas dentro de tarjetas):
  las secciones fluyen sobre el cuerpo blanco separadas con aire y líneas finas
  `line`. La armonía evita recargar de iconos: los formularios cortos (≈10
  campos o menos) agrupan por cercanía sin títulos ni iconos de sección; los
  largos usan `FormSection` suave en azul operativo (`primary`), nunca bloques
  sólidos de colores distintos compitiendo con la acción principal `Guardar`.
- **`FormSection icon title tone`** agrupa los campos por tema con un título de
  14 px / 700 `ink-800` e `IconTile` pequeño en tono suave (`primary` por
  defecto); dos columnas en escritorio y una en móvil. Entre secciones hay una
  línea fina `line`. `bare` conserva la retícula propia del formulario.
  Contenedores: `form-sections` (con relleno del cuerpo) o `form-sections-flow`
  (dentro de `ModalBody`).
- **`FormSection appearance="vivid"`** (aprobado 2026-11-25 exclusivamente para
  Caja y formularios con tabla): `IconTile` sólido de 32 px (`primary`, `brand`
  o `danger`), título 16 px / 700 `ink-950`, línea fina `line` bajo el título y
  14 px hasta los campos. `aside` (2026-12-05) alinea a la derecha del título
  un dato breve, como el `Status` del registro. Una sección con un solo campo no lleva título: la
  etiqueta del campo basta («Observación», «Nota»). Mantiene la altura única de
  control (38 px en escritorio).
- **`ChoiceGroup`** reemplaza al select en elecciones únicas de hasta 5
  opciones (medio de pago, tipo de atención): botones de `--control-height` con
  icono; el elegido en `primary-50` con borde `primary-600`. Son radios nativos
  compatibles con `register`. En móvil, dos por fila y en píldora.
  Variante `appearance="radio"` (2026-12-05): cada opción es un cuadro
  (borde `line-strong`, radio de control, 44 px) con check circular, igual que
  «Posición del símbolo»: círculo de 20 px con borde `line-strong` que al elegirlo
  se rellena `primary-600` con check blanco de 14 px; el elegido toma `primary-50`
  con borde `primary-600` y texto `primary-700`. Las opciones reparten todo el ancho disponible en columnas
  iguales; en móvil, una por fila. Se usa cuando las opciones podrían
  confundirse con botones de acción (asignación rápida de Cerrar lote).
- **Error en campos con icono**: el anillo rojo de foco lo dibuja solo el
  contenedor `.ds-input-shell`; el `<input>` interno nunca repite otro anillo.
- **Icono al inicio automático**: `FormField` deduce el icono de su etiqueta
  (`design-system/field-icon.ts`: correo → `mail`, teléfono → `phone`, fecha →
  `calendar`, categoría → `tag`, proveedor → `truck`, nombre/descripción →
  `edit`, porcentaje/tasa/% → `percent`, impuesto/IGV → `tax`, etc.) para
  `Input` y `Select`; `icon={false}` lo omite y `icon="…"`
  lo fija. No aplica a importes (`MoneyInput`), áreas de texto ni casillas.
- Formularios organizados así: gasto, cliente, proveedor, usuario, local,
  reserva, pedido manual, caja (registrar caja, iniciar turno, movimiento y
  cierre), plan SaaS (identificación, precio y prueba, límites), suscripción
  (ciclo y estado del pago con `ChoiceGroup`), cobro y devolución en POS, medio
  de pago (datos y dónde se usa), menús y combos (datos, qué incluye, cuándo se
  vende) e inventario (niveles de stock y transferencia). «Registrar ajuste»
  no usa secciones: agrupa por proximidad y elige Entrada | Salida con `Tabs`
  (ver `04_COMPONENTS.md` › Registrar ajuste).
- Títulos de modal y etiquetas se escriben en caja normal («Nuevo gasto»,
  «Fondo inicial»); solo las siglas van en mayúsculas.

### Jerarquía de acciones y botones móviles

La variante se decide por la intención, no por cuántos botones haya:

| Variante | Cuándo usarla | Ejemplos |
| --- | --- | --- |
| `primary` | Completar la tarea principal o avanzar el flujo; como máximo una por superficie | Guardar, Cobrar, Enviar a cocina, Confirmar entrega, Imprimir en una vista previa |
| `secondary` | Consultar información o ejecutar una alternativa a la tarea dominante | Ver resumen de pago, Descargar PDF, Editar, Agregar productos, Reintentar |
| `ghost` | Volver o abandonar un formulario sin persistir | Anterior, Cancelar |
| `danger-outline` | Iniciar una acción destructiva con confirmación posterior | Anular, Cancelar pedido |
| `danger` | Confirmar la acción destructiva dentro de `ConfirmDialog` | Confirmar anulación |

#### Colores e intención de Cancelar

«Cancelar» no siempre significa anular un registro. El color depende del efecto
real, no del texto ni de la pantalla:

| Acción real | Variante / API | Fondo · texto · borde | Confirmación |
| --- | --- | --- | --- |
| Salir de un formulario o volver sin guardar | `action="cancel"` → `ghost` | `surface` · `ink-700` · `line` | Solo si hay cambios sin guardar, mediante descarte |
| Anular un pedido/orden ya existente | `action="cancel-record"` → `danger-outline` | `danger-50` · `danger` · `danger-200` | Obligatoria, identifica el registro |
| Confirmar la anulación irreversible | `kind="danger"` | `danger` · `surface` · transparente | Es la acción destructiva del diálogo de confirmación |
| Cancelar dentro de la confirmación, evitando la anulación | `action="cancel"` o `kind="ghost"` | `surface` · `ink-700` · `line` | No ejecuta ninguna mutación |

Así, cerrar «Datos del pedido» nunca usa azul secundario ni rojo de anulación.
En el detalle de pedido, «Cancelar» es rojo tenue porque inicia la anulación;
su contexto y nombre accesible identifican el pedido, y la confirmación usa
«Cancelar pedido». No usar rojo para la salida segura de una confirmación.
Al descartar cambios, Cancelar sigue siendo neutro; la acción explícita
«Descartar» dentro de la confirmación sí comunica la pérdida de datos.

El mapa `buttonActions` de `Button` fija variante, icono y posición:
`cancel` (X inicial, neutro), `cancel-record` (icono cancelar inicial, rojo tenue),
`back` (flecha izquierda inicial, neutro) y `continue` (azul primario, chevron
a la derecha del texto: «Continuar →»). La intención prevalece sobre `kind` o
`icon` locales; nunca se deduce del contenido de `children`. El dueño de los
colores y sus hover es `globals.css`: neutro `cloud-50`/`ink-950`/`line-strong`,
rojo tenue `danger-100`/`danger`/`danger-600`, primario `primary-700`/`surface`.
Disabled conserva su familia y bloquea la interacción; no se recolorea como
otra acción. Los estados de negocio mantienen su matriz independiente.

Un detalle de solo lectura puede tener únicamente una acción secundaria: no se
convierte en primaria por ser la única. «Ver resumen de pago» usa `eye`, abre
el documento operativo existente y no cobra ni emite un comprobante fiscal.
No se usa «Ver ticket de venta» como etiqueta del botón.

Todos los `Button` de texto usan `radius-pill` en móvil (≤600 px), incluidos
primarios y secundarios, con la altura táctil compartida de al menos 44 px.
La regla vive en `globals.css`, no en cada pantalla. Campos y X del header
mantienen `radius-control`; no se redondea el contorno de cierre a un círculo.
El orden, foco, progreso y permisos no cambian al pasar a móvil.

El ancho depende de la fila real, no de una rejilla con huecos: dos acciones
que caben en la misma fila se reparten el ancho por igual; una acción sola
llena el 100 % del ancho útil. Al apilar acciones, todas llenan su fila.
Para pies con grupos anidados se usa `modal-action-layout` y
`modal-action-subgroup`; `modal-action-main` reserva una fila completa a la
principal cuando la distribución lo requiere, como en Pedidos/Salón.
Así, Cancelar + Enviar comanda apilados ocupan ambos el ancho completo; dos
secundarias que caben juntas comparten fila. En escritorio permanecen
contiguas a la derecha y con ancho natural. No afecta iconos, campos, X,
`ConfirmDialog` ni respuestas de `FeedbackProvider`.

### Colores de operación: pedido, preparación y cuenta

Estándar aprobado y obligatorio para todas las pantallas, listados y modales que
presenten estos estados. La semántica de Pedidos y Salón se centraliza en
`orderStatus` de `order-meta.ts`; Cocina/Barra usa `serviceStatusTone` y la cuenta
usa `accountTone` de `order-service-controls.tsx`, sin reinterpretar etiquetas del API.
Los estados de ocupación de Salón se centralizan en `salon/domain/table-status.ts`:
«Libre» usa `gray` (aprobado el 2026-12-11), para distinguirlo de «Entregado» `green`.

Reglas de aplicación:

- Reutilizar `Status` y los tokens de `src/styles/variables.css`; no crear badges
  propios, colores hexadecimales locales ni mapeos distintos por pantalla.
- Tres niveles (aprobado 2026-11-05, equilibrio como la referencia): **sólido**
  (`<Status solid>`: relleno vivo, texto e icono blancos): desde 2026-11-25 ninguna
  pantalla lo usa para los estados del pedido; queda como variante del componente; **suave**
  (por defecto: fondo tenue, texto oscuro y punto de su familia) para registros
  —activo/inactivo, compras, inventario, caja y turnos, plataforma— y para cuenta y
  pago; **neutro** (`Tag`: gris con icono, sin color semántico) para atributos o
  configuración que no son estados, como el control de cantidad. El verde vivo queda
  reservado a lo operativo; una fila de catálogo no lleva más de un color suave.
- Estados del pedido en suave en todas las pantallas (2026-11-25): filas de Pedidos,
  mesas de Salón, cabecera del detalle del pedido y panel del motorizado. Diez
  píldoras sólidas por página saturaban la lista, y en Salón competían con el plato,
  que debe ser el único color pleno de la mesa ocupada. La familia de color de cada
  estado no cambia. Siguen en color pleno las piezas que no son píldoras de estado:
  hitos del seguimiento (`IconTile vivid`), iconos de
  estado por línea de producto, contadores de pestañas y gráficos del Dashboard.
- Equilibrio por pantalla (crítica 2026-11-05, referencia Zillo): en Salón el
  casetón de la mesa apenas se tiñe (`primary-100` al 50 %, aprobado en vivo el
  2026-11-13) y el único color pleno de la mesa ocupada es el plato; en
  Caja los flujos (fondo, ingresos, egresos) usan `SummaryTiles` azul, verde y
  rojo, con fondos tenues menta y rosado para ingresos y egresos (reforzado por
  solicitud del usuario el 2026-11-06); los estados siguen suaves. En Cocina la cabecera y las cantidades
  del ticket son blancas y grises, el color vive en la cabecera del carril, «Por
  vencer» es contorno rojo y «Con demora» rojo sólido, y el aviso dice «N con demora
  · M por vencer»; en Pedidos toda la fila abre el detalle (el ojo se conserva para
  teclado).
- `emphasis` refuerza icono, padding y peso del texto, sin convertir el estado en
  botón ni alterar su familia de color. La variante gris enfatizada se especifica abajo.
- Cuenta abierta es celeste y Confirmado índigo. Pagada es verde y Finalizada
  gris: estas parejas deben seguir siendo visualmente distintas.
- Mostrar siempre la etiqueta y su contexto (pedido, preparación o cuenta):
  el color nunca es la única información del estado.
- Cambiar esta semántica requiere aprobación explícita y actualizar juntos esta
  matriz, tokens, mapeos y pruebas. No modificar estados ni flujos de negocio
  para adaptar el diseño.

Paleta exacta de `Status` (Dinely, 2026-12-04: una sola variante suave, sin punto ni icono):

| Tono | Texto | Fondo |
| --- | --- | --- |
| `gray` | `ink-600` · `#475569` | `cloud-100` · `#F1F5F9` |
| `blue` — índigo | `indigo-600` · `#6366F1` | `indigo-600` al 12 % |
| `sky` — celeste | `sky-500` · `#0EA5E9` | `sky-500` al 12 % |
| `violet` | `digital-500` · `#8B5CF6` | `digital-500` al 12 % |
| `purple` — morado | `purple-600` · `#681A92` | `purple-600` al 12 % |
| `green` | `brand-600` · `#10B981` | `brand-600` al 12 % |
| `orange` — ámbar | `warning-600` · `#B45309` | `warning-500` al 14 % |
| `teal` — azul petróleo | `teal-500` · `#0E9AAB` | `teal-500` al 12 % |
| `red` | `danger-500` · `#EF4444` | `danger-500` al 12 % |
| `navy` — pizarra | `navigation-900` · `#1E293B` | `cloud-100` · `#F1F5F9` |

Verde, índigo, celeste, rojo, violeta y petróleo tienen texto por debajo de
4.5:1 sobre su tinte; es la decisión visual Dinely aprobada el 2026-12-04, que se
compensa con peso bold y etiqueta explícita. Los `IconTile` de hitos alcanzados
(seguimiento del pedido) usan la misma familia en `appearance="vivid"`.

Matriz semántica completa:

| Flujo | Estado | Tono de `Status` | Significado |
| --- | --- | --- | --- |
| Pedido | Nuevo | `gray` — gris | Registrado, aún sin confirmar |
| Pedido | Confirmado | `blue` — índigo | Comanda enviada |
| Pedido / preparación | Preparando | `orange` — ámbar | En elaboración; coincide con el carril naranja de Cocina |
| Pedido / preparación | Por entregar | `purple` — morado | Preparación terminada, falta servir; mismo morado que el carril de Cocina |
| Pedido | En camino | `navy` — contorno marino | Delivery en traslado; distinto del ámbar de Preparando |
| Pedido / preparación | Entregado | `green` — verde | Servido; siempre verde (decisión 2026-11-05), distinto del morado de Por entregar |
| Pedido / preparación | Cancelado | `red` — rojo | Cancelación |
| Preparación | Pendiente | `blue` — índigo | Aún sin preparar; coincide con el carril «Por preparar» y se distingue del ámbar de Preparando |
| Sin preparación | Por entregar (`listo`) | `purple` — morado | Disponible para servir; misma etiqueta y color que Cocina y Barra |
| Cuenta | Cuenta abierta | `sky` — celeste tenue | Sigue admitiendo consumo; distinto de Confirmado |
| Mesa (Salón) | Libre | `gray` — gris neutro | Mesa sin atención activa; etiqueta explícita Libre, distinta de Entregado verde (aprobado 2026-12-11) |
| Cuenta | Por cobrar | `orange` — ámbar | Espera el pago |
| Cuenta | Pagada | `green` — verde | Pago completo |
| Cuenta | Finalizada | `gray` — gris neutro | Atención terminada; visualmente distinta del verde de Pagada |
| Orden de compra | Borrador | `gray` — gris | Aún editable, sin aprobar |
| Orden de compra | Por aprobar / Recepción parcial | `orange` — ámbar | Espera aprobación o mercadería pendiente |
| Orden de compra | Aprobada | `blue` — índigo | Lista para recibir |
| Orden de compra | Recibida | `green` — verde | Recepción completa |
| Orden de compra | Cancelada | `red` — rojo | Cancelación, igual que el pedido |
| Reserva | Pendiente | `orange` — ámbar | Espera confirmación |
| Reserva | Confirmada | `blue` — índigo | Lista para recibir al cliente |
| Reserva | En mesa (`seated`) | `sky` — celeste | El cliente llegó y ocupa su mesa; como Cuenta abierta, sigue en el local. Antes «Sentada» (2026-11-27) |
| Reserva | Asistió (`attended`) | `green` — verde | Atención finalizada con cuenta cerrada, entregas y pago completos; se guarda y se puede filtrar (2026-11-28) |
| Reserva | Cancelada | `red` — rojo | Cancelación, igual que el pedido (2026-11-27; antes gris) |
| Reserva | No asistió | `gray` — gris | Venció la tolerancia; distinto del rojo de Cancelada |

Compras centraliza su mapeo en `purchaseStatusMeta`
(`supply/purchases/domain/purchase-status.ts`); ninguna pantalla lo redefine.

El color representa un significado compartido, no un identificador universal:
verde es un hito cumplido, ámbar la preparación en curso o una resolución
pendiente (cuenta, compra), índigo lo que espera entrar a cocina, marino el
traslado del delivery, morado lo que espera ser entregado y verde lo ya entregado. El violeta no
representa estados de pedido: identifica WhatsApp. La cuenta finalizada usa gris neutro. El nombre y la región distinguen los flujos.
El pedido tiene siete tonos distintos. Preparación y cuenta conservan su ubicación
separada. Preparación y cuenta usan las mismas píldoras sólidas del componente
`Status`, sin borde exterior. Dos productos con el mismo estado mantienen el
mismo color; no se colorean por producto. `teal-100` / `teal-700` son tokens compartidos,
también accesibles en Tailwind.

## Especificaciones por pantalla

### Detalles al estilo de la referencia

Todos los modales de detalle siguen la organización de la plataforma logística
de referencia (`design-system/detail-view.tsx`):

- **`DetailHero title status meta`**: identidad en 22 px / 800 (código del
  pedido `PED-…`, importe del gasto, nombre del cliente o de la caja) con su
  `Status` sin énfasis al lado y una línea de contexto de 12 px con icono. El
  estado ya no se repite en el resumen del pie ni en el footer.
- **`DetailContact icon name detail actions`**: tarjeta blanca con borde `line`
  y radio de tarjeta, `IconTile`, nombre en 14 px / 700, dato secundario y
  acciones secundarias (por ejemplo «Llamar» con `tel:`).
- **`Tabs`** cuando hay más de un bloque: «Productos» y «Pagos» (venta y
  cobro), «Productos» y «Seguimiento» (pedido). No crear una pestaña para pocos datos ni repetir lo que cabecera,
  identidad o tarjeta ya muestran: van en la identidad.
- Ritmo vertical en pedido y venta: 16 px entre identidad/tarjeta y pestañas
  (`padding-bottom` de 4 px más el gap de 12 px) y 12 px entre pestañas y el
  primer contenido; las pestañas no llevan margen propio y los títulos `sr-only`
  de panel no se envuelven en un `header` que agregue otra fila. Paneles
  inactivos con `hidden`; los títulos de panel quedan como `sr-only`.
- **`DetailFacts items`**: datos en dos columnas (etiqueta 12 px / 600
  `ink-500`, valor 14 px `ink-950`); `wide` ocupa la fila; una columna en móvil.
- **`DetailTimeline steps`**: hitos o movimientos con círculo de 32 px
  (`navigation-900` y blanco), título y hora en la misma línea separados por
  «•», descripción gris y valor a la derecha (`aside`). Se usa para pagos de
  venta y cobro, movimientos de caja y el progreso del pedido.
- Títulos de sección (`modal-section-title`) en 16 px / 700, caja normal, con
  línea fina `line`; la franja `modal-record-data` es blanca con borde `line`.
- Aplicado en: detalle de pedido, venta, cobro en POS, turno de caja, gasto y
  cliente.

### Ventas: consulta del historial

Desde el 2026-12-05 (opción A aprobada) Ventas sigue el «Historial de pedidos»
de Dinely:

1. **Indicadores** sobre la tarjeta: tres `StatCard` en una fila
   (`.stat-grid.sales-stats`): «Ventas de hoy / de esta semana / …» (`cash`,
   `primary`), «Pedidos cobrados» (`receipt`, `brand`) y «Promedio por pedido»
   (`trendingUp`, `sky`). En Personalizado la etiqueta es «Ventas del periodo» y
   la línea de contexto nombra el rango («Del 1 dic. al 4 dic.»). Son datos de
   todo el filtro, incluida la búsqueda, nunca sumas de la página. Sin pedidos el
   promedio es «—»; mientras carga cada cifra es un `Skeleton`; con error o rango
   inválido las tres muestran «—». En ≤600 px Ventas ocupa la fila y las otras dos
   comparten la suya con el icono sobre la etiqueta, para que quepa en una línea.
2. **Cabecera de la tarjeta** (`sales-card-head`): `Tabs` compartidas de periodo
   a la izquierda y buscador (`SearchField`, 280 px, borde `line-strong`) a la
   derecha, con el relleno lateral de 22 px de Dinely. Las pestañas ocupan todo el
   alto de la cabecera con el texto centrado y el buscador deja 18 px arriba y
   abajo (cabecera de ~75 px): texto de las pestañas y buscador comparten eje y la
   barra naranja de la activa se apoya en la línea gris que cruza la tarjeta. En
   ≤1180 px el buscador baja bajo las pestañas. «Desde»/«Hasta» aparecen debajo
   solo en Personalizado.
3. **Tabla** (`DataTable`, seis columnas): Pedido (código `PED-…` y, debajo en
   `ink-500` 12 px, la fecha del cobro), Cliente / mesa (cuadrito de 34 px con la
   inicial: el número de la mesa en `brand-50`/`brand-600` o la primera letra del
   cliente en `primary-50`/`primary-600`), Canal, Medio de pago (una `Tag` gris
   por medio, regla 14), Total a la derecha y Acciones. Sin columna Estado: en
   Ventas toda venta está pagada y «Pagada» repetido no aporta. Sin tile
   `row-icon` en Pedido: el cuadrito del cliente es el único icono de la fila.

Toda fila abre el detalle; `RowActionButton` sigue siendo la entrada de
teclado. En móvil se conserva la tabla nativa con columna de pedido fija y
scroll horizontal accesible. Solo las pestañas de periodo permanecen fijas bajo
la barra del shell; indicadores, búsqueda y fechas siguen el scroll. Las
pestañas compartidas aportan flechas, Inicio y Fin con una sola parada de Tab.

### Detalle de venta (organización)

**Detalle de venta** sigue el patrón de «Detalle del pedido» (siguiente
sección), con la misma geometría de modal y hoja inferior móvil:

1. **Cabecera**: sin icono; como título la mesa
   («Mesa 03», sin repetir «Mesa»), el cliente o «Venta directa». El código
   `PED-…` no se repite en el detalle: ya identifica la fila del listado.
2. **Identidad**: estado de pago (`Status`, sin énfasis); debajo, en una sola
   línea (`sales-detail-meta`), reloj y fecha de registro seguidos del icono del
   canal y «Salón · Atendido por …» (mozo solo en salón); si no caben, el canal
   baja a la siguiente línea.
3. **Tarjeta de cliente** (`DetailContact`): solo si hay cliente.
4. **Pestañas** (`Tabs` compartidas, sin pista ni superficie local):
   «Productos» (líneas de `modal.css` y «Notas generales») y «Pagos»
   (`DetailTimeline`), ambas con tono `primary` (azul). No hay pestaña «Detalles»: mesa, cliente, fecha, canal y
   mozo ya se ven arriba y no se repiten en ningún otro bloque. Paneles con
   sangría horizontal de 16 px (12 px a ≤600 px): productos y pagos quedan
   dentro de la sección de las pestañas, no en el borde del estado
   (confirmado 2026-11-06).
5. **Resumen de venta** fijo al pie, como «Resumen de cuenta», sin repetir el
   importe principal: el desglose solo aparece cuando explica una diferencia —
   Subtotal y Delivery solo si hay delivery; Total y «Pagado neto» (`amount-paid`
   si hay pagos) solo con pagos registrados que dejan saldo y explican el
   pendiente; sin delivery ni pagos, la franja es lo único del resumen. El importe
   principal es «Saldo pendiente» o, saldada, «Total pagado» en `amount-paid`.
   El importe principal es siempre una franja a todo el ancho debajo del
   desglose (`modal-summary is-band` de `modal.css`, compartida con cobro y
   pedido: etiqueta a la izquierda, importe a la derecha), así «Saldo pendiente»
   nunca se parte en dos líneas en móvil. Saldada y sin delivery, la franja es lo
   único del resumen.
   Por decisión explícita de producto, `amount-paid` resuelve al verde exacto
   `brand-600` (`#03C056`): Pedidos, Ventas y POS comparten el mismo color de cifra.
   Las etiquetas auxiliares usan `brand-700` y el estado Pagada conserva su tono.
6. **Devoluciones** (2026-11-19): como Cobros solo lista lo que falta cobrar,
   un pago de un pedido pagado se devuelve desde aquí. Con permiso `cash.manage`
   cada pago con neto positivo muestra «Devolver» (`Button kind="ghost"`, icono
   `undo`) en su fila de «Pagos», mientras el pedido siga abierto (no
   finalizado, no cancelado y no entregado fuera de salón, la misma regla del
   backend). Sin turno de caja el botón queda deshabilitado. Abre el mismo
   `RefundDialog` de Cobros; al confirmar, el saldo devuelto vuelve a Cobros.
   Excepción de contraste: este acento sobre el pie claro no alcanza AA para
   texto; no se presenta como una variante accesible de texto ni se extiende
   a etiquetas, botones o estados. No oscurecer el importe de forma local.
6. «Ver resumen de pago» (`secondary`, icono `eye`) en `ModalFooter` solo con un
   pago registrado; no se añade una acción vacía ni otro cierre.

### Detalle del cliente (organización)

Modal de solo lectura (`CustomerDetail`, Clientes), 2026-11-19. Cuerpo
`cloud-50` con 20 px entre bloques (16 px a ≤760 px):

1. **Identidad** (`DetailHero`): nombre; a su lado `Status` suave
   Activo/Inactivo y el segmento como `Tag` neutro («Nuevo», «Frecuente»…), más
   `Tag` «VIP» con icono `star` solo si es VIP manual y el segmento no lo dice.
   Sin línea gris debajo del nombre.
2. **Contacto** (`DetailContact`): icono `phone` (o `user` sin teléfono),
   celular agrupado «+51 941 452 580» (`formatCustomerPhone`) y debajo
   «DNI 41452580 · correo» (o «Sin correo registrado»); el documento vive aquí
   y se omite si no existe. A ≤600 px documento y correo van uno por línea, sin
   el punto medio (`customer-contact-meta`), y el correo largo parte donde haga
   falta. «Llamar» secundario con `tel:`.
3. **Compras** (`customer-detail-relation`): tarjeta blanca con borde `line`,
   como la de contacto (`primary-50` no se distingue del cuerpo `cloud-50`). Con
   compras, tres columnas Visitas · Acumulado · Última compra separadas por regla
   `line`; etiqueta 12 px / 600 `ink-600` y cifra
   18 px / 700 tabular (énfasis semántico de total). A ≤600 px pasan a filas
   etiqueta/cifra (16 px) alineadas a la derecha. Sin compras, una sola línea
   con icono `receipt`: «Aún no registra compras.» — nunca «0», «S/ 0.00» y «—».
4. **Preferencias** (`DetailFacts`, sin título): «Promociones por WhatsApp»
   siempre (Acepta, No acepta, Retiró su permiso, Consultado sin respuesta, Sin
   consultar); «Canal preferido» desde `channelOptions` del API, solo si no es
   «none»; «Preferencias» y «Notas» a todo el ancho solo si tienen texto.
5. **Dirección de entrega**: `modal-section-title modal-section-rule` sin
   tarjeta (plural con varias); dirección 14 px `ink-950`, debajo en 12 px
   `ink-500` «Ubicada en el mapa» (`mapPin`) y «Ref.: …»; «Predeterminada» es
   `Tag` neutro y solo aparece con varias, separadas por 16 px sin regla.
   Vacía: «Sin dirección registrada.».

El skeleton reproduce los cinco bloques. Sin footer: la X es el único cierre.

### Detalle de cobro en POS (organización)

Igual que «Detalle de venta»: cabecera con mesa, cliente o «Venta directa»,
sin icono; identidad con estado de pago («Pagada», «Pago parcial» o «Sin
pagos», el mismo nombre que en Ventas) y, en una línea (`pos-detail-meta`),
fecha y «Canal · Atendido por»; tarjeta de cliente solo si existe; pestañas
«Productos» y «Pagos» en azul `primary` (con «Devolver» en cada pago cuando
corresponde), paneles con la misma sangría de 16 px (12 px en móvil), y «Resumen de cobro» fijo que no
repite el importe principal: el desglose solo aparece cuando explica una diferencia — Total y
«Pagado neto» solo con pagos registrados que dejan saldo; con propina, su línea (y Total si la
propina se cobró, para explicar «Total pagado con propina»); el importe principal es la franja
`is-band`, que saldada y sin propina queda sola con «Total pagado».
Excepción: el código `PED-…` se muestra como texto
secundario junto al estado para relacionar el detalle con el pedido del listado. Mismo
tamaño que el pedido y hoja inferior en móvil; el modal de registrar cobro
conserva su pantalla completa.

### Detalle del pedido (organización)

Inspirado en la referencia de plataforma logística aprobada: información limpia
y por capas, sin franjas de metadatos.

1. **Identidad**: estado del pedido (`Status`, sin énfasis); debajo, en una
   sola línea (`order-detail-meta`), hora de registro con icono `clock` y
   `OrderAttribution` con icono `users`: «Atendido por …» (salón) · «Cobrado por
   …»; si no caben, los responsables bajan a la siguiente línea. El código del
   pedido no se repite en el detalle.
2. **Tarjeta de contacto** (`order-detail-contact`): `IconTile` `user` en tono
   `teal`, cliente o mesa en 14 px / 700, teléfono debajo y botón secundario
   «Llamar» (`tel:`). Solo si hay cliente o teléfono.
3. **Pestañas** (`Tabs`): «Productos» (azul `primary`, con contador, por
   defecto) y «Seguimiento» (índigo). No hay pestaña «Detalles»: mesa, cliente,
   teléfono y fecha ya están en cabecera, tarjeta e identidad. Los paneles
   inactivos usan `hidden`. Los paneles llevan sangría horizontal de 16 px en
   escritorio y 12 px a ≤600 px para que el contenido se lea dentro de la
   sección de la pestaña (confirmado 2026-11-06). No se añade otra tarjeta ni se
   cambian los radios.
   El «Resumen de cuenta» sigue la regla de Venta: el desglose solo aparece cuando
   explica una diferencia — Subtotal y Delivery solo con delivery; Total y
   «Pagado neto» solo con pagos registrados que dejan saldo — y el importe
   principal en la franja `is-band` a todo el ancho (sola cuando no hay nada que
   desglosar).
4. **Entrega** (`order-detail-context`): dirección, referencia y «Ver
   ubicación» bajo la tarjeta de contacto, solo en pedidos con entrega.
5. **Seguimiento** («Progreso del pedido», `OrderTimeline`): hitos con círculo
   de 32 px con `IconTile` vivo. Combinación de colores como la línea de tiempo
   de Dinely (2026-12-05): todo hito **cumplido** en verde `brand-600`
   (registro, preparación entregada, cuenta cerrada, pago completo, cierre), la
   **cancelación** en rojo `danger-500` y el hito **en curso** con su propio tono
   (preparación según la matriz, pago parcial verde); los pendientes permanecen
   neutros. Antes el registro iba en el naranja de acción y se confundía con el
   rojo de la cancelación. Forma, iconos y tamaños no cambian. La línea es tenue y el hito actual lleva
   contorno de foco visual sin reemplazar su tono. Hitos:
   «Pedido registrado» (hora de alta), estado de preparación actual, «Cuenta
   cerrada» solo en salón (hora de cierre), pago y «Mesa liberada» / «Pedido
   completado» (hora de cierre). Solo horas que el backend registra; el resto
   dice «Estado actual», «Registrado» o «Pendiente».
   La identidad superior conserva el formato compacto: estado, fecha con hora
   e icono `clock`, y atención en otra línea («Salón · Atendido por …»).
   Sin etiquetas adicionales ni columnas; los nombres largos se ajustan sin
   truncarse también desde 390 px. La autoría del cobro se conserva si existe.
6. El resumen de cuenta y las acciones permanecen fijos al pie.

### Datos del pedido manual

El primer paso del pedido manual elige el tipo de atención con las mismas
`Tabs` de los detalles (como Productos | Seguimiento): pista a todo el ancho,
pestañas con icono a la izquierda y su tamaño natural, sin ajustes locales. Los campos se agrupan por proximidad, sin `FormSection`, títulos ni
líneas: «Nombre del cliente», «Teléfono», «Referencia» y «Costo de envío».
En delivery y escritorio (≥900 px) el modal se ensancha a 880 px con dos
paneles: a la izquierda quién y extras; a la derecha «Dirección de entrega»
(`LocationMap hint={false}`, sin ayuda ni etiqueta «Ubicación definida») con el
mapa a la altura del panel. `LocationMap addressError` marca el buscador en rojo
y muestra el mensaje bajo él, como cualquier campo; el mapa se redimensiona
cuando su contenedor cambia de alto (por ejemplo, al aparecer errores). En tablet y móvil es una
sola columna con el mapa bajo la dirección (176 px en móvil). Mostrador y Recojo
conservan el ancho de 580 px con solo Nombre y Teléfono opcionales. Las pestañas
vienen de `manualChannelOptions` (Mostrador | Recojo en local | Delivery) y
Mostrador (icono `store`) es la inicial: la venta por mostrador es el alta más
frecuente del cajero y no pide elegir un mostrador físico. Excepción acotada al
estándar móvil de dos pestañas deslizables: en ≤600 px los tres tipos comparten
una sola fila en partes iguales (`.manual-order-channel`, sin el relleno del
último par) para que Delivery no quede oculto; «Recojo en local» puede ocupar
dos líneas dentro de su área de 44 px.

Marcar o mover el pin guarda el punto (viaja en el alta) y cotiza con las
tarifas del local, las mismas de Concierge: llena «Costo de envío»
(`MoneyInput` con el símbolo de la empresa) y la ayuda del campo dice
«Sugerido para N km» o «Fuera de cobertura (hasta N km)». El costo sigue siendo
editable; si el local no tiene tarifas queda manual sin avisos.

### Comanda de Salón, Pedidos y pedido manual

La tarea a pantalla completa conserva la cabecera marino homologada, con
título y X. El catálogo presenta buscador, categorías del API y acceso explícito
a «Menús y combos». Las categorías usan una sola fila deslizable con el dedo,
sin barra visible; se conserva el desplazamiento nativo y el foco de teclado.
«Todo» y «Menús y combos» preceden a las categorías del API. El
botón persistente «Categorías» abre la lista completa (incluidos menús y combos),
sin depender de descubrir el gesto de deslizar. Elegir una opción cierra esa
lista, limpia la búsqueda y muestra la categoría seleccionada en la tira.
Chips de categoría (2026-12-04, paleta B «azul de la marca»): píldoras de 44 px en
`primary-100` sin borde visible y texto `primary-700`, iguales para todas las categorías
(sin tono por categoría). La seleccionada va en `primary-600` sólido con texto blanco,
sin marca de check; hover con puntero fino pasa el fondo a `primary-200`. El botón
«Categorías» usa el mismo `primary-100`. «Menús y combos» conserva su icono. La lista completa de «Categorías»
mantiene su punto de color estable por UUID.
En móvil los controles tienen áreas táctiles de 44 px; la lista conserva espacio
de lectura también en altura reducida, donde se omite su encabezado auxiliar.

Bajo la cabecera, el contexto de la comanda se presenta como datos con icono de 14 px,
sin separadores «·» ni píldoras (para no confundirse con los chips de categoría):
`mapPin` zona, `users` personas y `user` cliente en Salón; `phone`, `mapPin` dirección y
`note` referencia en delivery. Texto `ink-700` seminegrita; los datos vacíos se omiten.
En móvil (≤600 px) la línea ocupa todo el ancho: el primer dato (zona) queda a la
izquierda y los siguientes (personas, cliente) se alinean a la derecha.

Productos y combos usan tarjetas verticales (2026-12-04, opción D): blancas, borde
`primary-200`, radio de tarjeta y separación de 12 px sobre un azul de la marca entre
`primary-100` y `primary-200` (mezcla 50 %), para que las tarjetas blancas resalten sin
perder identidad. La barra de la carta no lleva título ni icono («Carta del
restaurante» se quitó el 2026-12-04): empieza en el buscador, con fondo `primary-100`, y
la separa del fondo una línea `primary-200`. El pie de la comanda usa `primary-100`. El
botón de quitar (papelera) de los steppers sigue en rojo. La foto propia
ocupa la parte superior a sangre en proporción 4:3 (`object-fit: cover`), con icono del
sistema sobre `primary-100` (`digital-100` en menús) como alternativa, sin imágenes
inventadas. El estado de disponibilidad va como etiqueta flotante sobre la esquina superior izquierda
de la foto en píldora blanca translúcida (`surface-alpha-92`, `blur-4`, borde fino y `--elevation-1`)
con tipografía 11 / 700 (`--font-size-badge`, cifras tabulares) y punto semántico de 6 px:
«Quedan N» disponible con punto `brand-600` y texto `ink-800` sobre borde `line`,
«Quedan N» o «Pocas unidades» en stock bajo con punto `warning-500` y texto `warning-800` sobre borde `warning-200`,
y «Agotado» o «Fuera de horario» con punto `danger-500` y texto `danger-700` sobre borde `danger-200`;
la tarjeta agotada atenúa foto y precio.
Debajo, nombre en seminegrita, descripción de Carta y productos en `ink-500` acotada a
2 líneas (los menús muestran «N elecciones») y un pie con el precio en negrita y la acción.
La rejilla usa columnas de 176 px mínimo en escritorio (tarjetas angostas y verticales, no
cuadradas: unas 5 por fila en una pantalla de 1536 px) y de 160 px desde 900 px (2
columnas en 390–427 px). En escritorio precio y acción van en una fila, como la
referencia: «+ Agregar» y el contador son compactos (36 px de alto, círculos de 28 px) y
un `::after` extiende su área táctil a 44 px; si un precio largo no cabe, la acción baja
alineada a la derecha. En móvil se mantiene la misma estructura: cuando la tarjeta mide
menos de 12,5 rem (2 columnas en 390–427 px), por container query el padding baja a 10 px,
el precio a 14 px y píldora y contador a 32 px (círculos de 24 px, texto 12 px), sin
apilar; el área táctil sigue en 44 px. Las
tarjetas de una misma fila comparten altura y el pie queda alineado abajo.
La cantidad se acota a las existencias informadas por la carta (`remaining`: porciones
del día o inventario físico) más lo ya reservado por el pedido guardado que se edita;
los productos sin control no tienen tope. Al intentar superar ese tope con el + de la
carta o de la línea, la cantidad no cambia y se abre el aviso global de validación
(`FeedbackProvider`, tono `info`, que no cierra la comanda): «Cantidad no disponible ·
La cantidad excede las existencias: solo quedan N unidades de {producto}». Al llegar al
tope, la línea muestra «Máximo disponible: N» en `warning-800`. El backend vuelve a
validar al guardar y responde con el mismo criterio («La cantidad excede las existencias:
solo quedan N porciones/unidades de {producto}»; «{producto} está agotado por hoy» si
se agotó manualmente).
El botón de ojo (44 px) abre un detalle de solo lectura alineado al estándar
de detalles (`DetailHero`, `SummaryTiles`, `DetailFacts` y secciones con
`modal-section-title modal-section-rule` sobre cuerpo `cloud-50` y tarjetas
blancas `radius-card`) desde la esquina superior derecha de la foto en platos,
menús y combos. La disponibilidad ocupa la esquina izquierda. El modal
(`size="md"`, cabecera «Detalle del producto» o «Detalle del menú», sin pie de
acciones) presenta cada dato una sola vez, sin redundancias: (1) tarjeta de
identidad con miniatura cuadrada proporcional (`112 px`, `88 px` en móvil —foto
real o marcador «Sin foto»—) junto a `DetailHero` (nombre, `Status` real de
disponibilidad y `Tag` «Recomendado» cuando aplica) y la descripción completa;
(2) `SummaryTiles` con los tres indicadores clave (en platos: precio, categoría
y preparación; en combos: precio base, partes y opciones); (3) nota operativa
del día si existe (`modal-detail-notes`); (4) tarjeta «Información del
producto» con `DetailFacts` (tiempo estimado, alérgenos y horario de venta solo
cuando tiene restricción; en combos, solo si tiene horario de venta); y (5)
tarjeta «Opciones al pedir» o «Qué incluye» con bloques estructurados por
grupo, `IconTile`, regla en `Tag` y filas con cantidades incluidas,
existencias/tope cuando aplica, disponibilidad y recargos (o «Incluido»). La X
es el único cierre y la comanda conserva su borrador.
Acción de la tarjeta (2026-12-04, reemplaza la regla del único +): el plato simple
muestra la píldora primaria «+ Agregar». Cuando ya tiene su línea simple en la comanda,
la píldora pasa a `NumberStepper appearance="soft"` con la cantidad de esa línea
(disminuir, cantidad, aumentar; en una unidad, disminuir pasa a Quitar), sincronizado
con el del resumen. Aumentar desde la tarjeta valida existencias igual que «+ Agregar»;
agotado o fuera de horario bloquea aumentar y deja reducir o quitar. Los platos con
opciones muestran «Elegir» (`primary-100`) y los menús «Elegir» en `digital-100`, con un
contador blanco de lo ya pedido; nunca restan desde la carta porque cada combinación es
una línea distinta.
El + de la carta y del resumen queda deshabilitado al alcanzar el máximo real,
o cuando el producto pasa a Agotado o Fuera de horario. La carta visible y los
productos seleccionados se refrescan cada 10 segundos, sin consultar en segundo
plano. Los seleccionados se consultan en lotes de hasta 100 UUID, aunque se cambie
de filtro o categoría. Al volver a la ventana se refresca la disponibilidad.
Mientras se verifica un producto seleccionado, o si falla la consulta, se bloquea
el aumento y se conserva la opción de disminuir o quitar; el error ofrece Reintentar.
La cantidad y las notas nunca se borran al recibir un cambio de disponibilidad.
El máximo de existencias sigue
incluyendo las unidades ya reservadas al editar. Los cambios de cantidad se validan
sobre el borrador más reciente para impedir superar el tope con clics rápidos o
con varias líneas del mismo producto. Las existencias fraccionarias no se redondean
hacia arriba para vender unidades completas; sin control no se inventa un máximo.
Línea del resumen (2026-12-04): foto de 64 px, nombre, importe de la línea y, en
platos simples, «Nota» justo debajo del importe con su icono alineado al texto, para que
el bloque quede simétrico junto al contador, con 12 px arriba y abajo entre líneas. Nombre,
importe y «Nota» (enlace de 20 px de alto con área táctil de 44 px, separados 2 px) caben
dentro de la altura de la foto de 64 px. No se muestra el precio c/u. En platos con
opciones y menús, «Cambiar» y «Nota» siguen debajo del bloque de elecciones que editan.
La cápsula del resumen conserva el fondo neutro y el número centrado: disminuir lleva círculo
blanco y aumentar círculo azul operativo con icono blanco. Los círculos visibles
son de 32 px dentro de áreas táctiles de 44 px, tanto en la carta como en el resumen.
Quitar conserva el acento destructivo y los controles bloqueados usan tonos neutros.
Un producto agotado impide agregar pero permite reducir lo ya seleccionado.
Los combos conservan su configuración de opciones, sin restar elecciones
distintas como si fueran un producto simple. Los estados de disponibilidad no cambian.

Platos con opciones (2026-11-05): si el producto tiene «Opciones al pedir»
(`hasModifiers`), la carta muestra «Elegir» en lugar de «+ Agregar» y tocarlo abre la misma hoja
que los menús (`ProductOptionsConfigurator`, clases `cmd-combo-*`): grupos con
«Elige 1», «Elige 1 a 3» u «Opcional, hasta N», chip de progreso («Listo» en verde)
y precio «+ S/ 3.00» o «Incluido». Toda opción elegida, en «Elige 1» o en varias,
muestra el mismo check del medio de pago y del editor de roles: círculo `primary-600`
con check blanco (sin elegir, aro `line-strong`). La descripción del plato se
muestra como texto plano (`plainText`), nunca con etiquetas del editor. El pie suma los recargos en vivo («Total del plato») y el botón
«Agregar» no se bloquea: si falta un grupo obligatorio, baja hasta él y lo marca
en rojo («Elige una opción de Acompañamiento para continuar»). Cada combinación
distinta es su propia línea en el resumen, con las opciones debajo y «Cambiar» para
reabrir la hoja; la misma combinación suma cantidad. La nota y la cantidad siguen
en la línea del resumen. Editar un pedido conserva sus opciones (se reenvían con
cada guardado porque el API vuelve a valorizar cada plato). El check de los menús
y combos pasa también a circular.
La composición conserva blanco (`surface`) para lectura, cápsulas gris frío
(`cloud-100`) para cantidades e azul tenue (`primary-50`) en el pie y la barra
de subtotal. El importe y el + usan azul; los iconos alternativos usan
`primary-100`/`primary-700` para productos y `digital-100`/`digital-700` para combos.
Las categorías tienen cuatro acentos de navegación de la paleta: azul
(`primary-100`/`primary-700`), celeste (`sky-100`/`sky-800`), violeta
(`digital-100`/`digital-700`) y petróleo (`teal-100`/`teal-700`). Se asignan
establemente por ID, no por nombre ni orden del API; las familias pueden repetirse.
«Todo» usa azul y «Menús y combos» violeta. La opción seleccionada no invierte a
relleno sólido: toma el tinte un paso más marcado de su familia (`primary-200`,
`sky-200`, `digital-200`, `teal-200`) con texto oscuro de la familia (`primary-800`,
`sky-800`, `digital-700`, `teal-700`) y el check blanco dentro de una insignia circular
sólida de 18 px en ese mismo color oscuro (`cmd-chip-check`), además de `aria-pressed`;
la lista completa repite el acento mediante un punto y la selección con check.
Estos colores identifican navegación, no estados del negocio. Todos los pares
de texto/fondo cumplen contraste AA de 4.5:1. Las cantidades
usan cápsulas gris tenue sin borde ni separadores interiores y mantienen 44 px
por botón. No se cambia la matriz de colores semánticos de disponibilidad.
Carga, error recuperable y vacío permanecen explícitos.
Escritorio conserva catálogo y resumen lateral; móvil mantiene el catálogo
completo, barra inferior con importe y «Ver comanda», y resumen en hoja.
«Ver comanda» usa `radius-pill` en móvil, icono lineal `shoppingBag` y altura mínima de 48 px,
conservando importe y contador visibles; no cambia su acción de abrir el resumen.
La hoja móvil se pliega mediante el chevron hacia abajo de 24 px dentro de un
control circular de 44 px, fondo `primary-100`, sin borde y color `primary-700`,
sin sombra
ni cambio de color al hover. Su nombre accesible es «Volver a la carta»;
no guarda, descarta ni cierra la comanda y conserva productos y notas.
La cabecera marino queda por encima del scrim móvil: conserva título y X
blancos, sin oscurecerse al abrir la hoja. El scrim atenúa únicamente el fondo
operativo y mantiene el cierre de la hoja al tocar fuera de ella.
El resumen conserva la misma composición: foto, nombre/precio juntos y cantidad
a la derecha; en el panel lateral estrecho la cantidad baja sin comprimir el dato.
Las imágenes del borrador son solo presentación y no se envían al API. Las
líneas históricas sin imagen muestran el icono de su tipo; no se consultan fotos por línea.
La carta se desplaza sin barra visible. En desktop (>900 px) el resumen lateral
muestra su barra fina (`scrollbar-width: thin`, `ink-400-alpha-40`) cuando hay
más líneas de las que caben, para indicar que hay más productos; en la hoja
móvil (≤900 px) el resumen se desplaza sin barra visible. Esta excepción local no
oculta las barras de otros módulos ni de la lista completa de categorías.
La revisión precede al guardado/envío desde la hoja; la barra no envía directamente.
La única acción es «Enviar a cocina»: persiste el pedido, activa su atención,
reserva las cantidades de inventario según el flujo vigente y cierra la comanda.
«Guardar comanda» (pedido Nuevo sin enviar) se quitó el 2026-12-04: después de
enviar se puede seguir pidiendo con «Agregar y enviar a cocina», así que guardar
sin enviar solo agregaba una decisión y el riesgo de que cocina no viera el pedido.
Enviar usa el azul sólido y el avión de envío `send`. El pie pone en una sola fila
(`.cmd-checkout`) «Total» con el monto al costado, a la izquierda, ambos a 22 px
(etiqueta `ink-800` seminegrita, monto `primary-700` negrita), y el botón a la
derecha con su ancho natural (si no cabe junto al total, baja a su propia línea); en delivery el desglose de
Subtotal y Envío va encima, en su propia línea. En móvil el botón usa `radius-pill`,
con altura táctil mínima de 44 px; escritorio conserva su geometría.
Al guardar una comanda solo ese botón
muestra «Guardando…», sin presentar «Enviando…» en la otra acción. Ambas acciones
se bloquean durante la petición. Los avisos dicen «Comanda guardada» (sin enviar
a cocina) o «Comanda enviada», según la acción, sin cambiar los estados del API.
En móvil los botones del resumen ocupan filas completas cuando sus etiquetas no
caben juntas; no se recortan los verbos ni se oculta el envío detrás del contenido.
No se abren resumen ni teclado al agregar un producto. No se cambian precios,
permisos ni el contrato de envío a cocina.

### Salón (tablero de mesas)

Las zonas se filtran con la misma tira de chips en píldora de las categorías de la
Comanda (`cmd-chips`/`cmd-chip`): una fila deslizable sin barra visible, «Todas»
primero, chips de 44 px. Desde 2026-12-04 la Comanda usa chips con contorno, pero las
zonas conservan (en `salon.css`, bajo `.salon-zones`) la selección tenue (`primary-200`, texto
`primary-800` e insignia de check `cmd-chip-check`, con `aria-pressed`); las demás conservan
`primary-100`/`primary-700`. Todas
las zonas usan azul: los acentos celeste, violeta y petróleo de las categorías ya
significan estados en esta pantalla. En móvil (≤600 px) la búsqueda se desplaza con la
página y la tira de zonas queda fija bajo la barra superior (`top` igual a su altura),
con fondo `cloud-50` a ancho completo y `scroll-padding` para que el primer chip
conserve el margen lateral; escritorio conserva búsqueda y zonas en la misma tarjeta.

Las mesas se muestran en orden natural por nombre (01, 02… 10), en «Todas» y en
cada zona; el API las agrupa por zona, lo que sin encabezados parecía desordenado.

Desde el inicio de una reserva vigente, a la espera del cliente, la cabecera dice
«Reserva 20:30» (hora en la zona del local) con `Status blue` suave «Reservada»
(misma semántica de Confirmada). El nombre de quien reservó va **bajo la mesa**
(opción 3, 2026-11-28: en la cabecera se recortaba junto al estado): calendario
`primary-700` y nombre en una línea (`salon-table-guest`, 13 px bold `ink-950`,
mayúscula inicial con `text-transform:capitalize`, sin «Reserva de», nombre
completo en `title`), pegado a la cuenta regresiva (`salon-table-wait`, 2 px).
El casetón de toda mesa con reserva (`has-guest`) crece 20 px (160 px; 124 px en móvil) y usa una
columna `minmax(0,1fr)` para que un nombre largo termine en «…» sin desbordar.
El pie dice «Esperando al cliente»; en móvil (≤600 px), «En espera», para no
partirse en dos líneas. No permite abrir una comanda ni cuenta como libre, pero
no lleva el velo de deshabilitada (`.salon-table.awaiting:disabled{opacity:1}`)
para que la espera se lea.

**Tolerancia de llegada (opción D, 2026-11-28):** mientras espera al cliente
(`awaiting`), el plato es hueco (`is-awaiting`: superficie blanca, número
`primary-700`, borde interior `primary-200`) dentro de un anillo SVG de 104 px
(80 px en móvil) que se vacía con la tolerancia configurada (`toleranceMinutes`
del plano): pista `primary-100`, avance `primary-600`. Bajo el plato,
«Tolerancia 12:34» en cuenta regresiva (`m:ss`, `h:mm:ss` si pasa de una hora,
cifras tabulares). Los últimos 3 minutos el anillo pasa a `warning-500` y la
cifra a `warning-800`; nunca rojo. El disco del pie es `primary-100` con icono
`tables`. Al llegar a cero, el API ya
no envía la reserva y la mesa vuelve a «Libre» (la tarjeta pide el plano al
vencer); el barrido la marca «No asistió», avisa al equipo y retiene la garantía
si la hubo. Antes de su hora, la reserva no aparece en el plano.

«Ubicar en mesa» en Reservas habilita abrir la comanda con el nombre precargado;
sin cuenta todavía, usa el `Status sky` existente «En mesa». Ya sentada (2026-11-28),
la cabecera muestra la zona como las demás mesas y quien reservó **mantiene su
posición bajo el plato** (`salon-table-guest`, sin icono: el distintivo del plato
ya marca la reserva), sobre el mozo, el origen QR o la capacidad. Con o sin
cuenta, el plato lleno conserva un distintivo de calendario
(`salon-table-reserved`, 26 px, `primary-700`, icono blanco) en su esquina
inferior derecha; si la cuenta llegó por QR, el calendario pasa a la izquierda y
el de WhatsApp queda a la derecha. Con cuenta abierta, mantiene su estado de
pedido y el nombre de la reserva. Al completar el cierre, las entregas y el pago
de esa cuenta, la reserva pasa a «Asistió» y la mesa queda libre, incluso antes
de terminar el horario reservado.

Las tarjetas de mesa son un **plano de mesa** y tienen la misma altura por fila
de la grilla, con **como máximo cuatro por fila** (dos en móvil). De arriba abajo:

- **Quién o dónde:** el cliente o la familia del pedido; sin nombre, la zona; si
  tampoco hay zona, la capacidad. No se repite «Mesa 1»: el plato ya identifica la
  mesa. A la derecha, en la misma línea, el `Status` suave de la matriz (`emphasis`,
  13 px; sin `solid` desde 2026-11-25). Si no caben (tarjeta angosta o estado largo como «Por
  entregar»), el estado baja a la línea siguiente: nunca recorta el nombre por
  debajo de 96 px.
- **El plato** (`salon-table-plate`, 88 px; 64 px en móvil) sobre un escenario
  (`salon-table-stage`) de 140 px de alto (104 px en móvil)
  muestra el nombre de la mesa sin el prefijo «Mesa». Su tamaño sigue al largo:
  hasta 3 caracteres grande, hasta 6 mediano y, si es más largo, pequeño en dos
  líneas como máximo. **Ocupada:** plato lleno `primary-600` con texto blanco y
  sombra azul suave (`--elevation-primary-soft`: `0 10px 22px` de `primary-600`
  al 16 %) sobre un casetón
  apenas teñido (`primary-100` al 50 %) con filete azul tenue. **Libre:** plato
  vacío punteado en azul (`primary-600` al 50 % sobre `line-strong`) y cifra
  azul-gris sobre el casetón hundido en `cloud-50` teñido igual. La diferencia se
  ve sin leer; el único color pleno de la tarjeta ocupada es su plato, según
  «Equilibrio por pantalla» (2026-11-05).
- **Bajo el plato** (`salon-table-caption`, 12 px seminegrita `ink-600`): «Mozo:
  Nombre Apellido» (nombre y primer apellido; el completo en `title`, «Mozo: sin
  asignar» si falta); si está libre, la capacidad («5 personas»).
- **Pedido QR por WhatsApp** (canal `whatsapp`): un distintivo redondo
  `navigation-900` con el icono `whatsapp` sobre el plato y, bajo el plato,
  «Pedido por QR» con el icono mientras no tenga mozo asignado. Al enviar la
  comanda a cocina, muestra «Mozo: Nombre Apellido» del responsable registrado
  por la API; el distintivo sobre el plato conserva el origen QR.
- **Tiempo ocupada** (opción B, 2026-11-28): reloj `clock` de 14 px y «24 min» en
  la esquina superior derecha del casetón (`salon-table-elapsed`, absoluto a 8 px
  arriba y 10 px a la derecha, 12 px `ink-500`, cifras tabulares). Cuenta desde que
  se guardó la primera comanda de la mesa, no desde la reserva ni desde que se sentó.
  Ya no va bajo el importe. En móvil (≤600 px) el casetón es angosto: con tiempo
  visible (`has-time`) el plato baja 20 px (`padding-top`) y el casetón crece lo
  mismo para que el reloj no toque el plato.
- **Pie sin banda:** el importe (`ink-950`, 22 px, cifras tabulares), o bien «Abrir mesa» en azul profundo (`primary-700` al 50 % sobre
  `navigation-900`). A la derecha, un botón redondo de 44 px: **macizo en la
  libre** (mismo azul profundo con icono blanco desde el reposo, que se aviva en
  `primary-700` al pasar el cursor) y **neutro en la ocupada** (`cloud-100` con
  icono `navigation-900`, comanda `orders`), para que el plato siga siendo el único
  círculo vivo de la mesa ocupada.
  El tiempo solo aparece si la hora de apertura es válida; con más de un día pasa
  a `warning-800`.

La tarjeta usa `radius-card` y lleva el acento «Cobalto» aprobado en vivo
(2026-11-13): borde teñido (`primary-600` al 17.5 % sobre `line`, que aviva al
27.5 % al pasar el cursor) y `--elevation-1` como único apoyo (subiendo a
`--elevation-3` al pasar el cursor): ni bandas ni filetes superiores ni
flotantes ni doble borde.

Sin rojo, sin verde fuera del `Status`, sin bandas superiores ni pseudo-elementos
decorativos. «Libre» usa el tono neutro compartido `gray` (aprobado 2026-12-11); los estados de
pedido conservan sus mapeos. «Cobrado por» queda en el detalle de la mesa. El skeleton reproduce
cabecera, plato y pie.

El resumen es un tablero de cuatro tarjetas iguales (`dl.salon-overview-stats`:
Mesas, Libres, Ocupadas y Consumo abierto) con el mismo borde `line`, `radius-card`
y `--elevation-1` que el resto de paneles, separadas por un hueco de `space-3`: el
ritmo de una app, no una banda apretada. Cada tarjeta pone su `IconTile` `vivid`
de 32 px junto a la cifra de 22 px / 800 con cifras tabulares —misma fila,
centrados— y el rótulo de 12 px / 600 debajo, alineado al eje izquierdo («Libres» en
`navigation-900`, el tono de «Abrir mesa»; «Ocupadas» en `primary-700`, el del
plato). Los tiles llevan la paleta compartida: `navy` para Mesas, `brand` (indicador
positivo de disponibilidad, independiente del estado gris «Libre») para Libres, `primary` para Ocupadas y `sky` para Consumo abierto (cuenta
abierta). La cifra nunca se parte y remonta suave al refrescarse (polling de 10 s);
es el único movimiento del salón y se apaga con `prefers-reduced-motion`.
En móvil (≤600 px) el tablero pasa a 2×2 con hueco de `space-2`; las tarjetas
conservan su icono.

### Ticket de pago para el comensal

Tras confirmar el cobro y cerrar el aviso global se abre el PDF real del ticket.
Formato de rollo de 80 mm, área útil de 70 mm, negro sobre blanco. Regla
(2026-11-04): el ticket sigue sección por sección a la representación impresa
de la boleta y lo que la boleta o factura no imprime, el ticket tampoco.
Nombre comercial, razón social, RUC y dirección; línea; «TICKET DE VENTA» (o
«PRECUENTA») y el código `PED-` en negrita; línea; «Fecha de emisión» sin hora y
el cliente si existe; línea; una fila por producto «cantidad x nombre» con su
importe y el delivery como una fila más («1 x Delivery»); línea; TOTAL. Sin
mesa, mozo, opciones del producto, propina, medios de pago ni «Gracias por su
visita». El bloque fiscal de la boleta (valor de venta, IGV, importe en letras,
QR y leyendas) se reemplaza por «No es un comprobante fiscal». Excepciones que
evitan confusiones: un pago parcial muestra «Pagado», «Saldo pendiente» y «PAGO
PARCIAL» (nunca parece cuenta pagada) y la precuenta conserva la propina
sugerida y «CUENTA POR PAGAR». El título nunca dice «electrónico» ni lleva
serie-correlativo: en Perú «ticket» es también un comprobante de pago, así que
no inventa serie, impuesto, QR tributario ni aprobación SUNAT. El modal se
titula «Ticket de venta».
Nota de venta (2026-12-04): en un cobro, el visor ofrece `Tabs` «Ticket» /
«Nota de venta» (la precuenta no muestra el selector). La nota sigue el formato
de una nota térmica, en letra monoespaciada (`courier`). Con logo, el logo
reemplaza al nombre comercial; sin logo, el nombre encabeza. Luego van razón
social, RUC y dirección; «NOTA DE VENTA» y el código `PED-…`; fecha y hora de
emisión, tipo de atención; cliente, documento (DNI/RUC/CE), dirección, teléfono,
referencia, mesa y mozo, solo si tienen dato; tabla PRODUCTO / CANT. / P.U. /
IMPORTE; OP. GRAVADA e IGV con la tasa vigente del perfil fiscal (incluido el
IGV reducido), COSTO DELIVERY e IMPORTE A PAGAR; «SON: …» en letras y FORMA DE
PAGO, una línea por método. El API la alimenta con `receiptSummary`. Sigue
siendo no fiscal: no lleva serie-correlativo ni QR.
Formato térmico exacto (2026-12-04): una sola letra de 8 pt (solo el nombre
comercial sin logo destaca); separadores impresos con caracteres, «=====» bajo
el encabezado y «-----» entre secciones, nunca líneas continuas; «NOTA DE VENTA»
y el código sin negrita; fecha `02-12-2026 10:59 PM`; «Mozo» en tipo oración;
columnas PRODUCTO / CANT / P.U / IMPORTE con el producto en mayúsculas y la
cantidad con dos decimales (`1.00`); «OP.GRAVADA:», «IGV 10.5%:» e IMPORTE A
PAGAR sin resaltar; línea en blanco antes de «SON: …»; «FORMA DE PAGO» centrada
dentro de su separador y «PAGO CON EFECTIVO: S/30.00» en la misma línea. Sin pie
final: termina en la forma de pago (con pago parcial añade pagado, saldo y
«PAGO PARCIAL»).
La previsualización usa `PdfViewer`, con el visor oficial completo de Mozilla
PDF.js alojado en el mismo origen. No depende del visor nativo ni cambia a papel
HTML en Android. La zona del visor utiliza controles y superficies gris oscuro,
iconos/texto claros y hoja blanca, siguiendo la referencia de visor PDF aprobada.
La cabecera mantiene el diseño de FudIA. Los tokens `pdf-viewer-*` centralizan
este tema de documento. «Imprimir» y «Descargar PDF» permanecen visibles dentro
del visor, también en móvil. Conserva skeleton,
error explícito, reintento, X y controles de 44 px. El formato del PDF no cambia.
La ayuda móvil explica «Todas las impresoras» cuando corresponda y ofrece
descargar si el sistema no permite imprimir. No garantiza compatibilidad con
todas las impresoras. El diálogo de selección pertenece al sistema operativo.

### Resumen de cierre e informe de caja

El cierre presenta identidad del turno y tres importes destacados, seguido de
secciones desplegables para productos, cobros, egresos, otros ingresos y arqueo.
Cada línea conserva fecha, cantidad, precio y responsable; no se resume perdiendo
filas. Se reutilizan Modal, botones, tabla y tokens globales. A 390 px los datos
de identidad/importes se apilan y las tablas tienen scroll horizontal controlado;
las acciones mantienen 44 px. El cierre ciego conserva el conteo sin revelar
importes y presenta el informe después de confirmar.

Formularios de Caja con piezas de Dinely (aprobado 2026-12-05; reemplaza la
composición del 2026-11-25 con franja azul sólida). Aplica a Registrar caja,
Abrir turno, Registrar ingreso, Registrar gasto, Operaciones de caja y Cerrar
turno:

- Sin `FormSection`: los campos se agrupan por proximidad. La introducción
  (`cash-dialog-intro`) es un subtítulo gris 12 px `ink-400`, sin fondo.
- Montos (Fondo inicial, Monto, Efectivo contado) con `MoneyInput` y la clase
  `cash-amount`: 52 px de alto, símbolo de la empresa (`useSettings`) en 18 px y
  cifra en `font-display` 28 px / 800, el mismo campo de «Efectivo recibido» del
  cobro.
- Opciones excluyentes del formulario con el grupo segmentado de Dinely
  (`cash-segmented`, radios nativos): un borde común `line`, radio de control,
  divisores finos, 44 px de alto, texto 12 px / 600 y la opción elegida en
  `primary-600` con texto blanco; hover `primary-50`. Se usa en «Conteo de
  efectivo» (Monto total / Por denominaciones) y en el tipo de operación (Retiro /
  Depósito / Transferencia), con etiqueta visible `cash-field-label` 12 px / 600.
- Cerrar turno (cierre normal): resumen breve `cash-close-summary` como recibo:
  ficha con borde, filas etiqueta `ink-500` / valor 600 (Fondo inicial; Ingresos
  «+» en `brand-700`; Egresos «−» en `danger-600`) y «Efectivo esperado» bajo una
  línea punteada, con etiqueta 12 px / 700 en mayúsculas `ink-300` y cifra
  `font-display` 28 px / 800 `ink-950` (22 px en móvil). La franja del informe
  de arriba deja solo «Cobrado en el turno»
  (`CashReportContent showCashAmounts={false}`). El cierre ciego no muestra
  importes (solo «Cierre ciego activo»).
- «Diferencia» es una fila entre líneas finas: etiqueta `ink-400` a la izquierda
  y, a la derecha, `Status` (Caja cuadrada `green`, Sobrante `blue`, Faltante
  `red`) junto a la cifra 16 px / 800 `ink-950`. «Observación» va sin título de
  sección. El aviso final es una banda `warning-100` con texto e icono
  `warning-600`. El pie es blanco.

El modal de cierre limita su altura al viewport dinámico, incluidos los márgenes
del fondo. Cabecera y pie con «Cerrar turno» siempre permanecen visibles;
solo el contenido se desplaza, con barra visible cuando hay desborde. No envía
al pulsar Enter desde los campos de conteo; la observación conserva saltos de
línea y la acción requiere activar explícitamente su botón.

El informe PDF usa el logo propio de Fudia, los colores del sistema y A4
horizontal con márgenes, texto seleccionable, cabeceras repetidas y numeración.
Los nombres largos se envuelven sin recortar filas.
La vista previa reutiliza `PdfViewer` en todas las pantallas. Permite imprimir,
descargar y alternar al detalle HTML del informe sin depender del visor nativo.

### Layout general

- Sidebar: Control, Operación, Carta y producción, Abastecimiento y Configuración.
- El catálogo general se denomina «Carta y productos» y usa el icono de
  cubiertos. «Menús y combos» identifica únicamente productos compuestos;
  «Almuerzo» no se usa como módulo porque excluiría desayuno, cena y otros
  momentos de venta. Los iconos representan el dominio de cada opción y el
  icono de tres líneas se reserva para abrir o cerrar la navegación.
- Topbar compacta; empresa, local y usuario aparecen una sola vez.
- La empresa activa se muestra junto al icono de navegación, sin depender del
  rol. El botón de contexto muestra únicamente el local activo, también para
  Plataforma; el rol permanece debajo del usuario. El administrador de
  plataforma conserva la selección de empresa dentro del popover.
- El selector de empresa/local usa un popover compacto con cabecera y cierre X neutro y redondo,
  campos `FormField`/`Select` y acción «Aplicar» azul `primary-600`; no emplea
  un botón verde propio. Etiquetas en caja normal, espaciado de 16 px y altura
  única de control. Su carga, error, vacío y adaptación móvil se especifican
  en `03_LAYOUTS.md`.
- Dashboard (portada Dinely, 2026-12-05): accesos rápidos, destacados con foto, indicadores del periodo con el saldo en vivo «Por cobrar», ventas con medios de pago, pedidos recientes con «Ahora mismo» y ventas por categoría y por canal; cada dato una sola vez (ver «Directorios maestros»).
  El periodo del Dashboard es, desde el 2026-12-05, un menú en la cabecera (botón «Hoy» de Dinely; ver «Portada Dinely»), no una fila de pestañas. Regla general: toda pestaña activa lleva ese subrayado; las píldoras de filtro (`filter-pill`) no son pestañas y conservan su forma.
- Una pantalla de gestión no repite el mismo dato en varios lugares. Si el total
  ya aparece en el tab y el rango en la paginación, no se añaden tarjetas de
  resumen que lo repitan.
- No se muestran métricas acotadas a la página visible («visibles en esta
  página», «inactivos en esta página»): describen lo que el usuario ya ve o
  inducen conclusiones falsas sobre el total. Un KPI debe ser global y accionable.
- Gestión: título, acciones, filtros, listado, paginación y detalle.
- En móvil, tablas pasan a tarjetas o usan scroll controlado.
- Los productos pueden llevar una imagen opcional (foto del plato, bebida,
  etc.). La imagen se sube después de crear el producto; al editar, se puede
  cambiar o quitar. Acepta PNG, JPEG y WebP hasta 5 MB. Se almacena en
  `/uploads/products/{id}.{ext}` y se sirve desde el backend.
- La imagen abre el formulario de producto junto a la identidad comercial: un
  cuadro 1:1 de 176 px a la izquierda y, a su derecha, Nombre, Precio,
  Categoría y Destino de atención. En el DOM los campos van primero (el nombre
  conserva el foco inicial); el cuadro se ubica a la izquierda por grid.
  El cuadro siempre conserva el borde punteado (`--line-strong`) para indicar
  que acepta arrastrar un archivo. Sin imagen, fondo `cloud-25`, icono `upload`
  en círculo `primary-100` (`ImageDropTile`), «Arrastra tu foto aquí»
  y «JPEG, PNG o WebP · 5 MB»; en táctil (`hover: none`) dice «Toca para elegir
  una foto». Con imagen, fondo `surface`, 6 px de margen interno y la foto con
  `object-fit: cover` dentro del marco punteado. Para quitarla, una X circular
  (`ImageRemoveButton`) montada sobre la esquina superior derecha; no hay botones
  «Cambiar» ni papelera debajo. Todo el cuadro abre el selector y también acepta arrastrar y soltar un
  archivo (con la misma validación). Mientras se arrastra, el borde pasa a
  `primary-600` punteado sobre `primary-50`. En móvil (≤600 px) el cuadro de 176 px se
  centra arriba del formulario y los campos ocupan el ancho completo debajo.
- El formulario de producto incluye campos opcionales: tiempo de
  preparación (minutos), alérgenos (tags seleccionables), «Recomendar en la
  carta digital» (switch; el campo interno es `featured`) y precio de costo.
  Recomendar solo tiene efecto frente al comensal: la carta del QR (Fudia
  Concierge por WhatsApp) recibe `recommended`, lista esos productos primero
  y los presenta como «Recomendados de la casa». POS y Comanda no lo usan ni
  reordenan productos o combos: el personal ubica cada producto por posición
  fija (categoría y nombre). Ninguno es obligatorio; el operador puede
  registrar un producto solo con nombre, precio y categoría.
- Producto separa `productType` (`prepared` o `retail`) de categoría y
  `quantityControl`. La categoría sigue siendo comercial y puede mezclar, por
  ejemplo, una limonada preparada y una gaseosa de reventa dentro de Bebidas.
  Los productos creados desde Carta y productos nacen como `prepared`; el
  atajo Inventario > Nuevo producto vendible clasifica automáticamente como
  `retail` sin pedir un paso adicional al usuario. El tipo no se repite como
  un campo de solo lectura porque ya está expresado por la opción seleccionada.
  El alta rápida sí exige categoría y muestra todas las categorías activas.
- Carta › Producto también exige categoría: no existe la opción «Sin
  categoría». El selector parte de «Selecciona una categoría» (vacío, como
  Gastos y Compras) y, al guardar sin elegir, muestra «Selecciona una
  categoría.» bajo el campo con `aria-invalid`. Una categoría inactiva solo se
  lista para el producto que ya la usa. Si hay una única categoría activa
  (empresa nueva con «General»), el alta la deja preseleccionada. El backend
  repite la validación (`category_required`, `invalid_category`). La tabla de
  productos conserva «Sin categoría» solo como lectura de productos históricos.
- La categoría pide solo **nombre y orden**: no pregunta «Disponible para».
  Su uso (`productScope`) se deduce del formulario de origen (Carta →
  `prepared`; Compras o Inventario → `retail`) y el backend lo amplía a `both`
  cuando recibe un producto del otro tipo, sin bloquear ni ocultar. Los
  selectores de categoría de Carta y Compras muestran todas las categorías
  activas. La ruta de atención no depende de la categoría: la decide el
  «Destino de atención» del producto (Cocina, Barra o «Sin preparación (lo
  entrega el mozo)», sin texto de ayuda bajo el selector porque la etiqueta
  ya lo explica, y un aviso `warning` no bloqueante si el producto tiene
  receta o tiempo de preparación; esta
  última entra al pedido como «Por entregar»). Como nadie elige el uso, Carta ›
  Categorías no lo muestra ni lo filtra en ningún plan: la tabla presenta
  categoría, orden, productos, estado y acciones.
- El registro y la edición de producto usan un formulario con información adicional
  desplegable. La cabecera y el footer con «Cancelar» y «Guardar» permanecen
  visibles; solo los campos tienen desplazamiento, también en móvil desde 390 px.
  El envío requiere activar explícitamente «Guardar» mediante clic, toque o teclado
  con el botón enfocado. Enter desde los campos no guarda el producto y conserva
  su función en la descripción y los selectores. Una sola solicitud puede estar
  en curso, incluida la validación previa; ante un error se permite corregir y reintentar.

- «Disponibilidad» pertenece a «Carta y producción» e incluye platos, bebidas,
  productos, menús y combos del local activo. La disponibilidad cotidiana no
  se modifica dentro del wizard. Su composición operativa usa cinco columnas
  compartidas por cabecera y filas: Producto, Disponibilidad, Cupo de hoy,
  Unidades de hoy y Acciones. La identidad del producto muestra solo foto o
  icono (48 px) y nombre (16 px/700): la categoría ya se filtra en la barra y
  el control se lee en Cupo de hoy, así que no se repiten bajo el nombre. La cabecera azul `primary-600` usa etiquetas de 14 px/600 en caja
  normal e iconos semánticos. Esta escala es propia del listado operativo,
  no redefine las tablas de gestión. `dish`, `cookingPot`, `stock`, `gauge`,
  `calendar` y `clock` proceden del set compartido.
  Unidades de hoy reúne Vendidas (14 px/400) y Restantes (16 px/700) con
  etiquetas de 12 px y cifras tabulares. Inventario conserva hasta tres
  decimales y su unidad; un saldo nulo muestra «Sin dato», nunca cero.
  El origen de inventario se explica en el lugar del cupo: «Desde Inventario»
  y «Se actualiza con las entradas y ventas». Sin control ocupa el espacio
  conjunto de cupo y balance con «Sin límite», sin explicación redundante;
  la disponibilidad derivada indica su cálculo automático sin inventar
  cantidades ni repetir guiones. `Status` conserva sus tonos: Disponible
  verde, Pocas unidades ámbar, Agotado y Fuera de horario gris, siempre tenues.
  Las aclaraciones «Agotado manualmente» y «Calculado automáticamente» solo
  aparecen cuando aportan contexto. Los avisos de horario, componentes, cupo
  o stock agotado son una píldora en la misma línea del `Status`, con su
  misma altura y radio: `warning-50`, icono `info` y texto `warning` 12 px/600,
  sin salto de línea. El texto es una acción corta de 2–4 palabras («Sube el
  cupo», «Registra una entrada», «Revisa el horario», «Falta un componente»)
  para que estado y aviso formen un par simétrico. Conservan color aunque se
  repitan porque indican cómo volver a vender. Las aclaraciones van debajo.
  La barra contiene búsqueda y categoría remota; en solo lectura añade el
  indicador con candado. La fecha operativa usa `calendar` en el encabezado.
  Guardar cupo es un `Button` primario con icono `save` y texto «Guardar»,
  bajo el campo y a su mismo ancho: aparece únicamente tras editar, no encoge
  el campo y tiene nombre accesible completo («Guardar cupo de …»). El campo
  numérico no muestra flechas nativas ni texto auxiliar (la cabecera ya dice
  Cupo de hoy). Columnas: Producto `minmax(200px,1fr)`, Disponibilidad
  `minmax(260px,1.3fr)` para que el aviso quepa en una línea, Cupo y Unidades
  176 px, Acciones 200 px; filas de 88 px mínimo con relleno vertical de 12 px.
  La validación en línea identifica el mínimo y bloquea Guardar si el valor
  no es entero o es menor al mayor entre 1 y las porciones ya vendidas.
  «Agotar hoy» usa `Button kind="danger-outline"`: rojo suave de la paleta,
  sin recoloración local. «Reactivar» conserva `secondary` azul. Historial usa `clock`,
  tooltip y nombre accesible en escritorio; en contenedores estrechos muestra
  también la etiqueta. Guardar es la única acción sólida y solo existe mientras
  hay un cupo editado. Los valores de columnas y controles se centralizan en
  `variables.css`: controles de 44 px en escritorio/tablet y 48 px en móvil.
  Hasta 1020 px de ancho del panel, las filas pasan a tarjetas sin scroll
  horizontal: identidad y estado arriba, cupo y balance debajo, acciones al pie.
  Dos acciones comparten columnas iguales y una sola llena su fila. Hasta
  520 px de contenedor, identidad y estado se apilan y el balance presenta
  parejas etiqueta/valor. Se conservan skeleton con la misma composición,
  error recuperable, vacío explícito y paginación compartida desde el API.
  «Pocas unidades» es calculado, nunca una acción manual. Horario y componentes
  obligatorios bloquean acciones manuales. Un agotado por cantidades sin
  override manual oculta Agotar/Reactivar y dirige al ajuste de cupo o entrada
  de inventario. Si existe un override Agotado, Reactivar retira únicamente
  ese override: el cálculo por cupo o stock sigue vigente. Guardar, Agotar y
  Reactivar mantienen el formulario de motivo
  obligatorio antes de enviar. Guardar modifica únicamente el cupo escrito;
  Agotar/Reactivar modifican únicamente el override manual y no persisten un
  cupo pendiente. `menu.read` sin `menu.manage` conserva consulta e historial,
  con campos bloqueados y sin acciones de escritura. Empresa, local, contrato
  API, invalidaciones y flujo de historial permanecen independientes del layout.
- Cocina separa dos ideas distintas, nunca en la misma barra ni con combos sin
  etiqueta: **Estación** (qué pantalla se opera) en la cabecera, junto al título,
  con los botones de opción del sistema (`ChoiceGroup` «Cocina | Barra», 2026-12-05;
  antes `Tabs` con la etiqueta visible «Estación», que se confundía con una pestaña
  más): la elegida con borde `primary-600`, fondo `primary-50` y texto `primary-700`,
  la otra blanca con borde `line-strong`; el nombre «Estación de preparación» queda en
  `aria-label` (solo si el API ofrece más de una; cambia la cola y el título). **Origen
  del pedido** (canal) es un filtro sobre los carriles: `Tabs` compartidas dentro de
  una tarjeta blanca (`kitchen-filters`); «Todos» primero y una pestaña por tipo de
  atención de `channelOptions` (Salón `utensils`, Recojo `box`, Delivery `truck`; los
  pedidos QR por WhatsApp van en Salón). Así estación (botones con borde) y origen
  (pestañas subrayadas) nunca comparten forma. «N con demora» acompaña a la estación.
  Hasta 1024 px la estación baja bajo el título; en ≤760 px ocupa todo el ancho, las
  dos estaciones reparten la fila y las pestañas del origen se deslizan dentro de su
  tarjeta; nunca hay scroll horizontal de página. **Excepción a las pestañas móviles de dos
  en dos:** los tres carriles de Cocina (`kitchen-mobile-tabs`) se ven siempre
  juntos en columnas iguales, sin pares deslizables ni hueco de relleno, porque
  el cocinero necesita ver los tres estados a la vez. Cada pestaña usa el `tone`
  de su carril (`indigo`, `orange`, `green`; ver Pestañas generales).
- **Totales por plato:** integrados debajo de las pestañas de «Origen del pedido»
  dentro de la misma tarjeta blanca fija (`kitchen-toolbar`, radio `radius-card`,
  borde `line`, `elevation-1`), separados por una línea fina sobre fondo suave
  `cloud-25`. Cada plato es una píldora blanca (`radius-pill`) con contador
  naranja vivo Dinely (`--primary-gradient` con cifra blanca, o `danger-500`
  si tiene demora). Al tocar una píldora pasa a naranja sólido con contador blanco
  (`primary-600`), filtra las comandas sin nuevas peticiones y resalta sus líneas;
  en móvil (≤760 px) desliza en horizontal con área táctil de 44 px.
- Marcado por plato (2026-11-05): en «En preparación» cada línea de la comanda es una
  fila táctil de 44 px con el check circular del sistema (anillo 20 px `line-strong`;
  marcado `primary-600` con check blanco). Desde 2026-11-26 cada plato es independiente
  y nunca salta un estado: también en «Por preparar» la línea es táctil y cada toque
  avanza un paso de ese plato (Por preparar → En preparación → Listo; de Listo vuelve a
  preparación mientras la comanda no esté completa). El título dice la acción
  («Empezar plato», «Marcar plato listo», «Devolver a preparación»). El check muestra el
  paso: aro `line-strong` por preparar, aro `kds-cooking` con relleno `kds-cooking-soft`
  en preparación y relleno con check listo. El primer plato empezado pasa la comanda a
  «En preparación» (mismo efecto que «Iniciar»); con un plato en marcha y otros sin
  empezar, el botón de la comanda dice «Iniciar el resto» y empieza solo lo que espera,
  sin reiniciar el tiempo de los demás. «Marcar listo» aparece solo cuando todos los
  platos empezaron y termina los que están en preparación; el API rechaza saltos
  (`kitchen_item_unavailable`, `kitchen_plates_not_started`). Un plato pedido después
  (otra ronda) llega como comanda propia y no depende de los anteriores. El plato listo se
  tacha en `ink-500`, sin colores de estado nuevos. La comanda muestra «N de M listos»
  (por línea, no por unidad) y una barra fina `primary-600` sobre `cloud-100`. Al marcar
  el último plato pasa a «Por entregar» con el mismo efecto que «Marcar listo». Es optimista: si el API rechaza, solo ese
  plato vuelve atrás con aviso de error. Sin `kitchen.manage`/`bar.manage` los checks
  son de lectura; las comandas históricas sin estado por plato no los muestran. Las
  opciones elegidas del plato (término, acompañamiento…) se listan como líneas
  «Grupo: opción» igual que las elecciones de un menú, separadas de la nota del mozo.
- Cocina usa un KDS de tres carriles operativos: «Por preparar», «En preparación»
  y «Por entregar». Desde el 2026-12-05 (opción A + tarjeta E aprobadas) sigue el
  «Live Order Board» y el «Kitchen Display» de Dinely:
  - **Carril:** columna con cabecera sólida de alto contraste en el color de su
    estado («POR PREPARAR» índigo `indigo-700`→`indigo-600`, «EN PREPARACIÓN»
    naranja-ámbar `primary-gradient-end`→`warning-500`, «POR ENTREGAR» morado
    `purple-600`), texto e iconos blancos (`surface` / `surface-alpha-80`) y
    cuadros simétricos de 30 px con fondo blanco translúcido para icono y contador.
    El cuerpo del carril conserva su tinte suave (5–6 % sobre `surface`) y las comandas van en
    blanco `surface` con su cabecera en tinte suave (10–14 %), para que el color del carril
    destaque a distancia manteniendo la matriz semántica de toda la plataforma.
    Cambiar el color de un estado obliga a cambiar juntos `globals.css` y este carril.
  - **Comanda:** tarjeta blanca de radio 16 con borde `line` y `elevation-1`. Su cabecera lleva el
    tinte de su estado (índigo al 10 %, naranja al 14 %, morado al 10 % sobre
    `surface`), identidad a la izquierda y tiempo a la derecha (baja a otra
    línea si no cabe). La cantidad es texto fuerte «1×», sin círculo; la pista del
    progreso es `cloud-100` con el avance en `kds-cooking`; el plato empezado
    muestra un aro naranja sobre blanco.
  - **Filtro «Origen del pedido»:** `Tabs` compartidas dentro de una tarjeta blanca
    con relleno lateral de 22 px; la etiqueta visible se omite y el nombre queda en
    `aria-label`.
  - **Urgencia:** rojo exclusivamente para «Por vencer» o «Con demora» (el naranja
    ya pertenece a «En preparación»). El aviso «N con demora» es una píldora suave
    `danger-100` con texto `danger-700`; el tiempo «Con demora» es una píldora
    `danger-100` / `danger-700` y «Por vencer» un contorno `danger-500` sobre
    blanco con texto `danger-700`, siempre con icono y etiqueta explícita. «A
    tiempo» y «Por entregar» van sobre blanco con el tono oscuro de su carril.
  El violeta digital no aparece en Cocina: identifica WhatsApp; el morado
  `#681A92` es solo «Por entregar». No se añaden franjas superiores ni barras
  laterales de color. Los nombres de mesa conservan su escritura («Mesa 1»), igual
  que los de clientes. Los botones que cambian el flujo son
  acciones primarias naranjas; el verde no se usa como CTA antes de confirmar el
  éxito. Las tarjetas son densas, con borde `line`, radio de 16 px y sin
  sombras o transformaciones decorativas que compitan con la información.
  El tiempo nunca se muestra como minutos de cuatro cifras: se formatea como
  minutos, horas/minutos o días/horas según corresponda. La urgencia siempre
  incluye texto explícito («A tiempo», «Por vencer», «Con demora», «Por entregar»);
  nunca depende solo del color. Tiempo por plato (2026-11-26): cada plato respeta su
  propio «Tiempo de preparación»; la comanda no muestra un objetivo común (antes
  «Objetivo N min», el del plato más largo). En «Por preparar» cada plato con tiempo
  lo muestra bajo su nombre en `ink-600` con icono `clock` («15 min»). En «En
  preparación» cada plato pendiente muestra bajo su nombre una
  cuenta regresiva desde que su estación lo empezó («Faltan 11 de 15 min»; «Falta 1
  de 15 min»): naranja `kds-cooking-dark` con icono `clock` a tiempo, texto
  `danger-700` con icono `alert` en su último cuarto, y al vencer píldora suave
  `danger-100` con texto `danger-700` («Tiempo cumplido», «Demora 3 min»). Siempre en una
  línea; el plato listo o sin tiempo definido no lleva contador. El reloj de la
  comanda en preparación cuenta desde el primer plato empezado (marcar platos no lo
  reinicia) y su urgencia es la del plato más atrasado, para que la cabecera nunca diga
  «A tiempo» con un plato con demora; la cola ordena primero la comanda cuyo plato
  consumió más de su propio tiempo. Sin platos en marcha no hay urgencia: la espera se
  ve como tiempo transcurrido. Solo las comandas históricas sin estado por plato
  comparan con un objetivo de comanda. El cálculo vive en `kitchen/domain/timing.ts`.
  El skeleton reproduce cabecera, identidad, líneas de productos y
  acción de cada tarjeta, no bloques rectangulares genéricos.
- El formulario de Recetas usa un modal de edición compacto y estructurado en dos
  zonas: datos de la receta e insumos. La cabecera sigue el patrón compartido:
  título de 18 px, icono de 18 px en superficie de 44 px y cierre con
  `--control-height`. El plato y el rendimiento son los datos principales;
  «Plato preparado» usa el autocomplete asíncrono compartido basado en
  `react-select/async`, con selección única, `cacheOptions` y el mismo patrón visual
  `react-select-container` usado en los demás formularios. Las opciones muestran solo
  el nombre del producto, sin SKU. Al abrir muestra como máximo 10 productos; con 1 o
  2 caracteres no consulta el backend y solicita completar al menos 3; desde 3
  caracteres consulta el API y reúne todas las coincidencias de la búsqueda, recorriendo
  la paginación del endpoint cuando sea necesario. No se reemplaza por un `<select>`
  nativo ni se descarga el catálogo completo antes de que el usuario busque.
  Las notas son opcionales y no dominan visualmente el formulario. La composición
  de insumos vive en una sección propia con cabecera azul `primary-600` en
  escritorio, columnas Insumo, Cantidad, Merma y acción homologada de quitar.
  Cada fila de Insumo usa el mismo patrón de autocomplete asíncrono: al abrir
  muestra hasta 10 artículos de inventario, con 1 o 2 caracteres no consulta,
  y desde 3 caracteres reúne todas las coincidencias paginadas del API. Las
  opciones ya usadas por otras filas se excluyen. «Agregar insumo» crea una
  fila vacía y no depende del tamaño del catálogo cargado, por lo que no existe
  un máximo artificial de 5, 10 o 100 insumos; el límite funcional es únicamente
  no repetir el mismo artículo dentro de una receta. «Agregar insumo» pertenece
  a la cabecera de esa sección, nunca al footer. El
  footer contiene únicamente «Cancelar» y «Guardar», con la misma altura. El
  modal no incluye selector de Estado: activar o desactivar una receta se realiza
  desde la tabla mediante la acción de fila correspondiente. En móvil, el modal
  ocupa la pantalla y cada insumo se reorganiza como una tarjeta de edición sin
  perder unidad, cantidad, merma ni acción de quitar. Cantidad y unidad forman
  un único control compuesto, con un solo borde y foco en el contenedor. La
  columna Acción reserva el ancho completo del control cuadrado y nunca recorta
  el botón de quitar. El formulario de Recetas no hereda padding ni iconos
  decorativos del footer CRUD genérico: su espaciado pertenece al módulo y cada
  acción muestra un único icono explícito.
- La sección «Costo y precio» del modal de receta (2026-11-30, opción C
  aprobada) muestra solo lo que decide el precio. A la izquierda va el título y a la
  derecha «En Carta S/ X» (etiqueta 12 px / 600 `ink-600`, monto 14 px bold
  `ink-950`). Los valores de la leyenda usan 14 px también en móvil, porque
  son datos informativos y no campos. Debajo hay una barra de 12 px `radius-pill` que representa el
  precio en Carta: el tramo de costo es `navigation-900` y el resto, el
  margen, es `brand-600`. Una marca vertical de 2 px `ink-950` señala el
  costo objetivo, con «Objetivo N %» debajo. Esa etiqueta se ancla a la
  izquierda o a la derecha cuando la marca cae a menos del 15 % de un borde.
  La leyenda tiene tres datos: «Costo · N %» y «Margen · N %», cada uno con un
  punto de 8 px del color de su tramo y porcentajes enteros, y «Precio sugerido»
  en `primary-700` bold. «Precio sugerido» explica la fórmula, el origen del
  costo objetivo y que no incluye impuestos solo en el `FieldLabel hint`. No
  se muestran insumos ni merma por porción, porque ya están en las filas, ni
  textos explicativos. Un margen negativo se muestra en `danger-600`. Sin
  precio en Carta mayor que 0 no hay barra. Un costeo incompleto muestra una
  sola línea («Falta el costo de … en Inventario.»). En móvil (≤600 px), Costo y
  Margen comparten fila y Precio sugerido ocupa la fila completa. La barra
  anima su ancho con `duration-base` y respeta `prefers-reduced-motion`.
- El producto solicita el control mediante radios «Sin control» («Se vende sin
  contar unidades») o «Cupo del día» («Platos o bebidas con cantidad limitada,
  sin usar Inventario»). El nombre no habla de porciones porque también sirve
  para una gaseosa o un producto de reventa en planes sin Inventario. El valor
  técnico sigue siendo `portions`. Al crear, «Cupo del día» revela y exige
  «Cantidad disponible hoy», un entero positivo. Producto y cantidad inicial se guardan juntos para
  el local activo y su fecha actual; no es un cupo predeterminado ni se repone
  automáticamente. «Sin control» no muestra ni envía cantidad. La edición
  comercial no modifica porciones: Disponibilidad permite ajustar su cantidad,
  marcar Agotado o Reactivar. Se reutilizan FormField e Input, sin nuevas tarjetas,
  títulos ni pasos; el campo ocupa el ancho del formulario también desde 390 px.
- Los menús y combos se crean y editan en una **hoja única** (`crud-modal size-lg`,
  pantalla completa con pie fijo en ≤600 px), sin pasos, pestañas ni revisión aparte:
  se completa de arriba abajo y se guarda con «Crear menú» o «Guardar cambios».
  Orden: Nombre y Precio (la descripción es opcional y se abre con «Agregar
  descripción»), «Qué incluye» y «Cuándo se vende». Las secciones se separan con un
  filete `line` y títulos `h3` de 16 px / 700 en `ink-800`, sin iconos ni tarjetas
  anidadas. El pie resume «N partes · precio»; el precio es el único protagonista
  azul (`primary-700`). Un error se muestra junto a su campo (FormField o
  `field-error` bajo la parte) y la hoja se desplaza hasta él y lo enfoca; no hay
  aviso global arriba del cuerpo, que quedaba fuera de vista en menús largos.
- «Qué incluye» sin partes muestra un recuadro punteado (`combo-parts-start`) con una
  frase y las dos formas de empezar, diferenciadas por variante: «Usar plantilla Menú
  del día» como botón relleno azul (`primary`, la recomendada) y «Agregar una parte» en `ghost`
  (neutra). En móvil se apilan a todo el ancho. No se usan tarjetas de elección ni un
  `EmptyState` centrado. **Excepción aprobada** (2026-10-18) a «una primaria por superficie»: solo mientras no hay partes, la plantilla y «Crear menú» son primarias a la vez; al aplicar la plantilla o agregar una parte, el recuadro desaparece.
  Error de productos y «No hay productos registrados» sí usan `ErrorState` y
  `EmptyState` (`combo-parts-state`, compactos).
  La plantilla no reemplaza partes existentes porque solo aparece en ese estado. La plantilla «Menú del día» prepara
  Entrada, Segundo, Postre y Bebidas, pero cada parte puede editarse. Cada parte se llena
  con los productos cuya categoría contiene su nombre o un sinónimo (`option-groups.ts`):
  Entrada toma entradas, sopas, caldos, ensaladas, piqueos y aperitivos; Segundo,
  segundos, principales y platos de fondo; Postre, postres y dulces; Bebidas, bebidas,
  refrescos, jugos, gaseosas e infusiones. Una parte con otro nombre usa solo su nombre
  en singular. Los mismos criterios ordenan primero esas categorías en «Agregar opción».
  Con partes, la cabecera «Qué incluye» muestra a la derecha «Empezar de nuevo»
  (`Button kind="ghost"`, icono `refresh`): quita todas las partes y vuelve al recuadro
  inicial con la plantilla y «Agregar una parte». Si alguna parte tiene opciones pide
  confirmación («¿Empezar de nuevo?», con el número de partes y opciones, botón «Quitar
  todo»); si todas están vacías limpia al instante. Nombre, precio, descripción y días de
  venta se conservan. Las
  papeleras «Quitar {parte}» y «Quitar {opción}» son iconos `danger-600` sin baldosa
  ni borde (44 px), con fondo `danger-50` solo al pasar el puntero: quitar es
  destructivo y debe verse, pero una baldosa roja por línea cargaba la tabla. Quitar una parte con opciones pide
  confirmación; una vacía se quita al instante. Cada parte es una tarjeta (`radius-sheet`) con **identidad propia**,
  como los KPI del Dashboard: Entrada verde (`brand`, icono `salad`), Segundo o plato
  principal azul (`primary`, `dish`), Postre violeta (`digital`, `dessert`) y Bebidas
  petróleo (`teal`, `drink`); otras partes rotan esos tonos con `utensils`. Las partes
  nunca usan ámbar ni rojo (`warning`/`danger`): en un formulario se leen como
  advertencia o error (cambio aprobado 2026-10-20). El tono vive
  solo en el degradado `tono-100` → superficie, el borde `tono-100`, el icono duotono
  sobre una baldosa blanca con `elevation-1` y la fila de títulos de la tabla
  (`tono-50` con texto `tono-700`/`800`, ≥ 4.5:1); nombres, valores y
  botones siguen neutros y azules. La cabecera muestra el icono, el nombre con un lápiz
  junto al texto (el campo crece con su contenido), el número de opciones y la papelera.
  Los límites de elección «Mínimo» y «Máximo» son campos compactos en la cabecera.
  En escritorio, sus bordes derechos se alinean con «Tope» y «Costo extra».
  La papelera de la parte comparte columna con las papeleras de los platos.
  En móvil, los campos pasan a la segunda fila con áreas táctiles de 44 px y
  «Quitar la parte» queda junto al nombre. Un mínimo de 0 identifica
  la parte como «Opcional». Las opciones son una tabla ligera con una
  sola fila de títulos (Opción, Reservar, Costo extra): Reservar y Costo extra están **siempre
  a la vista** en cada línea, sin abrir nada. «Costo extra» reemplaza a «Recargo», que sonaba
  a penalización (2026-10-20); lleva la ayuda `FieldLabel` «Monto que se suma si se elige
  este plato.» una vez en la fila de títulos en escritorio y junto a cada etiqueta en móvil,
  donde un toque en la «i» la muestra. «Reservar» y «Costo extra» terminan en el borde
  derecho de su campo y «Opción» queda a la izquierda (decisión del usuario, 2026-10-20,
  tras descartar centrarlos o alinearlos al borde izquierdo); la ayuda se abre hacia abajo
  desde ese borde derecho, con el ancho de su columna (140 px). «Reservar» lleva el relleno
  derecho del sufijo (`space-2-5` + borde) para terminar justo donde termina «de 10». La tabla usa `overflow:clip`, no `hidden`: con
  `hidden` el tooltip oculto la volvía desplazable y enfocar la «i» corría las columnas. Reservar muestra el saldo como sufijo
  («de 12»; sin control queda vacío con «Sin límite»). Un saldo en cero muestra
  `Status` gris «Agotado» junto al nombre, como en Disponibilidad. Cada línea tiene su
  papelera roja «Quitar {opción}» y su error debajo. En móvil cada línea apila
  nombre y papelera arriba, y Reservar/Costo extra debajo con etiqueta visible.
- «+ Agregar opción» es un **buscador** (`ComboOptionPicker`, `react-select` con
  `createLookupSelectStyles`, borde punteado en reposo; se descarga al abrir la
  composición y mientras llega ocupa un `Skeleton` de `--control-height`) y no un selector nativo:
  filtra la carta al escribir por nombre o categoría, sin distinguir mayúsculas ni
  tildes, y **conserva las secciones por categoría** (`buildOptionGroups`): primero las
  categorías de la parte («Segundo» → «Segundos»), luego el resto en orden alfabético
  y «Sin categoría» al final; el nombre de la sección lleva mayúscula inicial aunque el
  API lo envíe en minúsculas, y una sección sin productos disponibles no se muestra.
  Cada plato muestra su saldo a la derecha («12 disp.» o «Agotado»; sin control, nada).
  Al elegir, la opción se agrega con el tope vacío, la búsqueda se limpia y el
  menú **se cierra** (2026-10-20): abierto, el resaltado saltaba al plato siguiente y la
  lista crecía, como si avanzara solo. El foco queda en el buscador; escribir o pulsar ↓
  lo reabre para agregar otro. Lo ya agregado no se repite. Filas de
  44 px, texto de control (16 px en móvil, sin zoom) y menú en portal sobre la hoja.
  «Agregar parte» va al final. Precio y costo extra aceptan coma
  decimal y la normalizan a punto. En la interfaz,
  «Partes del menú» identifica esos momentos del menú. El listado muestra solo el
  nombre del menú, sin la descripción debajo (se lee en el detalle). Tampoco muestra un
  total global de «opciones», porque mezclar entradas, platos principales,
  bebidas y postres en una sola cifra es ambiguo. El detalle presenta cada parte
  con sus productos elegibles; así se ve claramente, por ejemplo, que existen
  dos platos principales sin contabilizar la bebida como si fuera otro plato. Las opciones se seleccionan
  entre productos existentes; no se duplican fichas ni controles de disponibilidad.
  En composición se muestra siempre la obligatoriedad y la regla de elección de cada
  parte; Tope (máximo diario del menú, vacío por defecto, no separa porciones) y Costo extra se editan directamente en cada línea. La disponibilidad del menú se deriva de las partes obligatorias.
- «Cuándo se vende» es un selector de dos píldoras (`radiogroup`): «Siempre» (por
  defecto) y «Elegir días». La selección usa tinte `primary-50` / `primary-300` /
  `primary-700`, nunca azul sólido. **No existe «Solo hoy»**: obligaba a crear un
  menú nuevo cada día. El menú del día es **un solo registro en «Siempre»** (o en
  días fijos) cuyos platos se cambian cada mañana; el historial no se pierde porque
  cada venta guarda el nombre de la parte y del plato elegidos. Un especial de un día
  usa «Elegir días» con la misma fecha en «Desde» y «Hasta». «Elegir días» muestra los
  siete días (`aria-pressed`, una fila de 44 px desde 390 px) y «Desde»/«Hasta»
  opcionales, con calendarios de fecha sin controles de hora; sin días ni fechas no
  se guarda. Elegir una fecha (incluido «Hoy» del calendario nativo) completa el
  otro extremo si estaba vacío; si la fecha queda fuera del rango anterior, reúne
  ambos extremos en el día elegido. «Desde» incluye las 00:00 y «Hasta» todo el
  día final, hasta las 23:59:59.999. No se añade otro selector ni una opción «Solo
  hoy». Al editar se preparan los límites completos en el borrador; solo Guardar
  los persiste. Las fechas se escriben y se muestran en
  la **hora del local activo** (`sale-window.ts`: `zonedInputToIso` /
  `isoToZonedInput`), nunca en la del navegador.
- En el listado, un menú activo cuyo rango de fechas ya venció o aún no empieza se
  muestra con `Status` gris «Fuera de fecha» (mismo tono que «Fuera de horario» en
  Disponibilidad), no como «Activo»: no se vende. Lo calcula el API (`outsideDates`).
  El pie del detalle muestra el mismo estado (`isOutsideDates` con sus fechas) y el
  aviso de guardado dice «Está fuera de sus fechas de venta: se venderá solo en las
  fechas indicadas.» en vez de «ya está disponible».
- «Tope» empieza vacío al agregar una opción o usar la plantilla. Muestra
  «Sin tope» y el combo vende hasta agotar el stock compartido. Si se fija un valor,
  se valida como entero positivo y se acota al saldo disponible cuando el producto
  controla existencias. Al editar se muestra el tope guardado.
- La hoja de menús y combos no solicita categoría de producto. Cada alternativa
  conserva su propia categoría; el producto técnico que representa al menú se
  registra sin `categoryId` para no mezclar clasificación de platos con composición.
- Los alérgenos provienen del backend (`GET /v1/admin/allergens`) y se
  seleccionan mediante `AllergenField` (`react-select` AsyncCreatable,
  multi-select). El filtrado lo hace el backend con `?q=`, sin distinguir
  mayúsculas ni tildes. No se hardcodean alérgenos en el código.
- Si la búsqueda no encuentra un nombre equivalente, la última opción del
  desplegable es «Agregar «{nombre}»» (`POST /v1/admin/allergens`, solo con
  `menu.manage`). No se ofrece si el texto tiene menos de 2 o más de 60
  caracteres, ni si coincide con una opción visible o un alérgeno ya
  seleccionado; la comparación ignora mayúsculas, tildes y espacios repetidos y
  distingue la ñ. Ante un duplicado el desplegable dice «Ya está seleccionado».
  La opción se dibuja como acción, no como un resultado más: icono `plus` de
  14 px en un círculo de 24 px (`primary-100`, que pasa a `surface` cuando la
  opción está enfocada), «Agregar» en `primary-700` bold y el nombre entre
  comillas en `ink-950`. Si hay coincidencias encima, la separa una línea
  `cloud-100`. El lector de pantalla recibe el texto plano «Agregar «{nombre}»».
  El backend vuelve a validar; un 409 muestra «Ya existe un alérgeno con ese
  nombre.» como error del campo. Al crear, el alérgeno queda seleccionado y el
  control se bloquea mientras guarda. Los alérgenos nuevos pertenecen a la
  empresa; el catálogo base sigue compartido.
- El control de alérgenos respeta el mismo diseño que los demás inputs:
  `--control-height` de altura, borde `#e4e7ec`, radio de 6 px, fuente de
  `--font-size-control`, anillo de foco azul compartido y placeholder alineado a
  la izquierda.
- Las mesas se registran en una tabla con filas editables y botón `+` para
  agregar múltiples mesas en un solo proceso. No se usa modal para crear
  mesas. El guardado envía todas las filas válidas en un solo `POST` batch.
  **La edición de una mesa existente también ocurre en su misma fila de tabla**:
  Nombre, Zona y Asientos se convierten en controles del design system y la
  columna Acciones muestra Guardar/Cancelar. No se abre modal de edición ni se
  desplaza al usuario fuera del listado. Estado activo/inactivo se cambia solo
  mediante la acción de fila correspondiente; no se duplica como switch dentro
  de la edición. La configuración del QR permanece como una capacidad separada
  de la edición de datos básicos de la mesa.
- El QR impreso de cada mesa abre directamente Fudia Concierge en WhatsApp por
  medio de `/api/public/concierge/:qr`. No se muestra una pantalla pública
  intermedia con acciones duplicadas. `/table/:qr` existe únicamente como
  redirección técnica para conservar la compatibilidad de QR ya impresos.
- El modal «Código QR de la mesa» muestra el QR, «Escanea para pedir» y la frase de
  ayuda, **sin la URL** del enlace (retirada 2026-10-20): es técnica y no le sirve al
  personal. «Compartir» y «Descargar» siguen usando ese enlace.
- Las zonas (Terraza, Salón, Barra, etc.) se administran en un tab dentro de
  la página de Mesas, con su propio CRUD. El campo Zona al crear/editar mesas
  es un select que carga las zonas activas del API, no un input libre.
- La pantalla Empresa no agrega una tarjeta resumen que repita Razón social,
  Nombre comercial, Identificación fiscal o Zona horaria ya presentes en el
  formulario. Cada dato aparece una sola vez; el estado de la empresa puede
  vivir en la cabecera de la sección legal porque no se edita en ese formulario.
- Kárdex reutiliza exactamente el patrón de gestión de Inventario: `PageHeader`,
  un único panel `standardized-management`, barra compacta de filtros, tabla
  estándar y paginación compartida. La primera columna es Artículo y usa el mismo
  patrón visual de entidad que Inventario; Fecha y trazabilidad son atributos del
  movimiento. En móvil la tabla tiene tarjetas equivalentes mediante
  `management-cards`; nunca desaparece el contenido al ocultarse la tabla.
  No se agrega una segunda cabecera de resultados ni se repite el total si la
  paginación ya informa rango y total.
- En toda la aplicación, el único código generado por la base que se muestra es
  el del pedido (`PED-…`), porque Salón, Cocina, POS, Ventas y el ticket lo usan
  para referirse a él. Cajas (`CJ-…`), turnos (`CAJ-…`), clientes (`CLI-…`),
  documentos de abastecimiento y SKU automáticos no se muestran en pantallas,
  PDF, nombres de archivo ni notificaciones: la caja se identifica por su nombre
  y el turno por su caja, día operativo y horas de apertura y cierre. Los
  códigos que escribe el usuario (local, medio de pago, plan) sí se muestran.
- El cobro (POS) muestra los medios del catálogo de Configuración › Medios de
  pago: activos y habilitados para ventas, en su orden y con su nombre (hasta 4,
  por ejemplo Efectivo, Tarjeta, Yape y Plin). El icono y la nota de efectivo
  esperado siguen a «Impacta caja», nunca al código. Mientras carga el catálogo
  se muestra el skeleton del cobro; un error ofrece Reintentar y la ausencia de
  medios lleva a configurarlos.
- Abastecimiento (Inventario, Kárdex y Compras) no muestra códigos generados por
  la base (`OC-…`, `REC-…`, `DEV-…`, `TRF-…`, `ENT-…` ni SKU automáticos). Cada
  documento se identifica por lo que el usuario reconoce: la orden y la recepción
  por su proveedor (primera columna y entidad de las tarjetas), con fecha y
  cantidad de artículos; los modales usan títulos de documento («Orden de
  compra», «Recepción de compra», «Recibir mercadería») y el proveedor como
  contexto; el Kárdex usa referencias legibles («Recepción de compra ·
  Proveedor», «Transferencia · Origen → Destino», «Entrada manual»,
  «Pedido · Mesa 4»). Las notificaciones describen el resultado sin códigos.
- Las acciones de cabecera de Abastecimiento son hijas directas de
  `page-header-actions` (sin contenedores propios), como en el resto de
  pantallas: una primaria y como máximo una secundaria, con la separación y la
  versión móvil compartidas. «Cancelar» de salida usa `action="cancel"`,
  «Limpiar filtros» es secundaria con icono `close` y los estados vacío y de
  error del Kárdex usan `EmptyState` y `ErrorState`. En Recepciones, «Recibir»
  por fila es secundaria: una tabla no repite acciones primarias.
- Cobros (`/pos`, antes «Punto de venta»; renombrado 2026-11-19) es la cola de
  lo que falta cobrar y no repite Pedidos ni Ventas: Pedidos sigue la
  preparación y el despacho, Cobros registra pagos y Ventas consulta lo cobrado.
  Usa un único panel de gestión con búsqueda y filtro de estado. Lista solo
  pedidos con saldo (`paymentStatus=unpaid`); un pedido saldado sale de la cola
  y se consulta en Ventas. El filtro ofrece exactamente los estados de la
  columna Cobro dentro de la cola: Todos (con saldo), Sin pagos y Pago parcial;
  no hay opción «Pagado» ni opciones que sumen otras (como «Con saldo
  pendiente»). La tabla no tiene columna «Preparación»: Pedido, Canal, Total,
  Pagado, Saldo, Cobro y Acciones. Cuando el pedido aún no se puede cobrar, el
  tooltip del botón deshabilitado explica el motivo («La cuenta aún no está
  cerrada para cobrar» en salón, «El pedido aún no está listo para cobrar» en
  los demás canales). En escritorio presenta tabla estándar y en móvil tarjetas equivalentes;
  la acción de cobrar es iconográfica, usa `RowActionButton` y muestra tooltip,
  igual que el resto de acciones de fila. El turno de caja se presenta como
  contexto compacto y no como una segunda cabecera de página.
- Identidad del pedido en POS: debajo de la mesa o cliente se muestra únicamente
  el número `PED-…`, como texto secundario. Distingue atenciones de una misma
  mesa sin añadir fecha, hora ni columnas. Si el número ya es la identidad
  principal (sin mesa ni cliente), no se repite. Mostrador conserva su línea
  existente de número y productos.
- Venta por mostrador en la bandeja de Cobros (2026-11-02; sin columna
  «Preparación» desde 2026-11-19): preparación y pago son independientes y la
  preparación se sigue en Pedidos. Un pedido con `origin=counter` muestra en «Canal» el origen
  «Mostrador» (icono `store`) y bajo el cliente una línea `ink-500` de 12 px
  con el número `PED-…` y los productos (`itemsText`), recortada con elipsis a
  260 px. En móvil la tarjeta muestra el origen en la fila del canal.
  Se cobra aunque Cocina no haya terminado.
- El skeleton del POS conserva la geometría de cabecera, columnas, filas y
  acciones; el detalle reproduce resumen, productos y pagos. No se reemplaza
  por barras genéricas ni por un spinner aislado.
- Los modales de cobro y devolución usan la cabecera modal estándar, `FormField`
  con primitivas del design system y pie de acciones consistente. La mutación
  muestra el estado ocupado en el botón que la originó; `ModalBusy` bloquea el
  cuerpo con un velo neutro sin texto que mantiene legible el contexto del cobro. El selector de método de pago conserva una sola línea, un indicador
  de radio visible y foco accesible. El verde se reserva para cobros en efectivo
  confirmados o mensajes de éxito; selección y saldo usan azul operativo.
- El detalle de cobro es de consulta: se cierra únicamente con la `X` de la
  cabecera y no repite la acción general de cobro. Registrar un cobro se inicia
  desde la acción iconográfica de la tabla; la devolución permanece junto al
  pago concreto porque requiere ese contexto. Nunca se agrega un botón
  redundante «Cerrar» en el pie.
- El detalle de cobro reutiliza `ModalWorkspace`, `ModalItemList` y
  `modal-summary`: una columna de contenido y resumen inferior fijo, nunca
  tres tarjetas de importes encima de los productos. La cabecera muestra
  «Detalle de cobro», icono y X; el código va fuera de ella. En escritorio,
  Mesa, Canal, Atendido por (solo Salón) y Fecha del pedido van en una sola fila.
  `modal-record-data` es una franja: fondo `primary-50` (azul tenue de marca,
  no el violeta `digital-*`, reservado a WhatsApp y canales digitales),
  borde `primary-100`, radio de tile y las parejas en columnas separadas por
  líneas `primary-200`. Cada columna mide según su contenido (`grid-auto-columns:
  auto`) y el espacio sobrante se reparte, para que la fecha quepa en una línea.
  Sin línea divisoria debajo: el espaciado del cuerpo separa la franja de los productos.
  La identidad (mesa, cliente o venta, primera columna) es el dato protagonista:
  16 px, bold, `primary-700`, también en móvil. Es una excepción aprobada a la
  escala 14 px / 400 de valores; el cliente debajo en `small` conserva 12 px y
  `ink-500`, y el resto de valores sigue en 14 px / 400.
  Cada sección del cuerpo («Productos del pedido», «Pagos registrados») abre con
  su título `modal-section-title` (mayúsculas en `ink-800`) y la regla `modal-section-rule`
  de 2 px `primary-200` (10 px bajo el texto).
  Entre secciones no hay línea superior: la separación son 32 px de aire más esa
  regla, para no confundirse con las líneas de 1 px `--line` entre productos.
  En móvil (≤620 px), `modal-record-data` presenta una lista compacta:
  Mesa, Canal, Atendido por y Fecha del pedido, una pareja etiqueta/valor por fila.
  La columna de etiquetas mide 120 px; los valores comparten el mismo inicio,
  con 12 px entre columnas y 10 px entre filas. No anclar Canal al extremo derecho
  ni alternar etiquetas arriba y al lado del valor. Los nombres envuelven sin recortes.
  La etiqueta indica el dato
  real: «Mesa» si hay mesa, «Cliente» si solo hay cliente y «Venta» en venta directa;
  nunca «Cliente / mesa». Las etiquetas usan tamaño auxiliar, seminegrita e
  `ink-700`; los valores, 14 px, peso regular e `ink-950`.
  Los encabezados de sección usan negrita para conservar un nivel superior.
  Encargado y fecha comparten la misma columna de
  valores para evitar saltos de alineación. No se añade un color de estado al canal.
  El importe de cada producto conserva su posición derecha. El modo de pantalla
  completa empieza a 600 px, coincidiendo con el backdrop sin padding; por encima
  el panel usa el ancho disponible y descuenta los márgenes en su altura máxima.
  Nunca combina `100vw` con un backdrop con padding ni deja el resumen fuera
  del viewport, también con zoom. Productos y pagos tienen
  un único título, sin «CONSUMO», subtítulos redundantes ni contadores de líneas.
  Las cantidades conservan su círculo. Sin pagos, un mensaje breve sustituye
  el panel vacío grande. Una línea neutra y espacio antes del título separan
  los productos de los pagos, incluso cuando no hay pagos registrados.
  Total, pagado neto, saldo y estado real quedan juntos
  en el resumen; el ticket permanece en el pie y las devoluciones en su pago,
  respetando permiso, turno y estado. Loading reproduce cuerpo y resumen;
  errores y ausencia de detalle no muestran importes o estados anteriores.
- «Cobrar» en Salón y «Cobrar saldo» en Pedidos abren directamente el formulario
  de pago del POS mediante `/pos?orderId=...`, no el detalle de consulta. La acción
  de cobro de la tabla usa ese mismo formulario. Antes de habilitarlo se consulta
  el saldo actual del pedido y se valida permiso, estado cobrable y turno asignado.
  La espera reproduce saldo, métodos, monto y acciones con skeleton. Falta de
  turno ofrece «Ir a Caja»; errores de pedido/caja ofrecen «Reintentar»; una cuenta
  pagada o cerrada no permite otro cobro. El formulario conserva «Cancelar» y
  la acción principal «Cobrar» («Cobrando…» mientras registra); no repite el
  importe porque ya está en el visor. Bloquea cierre/envíos mientras registra y
  guarda únicamente tras la acción explícita del usuario. El ojo de la tabla sigue
  abriendo el detalle sin añadir otro botón de cobro.
- **Cobro en dos columnas (2026-11-03; piezas Dinely 2026-12-05):** a la
  izquierda, un resumen fijo tipográfico (variante E aprobada 2026-12-05) en
  `surface` con línea fina a la derecha, sin tarjetas ni iconos: el saldo manda
  por tamaño. Arriba y alineado a la derecha (con la columna de valores), «Saldo
  a cobrar» (o «Total a cobrar» si hay propina o pago parcial) con etiqueta
  12 px / 700 en mayúsculas `ink-300` y cifra 48 px / 800 en `font-display`
  `ink-950` (negro; pedido 2026-12-05); debajo, una línea por dato de apoyo (pagado,
  propina, pendiente) en 12 px `ink-400` y una línea fina. Siguen filas de recibo
  de Dinely (`dn-stat-mini`: 48 px, línea fina inferior, etiqueta 13 px
  `ink-400` a la izquierda y valor 700 a la derecha): «Vuelto» / «Falta» (cifra
  16 px / 800; «—» en `ink-300` mientras no hay efectivo, vuelto en `brand-700`,
  falta en `warning-600`), «Caja» (solo si hay una caja) y «Atendió» con avatar de
  iniciales de 26 px en `primary-100` / `primary-600` antes del nombre.
  A la derecha,
  en este orden: caja (si hay varias), «Medio de pago» y «Efectivo recibido» como
  etiquetas de 13 px / 600 sin `FormSection` ni icono, montos rápidos
  (o «Número de operación» si no es efectivo, con placeholder
  «Ej. 356723774»), «Propina» y «Cobrar solo una parte» plegados con
  `FormDisclosure` presentados como filas de Dinely (línea fina arriba y abajo,
  título 400 `ink-500` a la izquierda, resumen 700 y flecha a la derecha), y al
  final el comprobante. Solo la columna derecha se desplaza. Los números
  ingresados se consultan en el detalle de
  Pedidos y Salón bajo «Número de operación», con su medio de pago, antes de las
  pestañas; se muestran todos los cobros con número, también en pagos parciales.
  Los pagos sin número no añaden campos vacíos. Ventas usa la misma etiqueta
  dentro de su historial de pagos. Los medios de pago son botones de 72 px con `IconTile` encima del
  nombre y marca de check al elegirlos; el efectivo es verde (`brand`) y los demás
  toman `peach`, `digital`, `sky`, `teal` y `rose` según su orden en el catálogo
  (`paymentMethodTones`), nunca por nombre. Los montos rápidos son «Exacto» y los
  siguientes redondeos 1-2-5 (`cashSuggestions`) en un grupo segmentado de
  Dinely (`dn-btn-group`): un borde común `line` con radio 10 px, divisores
  finos, 44 px de alto, 12 px / 600 y la opción elegida en `primary-600` sólido
  con texto blanco; mantiene 4 columnas también en móvil. No hay
  teclado numérico en pantalla: el campo usa el teclado decimal del dispositivo.
  El campo «Efectivo recibido» mide 52 px con la cifra en 28 px /
  800, sin relleno vertical, para que el número llene el campo centrado.
  En ≤620 px se apila: el resumen queda fijo arriba y compacto, con línea fina
  debajo. Primera fila: el saldo a la izquierda (cifra 28 px en negro, sin datos de apoyo)
  y el vuelto a la derecha (etiqueta encima, cifra 18 px). Tras una línea fina, el
  mozo (avatar y nombre) a la izquierda y la caja a la derecha, solo con sus
  valores («Atendió» y «Caja» quedan para lectores de pantalla) y recortados con
  puntos suspensivos. Solo se desplaza la captura; medios de pago en 2 columnas.
- La configuración presenta la jerarquía Empresa → Perfiles por país → Locales.
  País, moneda e impuesto se editan en el perfil fiscal de la empresa; cada local
  selecciona un perfil existente. No se duplican valores por local.
- **Impuestos** (`/settings/tax`; el título coincide con el menú; antes «Fiscal
  y moneda», renombrada 2026-11-30 porque la moneda ya no se elige ahí) muestra
  solo la tabla de perfiles, sin pestañas; «Nuevo perfil» va en la cabecera.
  (2026-11-30) La pestaña Tipos de cambio está oculta: ningún cobro convierte
  moneda todavía. Vuelve junto con el cobro en dólares en caja.
- El perfil solo ofrece lo que la plataforma tiene activo: países con canal
  activo en Países y WhatsApp que la empresa aún no usa. La moneda no se elige:
  es la del país, en un campo de solo lectura («Según el país.»). Si no queda
  ningún país disponible, «Nuevo perfil» no aparece. El interruptor «Usar para
  locales nuevos» (perfil predeterminado) y la marca «· Para locales nuevos» de la
  tabla solo aparecen cuando la empresa tiene más de un perfil: con uno solo,
  siempre es el predeterminado. El impuesto se define una sola
  vez, en el perfil: nombre y porcentaje general. No hay pestaña ni formulario
  de regímenes ni filas «impuesto + porcentaje»: el comprobante lleva un solo
  impuesto. (2026-12-02) El diálogo **Nuevo / Editar perfil** (`profile-modal`,
  640 px) agrupa los campos en dos secciones `FormSection` `vivid` diferenciadas
  con separador superior limpio —**Jurisdicción y moneda** (`mapPin`, azul
  operativo `primary`, con `Posición del símbolo` como radios con check circular
  en una línea y ejemplo vivo `S/ 100.00` / `100.00 S/`) e **Impuesto y régimen**
  (`tax`, verde restaurante `brand`, con `MoneyInput` `%` sin duplicar símbolo y
  tarjetas de interruptor para *Impuesto incluido en el precio* en `primary` e
  *IGV reducido MYPE* en `brand`)— y ancla una franja viva **Ejemplo de cobro**
  (`profile-preview-bar` con icono `navy` `vivid`, lavado `primary-100 → surface`,
  base + impuesto y total en `primary-100 / primary-700`, con insignia `brand`
  si aplica MYPE) sobre `ModalFooter`.
- Si el país del perfil tiene un IGV reducido legal, el formulario del perfil
  muestra un interruptor con su nombre, «IGV reducido MYPE (restaurantes y
  hoteles)». Desmarcado, la descripción dice «Márcalo solo si la empresa está en
  el padrón MYPE de SUNAT»; marcado, solo la tasa de hoy y hasta cuándo rige
  («En el padrón de SUNAT. Hoy factura con 10,5 % hasta el 31/12/2026»). El usuario no escribe
  porcentajes especiales ni ve el calendario completo. Cambiar de país lo
  desmarca. En la tabla, la celda Impuesto añade «MYPE: 10,5 % hoy».
- Aviso de vencimiento (`InlineNotice` `warning`): cuando las vigencias
  registradas terminan en 30 días o menos, o ya no cubren hoy, Impuestos
  lo muestra sobre la tabla y en el formulario: «El IGV reducido vence el
  31/12/2027. Desde el 01/01/2028 se facturará con IGV 18 % si no se registra el
  periodo siguiente».
- **Plataforma › Impuestos** (`/platform/taxes`) es la única pantalla del
  calendario legal; «Países y WhatsApp» solo administra canales y no muestra
  impuestos. Sigue el patrón estándar de listado: `PageHeader` con una línea de
  descripción y la acción primaria «Nuevo periodo», un único panel
  `standardized-management` y la tabla Periodo (`row-icon` `calendar`), IGV,
  Base legal, Estado (Vigente `green` / Programado `blue` / Finalizado `gray`) y
  Acciones, en orden cronológico. No hay cabeceras ni botones dentro del panel.
  La columna Impuesto solo aparece si más de un país tiene IGV reducido. Un
  periodo de año completo se nombra por su año («2026») y otro por sus fechas
  completas («01/03/2028 – 31/12/2028»). En móvil la tabla se desliza en
  horizontal, como el resto de listados.
- Crear o editar un periodo abre un modal compacto: cabecera solo con
  «Nuevo periodo» o «Editar periodo» y X; campos Impuesto (solo lectura),
  Desde, Hasta opcional e inclusivo, IGV % con la ayuda «Total que sale en el
  comprobante (IGV + IPM)» y Base legal; la nota del pie dice a cuántas empresas
  acogidas se aplica. La propuesta empieza donde termina el último periodo y dura
  un año. Si los periodos registrados terminan en 30 días o menos, o ya no
  cubren hoy, un `InlineNotice` `warning` sobre la tabla pide registrar el
  siguiente.
- Las propinas de un local se editan dentro del formulario del local (sección
  «Propinas»), no desde un botón en la fila de Locales.
- El onboarding de plataforma se presenta como un wizard de cinco pasos:
  Empresa → Plan y contrato → Fiscal → Primer local → Administrador. La confirmación final crea el tenant
  completo de forma transaccional; avanzar entre pasos no persiste datos parciales.
- El paso Fiscal del alta muestra, debajo de «Impuesto incluido en el precio»,
  la misma casilla «IGV reducido MYPE (restaurantes y hoteles)» que el perfil
  fiscal (componente compartido `SpecialRegimeSwitch`), solo si el país elegido
  tiene IGV reducido. Cambiar de país la desmarca; marcada, la empresa nace
  acogida en su primer perfil fiscal.

## Informes

«Rentabilidad» reutiliza los filtros, indicadores, pestañas internas, tabla y
exportaciones de Informes. Todos sus datos corresponden al local elegido en la
barra superior; no añade otro selector de local. El filtro es únicamente el
periodo. Producto y categoría comparten la misma tabla paginada. Los costos y
márgenes desconocidos se muestran con «—» y la etiqueta «Costo incompleto»;
el aviso compartido explica que el margen cubre solo ventas con costo conocido.
Merma y consumo del personal se informan aparte. No se introducen colores de
estado ni variantes locales nuevas.

Los indicadores de Rentabilidad concentran sus acentos en ventas (`primary`),
margen conocido no negativo (`brand`) y ventas sin costo registrado (`warning`
solo cuando existen líneas sin costo). Costo registrado, devoluciones y merma
usan `neutral`. El margen desconocido también es neutro y el negativo usa
`danger`. Se reutilizan los tonos suaves de `IconTile`, con cifras oscuras;
no se tiñen tarjetas completas ni se modifican los estados de pedidos o pagos.

Los nombres largos de producto se envuelven dentro de 240 px en escritorio y
160 px en móvil; la primera columna no debe ocultar las cifras al desplazar
la tabla. En móvil, los campos con icono de Informes reservan una envoltura
de 46 px mediante tokens existentes para conservar 44 px de control interior.

La pestaña «Clientes y comprobantes» nombra sus dos contenidos directamente;
el resumen interno se llama «Resumen de comprobantes», evitando «Fiscal»
como nombre de navegación.

La navegación de informes usa `Tabs` compartido con nombres cortos en
escritorio. Hasta 1200 px se reemplaza por un `Select` «Informe» con los nombres
completos y las mismas opciones autorizadas; así todos los informes se pueden
encontrar sin recorrer tarjetas ni desplazar una tira horizontal en móvil.
Solo se describe el informe seleccionado. En la vista compacta el selector ya
identifica el informe y no se repite su título dentro del panel de filtros.

El panel agrupa periodo y «Tipo de atención» cuando corresponde. Sus opciones
son Salón, Recojo en local y Delivery; WhatsApp es un origen histórico y los
pedidos QR de mesa se agrupan en Salón. El catálogo llega del backend en
`meta.channelOptions`, sin listas comerciales en el frontend. La consulta se realiza al
entrar o cambiar filtros, sin sondeo, reconexión, actualización al recuperar el
foco ni botón Actualizar. Los periodos predefinidos (Hoy, Últimos 7 días, Este
mes y Mes anterior) se eligen en un `Select` y muestran las fechas como texto regional;
Desde y Hasta aparecen únicamente con «Personalizado», con errores junto a los
campos y sin consultar ni exportar rangos vacíos, invertidos o mayores a 366 días.
Excel y Ver PDF son acciones secundarias del informe activo, dentro del panel,
con texto visible también en móvil. Usan `DocumentButton` (aprobado 2026-12-03):
logotipos SVG locales en sus colores originales, Excel verde y PDF rojo, con
texto y borde de la familia del formato. Sus tokens `file-excel-*` y
`file-pdf-*` son identidades de archivo, sin semántica de éxito o anulación.
No se agregan colores a los estados ni se
cambian los indicadores, las tablas o las reglas de acceso del informe.

## Componentes y estados

- Usuarios y permisos se separan en dos pestañas. Un usuario puede tener varias asignaciones rol–local. El editor de rol separa claramente «Accesos al sistema» (opciones del menú) de «Permisos de acción» (operaciones dentro de cada pantalla); nunca se presentan como un único concepto. El Administrador de plataforma es el único `[*]`: ve todo el catálogo de módulos aunque estén desactivados, en desarrollo o planificados, y es el único que puede habilitar módulos para una empresa. El Administrador de empresa usa permisos explícitos y nunca recibe `*`. Los demás roles predeterminados permiten adaptar accesos y permisos conservando nombre y descripción, y los roles personalizados permiten editar toda su definición. La activación se realiza desde la tabla, nunca dentro del formulario. En móvil (≤600 px) el editor de rol ocupa la pantalla completa como la Comanda, con un solo desplazamiento y pestañas + búsqueda fijas arriba; las pestañas omiten contadores para que «Acciones» no se corte y los checks queden a la vista (detalle en `04_COMPONENTS.md`). En todos los anchos el editor tiene un solo desplazamiento (el del form, sin padding propio del cuerpo); el título de la cabecera fija es el nombre del rol («Cajero», en caja normal como está registrado; «Nuevo rol» al crear) y la línea de contexto dice la acción («EDITAR ROL PREDETERMINADO» / «EDITAR ROL PERSONALIZADO»), así el rol editado sigue visible al desplazar los permisos; el rol predeterminado muestra solo su descripción de lectura con `Status` gris «Protegido» (no campos bloqueados ni aviso); la búsqueda usa placeholders cortos («Buscar opción…», «Buscar permiso…») que caben a 390 px; cada grupo es una fila con línea fina (sin tarjetas anidadas) y conteo «x de y» tabular; lo marcado va en `ink-950` seminegrita con check `primary-600` y lo no marcado en `ink-500`; en escritorio los permisos se ordenan por columnas (`columns:2`, la izquierda se lee de arriba abajo y luego la derecha), nunca en zigzag, con las casillas alineadas al título del grupo; el `Select` «Todos · Asignados · Sin asignar» filtra la vista sin alterar el conteo del grupo.

- Área táctil mínima de 44 por 44 px en móvil.
- Skeleton con forma final: el de tablas reproduce cabecera y filas con
  celdas alineadas a las columnas reales (incluyendo icono, título y subtítulo
  en la primera celda), no barras o cuadrados planos.
- Estados con texto e icono; nunca solo color. Activo/Activa usa un check
  circular verde; Inactivo/Inactiva usa un signo menos circular neutro. Se
  construyen con `Status active={...}` para compartir semántica y geometría.
  Activar/Desactivar se maneja con un switch dibujado (`RowActionButton`
  `activate`/`deactivate`, 2026-11-25): pista de 40 × 24 px y perilla blanca de
  20 px; encendido en verde `brand-600` con la perilla a la derecha, apagado en
  gris neutro `ink-300` con la perilla a la izquierda. Apagado no es rojo:
  desactivar no es un error. Con el switch apagado, la identidad de la fila
  (primera celda) baja a `ink-500`.
  El tooltip indica la acción siguiente y el nombre accesible identifica el
  registro sin cambiar al alternar el estado. La desactivación conserva su
  confirmación. Check y símbolo de prohibición no se usan como estas acciones.
- Contraste WCAG AA y foco visible con `primary-600`.
- Alertas de éxito, error e información usan un diálogo global centrado, icono
  semántico, título, explicación breve y acción «Aceptar». El botón «Aceptar»
  usa `--control-height` como todos los demás botones. El comportamiento y
  jerarquía siguen el estándar de Bodegas, reinterpretado con tokens Foods.
- En la respuesta de éxito, el círculo de 76 px es verde restaurante `brand-600`, con
  check blanco `surface` de 36 px centrado. Es una señal de resultado, no una
  variante sólida de los chips de estado, que mantienen sus fondos tenues.
  Toda la composición conserva la paleta Foods: círculo `brand-600`, título
  `ink-950`, superficie `surface` y texto secundario `ink-600`. «Aceptar» es
  cierre secundario neutro, blanco con borde `line-strong`, nunca un CTA menta.
  No lleva otro check redundante y usa `radius-pill` en móvil.
  Las referencias externas aportan movimiento, nunca sus colores ni valores
  hexadecimales locales; no se redefine la paleta para este modal.
  El panel deja 64 px sobre el círculo, debajo de la fila de la X, y 32 px al
  pie. Título de 18 px / 700 y explicación de 14 px: el resultado tiene mayor
  jerarquía que la descripción. El panel solo se funde en 280 ms (`easing-out`);
  no escala junto al icono. La forma verde usa una capa independiente del check:
  comienza un 30% más grande (`scale(1.3)`) y se contrae hasta `scale(1)`
  con un rebote leve de recuperación. Conserva `border-radius: 50%` y la
  misma escala en ambos ejes durante toda la entrada: nunca se aplana,
  alarga, desplaza ni cambia de contorno. Solo se anima transform en esa
  capa de 76 px, con `easing-spring` y `duration-dialog` (520 ms), sin
  dependencias, esperas ni bucles. Cada respuesta reinicia
  la entrada del símbolo. El check blanco de trazo `stroke-3` permanece centrado
  y sin deformarse; se funde en 200 ms desde los 280 ms, sin barrido lateral.
  Los textos permanecen quietos, sin esperas independientes. La secuencia se
  asienta en 520 ms; la salida del panel es un fundido de 160 ms.
  Movimiento reducido conserva solo un fundido breve, sin expansión ni rebote.
  Error, información y confirmaciones conservan sus variantes independientes.
  Referencia de secuencia observada: [Rappi, confirmación alrededor de 4:57](https://www.youtube.com/watch?v=FEit2N2jcYg&t=297s).
  Se adapta el símbolo de confirmación, no la marca, pantalla verde completa
  ni una carga simulada: el feedback aparece solo después de confirmar el API.
- Éxito/error sustituyen los diálogos de la acción: se cierran primero mediante
  `Dialog.onResponseClose` y luego se muestra la respuesta real del API. No hay
  formularios desenfocados detrás del aviso ni confirmación adicional de descarte.
  La validación previa se muestra junto a los campos, sin modal de respuesta; la única
  excepción es superar las existencias en la Comanda, que usa el aviso `info` (ver Comanda).
- Excepción operativa: Cocina no muestra ese diálogo al pasar una comanda a
  Preparando/Por entregar; el cambio entre paneles confirma la operación. Los errores
  conservan el aviso. Éxito se cierra automáticamente o con Aceptar/X; errores e
  información requieren una acción explícita. Escape y el fondo no cierran los
  modales; los formularios conservan X/Cancelar. Todos reutilizan `Dialog` para
  retener y restaurar el foco, sin agregar nuevas formas de cierre.
- Confirmaciones destructivas son diálogos independientes: identifican el registro,
  conservan «Cancelar» como acción segura y bloquean la repetición durante el envío.
  Las confirmaciones positivas (`tone="success"`) usan símbolo `brand-600` y
  check blanco, con título legible al lado; confirmar sigue siendo una acción
  azul pendiente. Las destructivas conservan símbolo rojo tenue y confirmación
  roja; nunca se presentan en verde. El check blanco sobre verde vivo es la
  misma elección gráfica explícita de `IconTile`, no texto blanco sobre verde.
  La composición es simple: icono y título alineados verticalmente en una fila,
  frase y acciones dentro de una sola superficie, sin tarjetas internas ni divisores. La frase usa texto regular y
  negrita únicamente en el nombre del registro. Impacto e historial solo se
  muestran si aportan información necesaria para decidir; productos y categorías
  usan una pregunta breve sin explicaciones genéricas. Los botones no repiten
  el icono de advertencia; en móvil comparten el ancho y el área táctil estándar.
  La apertura usa un fondo gradual de 200 ms y un Scale Punch elástico de
  520 ms en el panel: crece desde el centro, supera levemente su tamaño final
  y se asienta con rebotes decrecientes. Se desactiva con movimiento reducido.
- En todo modal de registro o edición, el botón de guardado solo dice
  «Guardar» (sin sufijos como «producto», «categoría», «mesa» o «zona», y sin
  variantes como «Guardar cambios»). El estado ocupado dice «Guardando…».
  Esta regla aplica a productos, categorías, zonas y cualquier otro registro.
  Excepción: cuando el botón fija un estado del flujo distinto de la acción
  principal («Guardar borrador» frente a aprobar una orden de compra), el sufijo
  distingue la intención.
- Los botones «Guardar» y «Cancelar» de un mismo footer tienen idéntica altura
  (`--control-height`). El ícono de «Guardar» es un check (✓), no un disquete.
- La cabecera de los modales de registro usa el patrón compartido: padding
  horizontal de 24 px en escritorio y 16 px en móvil, título h2 de 18 px sin
  icono que lo preceda. La X es blanca
  sin contorno, con área táctil de 44×44 px; no se fijan dimensiones
  locales para reducir la cabecera. Durante el guardado la X conserva su blanco
  y opacidad completa, aunque esté deshabilitada para evitar cierres prematuros.
  Formularios como Producto usan `ModalForm` y `ModalBody` para que solo el cuerpo
  se desplace; no mezclan un formulario sin padding con los márgenes negativos
  del patrón heredado. El pie mantiene 24/16 px horizontales y 10 px entre acciones.
- **No duplicar controles de estado dentro del modal de edición.** La
  activación y desactivación de cualquier registro (producto, categoría, etc.)
  se maneja exclusivamente desde el botón de acción de la tabla. Los
  formularios de edición no incluyen switches de estado activo/inactivo.
- Notificaciones viven en un desplegable desde la campana. **Patrón Dinely
  (2026-12-04, sustituye la cabecera azul marino y las líneas entre filas;
  el punto sin leer se recupera a pedido del usuario el 2026-12-07):** panel blanco de 320 px, 16 px bajo la campana, borde
  `line`, `radius-card` 16 px y sombra `0 12px 30px` `ink-950` al 12 %; entra
  subiendo 8 px con fundido. Cabecera blanca con línea inferior `line` y relleno
  14 × 18 px: «Avisos»
  14 / 700 `ink-950`, píldora suave roja «N nuevos» (`danger-500` sobre su tinte
  al 12 %, solo con avisos sin leer) y «Marcar como leídos» como texto naranja
  `primary-600` de 12 px alineado a la derecha (44 px de alto en móvil). Sin
  icono antes del título y **sin X**, como Dinely: se cierra con la campana,
  Escape o tocando fuera. La campana abierta o señalada se pinta naranja sólido
  `primary-600` con el icono blanco, como el botón de icono de Dinely.
- Lista de avisos: máximo 340 px con desplazamiento, sin líneas entre filas,
  6 px arriba y abajo. Cada fila
  10 × 18 px con 12 px entre columnas: círculo de 38 px (o billetera) | título
  13 / 600 `ink-950` (interlineado 1,3), detalle 12 px `ink-400` y antigüedad
  11 px `ink-300` (`#94A3B8`, como Dinely) en su propia línea, ambos con
  interlineado 1,55 | monto de los pagos. Las filas son blancas, leídas o no,
  como el desplegable de Dinely. Desde el 2026-12-07, por solicitud del usuario,
  los avisos sin leer muestran un punto naranja `primary-600` de 8 px al extremo
  derecho; los leídos no llevan punto. En pagos, el punto aparece junto al monto.
  No hay etiquetas visibles «Sin leer»/«Leído»: ese texto se conserva solo para
  lectores de pantalla. El contador mantiene los avisos sin leer. Hover `cloud-25`.
- Icono de cada aviso (iconos Tabler, como Dinely): círculo suave con el color
  de su tono sobre su tinte al 12 % (ámbar al 14 %) e icono de 16 px. El tono no
  cambia al leerlo. `noticeTone`: pedido nuevo (mesa `tables`, mostrador
  `store`, delivery `motorbike`, recojo `shoppingBag`) en verde `brand-600`;
  listo para entregar `serviceBell` (campana de servicio, aprobada 2026-12-07)
  en morado `purple-600` (Por entregar); cuenta
  pedida `receipt` y cuenta sin cerrar `hourglass` en ámbar `warning-600`; llama
  al mozo `handStop` en celeste `sky-500`; delivery sin repartidor `motorbike`,
  recojo atrasado `clockAlert` y reserva cancelada por no llegar `calendarX` en
  rojo `danger-500`; pago sin billetera reconocida `wallet` en violeta
  `digital-500`. El aviso emergente usa el mismo círculo y su barra de tiempo
  toma el color del tono.
- Pagos como movimiento (2026-11-21): título = quien pagó (o «Pago recibido»
  sin remitente), debajo la billetera («Yape», una línea cada uno, con elipsis)
  y a la derecha el monto 16 px negrita `ink-950` con cifras tabulares
  (`noticePaymentSummary`). La billetera no usa logotipo: es un círculo lleno
  con su nombre en minúsculas, blanco, cursiva y negrita («yape», «plin»).
  Colores `--wallet-yape` (#742284) y `--wallet-plin` (#00b8c8); el círculo es
  decorativo y la billetera se nombra en texto debajo del título. El monto usa
  el símbolo de la moneda del catálogo («S/»), nunca el código ISO («PEN»).
  Barra de desplazamiento fina como en los modales; el foco del teclado de la
  fila es un contorno interior de 2 px `primary-600`.
- Interruptor «Avisos con sonido» al pie (2026-11-22, se mantiene con Dinely
  por decisión del 2026-12-04): fila de 48 px sobre línea fina `line`,
  etiqueta 13 / 600 `ink-950` y pista 40 × 24 (`primary-600` encendida) con
  perilla de 20 px, como el panel de reparto; hover `cloud-50`. Los pagos Yape
  y Plin conservan su sonido.
- Aviso emergente (2026-11-04, compacto aprobado 2026-12-07): solo cuando llega
  un aviso nuevo con la campana cerrada, **arriba a la derecha**, 12 px bajo la
  barra superior y junto a la campana que lo originó (380 px; en móvil a todo el
  ancho con margen de 16 px, a la altura del popover), por encima de los modales
  (`--z-toast`). Todo el aviso es un botón que abre el detalle igual que en la
  lista (presión `--press-scale`); la X lo descarta. Superficie blanca continua,
  borde neutro `line`, radio 16 y sombra `--elevation-3`; el hover tiñe la tarjeta
  completa de `cloud-25`, sin borde naranja ni columna separada para el cierre.
  Círculo semántico compartido de 38 px, centrado verticalmente, separación de
  12 px y relleno lateral de 16 px. Título Plus Jakarta Sans 16 / 700, hasta dos
  líneas. En `order_ready` el sujeto del título canónico (mesa, cliente o pedido)
  encabeza el aviso junto a `Status` suave «Por entregar», tomado de
  `orderStatus("listo")`; la frase «listo para entregar» no se duplica. Debajo,
  origen y antigüedad comparten una fila flexible de 12 px `ink-600`, separados
  por «·». El código que acompaña al origen queda en la lista completa, sin
  repetirse en el aviso compacto. Los textos que no siguen el formato canónico
  se conservan íntegros. El contador adicional reutiliza `Tag` gris; sin flecha
  aislada ni botón «Ver». La campana de servicio `serviceBell` está centralizada
  en `design-system/icons.tsx`, con la misma retícula de 24 px y trazo 1.75 del
  set; es el glifo específico aprobado, sin añadir otra biblioteca. Se comparte
  entre el aviso y la lista de la campana. El cierre es neutro y
  tiene un área de 44 × 44 px en todos los tamaños, con espacio reservado en el
  contenido. Entra desde arriba
  (`--duration-slow`, `--easing-out`) y sale hacia arriba más rápido
  (`--duration-fast`). Una barra de 2 px del color del tono, con extremos redondeados,
  márgenes laterales de 16 px y 8 px al borde inferior, muestra los 8 s restantes;
  el tiempo y la barra se detienen al señalarlo, enfocarlo o con la pestaña
  oculta, y continúan donde quedaron. Un aviso nuevo reemplaza al visible y
  reinicia entrada y tiempo. Sin botón «Ver»; el móvil vibra
  brevemente si el usuario ya interactuó. Con movimiento reducido no hay
  animación ni barra.
- Sonido de avisos (2026-11-22): **un solo sonido** para lo que pide atención
  (pedido de mesa por QR, delivery, recojo, pedido listo, pide la cuenta, llama
  al mozo) y **el mismo dos veces** para lo que se agrava con el tiempo
  (delivery sin repartidor, recojo atrasado). Es un «ding-dong» propio de dos
  notas que bajan (sol–mi), distinto de la escalera de Yape y del brillo de
  Plin, que siguen con su sonido propio. Callan el pedido de mostrador (lo creó
  el cajero) y la cuenta abierta hace mucho (informativa). Avisos que llegan
  juntos suenan una vez (gana la alerta); suena solo una pestaña por usuario y
  local; cada aviso suena solo para los roles que lo reciben. Al pie del panel,
  interruptor «Avisos con sonido» de 48 px sobre línea fina, con la misma
  pista que el panel de reparto; se guarda por usuario en ese navegador y no
  silencia los pagos. Va al pie y no en la cabecera porque en móvil la
  cabecera marino ya ocupa su ancho.
- Motor de sonido único (2026-11-22): la campana, los pagos Yape/Plin y el
  panel de reparto suenan por un solo `AudioContext` de la página
  (`src/shared/audio`: `playTones`, `unlockAudio`, `useAudioBlocked`). Un toque
  o tecla los habilita a la vez; cada dominio solo define sus notas (`Tone`) y
  ninguna pantalla crea su propio contexto ni osciladores.
- El éxito de un registro se comunica mediante la alerta global después de que la
  API confirme la operación. Nunca se anticipa éxito ni se pierde el error remoto.

### Registro de pedidos sin mesa

Pedidos ofrece «Nuevo pedido» únicamente con `orders.manage`. El modal comparte
cabecera compacta con título y X, campos `FormField` y primitivas del design
system. Contacto y entrega forman una rejilla uniforme; dirección ocupa dos columnas
y referencia el ancho completo. La carta y el resumen se presentan en dos columnas
en escritorio y en una sola desde móvil, sin un wizard artificial ni textos redundantes.
La carta comparte catálogo, skeleton, error con Reintentar, vacío y paginación de Salón.
Los estilos del catálogo admiten ambos contenedores desde una sola definición,
sin copiar reglas ni aplicar el layout de pantalla completa de Salón al modal.
El resumen permite cambiar cantidad, quitar productos, configurar menús y añadir notas;
los importes se alinean en una franja neutra y el total usa azul primario.
Cabecera y footer permanecen visibles; el cuerpo tiene scroll vertical acotado.
En móvil el modal ocupa la pantalla, los controles conservan 44 px y las acciones
usan ancho completo. Si el footer permite salir sin guardar, Cancelar es neutro; lleva una única acción
primaria con el icono `send`: «Enviar a cocina». Durante el envío muestra
«Enviando…» y bloquea edición.

## Tablas y paginación

- Densidad compartida (2026-11-24): filas de 48 px y cabecera de 36 px en
  escritorio, con padding horizontal de 12 px y la misma tipografía. En móvil
  (≤600 px) o puntero táctil se conservan filas de 56 px, cabecera de 40 px y
  acciones de al menos 44 px. Las alturas son mínimas: las filas crecen si el
  contenido ocupa varias líneas. `table-row-height`, `table-header-height` y
  `table-cell-padding-inline` gobiernan la densidad y los skeletons; no se
  reduce la legibilidad ni el área táctil para compactar.
- Jerarquía global de `DataTable` (aprobada 2026-11-24): datos en peso regular,
  identidad principal e importes relevantes en seminegrita (600), metadatos y
  líneas secundarias en regular (400). Los tokens `table-cell-weight`,
  `table-primary-weight`, `table-amount-weight` y `table-secondary-weight` son
  la fuente compartida; no se recuperan negritas por pantalla. La primera celda
  aporta la identidad por defecto; `table-primary` permite identificarla en otra
  columna y `table-amount` marca importes relevantes. `Status`, acciones y
  controles conservan sus pesos y variantes aprobados.
- Los tiles `row-icon` puramente decorativos se omiten cuando la celda ya tiene
  identidad textual. Se conservan fotos, iconos con etiqueta accesible o rol
  informativo y `data-table-icon="informative"`; las acciones no se ocultan.
  Sin tile, los datos secundarios se alinean con el nombre. Si el canal de un
  pedido se oculta en móvil, su etiqueta textual pasa bajo el cliente o mesa:
  quitar el icono no puede hacer perder ese dato. Esta regla vive en el CSS
  compartido y se aplica a todos los listados `DataTable`.
- Contraste (2026-11-25, todas las tablas): datos en `ink-700` y segunda línea
  (`small`) en `ink-500` de 12 px. Los importes marcados con `table-amount` se
  alinean a la derecha junto con su cabecera, en cualquier columna. Un registro
  anulado o cancelado muestra su importe tachado en `ink-500` (Gastos, Pedidos).
  En Gastos la segunda línea de la fecha muestra solo la hora cuando el registro
  es del mismo día operativo; si no, fecha y hora cortas.
- Cabecera en marino `navigation-900` con texto blanco en caja normal
  (12 px / 600, sin mayúsculas ni tracking), así el azul `primary-600` queda solo
  para acciones. Sin filas alternas: las filas se separan con una línea fina
  `line` y hover `primary-25`. Acciones iconográficas consistentes; el color
  semántico se reserva para estados. Aplica también a cabeceras de listas en
  grilla (Disponibilidad).
- Los títulos de columna se escriben en caja normal en el JSX («Medio de pago»,
  «Cliente / mesa», «Acciones»); solo las siglas conservan mayúsculas (RUC,
  IGV, DNI, QR).
- La columna de acciones mide lo que sus botones (`width:1%`): sin espacio
  vacío a la derecha. Los tooltips de cualquier botón de la última columna se
  anclan al borde derecho y crecen hacia la izquierda; centrados, aunque
  invisibles, ensanchaban el área desplazable y dejaban un hueco a la derecha.
- Celdas de dos líneas (`<b>` + `<small>`) solo cuando el dato secundario no
  tiene columna propia; nunca se repite en la segunda línea un valor que ya
  muestra otra columna o un filtro.
- Las barras de filtros de listados usan `Select chip` (ver «Identidad de
  iconos, indicadores y filtros»).
- Escala tipográfica única para todas las tablas, definida en
  `src/design-system/styles/data-table.css` y los tokens, nunca sobrescrita por módulo: cabecera y líneas secundarias usan
  `--font-size-label` (12 px); celdas, paginación y controles usan
  `--font-size-control` (13 px en escritorio). La cabecera conserva peso 600.
- La paginación informa el rango visible y total, permite 10, 20 o 50 filas y
  muestra páginas, elipsis, anterior y siguiente con estado activo inequívoco.
- Toda tabla de gestión incluye paginación, incluida la de categorías. Si el API
  entrega la lista completa (Recetas, Entregas fallidas, Historial de pagos de
  suscripción, Historial mensual de Concierge), se pagina en el navegador con
  `useClientPagination` (`@/shared/hooks/use-client-pagination`) y la misma
  `Pagination`; una búsqueda nueva vuelve a la primera página. Las listas cortas de
  configuración (series por local, canales por país, periodos del IGV reducido,
  centrales de delivery) no paginan.
- La paginación es una primitiva única y compartida. No se replica su cálculo,
  marcado ni estilos dentro de los módulos de negocio.
- No conservar paginadores antiguos ni sus reglas (`catalog-pagination`, `pagination-meta`, estilos
  genéricos de `.management footer` o flechas generadas con pseudo-elementos).
  La geometría base, los controles y la adaptación móvil de `Pagination` pertenecen
  exclusivamente a `src/design-system/styles/pagination.css`, compartido por todas
  las tablas. No se corrigen conflictos con excepciones locales ni `!important`:
  Anterior/Siguiente activos conservan fondo primario y texto blanco;
  deshabilitados usan fondo y texto neutros, con radio y altura estándar.
- El botón «Nuevo» va alineado a la derecha de los tabs de producto/categoría,
  no en el encabezado de página. En móvil se apila debajo de los tabs.
- Las tablas informativas conservan filas y columnas en móvil, con desplazamiento
  horizontal accesible por toque y teclado, sin ocultar la barra de desplazamiento.
  `DataTable` ofrece el contenedor con nombre accesible; su CSS reside en
  `src/design-system/styles/data-table.css`, y Tailwind compone el wrapper.
  El CSS compartido se registra una vez desde el layout para mantener las tablas
  heredadas durante la migración. La paginación móvil es compacta.
- Kárdex activa `DataTable scrollbarPosition="top"`: la barra horizontal aparece
  sobre la cabecera cuando las columnas exceden el ancho disponible, sincronizada
  con el desplazamiento por teclado o toque de la tabla, sin duplicarse al pie.
  La pista y el control permanecen visibles sin hover; no usa `hover-scroll` ni
  el modo fino de barras superpuestas del navegador.
- Todos los formularios usan los mismos labels, inputs, selects, áreas de texto,
  foco azul operativo y estados ocupado/deshabilitado.
- **Altura única de control.** Todo control interactivo de una misma barra o
  formulario mide exactamente lo mismo: buscadores, selects, botones de filtro,
  botones de acción, botones de paginación y botones de modal usan
  `--control-height` (38 px en escritorio, 44 px en móvil). Ningún botón usa
  alturas fijas distintas; un valor literal fuera de `--control-height` se
  considera defecto.
- `--control-height` vale 38 px en escritorio y se redefine a 44 px en
  `@media(max-width:600px)` para conservar el área táctil. Un solo cambio de
  token reajusta toda la aplicación; no se permiten overrides `!important`
  por control ni excepciones arbitrarias por pantalla. Los dispositivos con
  puntero táctil también usan 44 px, independientemente del ancho.
- Los controles cuadrados de icono usan `--control-height` en ancho y alto para
  alinearse con los campos vecinos. Los inputs anidados dentro de un contenedor
  con borde usan `calc(var(--control-height) - 2px)`.
- Campos y controles estructurales conservan radio de 6 px; los botones de
  texto usan 6 px en escritorio y `radius-pill` en móvil. Los 14 px se reservan
  para tarjetas y paneles.
- En escritorio, los campos usan 38 px de altura,
  radio de 6 px, borde neutro y texto de 13 px. En móvil aumentan a 44 px para
  conservar el área táctil. El foco usa anillo azul Foods y el error rojo semántico.
- Los inputs compuestos con prefijo (montos, «S/») declaran el borde en el
  contenedor, no en cada parte; el prefijo y el input interno no duplican ni
  omiten bordes. El foco se aplica al contenedor con `:focus-within`.

## Responsive

Disponibilidad reorganiza sus cinco columnas según el ancho del panel, con
la acción `clock` «Historial» accesible también en solo lectura. Agotar y Guardar
cupo abren un formulario compacto con **motivo de un toque**: opciones de
selección única de 44 px (`availability-reasons`) que entrega el API
(`soldOutReasons`: Se acabó, Sin insumos, Calidad o merma, Otro;
`quotaReasons`: Producción adicional, Corrección de conteo, Otro), con la
primera preseleccionada para que en hora punta el cambio quede en dos toques.
Solo «Otro» abre un «Detalle» obligatorio; las demás opciones no piden texto.
**Reactivar no pide motivo** y guarda en un toque. Ajustar cupo muestra
anterior/nuevo como lectura. No añade confirmaciones sucesivas ni catálogos
locales de motivos.
El historial reutiliza tabla, fecha regional y paginación del sistema: Fecha y
hora, Cambio, Cantidad, Motivo y Usuario, con X como único cierre. Los valores históricos
desconocidos se explican sin mostrar ceros ficticios. En móvil, motivo ocupa el
ancho completo y el historial usa scroll horizontal controlado dentro del modal.

Toda pantalla se valida desde 390 px. En móvil se reorganizan filtros, acciones
y detalle; no se limita a apilar columnas de escritorio.

### Presentación del artículo en Compras

Inventario ofrece «Editar artículo» desde el lápiz de cada fila, con Nombre,
Unidad, Stock mínimo y Stock óptimo; no lista presentaciones de compra
(2026-11-24): se crean en Compras y solo el cambio de unidad las oculta. Cada
local ve solo sus artículos: la ficha (nombre y unidad) es de la empresa y
existencia, niveles y estado son del local. Desactivar es por local y usa el
interruptor de la fila; los artículos y sus presentaciones nunca se eliminan
(detalle en `04_COMPONENTS.md` › Editar artículo). El editor usa el cuerpo y pie del modal compartido
(`ModalForm`/`ModalBody`, sin CSS local) y el foco inicial cae en el Nombre. El
nombre llega prellenado; si es vendible, la ayuda
explica que también se usa en Carta y productos. Duplicados se marcan junto a
Nombre y conservan lo escrito. Guardar actualiza el catálogo y los niveles sin
modificar existencias ni documentos anteriores; se respeta `inventory.manage`.

El registro muestra «Unidad de inventario», «Presentación de compra» y su contenido, sin filas de
«Otra presentación», radios de «Predeterminada» ni «Nueva combinación».
Si la unidad es contable según el API (`unitCountable`: botella, lata, unidad,
paquete, bolsa o caja), el contenido sube de 1 en 1 desde 1. Un contenido menor
a 1 muestra bajo el campo «La presentación debe contener al menos 1 botella…»,
oculta la equivalencia y bloquea Guardar en el registro y en «Presentación de
compra». Kilos y litros conservan pasos de 0.001. El frontend no fija la lista
de unidades contables: la recibe del API.
Presentación y contenido comparten dos columnas en escritorio y se apilan en
móvil; se evita una tarjeta adicional dentro de la sección existente. El +
de Unidad de inventario y el de Presentación de compra reutilizan el mismo `IconButton`, contenedor
y separación del selector; ambas filas comparten ancho y rejilla, sin márgenes
adicionales. El + junto al selector de Presentación abre un diálogo
breve con Nombre únicamente, X, Cancelar y Guardar. Códigos y preferencias
globales no se solicitan al usuario. Las opciones provienen del backend; las
combinaciones habituales ya se inicializan al crear la empresa. La conversión
se completa por artículo y se explica con una equivalencia breve, sin adivinar
cantidades ni modificar el historial de compras. La compra individual muestra
el nombre remoto de la unidad (por ejemplo, Botella), nunca «Unidad base»;
conserva el código técnico `unit` y contenido 1. Los mismos términos se utilizan
en las órdenes y los ajustes de inventario, sin cambios del contrato ni de stock.

## Facturación electrónica

- **Cobro (POS):** si el módulo está activo pero el local aún no puede emitir
  (emisor, credenciales o series), el pago que salda la cuenta o la selección de productos muestra un
  `InlineNotice` `warning` «Boleta y factura no disponibles» con el motivo del API,
  en lugar de ocultar la opción.
- **Cobro (POS):** sección «Comprobante» al final de la columna de captura, solo si la
  facturación está activa para el local y el monto salda la cuenta o los productos
  elegidos para este cobro. «Sin
  comprobante / Boleta / Factura» usa `Tabs` (cambia el modo del formulario) con
  el valor inicial configurado por local. Boleta: «Documento» opcional y
  «Número»; el nombre aparece solo con documento. Factura: identificación
  fiscal (etiqueta del API, «RUC» en Perú), «Razón social» y «Dirección»
  opcional. Errores en línea; el backend valida de nuevo. Con comprobante no
  hay aviso de éxito ni ticket de pago: se abre `FiscalPrintDialog` (mismo
  `PdfViewer` `sm`, sin subtítulo: el título ya es «Factura F001-1») con la franja de contexto
  «Cobro registrado. Enviando el comprobante…» y `Spinner`. Espera hasta 8 s la
  respuesta de la autoridad y abre el PDF; si el documento ya está firmado,
  «Imprimir sin esperar» (`ghost`) lo abre antes. Sin respuesta a tiempo se
  imprime igual con el `Status` del comprobante y «Firmado; la confirmación se
  reintenta sola.»; Observado muestra el motivo. Rechazado o sin firmar no
  imprime: `ErrorState` con el motivo del API y «Ver ticket de venta»
  (`ghost`, icono `eye`). «Sin comprobante» conserva el ticket de venta.
  Aceptado es el caso normal y no muestra franja de estado (2026-11-04): solo se
  informa lo que el cajero debe atender (pendiente, observado, rechazado).
- **Representación impresa (80 mm):** emisor (nombre comercial, razón social,
  RUC, dirección), título y número fiscal, fecha de emisión, cliente solo si
  fue identificado, `PED-`, líneas, «Valor de venta», cada impuesto, TOTAL,
  importe en letras, QR de 30 mm, «Valor resumen» y las leyendas del API; en
  pruebas cierra con «AMBIENTE DE PRUEBAS: SIN VALIDEZ TRIBUTARIA.». Textos
  legales y QR vienen de `printout`; la web solo maqueta con el renderizador
  compartido `src/shared/ticket/ticket-80mm.ts` (también lo usa el ticket de
  pago) y nunca dice «No es un comprobante fiscal».
- **Reimpresión en Ventas y en el detalle de cobro del POS:** el detalle trae
  `fiscalDocument` y la identidad agrega una línea con icono `receipt`/`invoice`
  y «Boleta B001-1»; el `Status` del comprobante aparece solo si no está
  Aceptado (color solo para excepciones). «Previsualizar» abre lo que se
  entregó al cobrar (`deliveredDocument`): el comprobante sin espera si tiene
  valor fiscal (aceptado, observado o pendiente de confirmación) y el ticket de
  pago si no hubo comprobante. Con comprobante Rechazado o Anulado abre el
  ticket de pago con la franja «Boleta B001-1 · Rechazado. Este ticket no es un
  comprobante fiscal.» (`ticketNoticeFor`).
- **Comprobantes** (`/receipts`, menú Control): búsqueda por número, cliente o
  pedido, filtro de estado, tabla Comprobante · Fecha · Cliente · Total ·
  Estado. El detalle usa `DetailHero` (total y estado), `DetailFacts`, una
  lista de líneas sin cabecera oscura y los totales «Valor de venta», cada
  impuesto con su tasa y «Total». «XML firmado» y «CDR de SUNAT» son botones
  secundarios con icono `download` cuando el API los lista en `files`; el
  código de respuesta solo se muestra si el comprobante no fue aceptado.
  «Ver comprobante» (secundario, icono `eye`) aparece antes de los archivos
  cuando el API entrega `printout` y reemplaza el detalle por el PDF; al
  cerrarlo vuelve al detalle.
  «Reenviar» (secundario) solo con error de envío. El número fiscal y `PED-`
  son las únicas referencias visibles.
- **Estados fiscales** (mapeo central `fiscalStatusView`): Emitiendo `sky`,
  Aceptado `green`, Observado `orange`, Con error `orange`, Rechazado `red`,
  Anulado `gray`.
- **Configuración › Facturación:** un panel por país con `Status` derivado
  («Lista para emitir» `green` / «Falta configurar» `gray`), una línea que
  explica que el módulo Facturación es la única activación, Proveedor y
  Ambiente (Guardar/Cancelar solo con cambios) y un aviso `warning` con lo que
  falta. No existe un interruptor «Emitir comprobantes electrónicos» (2026-11-03).
  Debajo, la tabla «Series por local» con edición en modal (serie por tipo,
  sugerida por el API, y «Comprobante sugerido al cobrar»). Una serie que ya
  emitió comprobantes queda de solo lectura. Sin el módulo en el plan se muestra
  un vacío que lo explica.
- **Credenciales del proveedor:** bloque dentro del panel del país, separado por
  una línea, con `Status` Configuradas `green`, Pendientes `orange` (obligatorias
  en producción) u Opcionales `gray`, y solo metadatos no secretos (usuario,
  titular y vencimiento del certificado). «Configurar/Actualizar credenciales»
  abre un modal compacto armado con `credentials.fields` del API (texto,
  secreto con `autocomplete=new-password`, archivo `.pfx` en base64); los
  valores nunca vuelven y un campo vacío conserva el guardado. Si el emisor
  está incompleto se muestra `InlineNotice` warning con «Ir a Mi restaurante».

## Configuración financiera

- Moneda e impuesto se presentan en dos paneles gemelos de la rejilla estándar,
  con igual cabecera, padding, columnas y altura visual. Una franja inferior
  resume el cálculo sin competir con los campos editables.
- La moneda procede del catálogo del API. Símbolo y decimales son derivados y
  no se editan manualmente. El selector expone el catálogo ISO 4217 activo
  completo; ningún frontend conserva una lista local o parcial.
- El país se selecciona antes de la moneda, pertenece a la empresa y usa Perú
  como valor inicial. Cambiarlo sugiere la moneda oficial, pero no modifica la
  tasa fiscal sin confirmación del administrador.
- El impuesto se captura como porcentaje humano (por ejemplo, `18`), aunque el
  contrato lo persista como razón decimal (`0.18`).
- La vista previa aclara formato, cálculo y efecto de incluir el impuesto, y se
  advierte que los comprobantes emitidos no cambian retroactivamente.

## Menú

- Fondo `navigation-900`, opción activa con el azul operativo vigente e iconos contenidos en una caja estable.
- Los iconos describen la función, no el rol de la persona: «Recetas»
  usa `cookingPot` por preparación/producción; «Disponibilidad» usa
  `availability`, un plato con confirmación de disponibilidad. No se usa un check
  genérico como icono principal de módulo.
- En Abastecimiento, Inventario usa `stock` porque representa existencia física;
  Kárdex usa `ledger` porque representa el historial valorizado de movimientos.
  Dos módulos vecinos no comparten icono si su función operativa es distinta.
- El hover modifica color y superficie sin desplazar ni escalar elementos.
- El drawer móvil bloquea el fondo, cierra con Escape, overlay o navegación y
  conserva scroll interno.
- Apertura y cierre duran entre 160 y 240 ms; movimiento reducido elimina la animación.

## Acción principal

En el detalle de mesa de Salón, la siguiente acción del flujo es dominante:
Confirmar entrega cuando todo está por entregar, Cerrar cuenta cuando todo está Entregado
y Cobrar cuando la cuenta está Por cobrar. Comparten azul primario; Cobrar usa
`action-pay` con icono de tarjeta y hover `action-pay-hover`.
La entrega se confirma una sola vez para todo el pedido desde el pie.
El verde se reserva para los
estados confirmados, no para representar una acción pendiente. Preparación y cuenta se presentan en regiones distintas: `listo` se expresa como «Por entregar» en todo el sistema (pedido, producto, carril de Cocina, Dashboard, filtro de Pedidos y catálogo del API; solo el mensaje de WhatsApp al comensal dice «listo»); la cuenta usa Cuenta abierta / Por cobrar / Pagada. Los importes se comunican en Pagado y Saldo pendiente. Las tarjetas de Salón reutilizan ese mismo estado y color,
sin combinar «Por entregar» o «Entregado» con «por cobrar»; el saldo se consulta en el
resumen de cuenta del detalle. Los modales no tienen franja superior decorativa:
la cabecera marino sólida llega al borde superior y ocupa todo el ancho.
No se agrega una instrucción genérica para liberar la mesa: el estado, el saldo
y las acciones disponibles ya expresan el avance. Quitar ese texto no modifica
los requisitos de cierre de cuenta, entrega y pago. En móvil, las acciones ocupan todo el ancho
y los estados siguen visibles. Esta variante conserva la altura compartida y
el radio de control en escritorio; en móvil usa `radius-pill`.

El pie del detalle de mesa presenta una sola acción sólida azul, al final del
grupo: Cobrar si existe saldo cobrable; en otro caso, la siguiente acción real
del pedido. Editar es secundaria con fondo blanco y borde azul visible,
manteniendo la misma geometría de control. Cancelar muestra el texto breve «Cancelar»
(su nombre accesible es «Cancelar pedido») y conserva su confirmación, que sí usa el
texto completo. Usa fondo `danger-50`, borde `danger-200` y texto e icono `danger`; en
hover el borde pasa a `danger-600` y el fondo a `danger-100`, sin cambiar el color del
texto. Todos los iconos de acción son outline de 18 px: tarjeta para Cobrar,
plato/check para registrar la entrega, gorro de chef para Enviar comanda.
«Enviar comanda» aparece también con la cuenta ya en cocina cuando hay ítems «Sin
enviar»: los pedidos y rondas que el cliente pide por WhatsApp quedan guardados
(sin enviar a cocina) hasta que el mozo, o caja en mostrador, recojo y delivery,
los envía (`hasUnsentItems`, `POST /orders/{id}/send`). Quien envía queda como
responsable de la mesa. La mesa se libera automáticamente cuando
la cuenta está cerrada, la entrega y el pago están completos, sin botón ni confirmación adicional. En
móvil (≤600 px) se conserva el orden de lectura y de teclado, con secundarias que
reparten el ancho de su fila y llenan toda la fila cuando queda una sola;
principal a ancho completo. No reservar una segunda columna vacía. Todas las acciones del pie son píldoras
(`radius-pill`) de 48 px, en una sola línea, como las acciones de la Comanda. Guardar bloquea las acciones y la navegación
a POS, sin cambiar la jerarquía de color.

El pie prioriza el grupo de acciones alineado a la derecha, sin notas explicativas
permanentes. Solo una restricción real, como devolver pagos antes de cancelar,
justifica una nota contextual: se presenta como texto neutro, sin aspecto de
botón, y en móvil va encima de las acciones. Los botones tienen ancho natural y la misma
altura en escritorio; en móvil ocupan el ancho disponible de su rejilla. Toda acción conserva
texto inequívoco, cursor interactivo, respuesta hover, foco y estado bloqueado.
Los datos y notas no reciben el contorno de acción, cursor de mano ni respuesta hover.

El detalle compartido de Pedidos y Salón usa un modal de hasta 760 px, sin altura
mínima artificial. `ModalHeader` contiene únicamente el título («Mesa 04»)
y la X, alineados en una fila. Responsables primero (Mozo/Cobrado por), luego fecha
y cliente pertenecen al contexto
del cuerpo, antes de Productos. No se cargan estados ni responsables en la cabecera.
`ModalWorkspace` organiza una sola columna: cuerpo desplazable con productos y notas,
seguido de «Resumen de cuenta» inferior persistente a ancho completo.
No se usa una columna lateral de cuenta, ni se declara como estándar: fue rechazada.
El resumen de cuenta usa superficie blanca (`surface`) y una línea superior
neutra de 1 px (`line`), sin altura artificial. Las notas usan `cloud-50`,
pero se agrupan en un bloque compacto dentro del cuerpo, no en el resumen.
La franja de acciones del detalle comparte la superficie blanca del resumen
(`.modal-workspace:has(>.modal-summary)+.modal-footer`) y conserva su línea
fina superior `line` sobre los botones, que separa importes y acciones. Los demás pies de
modal conservan `cloud-50`. (Cambio de 2026-11-04: el pie gris se percibía
«apagado».)
El importe principal (Saldo pendiente, Total pagado, Precio) es la única ficha
tintada del resumen: `primary-100` con radio de tarjeta y relleno 12/16 px
(8/12 px a ≤700 px), estirada a la altura de las cifras; saldada, `brand-50`.
Por simetría, ficha y acción principal del pie comparten el ancho
`--modal-summary-action-width` (176 px) y el borde derecho: la ficha se ajusta
al botón (nunca el botón a la columna). Una etiqueta más larga solo ensancha el
botón. A ≤600 px la ficha ocupa su columna y el botón la fila completa.
Subtotal, Delivery y Pagado usan cifras seminegrita `ink-950` sobre blanco.
Los importes pagados usan `brand-800` para conservar contraste legible sobre ese fondo.
El estado de cuenta va alineado a la derecha de «Resumen de cuenta» (en todos los
resúmenes `modal-summary`), con icono `receipt` y la
variante `Status emphasis`: Cuenta abierta usa fondo tenue `sky-100`
con texto e icono `sky-800`, sin borde, sombra ni hover. Todos los estados
usan fondos tenues, nunca etiquetas sólidas. Una línea neutra separa la identidad de
los importes. Subtotal y Pagado ocupan columnas equilibradas separadas por una
línea vertical discreta; el saldo se separa por su ficha tintada. A 390 px Subtotal, Pagado
y Saldo pendiente permanecen en una misma fila, con cifras de 18 px. Nunca se
agregan botones a usuarios sin permisos para hacer más visible el pie.

Cantidad, producto e importe permanecen en una rejilla común, también a 390 px.
El nombre admite varias líneas sin mandar el importe a una fila aparte.
`ModalItemList` presenta una lista simple, sin encabezados Cant. / Producto / Importe
ni borde exterior. Las líneas se separan únicamente con `line`. Cantidades como texto («1×») en negrita
`indigo-600`, cifras tabulares y sin círculo ni fondo, en una columna de 32 px.
Pedido/mesa, venta y cobro usan la misma línea compartida
(`.modal-item-row.has-state` + `.modal-item-state`, en `modal.css`) y el helper
`lineServiceState` (API pública `@/modules/operations/orders`); venta y cobro reciben
`order.serviceItems` desde `pos/orders/{id}` y muestran el mismo estado real por plato.
Cada línea abre con un icono sólido de 24 px del
estado de su preparación (`IconTile vivid`, misma familia que `Status`: reloj
índigo pendiente, llama naranja preparando, campanita morada por entregar, un solo
check verde entregado, X roja cancelado; el seguimiento y el carril de Cocina usan los
mismos iconos), seguido de «1× nombre» y el importe a la
derecha; debajo, precio c/u y destino, con el estado en texto gris bold alineado
a la derecha (siempre visible). Si las preparaciones difieren, el icono muestra
lo que más falta (preparando > pendiente > listo);
son lectura, nunca botón ni indicador de estado. No se repite un conteo agregado de
unidades en el encabezado de productos. Responsables se presentan
en el contexto del cuerpo, antes de la fecha. La fecha se alinea al extremo derecho,
y si falta espacio pasa a otra fila con esa misma alineación.
Etiqueta y nombre comparten 14 px e interlineado mediante `modal-inline-metadata`; la
retícula mantiene la primera línea alineada incluso con nombres largos.
Productos y Resumen de cuenta ocupan el mismo ancho. Los datos de contacto y
entrega permanecen desplazables, antes de las líneas y después del encabezado.
En pedidos `delivery` con punto fijado por WhatsApp (Concierge), bajo la
dirección y la referencia aparece el enlace «Ver ubicación» (`order-detail-map-link`),
que abre Google Maps en otra pestaña o en la app del móvil. Es solo tipográfico:
14 px seminegrita `ink-950` subrayado, sin icono, chip, fondo ni color propio, con
área táctil de 44 px y foco `ring-focus`. A su derecha, la distancia cotizada en
12 px `ink-600` con cifras tabulares («2.4 km», un decimal, formato regional); si no hay
distancia se muestra solo el enlace y, sin coordenadas, no se muestra nada. Desde
390 px enlace y distancia comparten fila y hacen wrap sin desbordar.

Cada producto ocupa dos filas: cantidad, nombre e importe en la primera; en la
segunda, a todo el ancho, «precio c/u · destino» y el estado de preparación
alineado a la derecha, bajo el importe. El precio c/u solo se muestra con cantidad
mayor a uno: con una unidad repite el importe de la línea (misma regla de la
comanda y del chat, 2026-11-14). Todos los productos (simples, menús y
combos) siguen el mismo patrón: cantidad azul, nombre, nota, «precio c/u ·
destino» y estado. La información secundaria es siempre neutra: fondo `cloud-50`,
borde `line`, iconos de 14 px en `ink-500` y texto 12 px `ink-700`; no hay
colores propios por tipo de producto. El mismo patrón se aplica en los detalles de
Pedidos/Salón, Ventas y POS mediante la línea compartida de `modal.css`
(`modal-item-info`, `ModalItemNote`, `ModalItemComponents`; ver
`04_COMPONENTS.md`). En Ventas y POS la carta incluye también los modificadores
(«TÉRMINO | Medio»).
La nota («Sin miel», «Helada al polo») va bajo el nombre como cápsula ajustada a
su contenido con icono `note`.
En menús y combos, bajo «precio c/u», un bloque `cloud-50` sin borde
(`radius-md`) se lee como una carta: grupo en versalitas 12 px / 600 `ink-500`,
un filete vertical continuo `line` y el plato 14 px `ink-950` (costo extra 12 px
`ink-600`), con el estado a la derecha. Sin iconos repetidos por fila. El destino
(Cocina, Barra, Sin preparación) se indica una sola vez tras el precio
(«S/ 15.00 c/u · Cocina») cuando todos los componentes lo comparten; si difieren,
cada fila lo muestra en texto 12 px `ink-600`. Cada plato aparece una sola vez y
las columnas se alinean con subgrid. En móvil (≤600 px) el filete vertical se
reemplaza por separadores horizontales `line`: grupo y destino comparten la primera
fila, el plato ocupa todo el ancho debajo y el estado, si se muestra, baja a una
tercera fila. El orden de los componentes es el que entrega el
API. El área desplazable de productos conserva el foco por teclado, pero sin
contorno azul visible. El estado de preparación por línea se
omite cuando todas las preparaciones repiten el estado del pedido (Nuevo/Sin enviar,
Preparando, Por entregar, Entregado), porque el estado del pedido ya lo expresa; se muestra
por línea cuando difieren entre sí o del pedido. Confirmado conserva «Pendiente» por
línea: la comanda enviada aún no empieza a prepararse.

Subtotal, Delivery (solo si existe) y Pagado se agrupan en el resumen inferior;
el saldo queda a la derecha en escritorio y usa `primary-700`, 28 px y
cifras tabulares. A 700 px o menos Subtotal, Pagado y saldo comparten una fila, con cifras de 18 px;
las cifras permiten wrap. El estado de la cuenta se muestra únicamente
en el resumen: abierta `sky`, por cobrar `orange`, pagada `green`, finalizada `gray`.
El texto identifica cada estado, no solo el color. Cabecera, cuenta y pie permanecen visibles al recorrer
productos largos. Los valores admiten wrap en cantidades extremas.

«Resumen de cuenta» conserva encabezado accesible y visible en todos los tamaños.
Pagado cero es neutro; pagos positivos y cuenta pagada usan `brand-800`, sin
simular una acción. Skeleton reproduce cabecera breve, contexto, cuerpo, resumen inferior y pie.
Notas generales van fuera de la lista de productos, en una sección propia con
encabezado y fondo suave `cloud-50` (`modal-detail-notes`); conservan
texto completo, sin borde ni aspecto de advertencia. Esta distribución recupera la referencia
seleccionada por el usuario: no volver al formato de tabla. El resto de los modales comparte cabecera,
márgenes de 24/16 px y pie; `ModalWorkspace` es opcional, no una plantilla forzada.

La autoría se presenta como información de lectura, no como botones: «Mozo» y
«Cobrado por», con etiquetas neutras, nombres completos que admiten salto de línea
y un espaciado compartido. Salón y Pedidos usan la misma franja en sus detalles.
Las tarjetas de mesa conservan estos nombres también en móvil. Las filas de
Pedidos muestran una sola línea secundaria (2026-11-25): «Mozo» en Salón; «Cobrado
por» queda en el detalle del pedido para que la fila no crezca. No se muestra un cobrador antes de registrar pagos. Las acciones de atención
no aparecen para otro mozo; el acceso de cobro mantiene su permiso independiente.

Las pestañas de Pedidos son tipos de atención, no orígenes: Todos | Salón |
Recojo | Delivery. «Mostrador» es Recojo y un pedido QR por WhatsApp es Salón
(ocupa mesa), así que no tienen pestaña propia. En el listado el tipo de
atención se representa una sola vez con icono: el avatar de la columna Pedido
(`order-row-icon`, tono por tipo; `serviceChannel` de `order-meta.ts`). El avatar de la primera celda queda oculto por la regla de iconos decorativos;
el color de canal vive en la columna Canal, con el mismo componente `OrderChannel`
(`@/modules/operations/orders`) en Pedidos, Ventas y Cobros (2026-11-25): icono de 16 px en el tono
de las pestañas de canal (Salón `indigo-600`, Recojo `warning-500`, Delivery
`brand-600` con icono de moto, nunca camión) junto al texto en `ink-700`. El total
de un pedido cancelado se muestra tachado en `ink-500`; la matriz de estados no
cambia. La
columna Canal muestra su icono y el texto y, si el pedido llegó por el QR de WhatsApp,
una segunda línea discreta «vía WhatsApp» (`order-channel-origin`, icono
`share` de 14 px, `ink-500`). Los pedidos QR también muestran su mozo. La
venta por mostrador (`origin=counter`, del cajero o del QR de mostrador por
Concierge) queda en Recojo y usa la misma segunda línea con icono `store` y el
texto «Mostrador»; en Cocina la comanda agrega «· Mostrador» junto al número.
En móvil (≤700 px), donde la columna Canal se oculta, el origen baja como línea
discreta «Mostrador» bajo el cliente (`order-mobile-origin`), antes de la fecha.

Pedidos reutiliza esta misma estructura del detalle de Salón: fecha en el contexto
del cuerpo y cantidades en texto índigo por producto, sin conteo agregado de unidades.
«Registrado» muestra siempre la fecha y hora del registro en la zona del local,
nunca un tiempo relativo como «Hace 17 h». La tabla y el detalle reutilizan el
formateador regional compartido. En móvil, la fecha aparece bajo la identidad del
pedido al ocultarse su columna, con salto de línea para no recortar el contenido.
No conserva bloques antiguos de «Registrado», «Consumo» o «Detalle» sin estilos.
Los productos pertenecen al cuerpo desplazable; cabecera, resumen de cuenta y
acciones permanecen visibles. Subtotal y Pagado aparecen siempre en el resumen;
Delivery añade su fila únicamente si aplica. Saldo pendiente o Total pagado se
destaca por separado, según la cuenta. Las acciones tienen ancho natural en
escritorio; en móvil las secundarias se reparten su fila cuando caben y, si
queda una sola, ocupa todo el ancho. La principal conserva su fila completa
dentro de `modal-action-layout`, sin huecos de media columna.
Los textos de interfaz se conservan en UTF-8 y Unicode NFC; no se reparan
tildes mediante reemplazos indiscriminados sobre nombres recibidos del API.

El botón primario usa `primary-600` (`#0052FC`), `--control-height`,
`--font-size-control` y `--radius-control` en escritorio; en móvil usa
`--radius-pill`, igual que los botones secundarios.
Su jerarquía procede del color, no de una altura distinta. En avisos exitosos,
el verde `brand-600` pertenece al símbolo confirmado, no al botón. «Aceptar»
solo cierra el aviso y usa superficie blanca, texto `ink-950` y borde neutro.
No se utiliza `brand-600` como botón ni blanco sobre menta.

## Acceso administrativo

La pantalla conserva una única tarjeta centrada de ancho máximo
`var(--size-360)`, sin panel lateral. El logotipo mide
`var(--size-120)` y permanece arriba, seguido del título visible
«Iniciar sesión» alineado ópticamente con la marca. Los campos de correo y
contraseña conservan `FormField` e `Input`, sus etiquetas persistentes,
iconos, autocompletado y estados de validación.

El formulario utiliza exclusivamente tokens globales de `variables.css`.
El fondo mantiene halos suaves azules y menta; la cabecera conserva el
degradado blanco/azul y la franja superior de marca. La acción primaria
«Ingresar» ocupa todo el ancho del formulario, conserva el tono
`primary-600` y usa el icono `lock` del design system (candado),
con trazo discreto y coherente con los controles del formulario. «Recuperar
contraseña» es una acción secundaria de texto que abre el formulario de
solicitud. La solicitud y la definición de contraseña reutilizan la tarjeta
de acceso, sus campos y la jerarquía de acciones.

La franja informativa de la tarjeta dice «Mesas, pedidos y cocina en un solo
lugar.», con icono de cubiertos. No añadir «Bienvenido», frases genéricas de
seguridad, promesas comerciales o avisos de autorización redundantes.
El copyright está fuera de la tarjeta, con peso secundario y sin altura
vacía obligatoria. En móvil se ajustan los paddings, sin reordenar los
campos ni recortar el botón; las pantallas bajas mantienen el desplazamiento
natural. Respetar contraste, foco de teclado, estados de carga y sesión activa.

## Integridad CSS

- Un selector se declara una sola vez dentro del mismo contexto CSS.
- Un selector tampoco se repite entre hojas importadas por el mismo contexto:
  cada clase tiene un único dueño. La prueba detecta duplicados tanto dentro
  de `globals.css` como entre `globals.css`, `navigation-state.css`,
  `loading.css`, `data-table.css`, `pagination.css` y `table-actions.css`.
- `data-table.css` es el dueño de filas, columnas, cabeceras y desplazamiento
  horizontal de tablas informativas; no duplicar estos estilos en `globals.css`.
- `pagination.css` es el dueño de todos los estilos de paginación.
- `table-actions.css` es el único dueño de los estilos de acciones
  iconográficas de tablas y tarjetas: `.table-actions`, `.table-actions button`,
  `.table-actions button.danger`, `.ds-icon-button`, `.ds-icon-button:hover`
  y `.standard-actions`. `globals.css` solo conserva reglas complementarias
  no duplicadas (como `.ds-icon-button svg`, `:focus-visible` y `:disabled`).
- Todos los tooltips viven en un portal a `document.body`, con posición fija
  y `z-tooltip`. Ninguno se dibuja como pseudoelemento dentro del disparador:
  `overflow`, tablas, cabeceras fijas o modales no pueden recortarlos.
  `TooltipLayer`, montado una vez en `Providers`, atiende las etiquetas
  `[data-tooltip]` de acciones y ayudas, incluso si aparecen después de cargar.
  Abren con mouse o foco de teclado, conservan `aria-describedby` y cierran al
  actuar, desplazar, retirar el control o pulsar Escape. `placeTooltip` limita
  la burbuja al viewport y cambia de lado si falta espacio.
  Los tooltips de contenido usan `Tooltip` con la misma capa y geometría.
  `tooltip.css` es el único dueño de su apariencia; no hay correcciones locales.
- No se permiten bloques posteriores que reescriban una clase para corregir
  estilos anteriores.
- Las diferencias de estado, tamaño o dispositivo usan clases modificadoras,
  atributos o `@media` explícitos.
- Un bloque `@media` va después de las reglas base que modifica: una regla base
  posterior con la misma propiedad lo anula en silencio (Compras perdía en móvil
  la pantalla completa, la columna única y el padding). Lo protege
  `tests/mobile-reference-device.test.mjs`.
- La prueba `tests/css-duplicates.test.mjs` protege esta regla.
- Las dimensiones de control no se escriben en píxeles literales. Cualquier
  `height` o `min-height` de un input, select, botón o control de paginación usa
  `--control-height`; un valor fijo se considera defecto.

## Carga remota

- Toda lectura remota muestra un skeleton con la geometría aproximada del
  contenido final; tablas, tarjetas y formularios no usan un spinner aislado.
- El skeleton de tabla reproduce la rejilla de columnas: una fila de cabecera
  con barras cortas y filas de cuerpo con celdas alineadas, incluyendo icono,
  título y subtítulo en la primera columna. Nunca se renderiza como un bloque
  o barra única sin estructura.
- **La cabecera de un modal no espera al API** (2026-11-06). El título
  se conoce por la acción («Nuevo producto», «Detalle del turno») o
  por la fila que lo abrió (mesa, cliente, canal, nombre del menú o de la
  empresa), así que se muestra real desde el primer cuadro; solo el cuerpo y
  el resumen usan skeleton. `RemoteModalSkeleton` recibe el `title`
  del modal final, sin una franja secundaria, y los detalles de Venta, Cobro POS,
  Pedido/Salón, Menú y Empresa reciben la fila como `preview`. La cabecera en
  carga queda solo para el enlace directo, sin datos previos. El skeleton del
  resumen de esos detalles dibuja la franja `is-band` del importe principal.
- Toda mutación muestra estado ocupado en la acción que la originó, evita envíos
  duplicados y conserva visible el contexto de la pantalla.
- Después de cargar se presenta contenido, vacío accionable o error recuperable.
- Al navegar entre pantallas del shell, `RouteSkeleton` (encabezado y panel con
  filas) ocupa el área de contenido al instante con un fundido de opacidad de
  `--duration-fast`, sin retraso ni movimiento de layout; luego cada pantalla
  presenta su propio skeleton de datos. Con `prefers-reduced-motion` aparece sin
  animación. El `FullScreenLoader` queda para la carga inicial y la sesión.
## Directorios maestros

El dashboard usa términos cotidianos del restaurante: «Ventas»,
«Pedidos», «Promedio», «Por cobrar», «Evolución de ventas», «Medios de pago»,
«Pedidos por atender», «Ahora mismo», «Pedidos activos», «Por revisar»,
«Destacados de hoy», «Ventas por categoría» y «Ventas por canal». No muestra «Ventas netas» ni «Ticket promedio», ni
referencias a devoluciones. Los nombres técnicos `salesNet` y `averageTicket` se
conservan en el contrato de API.

**Portada Dinely (rediseño completo aprobado 2026-12-05, opción A).** Reemplaza la
estructura anterior (indicadores + columna lateral fija). Valores medidos con
`getComputedStyle` en la portada de la referencia; no se copian textos, imágenes ni
código. Orden de arriba abajo:

1. **Cabecera** (apertura de la portada Dinely, 2026-12-05). «Hola, {nombre}» sin
   ruta de navegación, como el resto de encabezados, y, debajo, la base de comparación dicha una
   sola vez («Comparado con el miércoles pasado a esta hora», «… los 7 días
   anteriores»; sin base no hay texto). El local no se repite: ya está en la barra
   superior. A la derecha, dos acciones contiguas: el **periodo** (botón
   secundario con calendario, «Hoy» / «7 días» / «30 días» y chevron; abre un menú
   de opciones excluyentes `menuitemradio` de 44 px, con la activa en
   `primary-50` / `primary-600` y check; se cierra al elegir, con Escape o al hacer
   clic fuera) y, solo con `orders.manage`, el primario «+ Nuevo
   pedido» que abre el alta manual de Pedidos (`/orders?new=1`, el parámetro se
   consume al abrir). En móvil (≤600 px) las acciones bajan a su propia fila:
   el periodo ocupa el ancho libre con su texto y Nuevo pedido queda como icono
   de 44 px. Sin «Exportar» (retirado el 2026-12-05): los reportes exportan.
2. **Accesos rápidos** (título 18 / 800 `font-display` y, debajo, «Ve directo a lo
   que necesitas» 12 `ink-500`). Mosaicos de 16 px de radio,
   22 px de aire, degradado suave de su tono, icono blanco de 24 px en un cuadrado
   de 48 px (radio 14) con degradado y sombra `0 8 16` del tono al 30 %, nombre
   14 / 700 centrado y en una línea, con una segunda línea 12 `ink-500` (Alta y
   estado, Mesas en vivo, Comandas, Cobrar cuentas, Turno y arqueo, Agenda del
   día; cabe en una línea también a 390 px). Sin «Personalizar»: no hay preferencia que guardar. Al pasar el cursor suben 3 px con
   `elevation-2` y borde `primary-600`. Destinos con tono fijo, para que el color no
   cambie si falta otro: Pedidos naranja, Salón verde, Cocina celeste, Cobros
   violeta, Caja ámbar y Reservas rosa. Solo aparecen los que el usuario puede
   abrir (mismas reglas del menú) y no dependen de los datos: se ven también
   durante la carga y el error. Seis columnas; tres en ≤1180 px y en móvil (3 × 2,
   aire 14 px, icono 40 px).
3. **Destacados** (Dinely «Today's spotlight», 2026-12-05). «Destacados de hoy»
   (en 7 y 30 días, «Destacados · 7 días») con «Los platos que más se venden» 12
   `ink-300` debajo y, con acceso a Carta y productos, «Ver carta» a la derecha.
   Tarjeta con el degradado `spotlight-surface` (naranja tenue que se funde en
   blanco) y cinco platos: una fila de cinco en escritorio, 3 + 2 en ≤1180 px y,
   en ≤760 px, el primero a todo el ancho y los otros cuatro en 2 × 2. Tarjeta blanca de 16 px
   de radio con `elevation-food`, foto de 120 px (100 px en móvil) en `cover` y, sin
   foto, un recuadro neutro con icono (nunca una imagen inventada); la posición
   «#1…#5» en píldora naranja 11 / 700 arriba a la izquierda; nombre 13 / 700 en
   una línea; importe vendido 14 / 800 `primary-600` y unidades 11 / 700
   `warning-600` («11 und.») a los lados. La foto llega firmada por el backend
   (`topProducts[].imageUrl`, versión mediana). Es el único lugar del panel con el
   ranking de productos.
4. **Indicadores** (`dn-stat`). Cuatro tarjetas blancas de 16 px de radio, 22 px de
   aire y `elevation-1`: icono blanco en un círculo de 52 px con degradado del tono,
   etiqueta 12 / 700 en mayúsculas (espaciado 0.08em) `ink-300` y cifra 26 / 800
   `font-display` con números tabulares. **Ventas** va en el degradado naranja
   (`stat-orange`, sin borde, todo en blanco, círculo blanco al 24 %) con la flecha
   ↗ a Ventas, la variación, «Antes: {importe}» y, solo en «Hoy», el ritmo del día
   («62 % de lo vendido el jueves completo») con una pista blanca de 6 px.
   **Pedidos** (verde), **Promedio** (violeta) y **Por cobrar** (ámbar, saldo en
   vivo sin variación, con «3 pedidos · 2 con pago parcial» debajo). La variación es
   texto 12 / 700 verde `brand-600` o rojo `danger-500` con flecha, sin pastilla.
   Cuatro columnas; dos en ≤1180 px; en móvil Ventas y Por cobrar ocupan la fila y
   Pedidos y Promedio la comparten (cifra 20 px). Las etiquetas caben en una línea.
5. **Evolución de ventas + Medios de pago** (2/3 + 1/3). Tarjetas `dn-card`:
   cabecera de 18 × 22 px con línea inferior y título 15 / 700. La onda del periodo
   es naranja `primary-600` de 3 px con área degradada; la comparación, la línea
   violeta `digital-500` de 2 px detrás (segunda serie de Dinely), con leyenda de
   puntos. A la derecha del título, cuándo fue el pico («Hora pico 13:00»). El
   anillo de medios de pago (176 px, trazo 16) pinta cada medio por identidad: el
   efectivo en naranja de acción y los digitales por su orden en el catálogo en
   verde, violeta, celeste, rosa y ámbar; fuera del catálogo y «Otros N», `ink-300`.
   Sin total al centro.
6. **Pedidos por atender, categorías y canales + Ahora mismo** (2/3 + 1/3, sin
   huecos, 2026-12-06). La columna izquierda apila «Pedidos por atender» y, debajo,
   «Ventas por categoría» y «Ventas por canal» en mitades; la derecha es «Ahora
   mismo». Las dos columnas terminan a la misma altura: categorías y canales se
   estiran hasta el pie de «Ahora mismo» (y «Ahora mismo» hasta el de la izquierda
   si es más corto), sin espacios vacíos entre tarjetas. En ≤1180 px todo pasa a
   una columna en este orden: Pedidos por atender, Ahora mismo, Ventas por
   categoría y Ventas por canal. «Pedidos por atender» (solo con
   Pedidos contratado y acceso) muestra hasta seis prioridades del local:
   preparación atrasada, listos por entregar/despachar, nuevos por confirmar y
   confirmados/en preparación. El servidor selecciona antes de paginar
   (`listOrders`, `attention=true`); no depende del periodo de ventas e incluye
   pendientes de días anteriores. Excluye entregados, cancelados, finalizados y
   repartos en camino. El atraso usa el inicio real del plato más su tiempo de
   preparación configurado; sin esos datos no inventa un límite. Dentro de cada
   grupo va primero la espera mayor (en atrasos, el vencimiento más antiguo),
   con fecha de creación e id para desempatar. Se muestran en la `DataTable`:
   código `PED-…`, motivo y «hace N min» desde el reloj de prioridad entregado por
   el API (`attention.since`), mesa o cliente con el icono de su canal en un
   círculo tenue de 34 px, `Status` central del pedido, total y el botón «Ver» que
   abre el detalle en Pedidos (`?attention=true&orderId=`). Cabecera con
   «Ver todos (N)», donde N cuenta toda la cola; abre `?attention=true` con el
   mismo orden y paginación. Los enlaces tienen áreas táctiles de 44 px.
   Conserva `Status` y colores centrales, sin colores locales de urgencia. Tiene
   skeleton, error con reintento y vacío («Todo al día. No hay pedidos por atender.»).
   Canal en vivo con agrupación de 5 s y polling solo de respaldo. Al atender uno
   sale y entra el siguiente; también reacciona a cambios de tiempos del catálogo.
   «Ahora mismo» agrupa la operación en vivo por área (Atención, Mesas, Cocina,
   Delivery, Caja, según los módulos contratados): título del área 12 / 700 en
   mayúsculas `ink-300` con chevron a su pantalla, y cada cifra en una fila de 36 px
   con el punto de 8 px del tono de su estado y el valor 13 / 700 `ink-950`. La
   cabecera lleva la píldora verde «En vivo» con pulso. Al pie, «Por revisar» como
   avisos ámbar tenues de 44 px (`warning-50`, borde `warning-200`) enlazados a su
   pantalla; sin pendientes, «Sin pendientes por revisar» con check. Si no hay
   «Pedidos por atender», categorías y canales quedan solos a la izquierda.
7. **Ventas por categoría + Ventas por canal** (mitades, bajo Pedidos por atender). Las categorías usan la
   fila de «Best sellers»: posición en un mosaico `primary-100` de 46 px, nombre
   14 / 700, unidades 12 debajo e importe 14 / 800 `primary-600`; sin barra ni
   pestañas (los productos viven en «Destacados»). Muestra cinco y agrupa el resto
   en «Otras N categorías» sin número. Canales como barras `dn-progress` de 8 px con degradado del tono:
   Salón naranja, Recojo y Mostrador ámbar, Delivery verde, WhatsApp violeta.

Las filas de dos tarjetas pasan a una columna en ≤1180 px (2/3 + 1/3) y en ≤760 px
(mitades). Los tonos y degradados del panel son tokens de `variables.css`
(`--tile-*`, `--glyph-*`, `--stat-*`, `pink-*`, `sky-400`, `digital-400`,
`warning-400`, `brand-400`): identidad decorativa, nunca estados.

**Cada dato aparece una sola vez.** El periodo lo dice el selector (las tarjetas no
llevan «HOY»); el total de ventas vive en Ventas y el anillo no lo repite; la
cantidad de pedidos es «Pedidos» y cada canal suma sus pedidos y promedio («12
pedidos · promedio S/ 33.00»); el saldo y los pedidos por cobrar solo en «Por
cobrar» (sin «0 con pago parcial»); la cocina solo en el bloque Cocina; el acceso a
Ventas solo con la flecha del indicador. Sin base de comparación no hay variación,
importe anterior ni base (sin textos de relleno). Sin pedidos en el periodo no hay
variación de Promedio. «Hoy» se compara con el mismo día de la semana anterior
**hasta la misma hora**; 7 y 30 días, con la ventana anterior de igual duración
cortada al mismo instante.

- **Gráfico.** Por horas para «Hoy» y por días para 7 y 30 días; curva suave
  monótona; en «Hoy» la onda se detiene en la hora en curso, que late (1600 ms), y
  las siguientes solo muestran la comparación. El cursor muestra importe, pedidos
  con cobro y la comparación del tramo; las flechas del teclado lo recorren y una
  tabla oculta (dentro de un contenedor `sr-only`) replica los datos.
- **Movimiento.** Entrada única al montar (sube 8 px y se funde en 280 ms,
  escalonada 50 ms en orden de lectura); cifras que cuentan en 650 ms; barras que
  se desplazan con `transform`, nunca con `width`; la onda crece desde la base y se
  transforma en 750 ms entre series; el anillo entra con un giro corto. Con
  `prefers-reduced-motion: reduce` no hay entradas, conteos, crecimientos,
  transformaciones, pulsos ni elevación de los accesos.

Distingue «Pedidos» (pedidos que se terminaron de pagar en el periodo; cada uno
cuenta una sola vez) de «Por cobrar» (pedidos sin pagar o parcialmente pagados,
incluso de días anteriores). El promedio corresponde al importe total de esos
pedidos. Las ventas reflejan los movimientos de cobro del periodo, también pagos
parciales. La fecha procede del backend en la zona del local. La consulta se
actualiza cada 30 segundos y su clave incluye empresa, local y periodo; al cambiar
de periodo se conserva el render anterior atenuado hasta recibir los datos. Las
secciones respetan los módulos contratados y los enlaces usan las mismas reglas de
menú y permisos del shell. El efectivo de cajas ciegas no autorizado muestra
«Importe reservado», nunca cero. La carga reproduce la estructura con skeleton
(accesos reales, cinco platos, cuatro indicadores, tendencia, anillo, filas y «Ahora mismo»); el
error es recuperable, conserva los accesos y no reemplaza datos por ceros. En
390 px todo se apila, las acciones de la cabecera conservan 44 px y el gráfico
conserva el eje X sin desbordar.

Ventas ofrece periodos rápidos de un toque (Hoy, Esta semana, Este mes,
Mes anterior, Personalizado) con las `Tabs` compartidas en la cabecera de la
tarjeta (2026-12-05; antes, píldoras `filter-pill`), búsqueda y «Desde»/«Hasta» con controles
homologados. El buscador no lleva etiqueta visible «Buscar»: el placeholder
«Buscar pedido, cliente o mesa…» lo nombra, como en los demás listados. En móvil
las pestañas quedan fijas bajo la barra superior mientras se recorre la lista,
con fondo `surface` (el panel usa `overflow:clip` para no anular el `sticky`);
búsqueda, fechas e indicadores siguen el scroll. Abre en **Hoy**. Los periodos se calculan con la fecha y
la **zona horaria del local activo** (`sales-periods.ts`, `Intl` con
`location.timezone`, nunca la del navegador), la semana empieza el lunes y se
recalculan al pasar la medianoche local. «Desde» y «Hasta» solo se muestran
en «Personalizado» (al elegirlo parten del rango del periodo anterior); con un
periodo rápido no aparecen, porque la pestaña activa ya nombra el periodo. El rango es opcional: admite una
sola fecha e incluye todo el día final según la zona del local. Cada venta se
fecha por su **último cobro** (`paidAt`), el mismo criterio del Dashboard
(«Pedidos») y de Caja: un pedido registrado anoche y cobrado hoy es venta de hoy
(confirmado 2026-11-22). La fecha bajo el código del pedido muestra ese cobro y la lista se
ordena por él, del más reciente; un pedido sin cobros (total cero) usa su fecha
de registro. El detalle conserva la fecha de registro. Un pedido pagado en partes
en días distintos aparece completo el día en que terminó de pagarse, mientras la
tarjeta Ventas del Dashboard reparte cada cobro en su día. Bajo «Hasta» vacío se lee «Vacío: hasta
hoy» porque el calendario nativo no admite otro texto. Los indicadores sobre la
tarjeta muestran el total del periodo (cobrado neto de **todo** el filtro, no solo
la página), los pedidos cobrados y el promedio por pedido, con skeleton mientras
carga. Cambiar un filtro reinicia
la paginación. «Limpiar fechas» (solo en Personalizado) conserva la búsqueda. Un rango invertido muestra
error junto al campo y no consulta el API; el vacío filtrado distingue que no
hay coincidencias de que todavía no existen ventas.

Ventas incorpora la acción homologada de ojo con tooltip «Ver detalle de la
venta». Su tabla incluye «Medio de pago», con nombres reales del catálogo recibidos
en el listado; los pagos divididos muestran todos los medios, una `Tag` gris por
medio, sin repetirlos ni hacer consultas por fila. Móvil conserva este dato a ancho completo
y el skeleton reproduce la misma columna y distribución. Sin cobros vigentes se
muestra «—», nunca un medio supuesto. Los pagos totalmente devueltos no se cuentan.
La acción homologada está disponible en cada fila y tarjeta móvil. El modal es
de consulta, con X como único cierre y sin cobrar, editar ni devolver.
Los datos de identidad usan la misma franja `modal-record-data` que Detalle de
cobro: mesa (o cliente), canal, atendido por (solo Salón) y fecha del pedido en
una sola fila de columnas ajustadas al contenido, sobre `primary-50`.
En móvil (≤620 px), `modal-record-data` convierte las parejas en una lista
compacta de cuatro filas: Mesa, Canal, Atendido por y Fecha del pedido.
Cada etiqueta va junto al valor; etiquetas de 120 px, separación horizontal
de 12 px y vertical de 10 px. Todos los valores comienzan en la misma columna,
sin anclar Canal al extremo derecho ni apilar rótulos sobre sus valores. En
móvil la lista conserva el fondo `primary-50` de la franja, sin separadores verticales.
Los nombres largos envuelven sin recortarse, igual que Detalle de cobro.
El cuerpo comparte los márgenes de la cabecera y el pie, sin añadir paneles
laterales ni trasladar información adicional al header.
Presenta mesa o cliente con su etiqueta específica, canal, fecha,
productos con cantidad circular, precio unitario y total por línea, composición
y notas cuando existen, subtotal, delivery si aplica, total y pagos netos de
devoluciones. Los medios de pago usan nombres recibidos de la API. Si la venta
cambió después de abrir el historial, el detalle muestra su estado y saldo reales.
La carga reproduce esta estructura con skeleton; error ofrece Reintentar y los
productos/pagos vacíos tienen un mensaje explícito. El cuerpo tiene scroll y
la cabecera permanece visible. Desde 390 px conserva todos los datos y acciones.
Reutiliza `ModalWorkspace` y `ModalItemList`: productos y pagos son listas con
separadores, sin tarjetas con borde exterior. Los pagos tienen una separación
visible respecto a los productos; las notas usan `modal-detail-notes`.
El resumen inferior fijo `modal-summary` muestra «Resumen de venta», subtotal,
delivery si aplica y pagado neto, con «Saldo pendiente» o «Total pagado» como
importe principal (ver «Detalle de venta (organización)»). El total no se
duplica dentro del cuerpo desplazable. El pie de acciones solo existe si se
puede «Ver resumen de pago», con icono `eye` y variante `secondary`; no repite
estado ni añade otro cierre. Consulta el documento operativo existente sin
registrar pagos ni simular una boleta o factura.

Los módulos de directorio, como Clientes, usan la tabla estandarizada en escritorio y tarjetas equivalentes en móvil. Toda consulta remota debe incluir skeleton, error recuperable, vacío contextual y paginación compartida. Las acciones de fila son únicamente iconos homologados con tooltip; alta y edición usan las primitivas `Input`, `Select`, `Textarea`, `Button`, `Status` y `ConfirmDialog`. Los formularios extensos se agrupan por secciones visuales, sin añadir texto explicativo que no ayude a completar la tarea.

Formulario de cliente (`ModalForm` + `ModalBody`, un solo scroll con barra fina), documento primero y rejilla de dos columnas alineada: «Documento» (`documentTypeOptions` del API) y «Número de documento»; «Nombre» a ancho completo; «Teléfono» (obligatorio) y «Correo electrónico» (opcional). No hay selector de tipo de cliente: el documento lo define (RUC → empresa y la etiqueta pasa a «Razón social»; DNI, CE o pasaporte → persona; sin documento conserva el tipo guardado y el número queda deshabilitado). En ≤760 px el documento conserva su fila (tipo en columna angosta de 120 px como mínimo y número al lado) y teléfono y correo se apilan. Debajo, sin desplegables, la dirección de entrega (una sola por cliente, opcional, sin «Agregar dirección» ni tarjetas): `LocationMap` con la etiqueta «Dirección de entrega · Opcional» ubica el pin; «Distrito» y «Ciudad» son de solo lectura (fondo `cloud-50`, borde punteado) y se llenan desde la sugerencia elegida; luego «Referencia» y los interruptores «Marcar como VIP» y «Acepta promociones por WhatsApp» (este último refleja el consentimiento que Concierge pregunta y guarda con fecha y evidencia; desactivarlo lo retira y queda registrado como retiro desde Clientes). Si la dirección queda en blanco no se valida ni se guarda; las direcciones antiguas adicionales se conservan sin mostrarse al editar. No se piden canal preferido, preferencias ni notas internas: ningún flujo (POS, Comanda, Concierge) los usa y los valores existentes se conservan al guardar. El detalle muestra documento, teléfono, correo y VIP en una fila de cuatro (dos en móvil) y la dirección de entrega. Pie: `Button action="cancel"` y «Guardar» como única acción primaria.


### Disponibilidad de módulos

- El catálogo distingue **Disponible**, **En desarrollo** y **Planificado**.
- `active` representa si un módulo está habilitado para una empresa (por plan si es **Disponible**, como piloto si está **En desarrollo**); no representa su estado de desarrollo.
- El Administrador de plataforma ve todos los módulos en navegación y catálogo, incluso si están inactivos o no terminados.
- Los usuarios de empresa solo ven módulos disponibles, incluidos en su plan, activos para su organización y permitidos por su rol. Emprende incluye «Menús y combos» y el módulo Fudia Concierge (`whatsapp_bot`, sin pantalla propia); «Inventario», «Compras», «Kárdex», «Recetas», «Reservas» y la pestaña «Gastos» de Caja (módulo `costos`) aparecen desde Impulso. No hay pantallas ni controles específicos de un plan: todo depende de los módulos efectivos.
- Editor de roles (2026-11-04): en «Acciones», las que exigen las pantallas o
  acciones marcadas aparecen marcadas, sin poder quitarse, con una línea 12 px
  `ink-500` «Necesario para Recetas, Administrar recetas» y un check `primary-300`
  (`requiredPermissions`, datos `requirements` de `permission-catalog`). Se guardan
  junto a las marcadas; el backend las agrega igual. Evita roles con pantallas que
  fallan por falta de una acción (p. ej. Recetas sin «Ver inventario»).
- Usuarios y roles muestra únicamente accesos y acciones de módulos efectivos del plan. Los contadores y la vista previa cuentan esos mismos elementos; se omiten grupos vacíos. La empresa no recibe el catálogo comercial completo de Plataforma.
- **Piloto** (decisión del 2026-11-01): el Administrador de plataforma puede activar un módulo **En desarrollo** para una sola empresa desde Módulos, con confirmación «Activar piloto» (`ConfirmDialog` tono success). Ningún plan lo incluye, los cambios de plan no lo apagan y la tarjeta muestra «Piloto activo en esta empresa.». Mientras está activo, la empresa ve sus pantallas como cualquier módulo efectivo; desactivarlo pide la confirmación habitual.
- Un módulo **Planificado** nunca puede activarse para una empresa; el backend rechaza cualquier intento (`module_not_ready`) aunque el frontend falle, y lo ignora aunque haya datos antiguos activos.

## Onboarding comercial y suscripción

### Empresas de la plataforma

`/settings/companies` («Empresas y planes») es una página independiente del
admin, con el menú lateral, ubicada en Configuración junto a «Módulos». Solo la
ve el administrador de plataforma (`platformAdminOnly`); cualquier otro usuario
recibe «Acceso restringido». No forma parte del panel de Plataforma.
La página lista todas las empresas cliente (nombre comercial y RUC, sin datos
accesorios como razón social o conteos de locales y usuarios) con plan, ciclo, precio
contratado, próximo vencimiento, último pago confirmado y situación de pago.
Cinco indicadores (Empresas, Al día, Por vencer, Vencidas, En prueba) resumen
la cartera sin filtros y funcionan como filtro rápido. La barra permite buscar
por nombre comercial, razón social o RUC y filtrar por plan y situación; ambos
catálogos y sus etiquetas provienen del API. La situación usa insignias con
punto: verde al día, ámbar por vencer, rojo vencida, violeta en prueba y gris
cancelada o sin suscripción. El vencimiento muestra la fecha y los días
restantes o transcurridos. La tabla conserva skeleton, error con reintento,
vacío y sin coincidencias, scroll horizontal controlado y paginación; los
indicadores pasan a tres y dos columnas en anchos menores.
«Ver detalle» (icono de ojo) abre una ficha de solo lectura, con X como único
cierre: resumen (situación, plan y ciclo, próximo vencimiento o fin de prueba,
total pagado), datos generales y fiscales (razón social, RUC, país, moneda,
impuesto, zona horaria, cliente desde, estado), suscripción y uso frente a los
límites del plan, administradores con correo y locales con dirección y teléfono.
Tiene skeleton, error con reintento y estados vacíos por sección; su pie ofrece
«Gestionar suscripción». En móvil el resumen pasa a dos columnas y los datos a
una.
El nombre de la empresa y la acción «Gestionar suscripción» abren su formulario
propio en `/settings/companies/{id}`, sin cambiar la empresa activa de la
sesión. El encabezado muestra nombre comercial y RUC con retorno a
«Empresas y planes»; el cuerpo reutiliza el mismo formulario de
`/platform/subscription` (plan y ciclo, registrar pago e historial) apuntando a
esa empresa. Carga con el skeleton de suscripción, error con reintento y estado
«Sin suscripción». Guardar o registrar un pago actualiza también el listado.

Existe un único onboarding de tenant en `/platform/onboarding`. La ruta
histórica de Configuración redirige a ese flujo y no mantiene una segunda
implementación. El alta se compone de Empresa → Plan y contrato → Fiscal →
Primer local → Administrador.

La zona horaria pertenece al paso Primer local y usa un autocomplete buscable por
ciudad o identificador IANA. Se sugiere desde `defaultTimezone` del catálogo del
país y permanece editable. Cambiar de país actualiza la sugerencia; retroceder o
refrescar catálogos conserva la elección del usuario. La empresa se inicializa
con esa misma zona y los demás locales conservan su configuración independiente.

Mientras se carga el contexto de `/platform/onboarding`, el skeleton reproduce
los cinco pasos, la cabecera, los campos del primer formulario y la acción
inferior. Reutiliza el shimmer de Plataforma, `--control-height` y la misma
rejilla responsive del wizard; no muestra texto genérico de carga.

El paso Plan y contrato consume el catálogo SaaS del backend: nunca hardcodea
precios ni paquetes. Muestra precio según ciclo, prueba, límites, módulos y
versión de condiciones, y exige registrar la aceptación antes de crear el
tenant. Plataforma administra el catálogo en `/platform/plans` y la
suscripción de la empresa activa en `/platform/subscription`.

El Administrador de plataforma accede a «Países y WhatsApp»
(`/platform/global-settings`; la anterior `/platform/configuracion-global`
redirige) directamente desde
el grupo Configuración del menú principal y también desde la navegación del área
de plataforma. La pantalla muestra la moneda predeterminada de cada país y
administra únicamente su número público, nombre visible y estado. El país se
elige mediante un autocomplete y su moneda queda asociada sin edición durante
el onboarding. `WHATSAPP_PHONE_ID`, los tokens y las demás credenciales de Meta
se inyectan exclusivamente mediante variables de entorno y nunca se exponen en
esta interfaz. Los usuarios de empresa nunca ven este acceso.

La navegación del área de plataforma añade «Impuestos» (`tax`), con el
IGV reducido MYPE y sus periodos; no aparece en el menú principal. Con cinco secciones,
la barra oculta «Administración SaaS» bajo 1240 px y deja solo el icono de las
secciones inactivas bajo 1180 px (el nombre queda como `title` y para lectores
de pantalla).

El Administrador de empresa con permiso `subscription.read` ve en Mi perfil
un resumen de solo lectura con plan, estado, precio/ciclo, renovación, prueba,
condiciones, uso frente a límites, módulos incluidos y último pago. Cambiar
plan, estado o registrar cobros sigue siendo una acción exclusiva de Plataforma.

### Nombres de navegación

- Los nombres de navegación evitan repetir el nombre del grupo. Dentro de
  `CARTA Y PRODUCCIÓN`, el módulo se llama `Recetas`, no
  `Recetas y producción`. Por la misma regla, la opción se llama `Disponibilidad`,
  no `Disponibilidad de la carta`.
- Una opción debe nombrar las entidades que realmente administra. La pantalla
  de acceso usa `Usuarios y roles`: los permisos son atributos configurados
  dentro de cada rol y no necesitan repetirse en el nombre del módulo.


### Ruta inicial por rol

- Después del login nunca se redirige de forma fija a `/dashboard`.
- La entrada se calcula con el mismo catálogo que construye el sidebar y respeta,
  en este orden, módulo contratado, acceso de menú y permiso mínimo de lectura.
- Si la cuenta puede abrir el Dashboard (Administrador de empresa o de
  plataforma), entra al Dashboard. Si no, se abre la primera opción realmente
  accesible según el orden de navegación. Ejemplos predeterminados: Mesero → Pedidos, Cocinero → Cocina, Cajero → Punto
  de venta y Almacenero → Inventario.
- El logo de FUDIA y el cambio de local reutilizan exactamente la misma regla.
- Si ningún módulo satisface las tres condiciones, la cuenta entra a
  `/no-access`, donde se informa que debe revisarse su rol. No se muestra un
  Dashboard bloqueado como página inicial.
- No existe Puesta en marcha: ni menú, ni aviso de configuración pendiente, ni
  recorrido guiado. Una configuración pendiente no cambia la ruta inicial.


### Convención de URL

- Los segmentos públicos de las páginas se escriben en inglés; el contenido y
  las etiquetas visibles se mantienen en español.
- `src/shared/routing/page-routes.ts` es la única autoridad para construir
  enlaces internos. Una pantalla no debe escribir nuevamente una ruta literal.
- Las URL históricas en español redirigen a su equivalente canónico en inglés.
  Cada ruta canónica corresponde a una carpeta real de App Router, por lo que
  abrir un enlace directo o actualizar el navegador nunca depende de una
  navegación previa del cliente ni de un `rewrite`.
- Al renombrar una ruta se conserva temporalmente su alias en
  `legacyPageAliases`; no se duplican pantallas ni lógica de negocio.

### Datos de entrega y comanda compartida

Pedidos manuales separa datos de atención y selección de productos. El formulario
inicial es compacto: tipo de atención, cliente, teléfono y datos de entrega si
aplica. No incluye otra carta ni otro carrito. «Continuar» abre la misma comanda
que Salón, con el contexto del canal en lugar de mesa. «Editar datos» conserva
productos, cantidades, elecciones y notas; no repite indicadores de pasos.
Delivery desglosa Subtotal y Envío antes del Total. En pedidos manuales, solo
«Enviar a cocina» persiste el pedido; no hay «Guardar comanda».
El cierre exige descarte cuando hay cambios y se
bloquea durante la petición. El formulario usa una columna en móvil desde 390 px;
la comanda conserva su resumen móvil y sus estilos compartidos.

### Delivery Fudia (centrales de reparto)

La vertical `src/modules/delivery` reúne las pantallas de Delivery Fudia, que
se gestiona globalmente (decisión del 2026-11-06):

- La plataforma registra las centrales y su orden, igual para todos.
- La plataforma activa Delivery Fudia por empresa, y todos sus locales lo usan.
- El local solo tiene su enlace/QR.
- Caja sigue el despacho del pedido.

- **Delivery** (`/delivery`, decisión del 2026-11-14; solo Plataforma desde el
  2026-11-23 porque Delivery lo administra Fudia): el menú DELIVERY tiene una
  sola opción, «Delivery» (`platformAdminOnly`), con proveedores, tarifas e
  incidencias del local activo en `Tabs` (la pestaña viaja en `?tab=`, en
  inglés). El restaurante no la ve. `/delivery-apps`, `/couriers` y
  `/repartidores` redirigen a `/delivery`; `/platform/delivery-partners` a
  Proveedores. En móvil la pista de
  pestañas se desplaza y la activa se lleva a la vista.

  | Pestaña (`tab`) | Contenido |
  | --- | --- |
  | Proveedores (`providers`) | La administración completa de centrales (abajo) |
  | Tarifas de envío (`fees`) | `DeliveryFeesPanel` (ver «Tarifas de envío») |
  | Entregas fallidas (`failed`) | Tabla «PEDIDO · CLIENTE · CENTRAL · COMIDA · REEMBOLSO · CENTRAL ASUME · FUDIA ASUME · APORTE FUDIA», con `Tag` neutro «Con/Sin aporte Fudia» y las notas de validación |

  En móvil las tablas usan el desplazamiento horizontal estándar del sistema.
  El enlace/QR de delivery sigue en Locales › Editar (es un canal de venta del
  local, también para recojo).
- **Delivery › Proveedores (Plataforma)** (`DeliveryPartnersAdmin`, ya no está
  en el menú de plataforma). Usa el mismo patrón que Países y WhatsApp, con una
  barra superior que explica la oferta simultánea y «Nueva central»:
  - Tabla «ORDEN | CENTRAL | TELÉFONO | ESTADO | ACCIONES».
  - Sin enlace privado (2026-11-15): «Editar central» tiene `Tabs` «Datos»
    (`motorbike`) y «Operadores» (`users`) bajo la cabecera; «Nueva central»
    solo muestra Datos y, al guardar, sigue en la ficha en «Operadores».
    «Operadores» (`DeliveryPartnerOperators`, sin pie: cada acción guarda al
    instante): texto breve y «Agregar operador» (secundario fuerte), alta en
    línea en franja `primary-50` con Nombre y Correo, y lista con filete:
    `row-icon` usuario, nombre, correo y «Último ingreso: …»/«Aún no ingresa»,
    `Tag` neutro «Clave temporal» mientras no la cambie, `Status active`
    «Activo/Inactivo», `IconButton` `key` «Nueva contraseña temporal» (con
    `ConfirmDialog` danger) y activar/desactivar (con `ConfirmDialog`). Carga con
    `Skeleton`, error con `ErrorState` y vacío «Sin operadores».
  - Al crear o restablecer, el modal «Contraseña temporal» muestra operador,
    correo y dirección de acceso, la contraseña en una franja `primary-600` con
    texto blanco monoespaciado de 28 px, y «Se muestra una sola vez». Pie:
    «Listo» y «Copiar acceso» (copia dirección, correo y contraseña).
  - La columna Orden muestra la posición en cifras tabulares, con «Subir en el
    orden» y «Bajar en el orden» (`IconButton` chevron rotado). Cada cambio
    guarda al instante el orden completo. Una central nueva queda al final.
    En móvil, el orden va en el pie de la tarjeta, junto a las acciones.
  - Estado binario `Status active` («Activa/Inactiva»).
  - Acciones de fila editar y activar/desactivar, con `ConfirmDialog`.
  - Modal compacto con Nombre y Teléfono (ayuda: «Con código de país…»),
    sin distritos. El orden solo organiza el listado: todas las activas reciben ofertas.
  - El número se muestra agrupado (+51 987 654 321).
  - Vacío según el patrón de Reservas: «Aún no hay centrales» con «Nueva central».
- **Plataforma › Empresa › Delivery Fudia** (`DeliveryCompanyPanel`, debajo de
  Concierge, con la misma cabecera «DELIVERY FUDIA / Centrales de reparto»):
  - `Status active` («Activo/Inactivo») y una línea que explica el efecto.
  - «Activar Delivery Fudia» (primario) o «Desactivar Delivery Fudia»
    (secundario), con `ConfirmDialog`. Los pedidos ya ofrecidos siguen su curso.
- **Locales › Editar local › Delivery** (`FormSection` suave `primary`, icono `motorbike`).
  Solo aparece al editar, porque necesita el id del local. No tiene modo ni
  centrales, porque son globales.
  - Bloque «QR para pedir por WhatsApp»:
    - Sin QR: «Generar QR» (secundario, icono `qr`).
    - Con QR: imagen centrada de 200 px, con margen de seguridad para escanear,
      skeleton mientras se prepara y error explícito con reintento.
      Acciones en un solo grupo de igual ancho junto a la imagen en escritorio:
      «Descargar QR» y «Copiar enlace» (azul secundario), seguidas de «Regenerar QR»
      (rojo tenue `danger-outline`, con `ConfirmDialog`: el QR y el enlace
      anteriores dejan de abrir). La descarga usa la misma imagen con el nombre
      del local y espera a que esté lista. No añade otra acción primaria junto a
      «Guardar». La URL pública (`publicConciergePath`) está codificada en la imagen
      y no se muestra como campo en el formulario.
    - Generar y regenerar actúan al instante, no esperan a «Guardar».
  - En ≤600 px la imagen va arriba y el grupo de acciones debajo; cada botón
    ocupa la fila y conserva su color semántico.
- **Detalle del pedido › Reparto** (2026-11-15): se retira la pestaña Pedidos
  de Delivery para mantener una sola lista en Pedidos. Delivery inicia en
  Proveedores; los enlaces antiguos con `?tab=orders` redirigen a Pedidos.
  `OrderDispatchBlock` aparece después de la dirección, también si falta esta,
  en cualquier pedido delivery. Separa el seguimiento del estado operativo:
  - Título Reparto, línea fina superior y `Status` suave de la matriz.
  - `DetailFacts` con central, teléfono accionable y motorizado; si la central
    aún no lo asignó, «Pendiente de asignación». No hay celdas vacías.
  - Fechas reales de aceptación, recogida y entrega; alertas e incidencias
    conservan sus etiquetas y tonos aprobados. El envío de la central se explica
    solo si tiene asignación vigente.
  - El detalle es solo seguimiento: las acciones de reparto están en la columna
    Acciones del registro en Pedidos, junto a Ver detalle (`OrderDispatchActions`).
    Desde el 2026-11-23 solo queda `IconButton` `store` «Usar delivery
    propio», con tooltip, nombre accesible y área táctil de 44 px en móvil, y
    solo mientras ninguna central aceptó («Buscando central» o «Sin central»).
    «Reintentar centrales» se retiró: el backend reintenta solo. El clic no abre
    el detalle; se oculta por estado y permiso `orders.manage` y se bloquea
    durante la operación.
  - Usar delivery propio conserva `ConfirmDialog`, montado en `document.body`
    para no quedar recortado por la tabla. Con una central aceptada ya no se
    ofrece: el reparto lo coordina Fudia. Pedidos cerrados no ofrecen acciones.
  - La columna Acciones reserva 176 px y la tabla móvil conserva su scroll
    horizontal estándar; no se reducen controles para hacerlos caber.
  - Consulta individual con skeleton, error explícito y reintento (sin reintento
    ante 403), y vacío «Este pedido aún no tiene despacho a centrales registrado».
    No depende del límite ni del historial del antiguo tablero.
El avance de Delivery Fudia pertenece al motorizado: Caja no ofrece «En camino»
ni «Entregar», tampoco en «Sin central». Mientras ninguna central acepta,
puede confirmar el cambio a delivery propio; el backend rechaza el avance manual
mientras el despacho siga en Delivery Fudia.

- **Matriz del despacho** (`dispatchStatusMeta`, sin rojo porque nada es un error):

  | Estado | Etiqueta | Tono |
  | --- | --- | --- |
  | searching | Buscando central | violet (oferta en curso en el panel de la central) |
  | accepted | Central asignada | blue |
  | picked_up | Recogido por la central | green |
  | delivered | Entregado por la central | green (icono `circleCheck`; la etiqueta lo distingue de recogido) |
  | unassigned | Sin central | orange (requiere acción de caja) |
  | own | Delivery propio | gray |
  | cancelled | Despacho cancelado | gray |

- **Cobro:** al aceptar una central, el envío sale del total del pedido del
  restaurante. Caja cobra a la central solo el pedido, y el resumen de cuenta y
  POS ya muestran ese importe. Una vez aceptado, el local ya no puede volver a
  su delivery propio.
- **Campana:** el aviso `reservation_no_show` (2026-11-26, «Reserva cancelada:
  <cliente> no llegó») usa el icono `calendar`, tono `primary`, sonido general y
  lleva a Reservas.
- **Reservas (opción B aprobada 2026-11-27; rediseño 2026-12-02):**
  formulario corto sobre cuerpo blanco **sin títulos ni iconos de sección** ni
  tarjetas por bloque, alineado al patrón de *Registrar ajuste* y *Transferir a
  otro local*. Los campos se agrupan por cercanía en `section.form-section` sin
  título (la línea fina entre grupos la pone `.form-section+.form-section`) en
  filas de a dos: Nombre (`icon="user"`) | Teléfono; Fecha (nativa con
  `icon={false}` y mínimo hoy en la zona del local) | Hora (control nativo
  `Input type="time"`, `icon={false}` y `step="300"`, restaurado el 2026-12-11;
  conserva minutos exactos al editar y muestra error si el horario ya pasó), Personas con
  `NumberStepper` táctil a todo el ancho de su columna | «Duración de la mesa»
  (`MoneyInput` con sufijo «min» y accesos rápidos `60` / `90` / `120`), Mesa a
  todo el ancho; política del local de solo lectura en `SummaryTiles` (desde
  2026-12-05, antes ficha `cloud-50` con divisor): `Tolerancia de llegada` en
  `sky` y `Garantía` en `warning` si cobra o `neutral` sin costo, mismos tonos
  que *Detalle de reserva*, con la leyenda «Política del local» debajo; y Notas (opcional) a todo el ancho. Sobre `ModalFooter` vive una
  franja fija de resumen en vivo (patrón *Traslado*) con icono `calendar`, fecha,
  píldora `brand` cuando hay mesa asignada, píldora `warning` si aplica garantía
  y ficha `primary-100` con el rango horario calculado (`HH:MM – HH:MM`).
  Tolerancia y garantía ya no se ingresan por cada reserva: se configuran una
  sola vez en **Locales › Editar local › Reservas** y se aplican automáticamente
  a toda reserva nueva. Ancho de 720 px. Regla general: un
  formulario corto (≈10 campos o menos) no lleva `FormSection` con título; las
  secciones con título quedan para formularios largos. En móvil Fecha y Hora
  comparten fila; el resto ocupa el ancho. Ninguna sección repite el título de
  la cabecera. En la tabla, bajo la fecha, las reservas pendientes o confirmadas
  muestran «Espera hasta <hora>» y las que el sistema venció, «Cancelada
  automáticamente»; el estado sigue siendo «No asistió» (gris).
- **Garantía en Caja (aprobado 2026-11-26 sobre maqueta):** en la tabla de Reservas,
  bajo el cliente, la línea secundaria dice el cobro en lugar del teléfono:
  «Garantía S/ 50.00 · por cobrar», «· pagada con Yape», «· descontada»,
  «· retenida · B001-245» o «· devuelta». Acciones (botones de icono de 38 px con
  tooltip, como Editar y Cancelar; `.table-actions` no admite botones de texto):
  «Cobrar garantía» (`wallet`) en reservas pendientes o confirmadas por cobrar y
  «Devolver garantía» (`undo`) en reservas «En mesa» o «Asistió» cuya garantía no se descontó.
  Avanzar el estado también es un icono (opción 3 aprobada 2026-11-27 sobre
  maqueta; antes botones de texto que se recortaban): «Confirmar reserva»
  (`check`) en pendientes y «Ubicar en mesa» (`tables`, la silla de mesas) en
  confirmadas. Orden fijo en la fila, como la maqueta: avance de estado,
  garantía, Editar y Cancelar al final, para que cada acción caiga siempre en el
  mismo lugar. «Ubicar en mesa» abre un `ConfirmDialog` (tono `success`) con el
  campo «Mesa»: viene elegida la mesa de la reserva y lista las activas con
  capacidad; sin mesa el backend responde `seat_table_required`. Al terminar su
  atención con cuenta cerrada, entregas y pago completos, una reserva «En mesa» pasa sola a «Asistió» (2026-11-28); el tiempo por sí solo no la completa. Editar y Cancelar solo aparecen en pendientes y confirmadas, igual
  que el backend (`reservation_not_editable`): una reserva «En mesa» o «Asistió» solo muestra
  «Devolver garantía» si corresponde, y las canceladas o «No asistió» ninguna. Con
  mouse en escritorio (>600 px, sin puntero táctil) estos botones miden 26 px con
  glifo de 16 px (`.reservations-table`); en móvil y pantallas táctiles conservan
  los 44 px del sistema. Excepción aprobada (opción 1, 2026-11-27): para no
  confundir botones vecinos, cada acción toma en suave el color del estado al que
  lleva: Ubicar en mesa en verde (`brand-100`/`brand-700`). Confirmar
  también va en verde suave (opción 3, 2026-11-27): el índigo suave no se
  distinguía del azul de Editar; el glifo (check o silla) diferencia ambos
  avances, que nunca aparecen juntos en una fila. Cobrar y Devolver
  garantía en ámbar (`warning-100`/`warning-600`); Editar sigue azul y Cancelar
  rojo. Solo aplica a esta tabla (`reservation-action-*`). El modal
  «Cobrar garantía» (cabecera solo título y X) muestra un resumen `primary-100`
  con cliente, fecha · personas · mesa y el importe en `primary-700`; debajo, las
  mismas tarjetas de medio de pago de Cobros (`pos-methods`), «Número de
  operación» para medios digitales y la nota «Caja: <caja> · se descuenta de la
  cuenta cuando lleguen.»; pie Cancelar | «Cobrar garantía». Cancelar una
  reserva con la garantía cobrada usa el `ConfirmDialog` «Cancelar reserva» con
  `Tabs` Devolver | Retener, una línea que explica cada opción y el botón
  «Confirmar» (una sola línea a 390 px; el título ya dice la acción). Una garantía
  cobrada no cambia de importe al editar (interruptor e importe deshabilitados con
  la ayuda «Ya se cobró en Caja; el importe no cambia.»). En Cobros, el modal de
  cobro real agrega solo dos cosas: sobre «Medio de pago», el `switch-row`
  «Descontar garantía de <cliente>» (interruptor a la derecha, detalle «S/ 50.00 ·
  pagada con Yape · reserva de las 20:30 · Mesa 5»), encendido si la reserva es
  de la mesa del pedido y con selector solo si hay varias; y en el resumen azul
  marino la línea «Garantía S/ 50.00 de S/ 180.00», con el mismo formato que
  «Pagado S/ X de S/ Y». Si la garantía cubre todo el saldo, se ocultan medio de
  pago, efectivo, propina y cobro parcial. En Caja los movimientos se llaman
  «Garantía de reserva» y «Devolución de garantía».
- **Campana:** el aviso `delivery_unassigned` («Ninguna central aceptó el
  delivery») usa icono `motorbike`, tono `peach` (atención) y abre el detalle en
  Pedidos (`?orderId=`). Desde el 2026-11-23 sale solo tras las 3 vueltas
  automáticas (o sin centrales activas). El restaurante ya no recibe
  `delivery_pickup_delayed`; el mapeo se conserva para avisos antiguos.

### Fudia Concierge sin pantalla de empresa

Desde el 2026-11-22 «Fudia Concierge» no aparece en el menú lateral, en la
portada de Configuración ni en el editor de roles: el restaurante no configura
nada del canal. El canal (chat web de Fudia, Meta o whatsmeow) lo elige la
plataforma por país en «Países y WhatsApp». El módulo `whatsapp_bot` sigue
existiendo en planes y empresas porque decide si el QR acepta pedidos; el
consumo y el tope mensual siguen en Plataforma. La ruta antigua `/whatsapp-bot`
redirige a Configuración. En roles, «Ver / Editar tarifas de envío» pasan a la
pantalla Delivery.

### Tarifas de envío

Viven en Delivery › Tarifas de envío (`DeliveryFeesPanel`, solo Plataforma)
desde el 2026-11-14; es el único lugar donde se editan. El
panel abre con una línea («El chatbot cotiza el envío por la distancia en línea
recta…»), sin título que repita la pestaña.

- Tabla compacta de filas editables (máximo 480 px): «HASTA (KM)» con `Input`
  decimal y «COSTO DE ENVÍO» con `MoneyInput` y el símbolo devuelto por el API;
  cifras tabulares y quitar fila con `RowActionButton action="remove"`. Sin
  etiqueta de rango por fila: el límite y la ayuda «Cada rango empieza donde
  termina el anterior» ya lo explican.
- Pie de acciones a la derecha: «Agregar rango» (secundario, hasta 10),
  «Descartar cambios» (ghost, solo con cambios) y «Guardar tarifas» (primario,
  deshabilitado sin cambios). En móvil (≤600 px) cada botón ocupa una fila y el
  panel usa 16 px de relleno; inputs y botones mantienen 44 px.
- Errores por campo bajo el input en `danger-700` tras intentar guardar.
- Sin ubicación del local: `InlineNotice` warning «Falta la ubicación del local»
  con acción «Ir a Locales». Sin rangos: nota neutra `cloud-50` «Sin rangos
  configurados: Concierge solo ofrecerá recojo en el local».
- Carga con skeleton de filas y error con `ErrorState` y reintento. Sin
  `organizations.manage` los controles quedan de solo lectura y no hay pie.

### Compras: nueva orden de compra

La cabecera lleva solo «Nueva orden de compra» (o «Editar orden») y X, sin
subtítulo. El formulario usa `ModalForm` y `ModalBody` (un solo contenedor
desplazable, sin doble sangría) con dos bloques en estilo `vivid` (como
Transferir a otro local y Caja): «Datos de la orden» usa `FormSection
appearance="vivid"` (`invoice` azul sólido de 32 px, título 16 px / 700 y línea
fina `line`) y «Artículos» usa su cabecera equivalente con `IconTile` `stock`
verde sólido de 32 px, contador en píldora neutra (`N artículos`) y línea fina.
«Notas» conserva una altura compacta (`--control-height`, redimensionable) para
dejar visibles los artículos y el botón de agregar sin desplazamiento
innecesario. Sin líneas, bajo «Artículos» aparece un bloque suave `cloud-25` con
una sola frase de ayuda (sin icono extra). Las líneas viven en un panel blanco con
borde `line`, radio de tarjeta (`--radius-card`), elevación mínima y líneas finas
`line` entre filas: en escritorio (>980 px) abre el panel una cabecera `cloud-50`
con los rótulos de columna —Presentación de compra, Cantidad, Costo unitario,
Subtotal y la columna de acción— en 12 px / 600 `ink-600`, los campos no repiten
rótulos y sus controles llevan `aria-label`; a ≤980 px la cabecera desaparece y
cada campo muestra su etiqueta. Cada fila muestra en una sola línea superior el
nombre 14 px / 600, `Tag` neutro de tipo («Insumo» o «Se vende»), unidad base y
a la derecha la cápsula `primary-50` de equivalencia («Ingresa N unidades · costo
/ unidad») cuando la presentación convierte distinto de 1; debajo, la fila de
controles alinea Presentación de compra (con `IconButton` + «Nueva presentación»),
Cantidad sin icono automático (`icon={false}`), Costo unitario (`MoneyInput`),
Subtotal (16 px / 700 tabular a la derecha) y la X de quitar (`RowActionButton
remove` de tono peligro compartido, `standard-actions`) en la misma línea. En
móvil Presentación ocupa la fila, Cantidad y Costo comparten la siguiente y
Subtotal y quitar comparten la fila inferior. Al agregar un artículo su
presentación predeterminada queda seleccionada.

**Agregar a una lista** usa la fila punteada azul `purchase-add-row`: ancho
completo, 48 px, borde punteado `primary-300`, fondo `primary-50`, icono y texto
`primary-700` 600; al pasar el mouse `primary-100` con borde `primary-400` y
respuesta de presión `scale(var(--press-scale))`. Va al final de la lista
(«Agregar artículo», «Crear artículo nuevo») y nunca es una segunda acción
primaria: el pie conserva Cancelar y «Guardar borrador». Sobre `ModalFooter`
queda fija la franja de resumen blanca con borde superior `line`: a la izquierda
el proveedor elegido (o «Resumen de la orden») con el conteo de líneas en
borrador, y a la derecha la ficha destacada `primary-100` con «Total estimado» y
el importe en 22 px / 700 `primary-700` tabular, siempre visible aunque la lista
se desplace.

### Compras: agregar artículo

«Agregar artículo» abre directamente en «Buscar artículo»: el caso diario es
reponer algo que ya existe. Los resultados son una sola lista blanca con borde
`line`, radio de mosaico y líneas finas `cloud-100` entre filas: sin tarjeta ni ícono
por fila. Cada fila mide al menos 56 px: nombre 14 px / 600 `ink-950`, debajo
«Se vende» o «Insumo» · unidad en 12 px `ink-500`; a la derecha el saldo con su unidad
(«20 und», 14 px / 600 tabular `ink-800`) o `Status` gris «Agotado» si es cero, y un
chevron `ink-400` que pasa a `primary-600` con el fondo `cloud-50` al pasar el mouse.
El saldo se ve también en móvil. Desde dos caracteres aparece el grupo «En tu carta, sin
inventario» con los productos que aún usan cupo del día o ningún control, cada uno
con «Vincular» (13 px / 600 `primary-700`) en lugar del saldo, en la misma lista con
líneas: así un restaurante que empezó solo con Productos y Disponibilidad
no duplica su catálogo. Bajo los resultados, «Crear artículo nuevo» es la fila
punteada azul de agregar (ver «Nueva orden de compra»). Si no hay coincidencias,
el estado vacío ofrece esa misma acción. En esta vista el pie solo tiene Cancelar.

- **Crear artículo nuevo**: Nombre (prellenado con la búsqueda), el interruptor
  `switch-row` «Se vende a clientes» y, si está activo, Categoría y Precio de
  venta. Después Unidad de inventario, Stock mínimo y Presentación de compra, y
  la nota «Stock inicial: 0»; con Recetas añade «Todo artículo puede usarse como
  ingrediente en Recetas». El interruptor nace activo sin Recetas y apagado con
  Recetas. No hay tarjetas de tipo, imagen ni descripción: se completan en Productos.
  Con Recetas activo, Unidad de inventario muestra la ayuda «Elige la unidad
  que usas para medir este insumo en tus recetas» debajo del selector.
  Si el backend informa un nombre duplicado (`inventory_item_name_taken`), se
  marca Nombre y se devuelve el foco a ese campo, conservando los demás datos.
  El mensaje invita a buscar y seleccionar el artículo ya registrado.
- **Controlar con inventario**: resumen del producto (nombre, control actual y
  categoría), la nota «Conserva nombre, precio, categoría e historial» que avisa
  que empieza en 0 y aparecerá «Agotado» hasta una recepción o una entrada, y los
  mismos campos de unidad, stock mínimo y presentación. Combos y productos con
  receta no aparecen: su stock ya sale de sus componentes.

Crear y vincular usan «Volver» (`action="back"`) y una sola acción primaria:
«Crear y agregar» o «Vincular y agregar». El encabezado lleva solo el título
(«Agregar artículo», «Nuevo artículo» o «Controlar con inventario») y X.

### Compras: recepciones e historial de la orden

La recepción es una etapa de la orden de compra, no un objeto aparte.
«Recepciones» es la bandeja de trabajo: solo órdenes aprobadas o con recepción
parcial (filtro «Todas pendientes · Sin recibir · Recepción parcial»), con
Recibir o Continuar. No tiene sub-pestañas ni un historial global; una orden
recibida por completo sale de la bandeja y se consulta en «Órdenes de compra»
con su estado «Recibida». La fila no repite el estado en un subtítulo.

El detalle de la orden incluye la sección «Historial · Recepciones y
correcciones», en orden cronológico: Recepción (icono `stock`, verde tenue),
Corrección de recepción (`undo`) y Devolución al proveedor (`truck`), ambas en
rojo tenue porque restan stock. Cada fila muestra código, fecha, usuario y
artículos; las correcciones y devoluciones añaden su motivo. Cada recepción tiene
la acción «Ver» que abre su detalle («DETALLE DE RECEPCIÓN») encima de la orden,
con «Corregir / devolver» en su `ModalFooter` como `danger-outline` (inicia una
acción que resta stock; no es la confirmación). La tabla Recepciones y sus tarjetas
móviles usan las mismas etiquetas «Recibir» y «Continuar». «Corregir o devolver
recepción» pasa a pantalla completa en ≤760 px y su tabla usa `DataTable`. Al
guardar, la orden y su historial se refrescan. Si
la orden puede recibirse y aún no tiene recepciones, la sección dice «Todavía no
se recibió mercadería de esta orden.». El cuerpo del detalle usa
`grid-auto-rows: max-content` para que ninguna sección se comprima en móvil.

### Composición de Caja y turnos

Igual que Compras y Gastos, la `TabsBar` (Cajas · Turnos y «Registrar
caja») va entre el `PageHeader` y el panel, nunca dentro de él (Pedidos es la
excepción desde el 2026-12-05: sus pestañas encabezan la tarjeta, como Dinely): así hereda el
aire de la página y no toca los bordes del panel. Dentro del panel, el resumen
operativo, el encabezado y la grilla comparten un solo margen interno: 20 px en
escritorio y 12 px en móvil (≤760 px). El encabezado de la grilla es un `h2`
«Cajas del local» de 16 px / 700 con «Actualización automática» a la derecha; no
lleva etiqueta en mayúsculas encima. Cada tarjeta usa 16 px de margen interno.
El nombre de la caja usa 16 px / 700; «Sin turno activo» y los importes del flujo
usan 14 px, por encima de sus etiquetas y metadatos de 12 px. La pantalla no muestra el
código técnico del turno (`CAJ-…`): el turno se identifica por su caja, cajero y
apertura, también en el aviso «Turno iniciado» y en los nombres accesibles.

El resumen operativo (opción A aprobada 2026-12-05, como «Registrar lote
preparado») usa `SummaryTiles`: Cajas activas `neutral` (`register`), Turnos
abiertos `brand` (`clock`) y Efectivo esperado `primary` (`cash`; «Efectivo de tu
turno» si el usuario solo ve su turno, «Cierre ciego» si algún esperado está
oculto). Sin texto «N cajas operando» ni línea inferior: las fichas ya dicen el
dato. En ≤680 px se apilan a todo el ancho. La grilla ajusta sus columnas al ancho disponible, con mínimo de
440 px por caja, limitado al 100 % en móvil. Usa `auto-fill` para reservar las
columnas disponibles: una sola caja conserva el mismo ancho que tendría al
agregar más cajas, sin expandirse a todo el panel. No hay layout especial por
ser la única caja. Las nuevas cajas ocupan las columnas libres y luego otra fila.
Las tarjetas se alinean al inicio, sin estirar cajas disponibles hasta la altura
de las abiertas. La tarjeta tiene borde neutro, sin sombra ni contorno azul de
selección.

Ficha de caja como «Registrar lote preparado» (opción A aprobada 2026-12-05;
reemplaza la tarjeta de Dinely con cifra grande y filas `dn-stat-mini`):

- Cabecera de ancho completo (16 / 20 px, línea fina inferior) como la
  `FormSection vivid`: `IconTile` `register` naranja `vivid` de 32 px (gris suave
  si la caja está inactiva), nombre 16 px / 700 y, con turno abierto, subtítulo
  con «Apertura» y «Día operativo» (etiqueta `ink-300`, valor `ink-500`, 12 px,
  separados por espacio). A la derecha, `Status` y las acciones de
  administración. En ≤520 px las acciones bajan a su propia fila.
- Fila del cajero: avatar de iniciales de 44 px en `primary-100` /
  `primary-600`, nombre 14 px / 700 y debajo «Equipo: …» o «Sin usuarios
  asignados» seguido de «· N movimientos» en 12 px `ink-300`. Sin cifra grande
  a la derecha: el esperado vive en su ficha.
- Cifras del turno con `SummaryTiles` en dos columnas (en ≤760 px se apilan a
  todo el ancho para que ninguna etiqueta se recorte):
  Fondo inicial `sky` (`wallet`), Ingresos «+» `brand` (`plus`), Egresos «−»
  `danger` (`minus`), Pagos digitales «+» `purple` (`payment`) y Total del turno
  `neutral` (`ledger`) solo si hubo cobros que no entran al cajón, y al final
  Efectivo esperado `primary` (`cash`). Mismos iconos y tonos que el resumen de
  «Detalle del turno». En cierre ciego no hay fichas: solo el aviso con candado.
- Pie blanco con línea fina superior.

La ficha naranja se rotula «Efectivo esperado» (no «Saldo esperado»): es lo que
debe haber en el cajón. «Total del turno» = efectivo esperado + otros medios
(Yape, Plin, tarjeta…; `affects_cash=false`); sin otros medios no se muestra
porque coincidiría con el efectivo. Los flujos se leen como la cuenta del dinero:
Fondo inicial + Ingresos − Egresos = efectivo; Pagos digitales suma al total en
una sola fila para todos los medios no efectivo, sin una fila por medio.
El API entrega `otherMethods` (neto de
reversos) y `totalAmount`; ambos se omiten en cierre ciego sin permiso, igual
que el esperado. «Turno abierto», «Disponible» e «Inactiva» siguen usando
`Status` suave, sin cambiar sus tonos.

El pie conserva el ancho natural de cada botón, incluido Ver turno: sin
`flex:1` ni ancho completo en esa consulta. Herramientas y movimientos forman
dos grupos que comparten una fila cuando caben; si falta espacio, el grupo de
movimientos baja completo y alineado a la izquierda, sin dejar Cerrar turno
aislado. No se fuerza una fila nueva por número de cajas ni por ancho de
página. En móvil (≤600 px), herramientas y movimientos se apilan; Ingreso y
Egreso comparten la fila y Cerrar turno ocupa la siguiente. «Ver turno» es
un botón secundario con etiqueta visible; Equipo y Operaciones conservan sus
iconos y nombres accesibles. «Cerrar turno» es `danger-outline` al abrir el
flujo; la confirmación conserva su acción destructiva. En hasta 600 px, las
herramientas ocupan una fila, Ingreso y Egreso comparten la siguiente y Cerrar
turno ocupa una fila completa; sin permiso de cierre, las dos acciones mantienen
anchos iguales. Cierre ciego, permisos, cifras, cálculos y estados no cambian.

El historial de Turnos tiene diez columnas: Caja, Día operativo, Cajero / cierre,
Apertura, Cierre, Efectivo esperado, Efectivo contado, Resultado, Estado y Acciones.
Caja va primero y sus movimientos
en `small`; no hay columna de código de turno y la búsqueda se presenta «por caja
o persona». Peso visual ligero: sin icono repetido en cada fila (el estado ya
distingue abierto y cerrado), Caja y responsable en peso regular con su rol en `small`.
Los importes se alinean a la derecha y usan cifras tabulares. En turnos cerrados,
esperado y contado proceden de los valores guardados al cierre; no se reconstruyen
desde los movimientos actuales. Resultado usa `Status`: Cuadrado (`green`),
Sobrante (`blue`) o Faltante (`red`); los dos últimos muestran debajo el importe
absoluto de la diferencia guardada. En turnos abiertos, esperado respeta el cierre
ciego, contado muestra «—» y resultado «Pendiente». Un dato de cierre ausente no
se convierte en cero ni en Cuadrado: se muestra «Sin registro». En móvil conserva
las columnas y el desplazamiento horizontal de `DataTable`, con Caja fija.

### Detalle del turno

Sigue el mismo patrón que Detalle de cobro y de venta. Cabecera «Detalle del
turno» con icono y X, sin el código técnico del turno. El cuerpo (`modal-body`,
barra siempre visible) abre con la franja `modal-record-data`: Caja como dato
protagonista, Día operativo, Cajero (o «Abierto por» si está cerrado) con
«Apertura» en `small`, y Equipo actual en un turno abierto o «Cerrado por» con
«Cierre» en uno cerrado; nunca un «En curso» inventado. Las notas de apertura y
cierre usan la tarjeta `modal-detail-notes`. «Movimientos» es una sección con
`modal-section-title` + `modal-section-rule` y el conteo a la derecha.

Movimientos y montos (aprobado 2026-12-05, «Movimientos 2» y fichas de color; propios de
Caja, sin cambiar `DetailTimeline` ni `modal-summary-lines` de pedido, venta y
reserva):

- Los movimientos son una línea como «Progreso del pedido» (`cash-detail-timeline`):
  `IconTile vivid` redondo de 32 px por origen (Venta `receipt`, Devoluciones
  `undo`, Retiro `arrowUpRight`, Depósito `arrowDownRight`, Transferencias
  `transfer`, Gasto `wallet`, Garantía de reserva `calendarEvent`, Ajuste `edit`,
  manual `plus`/`minus`), verde `brand` si es ingreso y rojo `danger` si es
  egreso, unidos por una línea de 2 px `line-strong`. Concepto 14 px / 700;
  debajo, fecha · origen · usuario en 12 px `ink-500` (el tipo «Ingreso/Egreso»
  queda para lectores de pantalla porque el color, el icono y el signo ya lo
  dicen) y la nota si existe. Importe 14 px / 700 a la derecha con signo «+»
  `brand-700` o «−» `danger-600`.
- El título «Movimientos» lleva `IconTile vivid` naranja (`primary`, `ledger`),
  como las secciones de formulario («Datos del lote»).
- El pie fijo (`modal-summary cash-detail-summary`, sin título visible) usa
  `SummaryTiles` (regla «Resumen de cifras con color», corrección 2026-12-05 tras
  la cuenta del dinero): Fondo inicial `sky` (`wallet`), Ingresos `brand`
  (`plus`, «+»), Egresos `danger` (`minus`, «−») y Efectivo esperado `primary`
  (`cash`), el naranja de la pantalla. Un turno cerrado suma Efectivo contado
  `indigo` (`checklist`) y la diferencia rotulada «Caja cuadrada» `brand`
  (`circleCheck`), «Sobrante» `sky` o «Faltante» `danger` (`alert`); con seis
  fichas van en dos filas de tres. En ≤760 px, dos columnas.

«Ver informe y PDF» es una acción
de consulta: botón `secondary` con icono `eye` en `ModalFooter`. En móvil el
modal ocupa toda la pantalla.

### Atribución en Caja y turnos

En un turno abierto, «Cajero» identifica a quien abrió ese turno y quedó a cargo.
Al cerrar y abrir el siguiente turno, se muestra al nuevo abridor. El «Equipo
actual» se presenta por separado: asignar o retirar integrantes modifica los
permisos de operación, pero no transfiere la responsabilidad del turno.
En el historial de turnos cerrados, «Cerrado por» identifica a quien realizó el
cierre; el detalle conserva también «Abierto por» y ambas fechas. La autoría de
cada movimiento permanece en su propia fila. Asignar o retirar usuarios refresca
las cajas, el historial y el detalle inmediatamente. Cobros muestra al
mismo cajero del turno activo. El cambio de responsable se realiza cerrando el
turno y abriendo uno nuevo; no se infiere por la sesión que consulta la pantalla.

«Apertura» muestra fecha y hora reales, formateadas con el país y la zona horaria
del local; nunca se sustituye por el día operativo. El historial y el detalle
conservan apertura y cierre, con sus etiquetas explícitas y elementos `time`.
Mientras el turno está abierto no se inventa una fecha de cierre. La API entrega
instantes RFC 3339 en UTC; el frontend admite también los offsets antiguos de
PostgreSQL para mantener compatibilidad durante el despliegue.

## Entrega del pedido y cuenta de mesa

- El filtro de estado de Pedidos (2026-11-24) comienza en «Todos» y ofrece solo los estados operativos con pedidos en el canal y la búsqueda actuales, en el orden del catálogo del API; el estado elegido se conserva aunque quede sin pedidos. No incluye agrupaciones «Abiertos», «En curso» ni «Pendientes». Los contadores por canal respetan la búsqueda y el estado, independientemente de la pestaña elegida. Los pedidos aún por entregar aparecen primero, y luego los entregados y cancelados; cada grupo se ordena del más reciente al más antiguo. La cuenta y el cobro se gestionan por separado.
- En esa tabla se usa `operationalStatus`, proyectado por el backend: un delivery con estado logístico `en_camino` sigue como «Por entregar» hasta que lo recibe el cliente. «En camino» queda en el detalle del reparto. Se conserva el estado original para sus acciones y transiciones; no se marca «Entregado» al salir del local ni al cobrar.
- En mesa, «Entregado» exige la entrega de todos los productos al comensal, confirmada por el mozo. La cuenta puede seguir abierta o por cobrar; la mesa se libera cuando se cierra la cuenta, está pagada y todos los productos están entregados.
- En mesa, «Entregado» exige la entrega de todos los productos al comensal, confirmada por el mozo. La cuenta puede seguir abierta o por cobrar; la mesa se libera cuando se cierra la cuenta, está pagada y todos los productos están entregados.
- Salón/Pedidos distinguen preparación y cuenta sin códigos técnicos ni instrucciones redundantes. El destino y estado de cada producto se presentan en una fila compacta y alineada; el estado se omite cuando repite el del pedido (ver detalle compartido).
- El pie muestra un único botón primario «Confirmar entrega» para todo el pedido cuando todos los productos pendientes están por entregar. No se muestran botones de entrega individuales: destino y estado de cada producto son datos de lectura. Cocina/Barra preparan; el mozo confirma todo con una acción. Las rondas adicionales incluyen solo productos aún sin entregar y no repiten las entregas anteriores. No se muestran modales exitosos en estas transiciones operativas.
- «Agregar productos» reutiliza la comanda con solo líneas nuevas y aparece únicamente con cuenta Abierta. «Cerrar cuenta» es primaria y aparece solo después de entregar todos los productos de todas las rondas. Después se muestra el enlace a cobro solo con entrega completa, permiso y saldo; no se ofrecen más consumos ni reapertura.
- Cocina y Barra reutilizan el mismo KDS con selector de estación alimentado por backend, permisos independientes y las mismas primitivas visuales.
- En móvil (390 px) las filas permiten wrap sin desbordar; la entrega global y las demás acciones del pie conservan 44 px y ancho disponible. No se duplican clases de los estilos base.

### Mesas y venta por mostrador (2026-11-02)

- Mesas y zonas no crea un módulo nuevo: el alta por lote y la edición en línea
  agregan la columna «Atención». En lectura muestra el texto «Mesa» o
  «Mostrador», sin color ni chip; en alta y edición es el interruptor compartido
  `switch-row compact` «Venta por mostrador», desactivado por defecto, sin marco
  de tarjeta dentro de la fila (`.table-counter-switch`, 44 px táctiles en
  `table-qr.css`). El tipo no depende del nombre de la mesa.
- El QR es el mismo; el modal del QR dice «Código QR del mostrador» para un
  mostrador. Salón no muestra mostradores en el mapa: no se ocupan ni abren
  cuenta.

### Tope mensual de Fudia Concierge (Plataforma)

Exclusivo del administrador de plataforma; las empresas nunca ven su tope ni su
consumo. Planes SaaS muestra «Conversaciones de Concierge al mes» en una fila
propia de la capacidad (vacío = «Ilimitado»). Configuración global elige el modo
con opciones excluyentes de 44 px (Solo medir, Avisar, Bloquear conversaciones
nuevas, cada una con su explicación) y el porcentaje de aviso, y aclara que en
Bloquear las conversaciones en curso nunca se cortan. En Empresas y planes cada
empresa muestra «usadas / tope» («0 / N» sin consumo, «N / Ilimitado») con
skeleton propio y «No disponible» ante error; `Status` ámbar «Cerca del tope» y
rojo «Tope alcanzado» salen de `conciergeAlertTone`, y un `InlineNotice` resume la
cartera o el error con Reintentar. La ficha de detalle agrega una sección de solo
lectura; el formulario de la empresa ofrece uso, origen del tope, tokens Lite/Flash,
historial de 6 meses (vacío «Aún no hay historial») y la excepción Usar el del
plan / Tope propio / Ilimitado.

### Resumen de cifras con color: `SummaryTiles` (2026-12-05)

Regla: todo resumen de cifras dentro de un formulario o modal (dos o más datos
calculados o de solo lectura, antes en una franja gris) usa `SummaryTiles` del
design system: una tarjeta por dato con fondo 8 % y borde 20 % de su tono
(`warning` 10 % / 24 %; `neutral` sobre `cloud-50`), `IconTile` suave `sm` y
cifra 14 px / 700 en el tono oscuro de la familia; etiqueta 12 px / 600
`ink-600` en una línea. En escritorio van en una fila; en ≤680 px se apilan a
todo el ancho. Tonos: `primary`, `brand`, `sky`, `danger`, `warning`, `indigo`,
`purple`, `neutral`. No aplica a los resúmenes que ya tienen su diseño de color
aprobado (Cerrar turno, resultado del ajuste de inventario, barra de cuadre).

- **Registrar lote preparado:** «Máximo según stock» en `brand` (`package`), que
  pasa a `danger` (`alert`) cuando las porciones superan el stock o no alcanza
  para ninguna; «Costo por porción» en `sky` (`tag`) y «Costo del lote» en
  `primary` (`cash`).
- **Cerrar lote:** el plato y su fecha encabezan como texto; «Porciones por
  cerrar» en `primary` (`hourglass`) y «Costo fijo por porción» en `sky`
  (`tag`). Merma, Consumo de personal y Guardar para mañana son campos normales
  del formulario, como en los demás modales: sin tarjeta, borde ni color propio
  (2026-12-05, el usuario lo vio muy cargado); su ayuda va en `ink-500`.
  La asignación rápida («Todo a merma», «Todo a personal», «Todo para mañana»)
  es un `ChoiceGroup appearance="radio"` (cuadros con radio a todo el ancho): la opción queda marcada
  mientras todo el sobrante esté en ese destino y se desmarca al repartirlo a mano.
- **Detalle del pago:** «Monto recibido» `brand` (`cash`) y «Medio de pago»
  con el círculo de Yape/Plin en lugar del icono (`media`), tono `purple` o `sky`.
- **Caja y turnos › Cajas:** resumen operativo y cifras de cada turno (ver
  «Composición de Caja y turnos»); es una pantalla, no un modal, y sigue la
  misma regla.
- **Nueva reserva:** política del local con Tolerancia `sky` y Garantía
  `warning` o `neutral` (ver Reservas).
- **Detalle del artículo (Inventario):** modal de solo lectura (560 px en
  escritorio, hoja inferior en ≤600 px) sin pie ni tarjetas anidadas: abre con
  una tarjeta hero de existencia con degradado suave según estado (`brand-50`
  saludable, `warning-50` stock bajo, `danger-50` sin stock, `cloud-50`
  inactivo), `IconTile` `lg`, cifra protagonista, `Status` real y umbrales
  (Stock mínimo y Stock óptimo) bajo una línea fina; continúa con «Datos del
  artículo» en plano (`modal-section-title modal-section-rule` + `DetailFacts`
  de tres columnas: Tipo como `Tag`, Unidad y Área) y cierra con «Costos» en
  dos `SummaryTiles` («Costo promedio por unidad» `tag` en `sky` y «Valor total
  del stock» `cash` en `primary`, o `neutral` si no están disponibles).

### Opciones al pedir (Carta y productos)

El formulario del producto incluye la sección desplegable «Opciones al pedir»
(resumen «Opcional» o «N grupos»), debajo de «Información adicional». Cada grupo
tiene nombre («Ej. Acompañamiento»), «Se elige» («Una opción» o «Hasta N», nunca
más que sus opciones), interruptor «Obligatorio» y filas de opción con nombre,
recargo `+S/` (vacío = incluido) y quitar. Los grupos se separan con una línea fina
`cloud-100`, sin tarjetas anidadas; en móvil «Se elige» baja a su propia fila.
Las reglas son las del API (nombres únicos de hasta 80 caracteres, recargo ≥ 0,
obligatorio exige al menos una opción) y los errores se muestran junto al campo.
Al guardar, el producto se guarda primero y las opciones después (necesitan su
id), solo si cambiaron; si las opciones fallan, el producto queda guardado y un
aviso pide revisarlas. Reemplazar las opciones no altera pedidos anteriores: cada
pedido guarda una copia de lo elegido. Un plato sin grupos se agrega directo a la
comanda.

## Mi restaurante: identidad y carta virtual

Nombre visible de Empresa; conserva datos legales y permisos (refinado
2026-12-02 con la tríada oficial de FudIA: azul operativo, violeta digital y
verde restaurante sobre superficies blancas, siguiendo el patrón «blanco + color
vivo» del Dashboard). Paneles a todo el ancho (`OrganizationPanel` con borde
tenue y cabecera en lavado atmosférico `color-mix(..., var(--surface))` de su
familia, `IconTile` `vivid` de 32 px con icono blanco, título de 16 px / 700 /
`snug` con `text-wrap: balance`, subtítulo ligero `400` y píldora discreta a la
derecha) y una barra clara de guardado que **solo aparece cuando hay cambios**:

- **Datos del restaurante** (`building`, familia **azul operativo**: borde
  `primary-200`, cabecera `primary-100 → surface`, `IconTile` `primary` `vivid`;
  píldora `Logo activo` en `brand-100 / brand-800` con punto `brand-600` solo
  cuando hay logo): logo a la izquierda en su `ImageDropTile` cuadrado estándar
  (`contain`, «Subir logo» + regla de archivos), cuyo lado se calcula con tokens
  como dos filas de campo más su separación para terminar al ras del último
  input (140 px en escritorio; 120 px en móvil); a su derecha, retícula 2×2 con
  iconos semánticos diferenciados que iluminan en `primary-600` al enfocar:
  Nombre comercial (`store`) | Fecha de fundación (`optional`, `icon={false}`
  para no duplicar el calendario nativo) y Razón social (`building`) |
  Identificación fiscal (`badge`). Quitar el logo usa la X estándar de 24 px
  (`danger-500`, área táctil de 44 px). La zona horaria **no** se edita aquí: es
  por local (Locales).
- **Carta virtual** (`utensils`, familia **violeta digital**: borde
  `digital-200`, cabecera `digital-100 → surface`, `IconTile` `digital` `vivid`:
  se muestra en el chatbot), a todo el ancho, con el contador «N de M» en
  píldora blanca con borde `digital-200` y cifra `digital-700` en 0, y relleno
  `digital-100` al tener páginas. Cuando aún no tiene páginas (`is-empty`), el
  `ImageDropTile` múltiple ocupa todo el ancho con composición horizontal sobre
  degradado suave `digital-50 → surface`, borde punteado `digital-200` e icono
  `digital-100 / digital-700` (que pasa a `digital-500` con trazo blanco al
  hover). Con páginas cargadas pasa a galería `auto-fill` de 160 px (dos
  columnas en móvil): cada página lleva borde `line`, imagen 3:4 en `contain`
  sobre `cloud-50`, número en píldora `navigation-900`, la X estándar «Quitar
  página» y barra inferior sobre `cloud-50` con «Mover antes»/«Mover después»
  de 44 px.
- **Recetas** (`cookingPot`, familia **verde restaurante**: borde `brand-200`,
  cabecera `brand-100 → surface`, `IconTile` `brand` `vivid`, solo con módulos
  `recetas` e `inventario` y permiso `menu.read`): píldora `Objetivo X %` en
  `brand-100 / brand-800`, `MoneyInput` con sufijo `%`, accesos rápidos `28%`,
  `30%`, `35%` (selección en azul operativo `primary-50 / primary-600 /
  primary-700`, nunca botón verde) y barra comparativa en vivo de **Costo
  insumos** (`primary-600` / cifra `primary-700`) vs. **Margen bruto**
  (`brand-600` / cifra `brand-700`).

En móvil Datos del restaurante apila logo y campos en una columna. El pie
(`panel organization-savebar`) es sticky en **superficie blanca con lavado
ámbar suave (`warning-50 → surface`)**, borde `warning-200`, sombra
`elevation-3`, `IconTile` `warning` `vivid` + «Cambios sin guardar» a la
izquierda y Cancelar (`action="cancel"`) + Guardar (`primary-600`) a la
derecha; en móvil ambos botones comparten el ancho a 44 px. Guardar persiste
primero la empresa y luego la identidad (sube imágenes y guarda el perfil); si
la identidad falla, los datos legales ya quedan guardados. Sin códigos generados
ni colores fuera de la paleta. El wizard usa los mismos campos; no repite nombre
comercial ni indicadores de pasos. La fecha de apertura se configura en cada
Local. Ver `../../docs/09_RESTAURANT_IDENTITY.md`.


### Existencias en la comanda

El control `+` de cada menú respeta el menor saldo entre sus componentes y sus
cupos por alternativa. La comanda suma el mismo plato entre líneas sueltas y
todos los combos; no muestra existencias independientes por tarjeta. Al llegar
al límite deshabilita el incremento, conserva la disminución y permite cambiar
las opciones. Una alternativa con cero existencias se muestra agotada y no se
puede seleccionar. Al editar pedidos se cuenta una sola vez su reserva previa.
Sin control conserva cantidades libres hasta marcarse agotado. El catálogo
refresca las existencias sin consultar al servidor por cada clic; el backend
revalida al guardar.

La imagen del formulario de producto se estira en escritorio desde el inicio
del campo Nombre hasta el borde inferior del selector Destino de atención.
En móvil conserva el formato cuadrado y se apila sobre los campos.
`ImageRemoveButton` usa el círculo rojo `danger-500` y la X blanca compartidos.


### Acciones de roles por sección y módulo

La pestaña Acciones y el detalle de rol muestran sección → módulo → acciones.
Los títulos, iconos y orden provienen de `shell/navigation.ts`: por ejemplo,
Operación → Cobros, Pedidos, Salón, Cocina, Mesas y zonas, Caja y turnos.
Las etiquetas y acciones disponibles siguen proviniendo de `permission-catalog`;
`permission-navigation.ts` solo relaciona claves técnicas con rutas existentes.
Se omiten módulos y secciones sin acciones del catálogo efectivo. Un permiso
compartido aparece en sus módulos con el mismo valor y se marca en todos a la vez;
los contadores generales siguen contando claves únicas. No crea permisos nuevos.
La sección usa una franja neutra y cada módulo un acordeón con icono, nombre,
conteo completo y selección masiva limitada a acciones opcionales visibles.
La búsqueda reconoce sección, módulo o acción y muestra los módulos coincidentes
abiertos. Las acciones requeridas conservan su bloqueo y motivo. En móvil desde
390 px filtro y búsqueda comparten fila bajo las pestañas, las acciones se apilan en una columna y los
encabezados pueden envolver con controles táctiles de 44 px. Conserva un solo
scroll y el pie de Guardar. No se cambia la autorización ni el contrato guardado.

En Acciones, la jerarquía de color usa las rampas aprobadas: azul operativo en
Control/Operación/Delivery/Inteligencia, verde en Abastecimiento y preparación,
violeta en Carta y producción/Configuración y teal en Negocio. Los encabezados
son tenues con texto oscuro de su rampa; los módulos usan `IconTile` soft y los
conteos asignados conservan el azul de selección. No se recolorean los checks
requeridos ni se usa rojo para quitar permisos. La barra de Acciones organiza
pestañas y filtro arriba, buscador a todo el ancho debajo; en móvil usa dos
filas: pestañas, luego filtro y búsqueda.

Rol › Menú es un espejo del menú lateral: mismas secciones, mismos nombres y mismo
orden, una casilla por pantalla (Control: Dashboard, Ventas, Comprobantes). No
se usan nombres agrupados como «Reportes».

En Acciones cada pantalla muestra solo lo que esa pantalla valida de verdad, con
etiquetas en sus palabras (Comprobantes: «Ver y descargar comprobantes»,
«Reenviar comprobantes a SUNAT»). Las acciones y etiquetas llegan del API
(`permission-catalog` → `screenActions`); el frontend no las inventa. Una acción
compartida (mismo valor en varias pantallas) lleva debajo una línea 12 px
`ink-500` «También en Pedidos, Salón y 2 más» (`sharedNote`, máximo tres nombres);
marcarla en una pantalla la marca en todas. Una acción nueva del API sin pantalla
sigue editable en «Otros permisos».

Menú y Acciones están homologados (2026-11-04): la misma barra (pestañas y filtro
arriba, buscador a todo el ancho), el mismo tono por sección
(`permissionSectionTone`) —en Menú cada grupo es una sección y su cabecera
plegable lleva la banda tenue de su rampa—, el mismo conteo «x de y» en chip
(`cloud-50`; `primary-100` con selección) y la misma fila marcada `primary-50`
en tinta `ink-950` semibold. El check de cada opción es circular, como la marca
del medio de pago del POS: aro `line-strong` de 20 px sin marcar y círculo
`primary-600` con check blanco al marcar (requerido: `primary-300`).


## Chat público del comensal

QR del local (2026-12-06): tres acciones iniciales **Delivery**, **Reserva** y
**Pedido en local**, con controles de 44 px y tokens `chat-*`. La cabecera muestra
«Pedidos y reservas» antes de elegir y la modalidad elegida después. Pedido en
local no es atención de mesa: el personal revisa y el cliente paga en caja.
En Locales la sección y el QR descargado se identifican como QR del local.

`/chat/{qr}` usa una conversación clara familiar, independiente del shell
administrativo. El usuario pidió el estilo claro habitual el 2026-11-09; reemplaza
la dirección oscura del 2026-11-08, que no era la intención de su referencia.
El 2026-11-12 pidió además los verdes de WhatsApp en lugar del verde de marca.
Consume los tokens `chat-*` centrales de `variables.css`:

- Cabecera `chat-header` (`#008069`) con título, subtítulo e iconos en
  `chat-header-ink` (blanco, contraste 4,9:1). El subtítulo no se atenúa: con
  transparencia baja de AA. `themeColor` de la página repite ese verde.
- Fondo cálido `chat-canvas` (`#efeae2`); la barra de atajos y la de escritura
  son transparentes sobre ese fondo, sin franja gris ni línea superior.
- Mensajes recibidos, tarjetas y campos en blanco (`chat-incoming`); enviados en
  verde claro `chat-outgoing` (`#d9fdd3`); texto `ink-950` y secundario
  `ink-500`, ambos con contraste AA sobre esas superficies.
- `chat-panel` (gris claro) queda solo para el marcador «Sin foto» y la carga.

Conserva tipografía, escala y componentes compartidos. No cambia los colores
semánticos de pedidos ni cuentas. No copia logotipos ni ilustraciones de
WhatsApp. Las acciones disponibles son reales: carta, pedido, confirmación,
escritura y atención del local.

Burbujas (2026-11-12): radio `radius-tile`, sombra `elevation-1` y ancho máximo
de 86 % en móvil. Los mensajes seguidos del mismo emisor se agrupan: solo el
primero (`is-first`) se separa del grupo anterior y lleva la punta y la esquina
recta hacia su lado. La hora va en línea, flotando a la derecha de la última
línea del texto (baja sola si no cabe); el doble check de un mensaje procesado
usa `chat-read` (`primary-500`, 3,8:1). Mientras el local responde se muestra
una burbuja con tres puntos animados y el texto solo para lectores de pantalla;
con movimiento reducido los puntos quedan quietos. La fecha es una ficha blanca
centrada.

Altura `100dvh`, safe areas, entrada de 16 px y controles de al menos 44 px;
solo la conversación y la carta horizontal se desplazan. La cabecera y la
escritura permanecen visibles, también desde 390 px. El usuario puede ampliar
la página. Los mensajes conservan selección de texto y tienen horas legibles.

Acciones dentro de la conversación: revisar y confirmar el pedido usan
`restaurant-chat-primary`, píldora de 44 px con fondo `chat-action` (el mismo
verde de la cabecera) y texto `chat-action-ink` (blanco). El botón de enviar es
un círculo de 48 px con esos dos tokens; sin texto por enviar conserva el verde
sólido y solo se atenúa su icono. «Agregar» es una píldora `chat-action` con
texto blanco dentro de la tarjeta del plato (ver «Tarjeta de plato»); ya no usa
la franja `chat-outgoing` a todo el ancho. El campo de escritura es una píldora blanca de 48 px con sombra y sin borde visible en reposo; su foco
usa una línea neutra discreta de 1 px `chat-line` (2026-11-13), sin el contorno verde fuerte ni el halo azul del panel. La búsqueda de la carta conserva el foco `chat-focus`. En la cabecera el
foco de teclado es blanco. El `Button` azul del panel no se usa en la
conversación; sí dentro del modal de opciones, que conserva los componentes
compartidos. Los bloques de carga usan `Skeleton` con `restaurant-chat-skeleton`
(brillo entre `chat-incoming` y `chat-line`).

Atajos inferiores: píldoras blancas con sombra, icono de 16 px en `chat-action`
y texto `ink-950`; el atajo abierto se rellena con `chat-action` y texto blanco,
y el contador de «Mi pedido» invierte sus colores. Los tres caben en una fila
desde 375 px: etiquetas de una o dos palabras («Carta», «Mi pedido», «Pedir
cuenta», «Ubicación»). La confirmación del pedido y los avisos son tarjetas
blancas flotantes sobre el fondo, encima de los atajos.

La cabecera solo lleva el logo, el nombre con local y mesa, y el menú de
información: la lupa se retiró el 2026-11-12 porque abría la misma carta que el
atajo «Carta», que ya incluye el buscador.

Inicio sin redundancia (2026-11-13): al abrir el chat solo se ve el saludo
corto de Concierge y los atajos. La carta no se abre sola: aparece cuando el
comensal toca «Carta», y su panel se titula «Carta», igual que el atajo (antes
«¿Qué te provoca hoy?»). El logo vive solo en la cabecera; la bienvenida no lo
repite como imagen ni lista los platos en texto.

Tarjeta de plato (2026-11-12): el usuario encontró la tarjeta «muy básica» y el
botón «Agregar» «sin vida». Cada tarjeta de la carta horizontal mide entre 240 y
260 px y se arma en tres partes:

- Foto de 160 px. Encima, a la izquierda, la ficha blanca «Recomendado» con
  texto `chat-action` cuando el plato está recomendado en la carta digital; a la
  derecha, la insignia `chat-action` con las unidades que ya están en el pedido
  («2×», la misma de «Tu pedido»). La insignia rebota al aparecer y al cambiar
  (`chat-pop`, quieta con movimiento reducido): confirma cada «Agregar» sin
  cerrar la carta.
- Texto: categoría en 12 px `chat-muted`, nombre en 16 px / 700 y descripción de
  hasta dos líneas.
- Pie en una sola fila: precio a la izquierda en 18 px / 700 y la acción a la
  derecha como píldora `chat-action` de 44 px con texto blanco y escala de
  presión `--press-scale`. Dice «Agregar» (icono `+`) o «Elegir» (icono de
  ajustes) cuando el plato es un combo o tiene opciones y abre el modal. Si un
  precio muy largo no deja sitio, la píldora baja a su propia fila.

Un plato agotado no muestra botón: la foto pasa a gris, el precio a
`chat-muted` y en el lugar de la acción queda la ficha neutra «No disponible»
(`chat-panel`). No se recolorea por plato ni se agregan más insignias sobre la
foto.

«Tu pedido» (2026-11-12) es una tarjeta con el conteo de productos junto al
título. Cada fila muestra la foto del plato tomada de la carta (o el marcador
neutro) con la cantidad en una insignia `chat-action`, el nombre, sus opciones
o componentes del combo como fichas `chat-panel`, la nota de cocina con icono,
el precio unitario solo cuando la cantidad es mayor que uno, y a la derecha el
importe de la línea en negrita con el botón de quitar de 44 px. Para delivery,
el pie muestra Subtotal, Delivery y Total, con los importes que devuelve el
servidor; Total lleva 18 px / 700. Una tarifa aún no cotizada o fuera de cobertura
se muestra como «Pendiente de cotizar» y su total como «Por calcular», nunca
como envío gratis. Para recojo no aparece Delivery; en mesa y mostrador se muestra
solo Total.
Al añadir a un delivery/recojo activo, la misma tarjeta muestra los platos
«Ya registrado» sin botón de quitar y los nuevos «Por agregar», con sus notas
y opciones. El total reúne ambos grupos y un solo costo de envío. La leyenda
aclara que los nuevos productos se agregarán al pedido actual; no se ofrece
crear otro pedido como consecuencia de un rechazo del servidor.
Abrir «Mi pedido» prepara automáticamente el resumen sin enviar el pedido. Una
confirmación nueva abre esta tarjeta con un único botón «Confirmar pedido» dentro;
se elimina «Revisar para confirmar» y la tarjeta de confirmación separada
(2026-11-13). Si faltan datos, la confirmación queda deshabilitada y el chat
solicita completarlos. Cambiar el pedido vuelve a preparar su resumen con una
referencia nueva. Vacío: icono, «Tu pedido está vacío» y el botón
«Ver la carta».

Continuidad al cerrar el resumen (2026-12-14): si quedan productos por enviar,
cerrar «Tu pedido» con la X o con el atajo «Mi pedido» muestra una sola burbuja:
«¿Te gustaría agregar algo más o confirmamos tu pedido?». Es una guía
local e inmediata, sin solicitudes de red ni envío del pedido. También aparece
mientras se procesa un agregado y permanece al llegar su recibo, sin esperar
al worker ni a Firestore. No aparece con el carrito vacío sin agregados en curso,
solo productos registrados o errores. Se oculta al abrir otro panel y deja de
aplicar al llegar un mensaje del cliente o enviar una acción; no se acumula
en el historial. Las acciones de confirmación conservan sus bloqueos durante
el procesamiento.
Si falla el canal en vivo, se muestra «No podemos recibir respuestas en vivo.
Tus mensajes están guardados.» y la acción «Actualizar conversación». Se oculta
el indicador de respuesta mientras no se pueden recibir actualizaciones. La
acción hace una sola lectura puntual y nunca reenvía mensajes ni activa polling.
El aviso se retira cuando el canal vuelve a conectarse.
El botón previo a la confirmación dice «Revisar pedido»; «Confirmar pedido»
se conserva para el envío explícito. No se usa «Finalizar» para estas acciones.

## Texto de acciones en el chat del comensal (2026-11-14)

Los mensajes del asistente no encierran acciones, opciones ni respuestas
sugeridas entre comillas angulares. Usan instrucciones breves y destacan en
negrita solo el nombre exacto de la acción indicada, sin color adicional ni
apariencia de enlace. Al preparar la confirmación el resumen ya está abierto:
Revisa tu pedido y toca **Confirmar pedido** para enviarlo. **Mi pedido** se
menciona solo cuando corresponde abrir el resumen. Los mensajes históricos
limpian las comillas al mostrarse; las palabras del cliente se conservan.

### Pagos detectados de Yape y Plin en Caja (2026-11-15)

En la tabla, Yape y Plin no usan logotipo (2026-11-21): cada uno es un círculo
lleno de 40 px con su nombre en blanco, minúsculas, cursiva y negrita («yape»
sobre `--wallet-yape` #742284, «plin» sobre `--wallet-plin` #00b8c8), el mismo
de la campana (`PayProviderTag appearance="circle"`, clase `.pay-wallet-mark`).
En la tabla el nombre del círculo es el texto de la celda; en la campana es
decorativo porque la fila ya nombra la billetera. El detalle del pago y el aviso
emergente conservan los logos originales. Donde se usan logos, ambos se igualan por su ancho visible, no por el tamaño del
archivo (ajuste solicitado por el usuario, 2026-11-19): Plin es un disco que
llena su lienzo y Yape un logotipo que ocupa la mitad del ancho del suyo, así
que en el marco de 32 px Plin se dibuja a 24 px y Yape a 48 px (24 px visibles),
y en el marco de 56 px Plin a 44 px y Yape a 88 px (44 px visibles). Cada
proveedor y tamaño tiene su regla explícita en `payment-devices.css`.
Acciones de la fila (2026-11-21): «Ver detalle» (ojo) conserva el botón de
fila suave y «Asociar a un pedido» usa la variante `solid` (azul `primary-600`,
icono blanco) porque es la tarea pendiente; «Descartar» sigue rojo.
En móvil (≤700 px, opción B aprobada el 2026-11-21) sigue siendo tabla, sin
tarjetas: la billetera queda fija a la izquierda y Acciones fija a la derecha
(`DataTable stickyActions`), así «Ver» y «Asociar» se ven siempre. Celdas con
relleno de 8 px, el título «Proveedor» solo para lectores de pantalla (el
círculo ya nombra la billetera), remitente de 14 px en hasta dos líneas (máx.
96 px) y Acciones sin el ancho mínimo de 116 px, de modo que a 390 px el monto
queda a la vista sin deslizar; Recepción y Estado aparecen al deslizar. El monto va
en negrita `ink-950` y «Recepción» muestra la fecha arriba y la hora debajo
como segunda línea estándar de la tabla (`td small`), en el huso del local.
Buscador (2026-11-21): primero en la barra, «Buscar remitente o monto» (280 px;
en móvil, su propia fila a todo el ancho sobre los dos filtros). Busca en el
servidor mientras se escribe, con 300 ms de espera tras la última tecla, y
vuelve a la página 1. El remitente se compara sin tildes ni mayúsculas
(«fernandez» encuentra «Fernández»); una cifra busca por el inicio del monto
(«25» → 25.00, 25.50, 250.00; acepta «25,50» y «S/ 25»). No busca por número
de operación: Yape no lo envía. Sin resultados: «No hay pagos con estos
filtros» y «Prueba con otro remitente o monto, o quita los filtros.».
El filtro ofrece «Todos los estados», «Detectado» y «Descartado»; no ofrece
«Asociado» ni «Confirmado» (ajuste solicitado por el usuario, 2026-11-18).

Los avisos nuevos de pago tienen X y se ocultan a los 8 segundos. El tiempo se
pausa al señalar o enfocar la tarjeta, o con la pestaña oculta. Cerrar o agotar
el tiempo no marca el pago como descartado ni cobra nada; la consulta sigue en
Caja y la campana. La carga inicial del historial no dispara avisos flotantes.
La campana admite `pay_detected`, sin un segundo aviso emergente del mismo
pago. Tocar el aviso abre en el lugar el mismo modal «Asociar pago a pedido» del
aviso flotante y de la tabla (2026-11-22): el aviso trae `payNotificationId` y el
modal lee el pago por id, con skeleton y error explícito. Si el pago ya se asoció
o se descartó, muestra su «Detalle del pago». Sin id (backend anterior) o sin
acceso a Caja, el aviso sigue llevando a «Pagos detectados» (`/cash?tab=payments`).
Las filas de pago de la campana muestran el círculo de billetera de 40 px
(ver «Lista de avisos»). Se reconoce solo
el título canónico del aviso de pago; los demás avisos conservan su icono.
El teléfono de origen permanece visible en los datos superiores del pago,
junto al remitente, sin desplegable. No se repite en la tabla ni en el aviso
emergente (ajuste solicitado por el usuario, 2026-11-18).

El número de operación bancario se muestra en el detalle (o «No informado» si
el proveedor no lo incluyó) y debajo del remitente en la tabla cuando existe.
Nunca sustituirlo por la clave técnica del evento. El medio de pago se toma
del código estable del proveedor y no se muestra como selector bloqueado: el
logo del resumen ya lo identifica (2026-11-19); no se ofrecen otros medios. Si Yape o Plin no están disponibles para ventas en el
catálogo remoto, se explica cómo activarlos y no se permite confirmar el cobro.

Refinamiento aprobado por solicitud del usuario (2026-11-18): los proveedores
usan sus logos originales de los sitios oficiales, alojados en `public/brands`,
sin filtros ni recoloreado. Sustituyen los monogramas Y/P y se muestran solos,
sin repetir el nombre junto al logotipo (solicitud del usuario). El marco de
56 px equilibra su tamaño óptico: Yape compensa los márgenes blancos de su
archivo original. El texto alternativo identifica al proveedor para lectores
de pantalla. La matriz de estados de Fudia conserva sus tonos y variantes. La
procedencia de los archivos está en `public/brands/README.md`.
La columna «Recepción» muestra la fecha y, debajo, la hora. Las acciones tienen destinos distintos:
el ojo abre «Detalle del pago», con remitente, teléfono de origen, fecha y número
de operación; el enlace abre «Asociar pago a pedido», con un resumen compacto
de billetera, monto, estado, remitente y hora de recepción, seguido de la
selección y revisión del pedido. La consulta es de solo lectura y no lleva pie ni botón «Asociar a
pedido»: esa acción ya existe en la fila (enlace) y en el aviso flotante, que
abre directo la asociación (ajuste solicitado por el usuario, 2026-11-19).
Desde el 2026-12-05 «Detalle del pago» sigue el modelo de «Registrar lote
preparado»: una `FormSection appearance="vivid"` «Datos del pago» (`wallet`
naranja) con el `Status` del pago a la derecha del título (`aside`) y los cuatro
datos en dos columnas (`DetailFacts`), seguida de `SummaryTiles`: «Monto
recibido» en `brand` (`cash`) y «Medio de pago» con el círculo de la billetera
(`PayProviderTag appearance="circle"` como `media`), en `purple` para Yape y
`sky` para Plin. «Asociar pago a pedido» conserva su resumen compacto.
Ambas vistas abren con una tarjeta suave (`cloud-50`, `radius-card`). La
consulta muestra billetera, monto y estado, y debajo `DetailFacts` de dos
columnas (Remitente · Número de operación, Teléfono de origen · Fecha y hora).
La asociación (boceto A «Barra de cobertura», 2026-11-22) reúne todo en la
tarjeta: círculo «yape»/«plin» de la tabla | «Monto recibido» | remitente
(14 px, 600) y hora alineados a la derecha (en móvil bajan bajo el monto), sin
`Status` «Detectado» (siempre lo es) ni `DetailFacts`, y sin el modelo del
teléfono, que no ayuda a elegir el pedido.
Asociación (boceto A, 2026-11-21): «Elige el pedido» con búsqueda «Buscar
mesa, cliente o pedido» en el servidor (código, cliente y nombre de mesa),
solo pedidos por cobrar y listos para cobrar (`paymentStatus=unpaid`,
`ready=true`: la misma regla que valida el cobro — salón con la cuenta
cerrada, mostrador siempre, los demás canales listos, en camino o entregados),
así nunca se elige un pedido que se rechace al confirmar, y 300 ms de espera tras la
última tecla, sin una consulta por letra. Las filas forman una lista continua
con líneas finas (≥ 64 px, hover `primary-50`, sin tarjetas sueltas): icono del
canal en `IconTile` con la familia de Pedidos (salón `utensils` índigo,
delivery `truck` verde, recojo/mostrador naranja, WhatsApp violeta) | título que
el cajero reconoce — el nombre de la mesa («Mesa 2») o el cliente — y debajo
«canal · código · hace N min» | lo que falta cobrar en negrita con «Por cobrar»
o «de S/ total» si ya tiene pagos parciales | chevron. Se ordena por cercanía
del saldo (no del total) al pago y el pedido cuyo saldo coincide muestra `Tag`
«Monto exacto»; no hay texto de ayuda que lo repita. Revisión del pedido
(boceto A «Barra de cobertura», 2026-11-22): «Revisa el pedido» queda solo
para lectores de pantalla; la fila del pedido lo dice. Fila
`pay-selected-order`: `IconTile` del canal | mesa o cliente (16 px, 700) con
«canal · código · antigüedad», la misma identidad de la lista | `Status` verde
`userCheck` «Coincide con el remitente» cuando el remitente y el cliente son
la misma persona (sin tildes ni mayúsculas; cada palabra del nombre más corto
empieza la correspondiente del otro, mínimo dos palabras:
`domain/sender-match.ts`). Debajo, la tarjeta `pay-coverage` (superficie
blanca, línea `line`, `radius-card`): «Quedará pendiente» como cifra principal
(`font-size-2xl`, 800) con el `Status` suave del resultado a la derecha
(«Pago parcial» naranja si queda saldo, «Pago completo» verde con
`circleCheck`; etiquetas de cuenta de Ventas/POS); una barra de 10 px
(`cloud-100`) cuyo tramo en el color de la billetera (`--wallet-yape` /
`--wallet-plin`) muestra la parte del saldo que cubre el pago; y una leyenda
de tres columnas: Saldo | ● Este pago «− S/ aplicado» | Cubre «N %» a la
derecha (1–99 % si queda saldo, 100 % si lo salda). Si el pago excede el
saldo solo aplica el saldo y la nota explica la diferencia. Un pedido ya
pagado muestra solo la franja «Saldo pendiente S/ 0.00» y su aviso. Cada paso abre desde arriba: la
revisión no hereda el desplazamiento de la lista de pedidos. La asociación
usa `ModalBody` desplazable y `ModalFooter` fijo solo en la revisión del
pedido.
Los pagos ya asociados o descartados son de lectura. Las consultas de
medios, pedidos y saldo presentan skeleton, error con reintento y vacío propio;
no se muestra un vacío antes de consultar. El medio corresponde al proveedor
del evento y la confirmación requiere haber cargado el saldo.

Módulo `payment-devices`: los pagos se revisan en Caja (pestaña «Pagos
detectados»), los dispositivos se vinculan en el formulario de cada local
(Configuración › Locales › Editar local › «Dispositivos de pago») y una capa global avisa al cajero en el panel:

- **Aviso flotante global:** capa fija (por encima de los modales, sin cerrar
  nada) que sondea los pagos detectados cada 10 s y apila las tarjetas nuevas
  (máx. 4). Cada tarjeta: etiqueta del proveedor (Yape/Plin), monto, remitente
  y remitente; el clic abre directo «Asociar pago a pedido». Sin permiso de cobro, la capa no
  consulta. También queda registrado en la campana (`pay_detected`).
- **Detalle y asociación:** la consulta presenta los datos completos del pago;
  la tarea de asociación presenta el resumen y valida contra el catálogo
  el medio del proveedor (Yape/Plin), sin mostrarlo como selector. El pedido que el cajero está cobrando en
  el POS se **sugiere** (contexto `PayCollectionContext`, registrado al abrir
  el modal de cobro); nunca se asocia automáticamente. «Buscar otro pedido» abre
  los pedidos con saldo pendiente (mesas, delivery, venta rápida), los de
  monto exacto primero; «Revisar» muestra pedido, pagos y saldo antes de
  confirmar. Un pago superior al saldo se registra parcial del saldo y la
  diferencia queda explicada. Cerrar sin asociar deja el movimiento pendiente
  (lista y campana); la asociación registra el cobro real por el flujo de
  pagos y es de un solo uso (409 en reintento).
- **Caja › Gastos** (2026-11-22, pestaña `receipt` de Caja y turnos; antes
  «Costos y gastos» en el menú Inteligencia). Solo aparece con el módulo
  `costos` (en Módulos: «Gastos», categoría Operación) y el permiso `expenses.read` (o para Plataforma); el cajero no la ve.
  `ExpensesPanel` recibe de Caja su `TabsBar` (`renderTabsBar`) y le entrega
  sus acciones: «Categorías» (secundario, `layers`) + «Nuevo gasto»; en la
  vista de categorías, «Gastos» (secundario, `chevronLeft`) + «Nueva
  categoría», y el panel lleva el `toolbar-title` «Categorías de gastos», como
  Zonas en Mesas. Sin pestañas anidadas. `/expenses` y `/costos` redirigen a
  `/cash?tab=expenses`. En roles, ver, registrar y anular gastos son acciones de
  la pantalla Caja.
- **Gasto del turno = egreso de caja** (2026-11-22, un solo registro). Con el
  módulo `costos`, el botón del turno dice «Gasto» (no «Egreso») y abre
  «Registrar gasto»: Monto, Categoría, Descripción y Observación, sin elegir
  medio de pago (sale del efectivo). Las categorías tienen skeleton, error y
  vacío («Un administrador puede crearlas en Caja › Gastos › Categorías»). El
  gasto aparece en el turno (origen «Gasto») y en Caja › Gastos con «Efectivo ·
  {caja}» como medio de pago. «Nuevo gasto» en la pestaña no ofrece medios de
  efectivo y lo dice en una línea `field-help`. Sus medios se cargan como en
  Caja: `payment-methods/operational?usage=expenses` (Configuración › Medios de
  pago), sin nombres ni iconos fijos en el frontend; se omiten los que tienen
  `affectsCash` y se muestran con `PaymentMethodPicker` (las tarjetas de Cobros,
  icono y tono según `affectsCash`), con skeleton mientras cargan, error con
  Reintentar y aviso si no hay medios activos para gastos. El primero queda
  preseleccionado. Estructura (2026-12-05, como «Registrar lote
  preparado»): `Modal size="md"` (640 px) con `ModalForm`, `ModalBody` y
  `ModalCancel`; una sola `FormSection` `vivid` naranja «Datos del gasto»
  (`receipt`) con Categoría, Fecha, Descripción, Importe (`MoneyInput`),
  Referencia, Medio de pago (`PaymentMethodPicker` con etiqueta visible) y Notas; sin
  secciones suaves de colores distintos. Anular un gasto en efectivo
  solo es posible con su turno abierto: el importe vuelve al turno (origen
  «Gasto anulado»); con el turno cerrado no hay botón de anular. Sin el módulo
  `costos` (Emprende) el turno conserva «Egreso» con motivo libre. Los egresos
  registrados antes de este cambio quedan como historial del turno, sin gasto.
- **Caja › Pagos detectados** (pestaña `wallet` de Caja y turnos, sin casilla
  de menú propia: la habilita el acceso a Caja): barra de filtros (estado y
  proveedor, más una línea de ayuda en `ink-400`, como el historial de Turnos),
  `DataTable` (cabecera marino, filas alternas, `table-actions` de iconos:
  asociar `link`, descartar `cancel` danger) y paginación en el servidor con
  `Pagination` (20 por página); el monto va a la derecha con cifras tabulares.
  Asociar, descartar y la línea de ayuda que invita a asociar solo aparecen con
  `cash.manage` (2026-11-23): quien solo tiene `cash.read` (Auditor,
  Contador) consulta el pago con el ojo, sin acciones que el API le niega.
- **Locales › Nuevo / Editar local: distribución** (2026-11-19; rediseñado
  2026-12-02 con el patrón de *Nuevo cliente*). Modal `size-lg` (880 px) con
  **cuerpo blanco estándar** (`surface`, sin tarjetas envolviendo las secciones
  principales), estado real (`Activo`/`Inactivo`) en `ModalFooter` al editar y
  confirmación de descarte ante cambios sin guardar:
  - **Pestañas del modal** (`location-dialog-tabs`, al editar): banda fija en
    `cloud-50` con borde inferior `line` (simétrica al `ModalFooter`) y pista
    `.ds-tabs` ajustada a su contenido (`width: fit-content`) en escritorio para
    evitar relleno gris vacío; a ≤600 px ocupa el ancho completo.
  - **Datos del local** (`FormSection` suave `primary`, icono `store`) en 3×2
    con proporciones por contenido: fila 1 («Nombre» con icono `store` y sin
    `autoFocus` · «Perfil fiscal» · «Zona horaria» con `TimezoneSelect` alineado
    a los bordes, anillo de foco y chevron de `.ds-select`) y fila 2 («Teléfono»
    · «Horario de atención» con mayor ancho para evitar recortes · «Fecha de
    apertura» con `icon={false}` para no duplicar el calendario nativo, alineada
    en la misma tercera columna `.78fr` que «Zona horaria»).
  - **Ubicación** (`FormSection` suave `brand` — verde restaurante oficial,
    icono `mapPin`): departamento, provincia y distrito sobre las mismas columnas
    sin iconos asimétricos (`Distrito` usa `icon={false}`); dirección y mapa a
    todo el ancho con barra de estado del pin (`.location-place-bar.is-located`
    en menta suave `brand-50`/`brand-200`/`brand-800` al confirmar pin, como
    *Nuevo cliente*) y acción «Quitar pin».
  - **Bloques operativos plegables** (`FormDisclosure` con píldora de resumen
    vivo a la derecha e interior `cloud-25`, igual que *Dirección de entrega* en
    *Nuevo cliente*):
    - **Reservas** (solo con el módulo `reservas`; se abre sola si falla la
      validación): píldora neutra sin garantía o ámbar suave (`warning-100`/
      `warning-800`) con garantía; interior con interruptor táctil
      `.location-toggle.is-warning` («Cobrar garantía» en ámbar, coherente con
      *Reservas* y *Detalle de reserva*), «Tolerancia de llegada» (`min`) e
      «Importe de garantía», como política global del local.
    - **Propinas**: píldora neutra («Desactivadas»), azul (`primary-100`,
      «Sugerir X%») o verde restaurante (`brand-100`, «Cobrar X%»); interior con
      `ChoiceGroup` azul operativo, `MoneyInput` con `%`, toggles táctiles con
      encendido verde restaurante (`brand-600`) y opciones seleccionables de
      tipos de atención.
    - **Delivery** (solo al editar): píldora violeta digital (`digital-100`/
      `digital-700` cuando el QR está activo, exclusivo para canales digitales);
      interior con QR enmarcado (`digital-200`, `200 px`) a la izquierda,
      etiqueta «Canal digital» y «Descargar QR» · «Copiar enlace» · «Regenerar
      QR» a la derecha.
  Entre 601 y 760 px la grilla principal pasa a 2 columnas (Datos en 2×3). A
  ≤600 px todo va en una columna en el orden del DOM y el QR se apila sobre sus
  acciones. El skeleton de carga usa el mismo `size-lg`.
- **Locales › Editar local › Dispositivos de pago** (2026-11-19; antes era
  una sección de Mi restaurante que no decía a qué local pertenecía cada
  teléfono): el modal del local muestra `Tabs` «Datos» (`store`) y
  «Dispositivos» (`phoneApp`, contador de activos; etiqueta corta para no
  partirse en 390 px) solo al editar un
  local existente y con `organizations.manage`. El formulario se oculta sin
  desmontarse para no perder cambios; el pie Guardar/Cancelar es solo de
  «Datos». La pestaña tiene un filtro `Select chip` (Activos por defecto,
  Revocados, Todos) y «Vincular dispositivo» (primario, `plus`) en una fila;
  `DataTable` que cabe en 390 px: Dispositivo y Acciones con el filtro
  Activos, solo Dispositivo en Revocados y la columna Estado únicamente en
  «Todos» (con filtro sería redundante); el `row-icon` muestra la plataforma (`android` en verde
  restaurante, `apple` neutro, con `aria-label`) y bajo el nombre va solo
  «Visto …», «Aún sin contacto» o «Revocado …», que salta de línea en vez de
  cortarse; `Pagination mode="simple"` de 10 en el servidor.
  **Sin edición**: el nombre es el modelo que declara la app y volver a
  vincular crea un registro nuevo; la única acción es revocar (`cancel`
  danger), y un revocado queda como historial sin acciones. iPhone figura en
  el contrato y la interfaz, pero no hay app iOS: iOS no permite leer las
  notificaciones de Yape/Plin.
- **Dispositivos de pago:** modal «Vincular dispositivo» con el QR del código
  temporal del local (el texto lo nombra: «Instala Fudia Pay en el Android de
  «Local»…») y sondeo hasta que el Android aparece vinculado. Se monta solo al
  pulsar «Vincular dispositivo» (el código se genera entonces, nunca al entrar
  a la pantalla) y funciona como WhatsApp Web: QR con «Esperando el escaneo…» y
  «Cancelar»; en cuanto la app lo escanea, el QR cede su lugar (misma altura)
  a un `Spinner` de 40 px en `primary-600` con «Vinculando «modelo»…» y «Mantén
  Fudia Pay abierto en el teléfono hasta que termine.»; al vincular, el modal
  se cierra solo y `FeedbackProvider` avisa «Dispositivo vinculado». Un código
  vencido muestra «El código venció sin usarse.» y «Generar otro código»
  (primario, `refresh`). La X cierra en cualquier estado; revocar usa
  ConfirmDialog danger («Revocar», en una línea). El QR (640 px, hoja inferior
  en móvil) y la confirmación se montan con `createPortal` en `document.body`:
  dentro del modal del local, su `backdrop-filter` y `overflow` los recortaban.

### Panel de reparto del proveedor (2026-11-14)

`/delivery-panel` (`src/modules/delivery-panel`): pantalla sin menú para el
proveedor de Delivery Fudia; desde 2026-11-15 exige la sesión de un operador
(«Acceso de la central» abajo). Sigue las plantillas de la
aplicación: cabecera de app con `PageHeader`, avisos integrados y paneles por sección.
Mobile-first, validada a 390 y 427 px; todos los controles miden al menos 44 px y
las acciones principales 48 px.

- Cabecera de app persistente `navigation-900`, con texto blanco y descripción
  `navigation-text`. `IconTile` de motorizado azul `primary` vivo identifica
  la operación; `PageHeader` conserva «Panel de reparto» y «Delivery Fudia ·
  {central}». El estado de la conexión mantiene etiqueta y punto
  (nunca solo color): «Conectado» (`brand-100`/`brand-700`), «Reconectando…»
  (`warning-100`/`warning-800`) y «Pausado» (neutro `cloud-100`). El color de la
  barra del navegador sigue siendo el marino.
- «Avisos con sonido» se integra en la cabecera con 44 px y pista `primary-600`
  encendida, separado del estado de conexión. En móvil pasa a una segunda fila
  junto a ese estado. El enlace independiente del motorizado conserva su barra
  de contexto de 56 px. Avisos: dos tonos, vibración, título
  de pestaña «(n) Pedido nuevo» o «(n) Atención» y notificación del sistema si se
  permitió. Suena con cada pedido nuevo, cada alerta crítica de recogida sin
  decidir y cada «No pude entregar» del motorizado. Se recuerda en el dispositivo.
  La central ya no comparte ubicación: lo hace el motorizado desde su enlace.
- Central de despacho (refinada el 2026-11-14): ancho máximo de 1450 px y
  `Tabs` compartido: «Despacho», «Por asignar», «En camino» y «Entregados»,
  con contadores derivados de los pedidos remotos. Búsqueda por pedido,
  cliente, local, dirección o motorizado, ignorando tildes, y filtro «Con alertas».
  En escritorio (desde 1000 px), listado a la izquierda y gestión del pedido
  seleccionado a la derecha. En móvil se abre una sola vista de detalle con
  «Volver a pedidos», traslado de foco y controles de al menos 44 px.
  La selección del pedido usa `primary-100` con contorno `primary-300`, sin
  modificar su `Status`. Los avatares de responsables usan azul operativo;
  la sección de asignación comienza con `IconTile` `userCheck` azul y el campo
  de enlace lleva el acento violeta digital en su icono. Superficies blancas
  sobre `cloud-50`; no se añaden colores ajenos ni botones verdes.
- Botones del panel con `Button appearance="strong"` (refuerzo visual
  2026-11-14): acción principal azul intenso, secundarias marino, retorno neutro
  oscuro y disparadores destructivos con contorno rojo legible, sin el relleno
  rosado. La confirmación destructiva conserva el rojo sólido compartido.
  Deshabilitar mantiene el bloqueo y `disabled`, con borde discontinuo y ayuda
  explícita, sin lavar el relleno por opacidad. La variante vive en `Button` y
  `globals.css`; el resto de pantallas mantiene su apariencia predeterminada.
  `Tabs` reutiliza tonos centrales: Despacho azul, Por asignar naranja, En camino
  índigo y Entregados verde en iconos/contadores. No cambia el `Status` del pedido.
- Cada vista muestra inicialmente 10 pedidos y agrega 10 más automáticamente
  al llegar al final, conservando los anteriores y la selección. En escritorio
  crece dentro del listado desplazable; en móvil continúa el scroll de la página.
  No lleva Anterior/Siguiente. El cierre indica «Mostrando X de Y pedidos» y
  «Llegaste al final» al completar la colección. «Cargar más pedidos» permite
  continuar con teclado o sin `IntersectionObserver`; su uso manual lleva el
  foco al primer pedido agregado. La carga automática no cambia foco ni scroll.
  Cambiar búsqueda, pestaña, alertas o motorizado reinicia en 10; el sondeo
  mantiene la cantidad revelada y el detalle elegido. Los contadores y la carga
  de los motorizados siempre usan toda la respuesta. Es revelado en cliente:
  el API actual carga todos los activos y entregados de las últimas 12 horas;
  un historial amplio o volumen masivo requiere cursor y agregados en servidor.
- El listado presenta filas compactas con pedido, etapa (`Status` suave sin
  cambiar la matriz), cliente, total, recogida, destino y motorizado. Prioriza
  incidencias pendientes, ofertas y pedidos aceptados sin asignación. Las ofertas
  conservan su cuenta regresiva; una vencida no permite aceptar. El historial
  muestra primero la última entrega. La selección sigue estable durante el sondeo.
  «Motorizados en curso» muestra nombres y cantidad de repartos por recoger/en
  camino; pulsar un nombre filtra el despacho. No representa disponibilidad de
  flota ni crea un catálogo: reúne únicamente responsables de pedidos activos.
- Paneles del sistema (`.panel`) con cabecera `h2`; «Entregas fallidas» conserva
  su sección independiente. Sin pedidos: `EmptyState` «Sin pedidos por ahora»;
  búsqueda o filtro sin resultados: «Sin coincidencias» y «Ver todos los pedidos».
  La columna de gestión vacía explica aceptar, asignar y compartir el enlace.
  Carga con `Skeleton`; error con `ErrorState` y reintento; sin conexión,
  aviso sobre los últimos datos y acciones de escritura bloqueadas.
- Pedido (fila del panel, `OrderDetails` compartida con el motorizado): código
  `PED-…` en 18 px/700 con cifras tabulares y la central como metadato; etapa con
  `Status` suave (Nuevo `orange`, Por recoger `blue`, En camino `navy` como el
  pedido, Entregado `green`); la oferta entra con la gramática de entrada del
  sistema (12 px abajo y `scale(.98)`) y muestra la cuenta regresiva en franja
  `warning-100` con la cifra en 22 px/800. `OrderDetails` (compartido con el
  enlace del motorizado) usa colores de dominio, blanco sobre relleno vivo
  (2026-11-15): la ruta es una línea de tiempo con «Recoge en» en índigo
  (`IconTile` vivo `indigo`, etiqueta `indigo-700`, como «Por recoger») y
  «Entrega en» en verde (`IconTile` vivo `brand`, etiqueta `brand-700`, canal
  delivery), unidos por un conector de 2 px degradado `indigo-600` → `brand-600`.
  Dirección en 16 px bold; la distancia es una etiqueta neutra (`cloud-100`,
  icono `route`). «Cómo llegar» es una píldora sólida de 44 px del tono de su
  parada (`indigo-600` / `brand-600`, icono `arrowUpRight`, sin subrayado). El
  cliente va en franja `primary-50` con borde `primary-100`, `IconTile` vivo
  `primary` y «Llamar al …» como píldora sólida `primary-600`. Productos en
  bloque blanco con filete y la cantidad en insignia sólida `warning-500`
  (naranja de Productos); la nota del cliente en franja `warning-50`. Montos en
  dos fichas: «Pagas al local» `indigo-100` y «Cobras al cliente» sólida
  `brand-600` con la cifra blanca en 22 px/800 (etiquetas en una línea). «Ver
  mapa» es una píldora `primary-100` con `RouteMap`.
- Oferta: «Rechazar» (secundario, con `ConfirmDialog`) y «Aceptar» (primario).
- En curso, sin botones de recoger ni entregar (los registra el motorizado):
  asignación al inicio del detalle, antes de la ruta, y avance en una nota
  («El local aún prepara el pedido», «Listo; el motorizado paga en caja al
  recoger», «Recogido a las …»). Sin nombre: campo «Nombre del motorizado»
  (2 a 60 caracteres), sugerencias de nombres recibidos del API en los pedidos
  de hoy y «Asignar motorizado» (primario; «Asignando…» durante la petición).
  Explica que se genera su enlace privado. Con nombre: el enlace en un campo de solo lectura, «Copiar
  enlace» y «Compartir» (si el navegador lo permite) secundarios y el enlace
  «Cambiar motorizado», que abre un `ConfirmDialog` con el nombre nuevo: el
  enlace anterior deja de funcionar y el avance se mantiene.
- «Liberar pedido» (`danger-outline`, `ConfirmDialog` danger) solo antes de la
  recogida: se ofrece a otras centrales e invalida el enlace.
- Alerta de recogida (`InlineNotice`): «El motorizado aún no llega» (3 min,
  warning), «Recogida urgente» (5 min, warning) y «Recogida crítica» (8 min,
  danger; también avisa al restaurante), con los minutos de espera en el
  título. Mientras la central no decide, muestra «Mantener», «Cambiar
  motorizado» y «Liberar» (apilados en móvil, tres columnas desde 560 px); al
  mantener queda una nota info «Esperando la recogida · n min». Nunca se libera
  por tiempo.
- «No pude entregar» del motorizado: `InlineNotice` warning «El motorizado no
  pudo entregar» y «Registrar entrega fallida» (`danger-outline`), deshabilitado
  con la cuenta regresiva hasta que el backend lo permite. Su `ConfirmDialog`
  explica que la central reembolsa al motorizado el 100 % de lo que pagó por la
  comida y que la pérdida se reparte 50 % Fudia y 50 % central, sujeta a
  validación y límites.
- «Entregas fallidas»: código, cliente y hora, `Tag` neutro «Con/Sin aporte
  Fudia», dirección, motorizado, «Pagó el motorizado», «Le reembolsas», «Asume
  tu central», «Asume Fudia» y las notas de validación del backend.
- Cada respuesta del backend se muestra con `FeedbackProvider` y su texto; nada
  se infiere en el navegador.

### Acceso de la central (2026-11-15)

`/delivery-panel/login` (`PartnerLogin`) reutiliza la tarjeta del acceso de la
aplicación (`login.css`: fondo marino, franja verde-azul, marca, campos con
icono de 44 px y botón azul a todo el ancho). Título «Panel de reparto» con
«Ingresa con la cuenta de tu central.», Correo y Contraseña (mostrar/ocultar) e
«Ingresar». Con la contraseña temporal pasa, en la misma tarjeta, a «Crea tu
contraseña»: «{nombre}, reemplaza la contraseña temporal…», Contraseña nueva,
Repite la contraseña (y la temporal solo si se recargó la página), la regla
«Mínimo 8 caracteres, distinta de la temporal.» y «Guardar y entrar». El pie
dice «¿Olvidaste tu contraseña? Pide a Fudia una temporal.». Errores en la
franja `danger-50` del acceso; carga con `FullScreenLoader`.

En el panel, la descripción de la cabecera es «{central} · {operador}» y la
cabecera suma «Salir» (`logout`, control translúcido de 44 px como «Avisos con
sonido»). Hasta 600 px queda solo el icono (44×44, nombre accesible «Cerrar
sesión de {operador}») para que «Avisos con sonido» siga en una línea. Una
sesión vencida o cerrada vuelve al acceso sin mensaje de error.

### Enlace del motorizado (2026-11-14)

`/delivery-courier/{token}` (mismo módulo, `CourierPanel`): pantalla pública de un solo
reparto que la central genera con el nombre del motorizado. Cabecera fija
`navigation-900` como la central (`dispatch-app-header`, ancho de 860 px) con
`IconTile` vivo `motorbike`, el nombre del motorizado y «Motorizado · {central}»;
barra de contexto con el interruptor «Compartir ubicación» (solo con el reparto
por recoger o en camino; mantiene la pantalla encendida), que encendido se
rellena en `primary-600` con texto e icono blancos y pista blanca; y el pedido
como panel del sistema: cabecera con el código, la central y `Status` sólido
(estado operativo del pedido), y el contenido con
`OrderDetails` y una acción primaria: «Recogí el
pedido» (deshabilitada con el motivo hasta que cocina termina y caja confirma el
pago) y luego «Entregado» (`ConfirmDialog` success). En camino, «No pude
entregar» (`danger-outline`) abre un `ConfirmDialog` que pide antes llamar al
cliente al número del pedido, esperar unos minutos y reintentar, con «Llamar
al …». Tras reportarlo queda la nota «Avisamos a tu central y al cliente» y
«Entregado» sigue disponible. Al entregar, `EmptyState` «Entrega registrada».
Enlace reasignado, liberado o vencido: `ErrorState` con el mensaje del backend.

### Seguimiento del pedido en el chat web (2026-11-14)

Atajo «Seguir pedido» (`IconRoute`) en la barra de atajos del chat, solo con un
pedido de delivery o recojo registrado; reemplaza a «Ubicación». La tarjeta usa
el mismo marco que «Tu pedido» (`chat-incoming`, `radius-card`) con el código
en la insignia `chat-outgoing`, una frase de estado en 16 px semibold, cuatro
pasos con círculos de 22 px y conector de 2 px (`chat-action` hecho o actual,
`chat-line` pendiente; etiquetas de una línea), `RouteMap` y los datos «Sale
de», «Entrega en» y «Reparto». Notas en `chat-muted`.

### Calendario de reservas (2026-12-07)

Reservas usa el calendario como única vista, sin lista ni pestañas para cambiar
de listado (refinado aprobado el 2026-12-07). Inicia en Semana para mostrar horarios.
El calendario extiende la composición de Dinely con navegación anterior/siguiente,
«Hoy», fecha directa y vistas Día, Semana y Mes. Semana empieza en lunes y
presenta las 24 franjas horarias, incluso sin reservas; Día usa las mismas franjas.
El área horaria tiene scroll propio y comienza cerca de la hora actual del local.
Las franjas son horas del reloj, no disponibilidad de mesas ni horario comercial.
Mes muestra seis semanas, hasta dos reservas
por celda y «+N más» para abrir ese día completo. Seleccionar una fecha muestra
sus horarios sin otra consulta. Con `reservations.manage`, seleccionar una franja
futura abre «Nueva reserva» con la fecha y la hora precargadas y editables.
Si ya pasó el inicio de una franja, esta sigue seleccionable cuando queda un
bloque futuro de cinco minutos; el formulario se precarga con el siguiente bloque.
También se permite registrar otra reserva en una hora con registros existentes;
la disponibilidad definitiva se valida al guardar. Las horas pasadas no abren el formulario.
Un día pasado o sin permiso solo permite consultar. En móvil la semana usa un selector
de siete días y las franjas del día elegido con el lote ya cargado; el mes
mantiene fechas de al menos 44 px con cantidades y agenda del día seleccionado.

Cada reserva abre `ReservationDetailDialog` y conserva sus acciones autorizadas.
Cliente, intervalo horario, personas y mesa identifican el registro; `Status`
reutiliza `reservationStatus`, sin colores nuevos ni códigos internos. `Tag`
gris muestra cantidades. Cabecera naranja sólida `primary-600`, período y controles
blancos (`surface`), contornos y fondos translúcidos; pestaña activa con subrayado
blanco (aprobado 2026-12-11). Sin la instrucción inferior para seleccionar espacios.
Período en 20 px/700, encabezados
`cloud-100`, fechas oscuras en 16 px/700, filetes `line-strong` y hora en tinte
naranja con icono de reloj. Los estados conservan su única píldora suave.
En Día y Semana, los espacios seleccionables son blancos (`surface`), sin texto,
icono ni borde de botón; toda la superficie vacía permite registrar una reserva,
con nombre accesible y un área de al menos 44 px. Los espacios no seleccionables
son grises (`cloud-100`) y están deshabilitados. No se repite «Nueva reserva»
en las celdas ni en la cabecera de la pantalla. Los eventos mantienen su tarjeta
blanca y se pueden consultar también en horarios pasados.
Skeleton y error con reintento son explícitos.

Edición de datos: `canEdit` del backend, permiso de gestión y comienzo futuro;
solo Pendiente/Confirmada. Al llegar la hora original o en otro estado, muestra
el detalle con «Datos de solo lectura» y sin Editar. La regla de datos no sustituye
las transiciones operativas de llegada ni la gestión autorizada de garantías.
El formulario y el envío usan la zona del local, incluso desde otro huso horario.

Una consulta carga todas las reservas que se cruzan con el período, también
las que atraviesan medianoche; no se recortan a las 100 de una página. Fechas y
horas pertenecen al local. La consulta comparte `meta.live: ["reservations"]`,
respaldo de 30 s y agrupación de avisos de 1 s; su clave incluye empresa/local.
Las mesas se cargan solo al abrir el formulario o «Ubicar en mesa».
En el formulario, una consulta de disponibilidad reemplaza el catálogo general:
usa fecha, hora, duración y personas; las mesas que se cruzan con otra reserva
aparecen deshabilitadas con «No disponible». La mesa seleccionada que deja de
estar disponible muestra un error junto al campo y bloquea Guardar. Hay skeleton,
error con Reintentar y mensaje sin mesas disponibles. La tolerancia es una espera
de llegada y no amplía el intervalo reservado: 08:00–09:00 permite empezar a las
09:00. Calendario y detalle muestran «Tolerancia: m:ss» desde la hora de inicio
para Pendiente/Confirmada, y «Tolerancia vencida» al llegar a cero; el estado
definitivo continúa perteneciendo al backend. Se conservan los colores de Status.

### Tarjeta de reserva en el chat web (2026-12-06)

La tarjeta Tu reserva reutiliza el marco blanco redondeado de Tu pedido, los tokens verdes del chat y la tipografía compartida. Calendario y horario completo encabezan los datos de local, contacto, personas, notas y política. La vista previa ofrece Confirmar reserva y Modificar datos sin inventar estado/mesa. El recibo usa Status suave con el mapeo central reservation-status y muestra la mesa asignada; no se recolorea por pantalla. Columna fluida desde 390 px, acciones de 44 px y sin códigos internos.

## Cobros por productos (2026-12-07)

El formulario de Caja incorpora el selector compartido «Qué desea pagar» con
«Toda la cuenta» (o «Todo el saldo pendiente») y «Solo algunos productos».
La selección usa una lista compacta con cabecera única «Producto / Cantidad»,
casillas circulares con check de selección múltiple, área táctil de 44 px y
columnas alineadas; las filas reducen el espacio vertical sin achicar los controles.
Todas las líneas pendientes usan `NumberStepper` con `appearance="soft"`, igual
que en comanda: cápsula blanca, sin divisores y botón «+» negro, sin sobrescribir
su geometría compartida. Si queda una unidad, muestra «− 1 +» con ambos botones
bloqueados; con varias unidades se habilita al seleccionar la fila,
con mínimo 1 y máximo igual a lo pendiente. Desmarcar excluye el producto sin
mostrar un cero editable. Se previene el exceso en el control y se omite el
mensaje inferior de validación/instrucción. Las líneas cobradas llevan `Status`
verde «Pagado» y no se pueden elegir. Usa componentes y tokens Dinely existentes.
El contador y su contenedor conservan 44 px de alto. El visor mantiene
el total de este cobro y destaca el saldo que quedará pendiente en una franja
neutral de mayor contraste, con el importe en negrita de 16 px, también en móvil.
Cada cobro por productos permite elegir su propio comprobante con el catálogo
fiscal del API; ticket y nota se eligen en el visor existente. No se repite un
indicador de pasos ni se agrega otra confirmación antes de Cobrar.

## Beneficios: grupos y empresas externas (2026-12-13)

El modal Beneficiarios usa las pestañas compartidas Personal y Empresas externas,
con conteos de asociaciones activas. El buscador y la clasificación comparten fila
en escritorio y se apilan en móvil. Los registros usan RadioCheck de selección
múltiple: no hay botones +, X ni escrituras al marcar. Las asociaciones guardadas
inician marcadas en la misma lista de selección; desmarcarlas prepara su retiro.
Cada beneficiario aparece una sola vez, sin una sección «Asociados actualmente».
La selección se conserva entre pestañas, búsquedas y
páginas. ModalForm y el pie fijo muestran Cancelar antes de Guardar; Cancelar
respeta la confirmación compartida de descarte y nunca escribe. Guardar envía un
único lote con los estados previos esperados. El backend valida todos los cambios
y los confirma en una transacción, o revierte todo ante un conflicto. La respuesta
parcial provoca una sola lectura autoritativa de Beneficios antes de cerrar el
modal. Los cambios externos conservan el borrador y avisan de cualquier conflicto.
Las empresas se consultan por páginas de cinco, con skeleton, error y vacío, sin
una petición por fila ni paginación cuando solo existe una página.

En Cobro › Beneficios solo se ofrecen asociaciones con un grupo de descuento
activo. Registrar o clasificar una empresa externa no asigna un porcentaje. Si
no hay empresas elegibles, el selector indica «No hay empresas con descuento
activo» y señala cómo asociarlas en Configuración › Beneficios › Grupos ›
Beneficiarios; un rol sin permiso de asociación debe solicitarlo al administrador.
Cambiar el tipo de beneficiario filtra la consulta ya cargada, sin otro GET.


La administración muestra Grupos, Empresas externas, Historial y Reporte. Historial
conserva cambios de configuración; Reporte muestra beneficios aplicados.
Los listados reutilizan DataTable, Status suave y acciones compartidas de fila.
Activar o desactivar se confirma desde la tabla, sin casillas de estado en los
formularios de alta o edición.

Los formularios cortos usan ModalForm, ModalBody y ModalFooter. Nombre y porcentaje
comparten fila en escritorio; descripción opcional ocupa todo el ancho. El
porcentaje lleva el sufijo % de MoneyInput. En móvil los campos se apilan y las
acciones Cancelar y Guardar comparten el ancho del pie.

«Nueva empresa externa» y «Editar empresa externa» (2026-12-14) toman como
referencia el modal Beneficios: Modal de 640 px, cabecera blanca y campos
agrupados por proximidad con 16 px de separación, sin cabeceras de sección
con iconos de color. Documento fiscal obligatorio a todo el ancho; razón social
y nombre comercial en dos columnas iguales, al igual que teléfono y correo.
RUC no lleva «Opcional»: el formulario y la API exigen el documento fiscal.
No existe «Registro sin documento». La búsqueda es automática al ingresar el
RUC; Guardar espera la comprobación exacta. La consulta usa tres puntos animados
dentro del propio campo (Input loading), a la derecha, sin skeleton ni fila
adicional. El control expone el estado de carga accesible y atenúa el pulso con
movimiento reducido. El contenedor, el nodo del input y el espacio del indicador
permanecen montados; iniciar o terminar una búsqueda no cambia el foco, el cursor
ni la geometría del campo.
Si existe la empresa, sus datos y
clasificaciones llenan los campos automáticamente y Guardar actualiza esa misma
identidad. La respuesta completa alimenta la consulta por ID y el canal en memoria,
sin una lectura adicional. Si no existe, se completan los campos sin aviso de éxito.
No hay botón «Usar esta empresa» para coincidencias exactas. Al cambiar el RUC
autocompletado se inicia un registro nuevo, sin editar accidentalmente la empresa
anterior; sus campos se limpian. Los cambios externos posteriores conservan el
borrador del formulario.
Clasificaciones usa el radiocheck compartido RadioCheck en opciones compactas
separadas en filas a todo el ancho, tanto en escritorio como en móvil, con bordes
y selección naranja del componente común. La etiqueta del grupo tiene jerarquía de
16 px / 700, separador superior y ayuda «Puedes seleccionar varias.». El conteo
de selección es neutro: elegir una opción todavía no confirma un guardado.
Cada opción muestra su descripción si viene del catálogo y toda su superficie
es táctil. Se exige al menos una clasificación activa
al crear, como valida el backend; no lleva la etiqueta «Opcional». Sin opciones,
se muestra «No hay clasificaciones disponibles.». Se conservan los estados de
carga, error, coincidencias y reutilización. En móvil solo el cuerpo se desplaza;
el pie conserva Cancelar antes de Guardar. Guardar lleva check y dice «Guardando…»
durante la petición.

Los gastos automáticos por cortesía se identifican en Caja → Gastos con origen
explícito y «Sin salida de efectivo». Se corrigen desde el beneficio, sin anulación
manual del gasto. El cierre y su PDF distinguen valor comercial y gasto histórico
de preparación, sin modificar el arqueo. Rentabilidad identifica la parte de
cortesías ya incluida en el costo registrado, sin sumarla dos veces.
