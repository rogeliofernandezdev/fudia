# Foods Backend

API oficial en Go. Antes de implementar, leer AGENTS.md y todos los documentos de docs/.

Verificación: go test ./..., go vet ./... y go build ./cmd/api.

Asistencias y pagos desde Caja: [docs/25_ATTENDANCE.md](docs/25_ATTENDANCE.md).

Consultas de informes, índices y benchmark reproducible:
[docs/21_REPORT_QUERY_PERFORMANCE.md](docs/21_REPORT_QUERY_PERFORMANCE.md).

Lotes de combos, carta bajo demanda, repartidor en vivo y medición por endpoint:
[docs/23_QUERY_LOAD.md](docs/23_QUERY_LOAD.md).

Propinas: configuración, cobro, entrega al personal y reporte separado en
[docs/13_TIPS.md](docs/13_TIPS.md).

Facturación electrónica implementada para boletas y facturas de Perú desde el
cobro, con motor SUNAT propio y credenciales cifradas por empresa. Alcance,
pendientes y puertos por país/proveedor en
[docs/14_EINVOICING.md](docs/14_EINVOICING.md).

Imágenes GCP: carga directa firmada, sin bytes en el API; el proyecto independiente
`../fudia-image-processor` genera WebP de 200/600 px. Contrato y configuración en
[docs/11_PRODUCT_IMAGES.md](docs/11_PRODUCT_IMAGES.md).

## Base de datos local

El proceso exige `DATABASE_URL`. Copiar `.env.example` a un archivo local
ignorado por Git o inyectar el secreto desde el entorno. Aplicar
`migrations/000001_foundation.up.sql` con una herramienta PostgreSQL autorizada
antes de iniciar el API. El frontend nunca se conecta directamente a PostgreSQL.

Desde `foods-backend`, ejecutar `go run ./cmd/migrate`. El comando lee `.env`,
registra versiones en `schema_migrations` y aplica cada migración una sola vez
dentro de una transacción.

Para usar la base de `gcp-dev`, PostgreSQL está en la VM privada existente
`fudia-data-dev`. Abrir el túnel desde Windows y mantenerlo activo:

```powershell
./scripts/dev-db-tunnel.ps1
```

El script usa Google Cloud CLI (`gcloud`), IAP y SSH; escucha exclusivamente en
`127.0.0.1:15432`. Reutiliza la configuración de la VM del repositorio y solicita
una clave SSH con vencimiento de 24 horas. No crea recursos ni modifica IAM.
Tras reiniciar el equipo, volver a ejecutar el script antes de iniciar el API.

La conexión local debe usar ese host/puerto, las credenciales vigentes y
`sslmode=verify-full` con la CA de PostgreSQL obtenida de Secret Manager. El
certificado de la VM incluye `127.0.0.1` y `localhost`; no desactivar la
validación TLS. Conservar `DATABASE_MAX_CONNS=4` para el presupuesto de la VM.
La configuración local queda en `.env`; credenciales, CA y respaldos locales
no se versionan. Este túnel no ejecuta migraciones ni inicia el API.

Rutas iniciales: `/health`, `/v1/auth/login`, `/v1/admin/dashboard` y
`/v1/admin/products`. El alcance de organización y local se deriva de la sesión.

## Canal en vivo local

Configurar también las referencias Firestore y Cloud Tasks de `.env.example`,
con los valores del entorno de desarrollo autorizado descrito en
[15_EVENT_RUNTIME.md](../foods-infrastructure/docs/15_EVENT_RUNTIME.md).
El API local comparte ese entorno y sus controles de acceso; no crear claves
de cuentas de servicio ni habilitar SSE o polling como respaldo.

Google Cloud CLI y el API usan credenciales independientes. Aunque
`gcloud auth list` muestre una sesión activa, las bibliotecas Go usan Application
Default Credentials (ADC). Para usar la misma cuenta autorizada, ejecutar
`gcloud auth application-default login --account=CUENTA_AUTORIZADA` y completar
el inicio de sesión de Google. No versionar ni copiar su archivo de credenciales.
La cuenta debe tener acceso a Firestore, a la firma IAM del runtime y a las colas
configuradas. Reiniciar el API tras cambiar credenciales o configuración.

`GET /api/admin/events` inicia o renueva el canal y entrega su acceso temporal;
no es una lectura recurrente de pedidos. Si el API no tiene Firestore
configurado, devuelve 503 y el cliente reintenta ese inicio: revisar primero
la configuración y los permisos ADC. La reconexión no relee las pantallas.

