# fudia-web

Sitio web principal de marca de **FudIA** (plataforma SaaS multiempresa para restaurantes en Latinoamérica), construido con **Astro 5**, **TypeScript estricto** y **Tailwind CSS v4**.

## Arquitectura

- Generación 100 % estática (`output: "static"`) y peso mínimo en cliente (solo scripts puntuales para tema claro/oscuro, menú móvil, filtros de módulos, selector mensual/anual y formulario de demo).
- Paleta de colores oficial **Dinely / FudIA** importada desde `foods-admin-web/src/styles/variables.css` hacia [`src/styles/tokens.css`](src/styles/tokens.css).
- Tipografías autoalojadas (`Plus Jakarta Sans` y `Inter` vía `@fontsource/*`) e iconos **Tabler Icons** renderizados inline en build time (0 KB de JS).
- Sin dependencia directa de `foods-backend` en la fase inicial; preparado para consumir un endpoint público de planes si se requiere más adelante.

## Scripts

```bash
npm run dev        # Servidor local en http://localhost:4321
npm run typecheck  # astro check (TypeScript y plantillas .astro)
npm run lint       # ESLint
npm test           # Pruebas automatizadas de integridad y tokens
npm run build      # Compilación estática en dist/
npm run preview    # Vista previa del build generado
```

## Variables de entorno opcionales

Ver [`.env.example`](.env.example). Todas son opcionales para desarrollo local y usan prefijo `PUBLIC_`.

## Documentación

- [`docs/02_DESIGN_SYSTEM.md`](docs/02_DESIGN_SYSTEM.md)
