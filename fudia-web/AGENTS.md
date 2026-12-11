# AGENTS — fudia-web

## Objetivo

Sitio web principal de marca de **FudIA**, la plataforma SaaS de operación y gestión para restaurantes en Latinoamérica.

## Reglas locales

1. Leer el `README.md` de la raíz, los documentos de `docs/` y `fudia-web/docs/02_DESIGN_SYSTEM.md` antes de cambios relevantes.
2. Mantener la arquitectura **Astro 5 (estático) + TypeScript estricto + Tailwind CSS v4**. Evitar agregar frameworks pesados o JavaScript innecesario en el cliente.
3. Reutilizar la paleta de colores Dinely oficial de FudIA definida en `src/styles/tokens.css` (sincronizada con `foods-admin-web/src/styles/variables.css`), con soporte de modo claro (predeterminado) y modo oscuro.
4. No copiar marcas, logotipos, imágenes ni textos de plantillas de referencia. Todo el contenido y las imágenes pertenecen a la marca FudIA.
5. No incluir secretos ni credenciales. Los enlaces a `foods-admin-web` o WhatsApp comercial se configuran mediante variables públicas `PUBLIC_*` con valores por defecto seguros.
6. Diseñar mobile-first desde **390 px** con áreas táctiles mínimas de **44 px** y contraste WCAG AA.
7. Usar español claro en toda la interfaz y nombres técnicos en inglés en el código.
8. No mostrar códigos internos de base de datos (`CJ-…`, `CAJ-…`, `CLI-…`, `OC-…`, `REC-…`) en capturas, maquetas o textos; solo códigos visibles permitidos (`PED-…`, `B001-…`, `F001-…`).
9. Ejecutar `npm run lint`, `npm run typecheck`, `npm test` y `npm run build` antes de cerrar cambios.
