# Foods Admin Web

Frontend Next.js administrativo de Fudia. Antes de implementar cambios, leer `AGENTS.md`
y los documentos de `docs/`.

## Estructura

- `src/app`: rutas, layouts y BFF.
- `src/modules`: verticales de negocio.
- `src/design-system`: primitivas visuales.
- `src/shared`: código transversal sin dominio.
- `src/shell`: navegación administrativa.
- `src/styles`: base global.
- `docs/visual-references`: referencias visuales conservadas fuera de la raíz.

No agregar features de negocio a una carpeta genérica `src/components` ni CSS de negocio a `src/app`.

## Ejecución

1. Copiar `.env.example` a `.env.local` y configurar `FOODS_API_URL`.
2. Ejecutar `npm install` y `npm run dev`.
3. Abrir `http://localhost:5175/login`.

`.env.local` es local y no se versiona. El navegador nunca recibe credenciales de PostgreSQL;
la sesión se intercambia con el backend mediante cookie `HttpOnly`.

## Estándar visual obligatorio

La [matriz de estados aprobada](docs/02_DESIGN_SYSTEM.md#colores-de-operación-pedido-preparación-y-cuenta)
es la única referencia para pedido, preparación y cuenta en pantallas nuevas y existentes.
Usar `Status`, tokens compartidos y mapeos centrales: fondos tenues y texto oscuro,
sin reinterpretar colores por pantalla. Las reglas están en `AGENTS.md`.

Los modales también respetan la distribución compartida: franjas de datos en
línea con etiqueta/valor del mismo tamaño y fecha al extremo derecho; botones
móviles que llenan su fila, sin medias columnas vacías. Dos acciones comparten
el ancho cuando caben; apiladas, cada una ocupa el ancho completo. Contrato y
excepciones en `docs/04_COMPONENTS.md`, con autoridad en `docs/02_DESIGN_SYSTEM.md`.

El color de Cancelar depende del efecto: salir sin guardar es neutro; cancelar
un pedido u orden persistido es rojo tenue y requiere confirmación; confirmar
la anulación es rojo sólido. Cancelar dentro de esa confirmación sigue neutro.
Usar las intenciones compartidas de `Button`, sin colores locales. Continuar
es índigo con flecha al final. Referencia: `docs/02_DESIGN_SYSTEM.md`.

## Verificación

Ejecutar `npm run lint`, `npm run typecheck`, `npm test` y `npm run build`.

### Pruebas E2E locales

Con Docker, Go y Node disponibles, instalar las dependencias con `npm ci` y
el navegador con `npx playwright install chromium`. Ejecutar `npm run test:e2e`
desde este proyecto. El orquestador crea una base PostgreSQL desechable, aplica
las migraciones y levanta el API y Next en puertos separados del entorno habitual.
No requiere configurar una base del restaurante.

La suite comprueba acceso válido e inválido y una venta por mostrador desde la
apertura de caja hasta el cobro, en escritorio y móvil de 390 px. Para comprobar
el build de producción y ejecutar la misma suite sobre él, establecer
`E2E_WEB_MODE=start` antes del comando (PowerShell: `$env:E2E_WEB_MODE="start"`).
El modo predeterminado usa `next dev`.

El contenedor y los procesos propios se detienen al terminar. Credenciales de
prueba, sesiones y resultados viven en el temporal del sistema; se conservan
si hay fallos. Variables de puertos, nombre del contenedor y diagnóstico están
documentadas en `scripts/e2e-local.mjs`.

Propinas en configuración, POS, precuenta y caja:
[docs/10_TIPS.md](docs/10_TIPS.md).

## Cloud Run

El Dockerfile standalone también funciona en Cloud Run con su `PORT` inyectado.
`FOODS_API_URL` sigue siendo configuración de servidor, no `NEXT_PUBLIC_*`.
GET/HEAD de `/uploads/products/{uuid}.{ext}` sirve fotos del backend por el mismo
origen, sin depender del proxy EC2. Configuración y migración sin retirar AWS:
[runbook GCP](../foods-infrastructure/docs/09_GCP_CLOUD_RUN.md).

Mapas intercambiables (Google Maps y Mapbox), variables, despliegue y prueba local:
[proveedores de mapas](docs/11_MAP_PROVIDERS.md).