Para separar el procesamiento de Firestore, aplicar las migraciones 000205 y
000206. Desplegar la misma imagen en un servicio dedicado con
`LIVE_DEFERRED_PROJECTIONS=true`, `LIVE_PROJECTION_WORKER_ONLY=true` y su
propio `DATABASE_MAX_CONNS`. Apuntar `LIVE_TASKS_TARGET` de ambos servicios
a la URL de ese publicador y activar `LIVE_DEFERRED_PROJECTIONS=true` en la
API. Las conexiones de revisiones anteriores conservan el marcado original
durante el despliegue. La bandeja marca los cambios después de confirmar la
escritura. El acuse de Firestore corresponde a una generación de la fuente
y preserva los cambios confirmados durante la publicación. El publicador valida
la identidad OIDC de las tareas y conserva la autorización normal en cada lectura.
Al dimensionar
PostgreSQL, contar los pools de ambos servicios, incluidos los de reportes.
Mantener el reconciliador apuntando al servicio de tareas. En
`foods-backend-gcp`, habilitar el publicador con
`GCP_LIVE_PROJECTION_SERVICE` y dirigir
`GCP_BACKEND_LIVE_TASKS_TARGET` a su URL de Cloud Run. El despliegue
promueve primero el publicador y luego la API con el mismo digest.


## Fudia Concierge

La plataforma mantiene por país únicamente el número público, nombre visible y
estado del canal. `WHATSAPP_PHONE_ID`, los tokens, el secreto de la aplicación y
el token de verificación de Meta / WhatsApp Business se inyectan en Fudia
Concierge mediante variables de entorno; nunca se guardan ni se exponen en la
configuración administrativa. Cada país define también su moneda predeterminada
y el onboarding exige esa asociación.

`FUDIA_CONCIERGE_API_KEY` autentica las llamadas internas desde el servicio Concierge. El acceso de una organización se controla mediante `organization_modules.whatsapp_bot`, administrado únicamente desde la plataforma global.

## Credenciales de facturación por restaurante

Cada empresa registra su usuario y contraseña SOL, certificado digital y
contraseña del certificado desde Configuración › Facturación. El backend los
guarda cifrados en PostgreSQL, en `einvoicing_credentials`, por empresa, perfil
fiscal y proveedor. Los locales con el mismo perfil fiscal comparten esas
credenciales y mantienen sus propias series.

Al procesar o reintentar un comprobante, el backend recupera las credenciales
de la empresa y del perfil fiscal registrados en ese documento, las descifra
y las usa para firmar y enviar. También las descifra para validar cambios y
comprobar si Configuración y Cobros están listos para emitir. Las respuestas
solo exponen estado y metadatos, como usuario SOL, titular y vencimiento del
certificado; las contraseñas y el archivo del certificado no se devuelven.

Las credenciales SOL de los restaurantes viven en la base de datos. La
configuración técnica del servidor tiene otra función: el código usa
`FUDIA_EINVOICING_MASTER_KEY` (32 bytes en base64) como llave externa para
cifrar y descifrar esos datos. `FUDIA_EINVOICING_KEY_VERSION` identifica la
versión actual y `FUDIA_EINVOICING_PREVIOUS_KEYS` permite leer versiones
anteriores cuando se rota la llave. `FUDIA_EINVOICING_WORKER_KEY` autentica
llamadas a los endpoints internos de procesamiento; el envío dentro del API
no utiliza esa autenticación HTTP.

Este diseño no certifica qué variables están configuradas en un entorno
desplegado. Detalle del flujo y requisitos técnicos en
[docs/14_EINVOICING.md](docs/14_EINVOICING.md#credenciales).

## Responsabilidades y Repository

La implementación usa repositorios específicos en `internal/modules`. Cada caso de
uso depende de contratos tipados; los adaptadores PostgreSQL contienen las consultas
y el mapeo de filas. `cmd/api/modules.go` conecta todas las dependencias de producción.

`internal/transport/httpapi` registra las rutas y aplica autorización, sin SQL ni
conexiones a la base de datos. `internal/platform` contiene mecanismos compartidos.
El paquete anterior `internal/legacy` fue retirado. Las responsabilidades, la unidad
transaccional y las verificaciones están en
[docs/10_BACKEND_REFACTOR.md](docs/10_BACKEND_REFACTOR.md).

## Endurecimiento operativo

Idempotencia transaccional, recuperación de avisos/comprobantes, salud, métricas
y límites: [docs/17_PRODUCTION_HARDENING.md](docs/17_PRODUCTION_HARDENING.md).

Correo de la plataforma con tipos, switches y bandeja de reintentos:
[docs/18_MAILING.md](docs/18_MAILING.md). `MAILING_ENABLED` es el kill-switch;
Cloud Run exige el transporte HTTP porque bloquea los puertos SMTP.

/health/live comprueba proceso y /health/ready comprueba PostgreSQL (2 s).
La clave privada FUDIA_OPERATIONS_KEY habilita métricas, conciliación de solo
lectura y el reencolado auditado de bandejas (vista previa por defecto). Aplicar
migraciones antes del API; no publicar esa clave en clientes. La retención
horaria de bandejas y del diario idempotente se configura con
FUDIA_RETENTION_* (docs/18_MAILING.md).

Correlación de logs, trazas OTLP opcionales, alertas, Alertmanager y
procedimientos por alerta: [docs/19_RUNBOOKS.md](docs/19_RUNBOOKS.md).

Una restauración local aislada puede verificarse con go run ./cmd/verify-restore,
configurando RESTORE_DATABASE_URL hacia localhost y una base foods_restore_*.
El comando no carga .env ni escribe datos.
