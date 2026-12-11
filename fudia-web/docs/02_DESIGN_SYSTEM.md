# Sistema de diseño — fudia-web

Este documento es la autoridad visual de `fudia-web` (sitio web público de la marca **FudIA**). Hereda la paleta cromática y la tipografía oficial **Dinely** aprobadas en `foods-admin-web` (2026-12-04) y las adapta al formato de sitio de marca con soporte de **modo claro** (predeterminado) y **modo oscuro** opcional.

## Identidad de marca

- **Palabra de marca:** `fud` en neutro fuerte (`--site-text`: `#1A202C` en claro, `#F8FAFC` en oscuro) y `IA` en naranja de acción `--primary-600` (`#FF5B1F`), en `Plus Jakarta Sans` peso `800` con tracking ajustado (`-0.02em`).
- **Emblema:** logotipo oficial de FudIA (`public/brand/logo-mark.png`) en mosaico blanco redondeado (`--radius-tile`, `12 px`), igual que en `foods-admin-web`.
- **Arquitectura de página:** sitio de **una sola página** con navegación suave por secciones (`#inicio`, `#bondades`, `#sistema`, `#modulos`, `#planes`, `#preguntas`, `#contacto`) y capturas reales del sistema (`public/screenshots/*.png`).
- **Idioma:** español neutro claro, pensado para dueños, administradores y equipos de restaurantes en Latinoamérica. Sin textos ni marcas de terceros.

## Paleta de colores (sincronizada con `foods-admin-web`)

| Familia | Tokens principales | Hex | Uso |
| --- | --- | --- | --- |
| Acción primaria | `--primary-600`, `--primary-700`, `--primary-gradient-end` | `#FF5B1F`, `#E8480F`, `#F97316` | Botones primarios, sufijo `IA`, enlaces activos y acentos clave |
| Tintes cálidos | `--primary-50`, `--primary-100`, `--primary-200` | `#FFF5F0`, `#FFECE3`, `#FFD3BF` | Fondos suaves de iconos, píldoras cálidas y halos sutiles |
| Neutros claros | `--surface`, `--cloud-25`, `--cloud-50`, `--cloud-100`, `--line`, `--ink-950`, `--ink-600` | `#FFFFFF`, `#F8FAFC`, `#F5F6FA`, `#F1F5F9`, `#E5E7EB`, `#1A202C`, `#475569` | Superficies, bandas alternadas, bordes y tipografía en modo claro |
| Neutros oscuros | `--dark-bg`, `--dark-bg-alt`, `--dark-surface`, `--dark-elevated` | `#0D1017`, `#121622`, `#151B28`, `#1C2333` | Superficies y tarjetas cuando el usuario activa el modo oscuro |
| Éxito / SUNAT | `--brand-600`, `--brand-700`, `--brand-50`, `--brand-100` | `#10B981`, `#047857`, `#ECFDF5`, `#D1FAE5` | Estados confirmados, SUNAT aceptado, beneficios de plan |
| Digital / Concierge | `--digital-500`, `--digital-700`, `--digital-50`, `--digital-100` | `#8B5CF6`, `#6D28D9`, `#F5F3FF`, `#EDE9FE` | FudIA Concierge (QR, WhatsApp y chat web) |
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
