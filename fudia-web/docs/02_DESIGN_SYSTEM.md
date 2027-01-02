# Sistema de diseño — fudia-web

Este documento es la autoridad visual de `fudia-web` (sitio web público de la marca **FudIA**). Hereda la paleta cromática y la tipografía oficial **Dinely** aprobadas en `foods-admin-web` (2026-12-04) y las adapta al formato de sitio de marca con soporte de **modo claro** (predeterminado) y **modo oscuro** opcional.

## Identidad de marca

- **Palabra de marca:** `fud` en neutro fuerte (`--site-text`: `#1A202C` en claro, `#F8FAFC` en oscuro) y `IA` en naranja de acción `--primary-600` (`#FF5B1F`), en `Plus Jakarta Sans` peso `800` con tracking ajustado (`-0.02em`).
- **Emblema e iconos de buscador:** logotipo oficial de FudIA (`public/brand/logo-mark.png`) en mosaico blanco redondeado (`--radius-tile`, `12 px`), igual que en `foods-admin-web`, acompañado del set completo de favicons y manifiesto web (`public/favicon.ico`, `favicon-48x48.png`, `favicon-96x96.png`, `apple-touch-icon.png`, `icon-192x192.png`, `icon-512x512.png` y `site.webmanifest`) para buscadores, pestañas y accesos directos.
- **Arquitectura de página y SEO:** página principal completa en `/` con todas las secciones operativas (`#inicio`, `#sistema`, `#inventario`, `#modulos`, `#pantallas`, `#negocios`, `#planes`, `#preguntas`, `#contacto`), complementada con subpáginas estáticas indexables (`/gestion/`, `/funcionalidades/`, `/concierge-ia/`, `/planes/` y `/demo/`), `sitemap.xml`, `robots.txt` y datos estructurados JSON-LD (`Organization`, `WebSite`, `SoftwareApplication`, `FAQPage`, `BreadcrumbList`) para resultados enriquecidos y enlaces de sitio en buscadores.
- **Idioma:** español neutro claro, pensado para dueños, administradores y equipos de restaurantes en Latinoamérica. Sin textos ni marcas de terceros.

## Paleta de colores (sincronizada con `foods-admin-web`)

| Familia | Tokens principales | Hex | Uso |
| --- | --- | --- | --- |
| Acción primaria | `--primary-600`, `--primary-700`, `--primary-gradient-end` | `#FF5B1F`, `#E8480F`, `#F97316` | Botones primarios, sufijo `IA`, enlaces activos y acentos clave |
| Tintes cálidos | `--primary-50`, `--primary-100`, `--primary-200` | `#FFF5F0`, `#FFECE3`, `#FFD3BF` | Fondos suaves de iconos, píldoras cálidas y halos sutiles |
| Neutros claros | `--surface`, `--cloud-25`, `--cloud-50`, `--cloud-100`, `--line`, `--ink-950`, `--ink-600` | `#FFFFFF`, `#F8FAFC`, `#F5F6FA`, `#F1F5F9`, `#E5E7EB`, `#1A202C`, `#475569` | Superficies, bandas alternadas, bordes y tipografía en modo claro |
| Neutros oscuros | `--dark-bg`, `--dark-bg-alt`, `--dark-surface`, `--dark-elevated` | `#0D1017`, `#121622`, `#151B28`, `#1C2333` | Superficies y tarjetas cuando el usuario activa el modo oscuro |
| Éxito / SUNAT | `--brand-600`, `--brand-700`, `--brand-50`, `--brand-100` | `#10B981`, `#047857`, `#ECFDF5`, `#D1FAE5` | Estados confirmados, SUNAT aceptado, beneficios de plan |
| Digital / Concierge | `--digital-500`, `--digital-700`, `--digital-50`, `--digital-100` | `#8B5CF6`, `#6D28D9`, `#F5F3FF`, `#EDE9FE` | Chatbot de FudIA Concierge desde el QR |
| Informativo / Apoyo | `--sky-500`, `--teal-500`, `--indigo-600`, `--warning-500` | `#0EA5E9`, `#0E9AAB`, `#6366F1`, `#F59E0B` | Iconos de módulos, tiempos KDS y alertas informativas |
| Billeteras Perú | `--wallet-yape`, `--wallet-plin` | `#742284`, `#00B8C8` | Referencias visuales de FudIA Pay (Yape y Plin, sin copiar logotipos) |

## Tipografía

- **Títulos y marca (`--font-display`):** `Plus Jakarta Sans` (`600`, `700`, `800`), autoalojada con `@fontsource/plus-jakarta-sans`.
- **Texto e interfaz (`--font-sans`):** `Inter` (`400`, `500`, `600`, `700`), autoalojada con `@fontsource/inter`.

## Forma, elevación y accesibilidad

- **Radios consistentes:** `6 px` chips (`--radius-chip`), `10 px` controles/campos (`--radius-control`), `12 px` mosaicos (`--radius-tile`), `16 px` tarjetas (`--radius-card`), `20 px` banners destacados (`--radius-sheet`), `999px` píldoras (`--radius-pill`).
- **Áreas táctiles:** todo botón, enlace de navegación móvil o control interactivo mantiene al menos `44 × 44 px` en móvil.
- **Responsive:** diseño mobile-first validado desde `390 px` sin desbordamiento horizontal; navegación superior en una sola línea en escritorio (`<= 72 px`).
- **Movimiento:** transiciones rápidas (`160–200 ms`, `cubic-bezier(.23, 1, .32, 1)`) respetando `prefers-reduced-motion`.

## Fotos del inicio y enlaces legales (2026-12-11)

El círculo del inicio alterna cinco fotografías WebP locales de restaurantes
con un fundido de 700 ms cada 5 segundos. Alrededor se muestran las tarjetas de
Concierge, Cocina y Caja. La rotación se detiene al ocultar la pestaña, salir de
pantalla o pasar el puntero. Con movimiento reducido permanece estática.

La sección Cómo opera (`#sistema`) conserva el carrusel operativo de 6 pasos
(`01` pedidos validados por los 5 canales propios de FudIA → `02` Cocina KDS →
`03` Chatbot con IA → `04` Salón → `05` Cobros y FudIA Pay → `06` Dashboard).
Debajo se suma la sección propia `#inventario` («Tu stock se actualiza solo con
cada plato») con la constelación flotante de insumos descontando en vivo por
receta. Ambas respetan `prefers-reduced-motion` y se pausan fuera de pantalla.

Términos y condiciones y Política de privacidad se encuentran únicamente en el pie
de página, con subrayado y área táctil de 44 px. Ni el inicio ni el formulario de
contacto repiten estos enlaces (ajuste solicitado 2026-12-28). El contacto del
formulario abre directamente WhatsApp comercial con los datos precargados. Reutilizan
los textos legales existentes en diálogos nativos, con cierre por X, Escape y
fondo, foco contenido y desplazamiento interno para pantallas pequeñas.

## Planes del sitio público (2026-12-11)

`src/data/plans.ts` centraliza las capacidades y los precios mostrados en las
tarjetas y el selector del formulario de demo. Impulso incluye hasta 2 locales
y 12 usuarios por USD 45 mensuales; Escala, hasta 3 locales y 18 usuarios por
USD 85 mensuales. La modalidad anual conserva dos meses gratis: USD 450 para
Impulso y USD 850 para Escala. Emprende conserva sus condiciones.

Las tarjetas de planes adoptan la composición corporativa Dinely: cabecera
blanca, franja neutra `site-card-subtle` con precio de 36 px/700 alineado a la
izquierda y capacidades en dos columnas, cuerpo de funciones y acción al pie.
Locales y Usuarios usan etiqueta de 12 px y valor de 14 px/600, sin mezclar
tamaños dentro del valor. El contenido comparte el mismo margen izquierdo.
En escritorio las tres tarjetas comparten cuatro filas mediante `subgrid`:
cabecera, resumen, funciones y pie; sus límites y botones se alinean incluso
con descripciones de distinta longitud o al cambiar la frecuencia de pago.
Se conservan Inter, Plus Jakarta Sans, radios de 16 px y los neutros y naranja
de Dinely. Los botones usan radio de 10 px en escritorio y píldora en móvil.
Impulso se destaca con contorno naranja y etiqueta suave. Los límites y
los días de prueba no se repiten en las listas. La cuota de Concierge aparece
una sola vez, con el acento violeta; el selector anual muestra el total y su
equivalente mensual con dos decimales. Cabecera y menú móvil no muestran Ingresar.
