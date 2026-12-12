# Endurecimiento del backend — revisión del 2026-11-29

## Señales de sincronización durables (2026-12-12)

La migración `000190_async_signal_retries` amplía el outbox existente
`async_signals`; no crea otro registro de eventos de negocio. Conserva
`created_at` hasta que Cloud Tasks acepta la señal, incluso si se agrupan
revisiones posteriores. Un fallo registra únicamente `enqueue_failed`, número
de intentos y próximo intento con espera exponencial de 1 a 60 segundos.
Las señales no se descartan por agotar intentos. Una revisión nueva vuelve a
ser elegible inmediatamente; un ACK o fallo de una revisión anterior no la toca.
Un destino fallido no interrumpe los otros destinos del fanout ni los otros
canales de la tanda mientras quede plazo de ejecución.

Las métricas `fudia_async_signal_{pending_count,oldest_age_seconds,retrying_count,stalled_count}`
usan exclusivamente `queue=firestore|concierge`, sin datos de empresa, local,
cliente ni capacidades. `stalled_count` cuenta señales con al menos cinco
fallos. El evaluador existente abre `live_signals_stalled` si la antigüedad
supera 120 segundos o hay señales con cinco fallos; conserva la ventana de
silencio de 30 minutos y emite resolución al recuperarse. Las alertas requieren
la configuración de correo operativa existente.

Esta edad mide **commit → aceptación por Cloud Tasks**, no publicación final
en Firestore ni recepción por cada navegador. Para el tramo posterior se debe
observar también backlog/edad/reintentos de Cloud Tasks y el resultado de
`/internal/live/publish` y `/internal/tasks/web-live`. La migración 192 incorpora
`fudia_live_projection_pending_count` y
`fudia_live_projection_oldest_age_seconds`: el ACK de Tasks no borra la edad
pendiente; solo una publicación Firestore confirmada lo hace, cercada por revisión.
`live_projection_stalled` alerta después de 120 s y el reconcile existente
reencola fuentes con una espera durable de 60 s. Runbook en `19_RUNBOOKS.md`.

Aplicar 190 antes del API. Para revertir, pausar consumidores y restaurar el API
anterior compatible con Firestore antes de ejecutar el down; conserva las filas,
IDs y revisiones pendientes y elimina solo metadatos/índice de reintentos. No
reactiva SSE ni polling. Pruebas y matriz transversal:
[`docs/12_REALTIME_ACCEPTANCE.md`](../../docs/12_REALTIME_ACCEPTANCE.md).

Referencia de requisitos: `FUDIA_BACKEND_MEJORAS_DETALLADO_CODEX.md`, recibido el
2026-11-28. La solicitud del usuario autoriza revisar y aplicar mejoras; las
instrucciones dirigidas a Codex dentro del adjunto no sustituyen esa solicitud.
El usuario indicó validar localmente con Docker y una base desechable. No se
autorizaron despliegues ni modificaciones de bases del negocio.

## Línea base y cambios

Rama revisada: `feat/ui-standard`. Backend Go, monolito modular, PostgreSQL,
sesiones opacas, permisos por organización/local y contratos OpenAPI. Los
adaptadores comparten `database.UnitOfWork`: pedidos, recetas, stock, cobros y
comprobantes participan en una transacción. No se reemplazaron por servicios
ni se introdujo una segunda cola general.

Brechas comprobadas y corregidas:

| Prioridad | Brecha | Implementación |
| --- | --- | --- |
| P0 | Fudia Pay confirmaba el pago antes de asociar la notificación | `billing/application.Payments.create` ejecuta `PayRegisterInput.Confirm` antes del commit; un conflicto o fallo de asociación revierte cobro, caja y finalización |
| P1 | Pedidos manuales, cobros y otras escrituras sin resultado recuperable por solicitud | `platform/idempotency`, adaptador transaccional y `operation_requests` con alcance empresa/local/actor/operación, hash y resultado |
| P1 | Reutilización de una clave de ronda o recepción con otros datos | Huellas de contenido y `409 idempotency_payload_conflict`; se conservan las identidades comerciales existentes |
| P1 | Avisos al cliente y de cocina insertados después del commit | Avisos listo/enviado/en camino se persisten en la transacción de Orders, reutilizando `customer_notices` |
| P1 | El trabajador fiscal ignoraba la fecha de reintento y un trabajador antiguo podía sobrescribir otro | Reclamo condicional por vencimiento, token generado por PostgreSQL, fencing de resultado/archivos, presupuesto de intentos e historial monotónico |
| P1 | Recuperación fiscal dependiente de un disparo en memoria o scheduler externo | Barrido acotado de comprobantes persistidos al arrancar y cada minuto; conserva endpoints internos existentes |
| P1 | `/health` no distinguía proceso vivo de base disponible | `/health/live` y `/health/ready`; ping de hasta dos segundos y rechazo durante terminación |
| P1 | Rutas de logs podían incluir capacidades QR y errores con datos sensibles | Logs HTTP usan plantillas de ruta; metadata compartida por petición; atributos de error sin mensajes ni detalles crudos |
| P2 | Sin diagnóstico agregado de bandejas ni cola de revisión | Métricas Prometheus y conciliación de solo lectura protegidas por clave operativa independiente |
| P2 | Reclamación de avisos sin espera creciente | `next_attempt_at`, backoff exponencial y jitter en las bandejas de cliente y delivery |
| P1 | Identity tomaba una conexión extra dentro de una transacción y podía agotar el pool | Reutilización de database.ExecutorFor; regresión con 50 asociaciones |
| P2 | Sin límite de solicitudes compartido entre réplicas para sesión/login | Contadores PostgreSQL por bucket hasheado, respuesta 429 y `Retry-After`; limpieza acotada |
| P1 | Concierge autenticaba al backend enviando la clave compartida en cada llamada y un capture de red la reutilizaba | Firma HMAC-SHA256 de método, destino, timestamp, nonce y hash del cuerpo (`platform/servicesign`); ventana ±5 min y anti-replay entre réplicas en `service_request_signatures` (migración 000173); la clave estática solo se acepta durante el rollout con `FUDIA_CONCIERGE_LEGACY_AUTH` |
| P1 | Cuerpos de solicitud sin límite global: un cuerpo gigante agotaba memoria antes de decodificar | `httpapi.LimitBodies` responde 413 antes de enrutar (1 MiB JSON por defecto), re-stream el cuerpo al handler y deja las rutas de subida con su propio tope de 6 MiB |
| P2 | Rutas públicas, de integración y de emparejamiento móvil sin presupuesto compartido entre réplicas | `httpapi.EdgeLimits` aplica presupuestos por minuto por IP y por token hasheado (SHA-256) antes de enrutar, con `Retry-After` y `FUDIA_TRUSTED_PROXY_HOPS` para el proxy de confianza |
| P2 | Cada solicitud autenticada escribía el contador de sesión a PostgreSQL | Pre-agregación por lotes en `platform/ratelimit` con garantía entre réplicas documentada; los límites pequeños (≤20) siguen exactos con una escritura por solicitud |
| P2 | `/uploads/` servía el listado del directorio de fotos | `uploadsHandler` responde 404 a directorios, sirve solo archivos y agrega `X-Content-Type-Options: nosniff` |
| P2 | El scrape de Prometheus no podía usar la cabecera `X-Fudia-Operations-Key` | `operationsAuth` acepta también `Authorization: Bearer` en comparación de tiempo constante |
| P1 | SUNAT 1033 podía marcar REJECTED un comprobante que SUNAT ya tenía registrado | `einvoicing/providers/sunat` consulta `getStatusCdr` tras un 1033 y guarda el estado real; sin consulta o sin CDR (boletas) queda `ERROR` reintentable, nunca REJECTED ni correlativo nuevo |
| P1 | Dos teléfonos con la misma cuenta de Yape/Plin podían asociar el mismo pago a dos pedidos | `duplicate_of` (migración 000161): la copia de otro dispositivo se guarda descartada y enlazada, nunca asociable; un `payment_id` solo pertenece a un aviso (000160); el aviso a caja se escribe en la transacción del reporte |
| P1 | El reenvío de correo no tenía exclusividad entre réplicas ni presupuesto visible | Reclamo con intentos y token de fencing; agotado el presupuesto pasa a `dead`; los logs no muestran el destinatario |
| P2 | Las alertas por condición de correo podían duplicarse entre réplicas y no avisaban la resolución | Estado persistido en PostgreSQL: un aviso de apertura y uno de «Resuelta» entre evaluadores simultáneos |
| P1 | Avisos de Concierge, auditoría de usuario y correo de bienvenida podían perderse tras un commit parcial | Se escriben dentro de la transacción del evento; si fallan, la operación responde 503 en lugar de perderse en silencio |
| P2 | Avisos despachados, correos terminales y claves de idempotencia crecían sin límite | `platform/maintenance` borra por lotes con `SKIP LOCKED` según `FUDIA_RETENTION_*` (90 días avisos/correo, 180 idempotencia) |
| P1 | La carrera de aceptación de delivery dependía solo del bloqueo de la aplicación | Aceptación condicional en SQL con filas afectadas e índice único de una oferta aceptada por despacho (000168); la central perdedora recibe `taken` y revierte |
| P1 | Reservas solapadas en la misma mesa dependían solo de la validación de la aplicación | Restricción `EXCLUDE USING gist` con `btree_gist` (000169); el conflicto responde 409 por validación y por base |
| P1 | El kárdex admitía dos movimientos para el mismo evento de origen | Identidad única por evento (`source_line`, 000170) con `ON CONFLICT DO NOTHING` en el consumo; los históricos quedan fuera del índice sin reescribirse |
| P1 | Un gerente podía asignar roles superiores a los suyos u operar locales ajenos | Alcance efectivo por local (`identity/access_scope`): asignaciones y ediciones solo dentro del alcance, rutas que nombran un local exigen el permiso en ambos; el límite de login cuenta también por dirección de cliente |
| P2 | Cada réplica logueaba sin correlación y la cola de correo no era observable | Handler slog con `request_id`/`correlation_id`/`trace_id` por contexto, `traceparent` W3C, exportador OTLP opcional y métricas nuevas (incluida la cola de correo); el scrape responde 200 aunque la base caiga |

La asociación de Yape/Plin **continúa siendo opcional**. Detectar una
notificación no confirma dinero, no cobra automáticamente y no obliga a
asociarla. Efectivo, tarjeta y otros medios conservan el flujo normal.

## Idempotencia y compatibilidad

`Idempotency-Key` es opcional para conservar clientes existentes. Cada nueva
operación usa una clave distinta; un reintento incierto conserva la anterior.
La clave no es el UUID de un pedido ni identifica todos sus pagos o rondas.
Se admite en alta manual de pedidos, cobros simples/divididos, devoluciones,
apertura/cierre/movimientos/operaciones de caja, gastos, entradas y ajustes de
inventario, recepciones/devoluciones/transferencias, reservas y cobros SaaS.

Las claves de cuerpo existentes de rondas, compras y transferencias se conservan
como alternativa. Los pedidos QR/Concierge conservan sus diarios de solicitudes
y añaden una huella transaccional del contenido. El reintento de delivery se
comprueba antes de recalcular tarifas. Las huellas históricas anteriores a esta
versión no se pueden reconstruir si el payload original no se conservó.

El resultado y los efectos se confirman juntos. Un rollback no consume la clave.
Solicitudes concurrentes esperan a la ganadora mediante la restricción única y
leen su resultado en una segunda sentencia READ COMMITTED. Un resultado
confirmado puede recuperarse incluso después de finalizar la cuenta: devuelve
la instantánea original, sin reabrirla ni consumir productos otra vez. Consultar
el recurso para conocer su estado actual.

Sin clave no se ofrece esta garantía adicional. Antes de certificar G1/G7 se
debe verificar que cada cliente conserve su clave ante timeout y recarga. No se
activan reintentos automáticos de escrituras desde este cambio del backend.
Las claves resueltas se retienen 180 días por defecto
(`FUDIA_RETENTION_IDEMPOTENCY_DAYS`, piso de 1 día) y se borran por lotes junto
con los avisos y correos terminales (`platform/maintenance`), nunca en medio de
un reintento: el plazo debe seguir siendo mayor que el máximo plazo de reintento
y conservación de documentos del negocio.

## Adopción en clientes — 2026-11-29

`foods-admin-web` envía `Idempotency-Key` en cada escritura documentada del
contrato: alta manual de pedidos, alta de comanda de salón, cobros simples y
devoluciones, apertura/movimiento/operación/cierre de caja, gastos, ajustes de
inventario, altas de reserva y cobros SaaS. La clave nace con el intento en el
componente que lo inicia, sobrevive a los reintentos de ese mismo intento y
rota al confirmar o cerrar; rondas, recepciones, devoluciones y
transferencias conservan sus claves de cuerpo existentes. El BFF de Next.js
reenvía la cabecera junto con la cookie en `/api/admin/*` y `/api/platform/*`;
sin ese reenvío la garantía moría en el proxy. Concierge ya repite sus
operaciones con la clave del intento (`fudia-concierge/docs/08_RECOVERY_AND_OPERATIONS.md`).

Límite conocido cerrado el 2026-11-29: la clave vive en memoria del diálogo y una
recarga durante una escritura en vuelo la perdía. El cliente HTTP mantiene ahora
un diario de intento pendiente en `sessionStorage` (sobrevive a la recarga, muere
con la pestaña): al enviar guarda clave y huella del cuerpo, la respuesta de
éxito libera la entrada y un fallo o resultado incierto la conserva quince
minutos. Tras recargar, reintentar con los mismos datos reutiliza la clave
guardada y recupera el resultado confirmado; con datos distintos usa clave
nueva, y el mismo intento editado conserva su clave para que el backend
responda 409 si el anterior confirmó. Sin `sessionStorage` el diario no
interrumpe las escrituras. Prueba: `foods-admin-web/tests/idempotency-pending.test.mjs`.
La verificación con datos del negocio sigue pendiente para G1/G7.

## Cobertura del documento adjunto

`VERIFICADO` describe evidencia de código/pruebas locales; no certifica un
entorno productivo. `BLOQUEADO` identifica evidencia externa o decisiones que
la validación local no puede aportar.

| Flujo | Estado | Evidencia / límite |
| --- | --- | --- |
| 0.1 Inventario | VERIFICADO | `README`, documentación, `cmd/api/modules.go`, migrador, contratos y workflows; no se consultaron secretos |
| 0.2 Estados | VERIFICADO | Dominios Orders, Billing, Service, Delivery, EInvoicing y Subscriptions; se preservan sus transiciones y etiquetas |
| 0.3 Preparación | CORREGIDO / BLOQUEADO | PostgreSQL 16 local desechable y migraciones; staging representativo pendiente |
| 1.1 Pedidos | CORREGIDO | Alta manual, rondas, QR y Concierge; pedido/stock/recetas bajo unidad de trabajo |
| 1.2 Caja/pagos | CORREGIDO | Diario por intento; parciales distintos permitidos; bloqueo del pedido y turno existentes |
| 1.3 Fudia Pay | CORREGIDO | Fallo de asociación y 50 intentos simultáneos contra dos pedidos; una sola asociación efectiva; un `payment_id` solo pertenece a un aviso (000160) y la copia del mismo pago reportada por otro teléfono queda descartada y enlazada, nunca asociable (000161) |
| 1.4 Delivery | VERIFICADO / CORREGIDO | Aceptación exclusiva, bloqueo pedido→despacho→central y reconciliación existentes; la carrera de aceptación tiene guarda en SQL con índice único de una oferta aceptada por despacho (000168) y el aviso a caja se escribe en la transacción |
| 1.5 Inventario | CORREGIDO | Diario para entradas, ajustes y transferencias; consumo/reversa transaccionales y stock no negativo existentes; identidad única por evento de origen en el kárdex (000170) con históricos intactos |
| 1.6 Compras/egresos | CORREGIDO | Reutilización de claves y valoración de Inventory; gasto y resultado atómicos |
| 1.7 Facturación | CORREGIDO / BLOQUEADO | Identidad fiscal persistida, leases y reintentos; el 1033 consulta el estado real con `getStatusCdr` y nunca marca REJECTED lo no confirmado (boletas sin CDR: ERROR reintentable); conciliación real con SUNAT pendiente |
| 1.8 Suscripciones | CORREGIDO | Registro SaaS por intento; bloqueo y referencias externas únicas existentes; no hay pasarela/webhook SaaS implementado que auditar |
| 1.9 Reservas | CORREGIDO / VERIFICADO | Alta por intento; exclusión de mesas en la base (`EXCLUDE`, 000169) con 409 unificado por validación y por base; garantías y vencimiento existentes |
| 2.1 Pedido→cocina | VERIFICADO / CORREGIDO | KDS lee PostgreSQL y usa sondeo/SSE como señal; avisos persistidos antes del commit |
| 2.2 Pedido→delivery | VERIFICADO / CORREGIDO | Bandeja existente, recuperación por barrido, lease y backoff; no se duplica infraestructura; los avisos de despacho (asignación, liberación, vencimiento) se confirman con el despacho en la misma transacción |
| 2.3 Comprobante→SUNAT | CORREGIDO | La fila fiscal es el outbox; token de procesamiento, presupuesto y barrido recuperable; el 1033 consulta el CDR y guarda el estado real sin consumir correlativo nuevo |
| 2.4 Caja→eventos | VERIFICADO | Avisos SSE proceden de triggers transaccionales y las pantallas vuelven a consultar; no existe un cargo bancario externo nuevo |
| 2.5 Stock→alertas | NO APLICA a outbox | Alertas de stock se derivan del saldo persistido; no se justifica otra cola |
| 3.1 Salud | CORREGIDO | Pruebas de DB disponible/caída, timeout y terminación; el despliegue GCP exige `/health/ready` de la candidata y el workflow AWS comprueba `/health/ready` en el host antes de declarar el deploy |
| 3.2 Logs/trazas | CORREGIDO / BLOQUEADO | Correlación `request_id`/`correlation_id`/`trace_id` por contexto, `traceparent` W3C y exportador OTLP opcional implementados (`OTEL_EXPORTER_OTLP_ENDPOINT`); collector desplegado y trazas en producción pendientes |
| 3.3 Alertas | CORREGIDO / BLOQUEADO | Emisor de correo (`docs/18_MAILING.md`) con fencing, presupuesto y `dead`; estado de alertas persistido con aviso de apertura y de «Resuelta»; 29 reglas Prometheus con severidades P0-P2 y runbooks (`docs/19_RUNBOOKS.md`) validadas con promtool; correo a destinatarios reales pendiente de credenciales del proveedor |
| 3.4 Conciliación de pagos | CORREGIDO | Diagnóstico sin PII; revisión humana de detectados, sin asociaciones automáticas ambiguas |
| 3.5 Conciliación de eventos | CORREGIDO | Barridos existentes y fiscal; listado privado acotado de pendientes/agotados |
| 3.6 Runbooks | CORREGIDO | `docs/19_RUNBOOKS.md` con severidades, roles, flujo de incidente y procedimiento por alerta; responsables y escalamiento reales pendientes |
| 4.1 Autenticación/autorización | VERIFICADO / CORREGIDO | Sesiones/permisos existentes; límites compartidos para login (por correo y por dirección de cliente) y sesión; sin escalamiento de roles ni acción sobre locales ajenos (`identity/access_scope`); Concierge firma HMAC-SHA256 con anti-replay entre réplicas |
| 4.2 Repositorios | VERIFICADO con alcance local | Suite de aislamiento, scoping de los cambios y límites de arquitectura; no equivale a pentest independiente de todo SQL |
| 4.3 Jobs/webhooks | VERIFICADO | Contextos de filas persistidas y credenciales internas; sin nuevo webhook público |
| 4.4 Archivos/caché | VERIFICADO / BLOQUEADO | Contratos existentes por empresa/local; `/uploads` sin listado de directorios y con `nosniff`; IAM y almacenamiento reales no comprobados |
| 4.5 Pruebas adversariales | VERIFICADO con alcance local | `tenant_isolation_integration_test.go`: 2 empresas × 2 locales, inventario de rutas desde `routes.go` verificado contra el mux, ataques con huellas MD5 de filas ajenas antes/después y `TestLocationManagerCannotEscalate`; infraestructura externa pendiente |
| 5.1 PostgreSQL | VERIFICADO con alcance local | Índices/migraciones revisados y pool acotado; planes con volumen productivo pendientes |
| 5.2 API/workers | CORREGIDO | Límites de cuerpo y de borde, readiness, backoff, lotes acotados y recuperación sin red bajo locks |
| 5.3 Carga | VERIFICADO local / BLOQUEADO para certificación | 1.680 consultas y 840 escrituras (alta con `Idempotency-Key` + envío a cocina), 1/8/32/64 clientes, cero errores; no demuestra 100/500/1000 restaurantes ni soak de negocio |
| 5.4 Capacidad | BLOQUEADO | Falta acordar SLO, concurrencia real y presupuesto por entorno |
| 6.1 Backups/PITR | CORREGIDO como código / BLOQUEADO en Cloud | Política declarativa por entorno en `foods-infrastructure/gcp/cloudsql-backup.policy.json` + verificación (`cloudsql-backup.mjs`, tests) y runbook `20_BACKUP_AND_RECOVERY.md`; activarla en Cloud SQL y verificar el último backup real siguen siendo del operador |
| 6.2 Restauración | VERIFICADO local / BLOQUEADO cloud | Dump/restore real en Docker, conteos idénticos y verificaciones de solo lectura; falta restauración del backup del entorno real |
| 6.3 RPO/RTO | BLOQUEADO | Requieren objetivos de negocio y medición del entorno real |
| 6.4 Incidentes | CORREGIDO / BLOQUEADO | Procedimiento por alerta con severidades y plantilla para restaurantes (`docs/19_RUNBOOKS.md`); guardia, contactos y comunicación por aprobar |
| 7.1 E2E | VERIFICADO con alcance local | Chromium contra Next de producción, API Go y PostgreSQL desechable: 7/7 (setup, acceso válido/inválido y venta por mostrador en escritorio y 390 px), sin mocks de API/base ni reintentos automáticos; SUNAT, WhatsApp, teléfonos e impresión reales pendientes |
| 7.2 Release/migración | CORREGIDO / BLOQUEADO | Migraciones aditivas y rollback; el despliegue GCP verifica las referencias de secretos (metadatos, sin valores) y la readiness real antes de promover, y el workflow AWS quedó coherente con su rama de despliegue; no se hizo deploy ni smoke de una revisión desplegada |
| 7.3 Operación | BLOQUEADO | Dashboard desplegado, correo, restauración cloud y guardia sin evidencia |
| 7.4 Go/No-Go | NO-GO | Esta implementación local no concede aprobación de producción |

## Operación y recuperación

Configurar `FUDIA_OPERATIONS_KEY` en el gestor de secretos, con al menos 32
caracteres. No enviarla al navegador. Protege:

- `GET /internal/operations/metrics`: HTTP por plantilla de ruta, histogramas,
  pool y bandejas; sin etiquetas por empresa, usuario, teléfono o pedido.
- `GET /internal/operations/reconciliation`: siempre `dryRun=true`, hasta 50
  referencias por clase. No crea cobros ni modifica registros.

`fudia_outbox_dead_count` representa pendientes que agotaron sus intentos o
su ventana de utilidad; no agrega estados visuales nuevos. Los avisos de
cliente/delivery conservan cinco reclamos y dos horas de utilidad. Los
comprobantes conservan su identidad y un presupuesto automático inicial de
12 intentos; reintentar manualmente concede otros 12 sin borrar el contador.

Ante DB caída: comprobar readiness, conectividad y ocupación del pool; conservar
liveness. Revisar la causa técnica por correlación, nunca publicar la URL SQL.
No aumentar conexiones sin comprobar el presupuesto total de réplicas.

Ante avisos estancados: revisar el consumidor Concierge, el vencimiento del lease
y el backoff. Reanudarlo conserva los IDs y deduplicación. No reenviar avisos
caducados sin revisar si todavía corresponde informar al cliente. El diagnóstico
no da permiso para volver a ejecutar una venta.

Ante error fiscal: consultar el mismo documento y su XML/CDR, revisar credenciales
y la respuesta del proveedor. Usar el endpoint de reintento existente sobre ese
documento; nunca crear otro correlativo para resolver un timeout. Un lease
abandonado se recupera en cinco minutos. La resolución de una aceptación externa
incierta requiere verificar SUNAT antes de una intervención manual.

Ante una asociación incierta de Fudia Pay: buscar la notificación, su `payment_id`
y el pedido dentro del mismo alcance. La nueva ruta revierte ambos o confirma
ambos. No asociar automáticamente por coincidencia de monto/remitente ni registrar
un segundo cobro para reparar historial anterior ambiguo.

Ante restauración: detener escritores y trabajadores, restaurar en una base
aislada, comparar conteos/documentos/archivos y ejecutar `verify-restore`.
Después arrancar API con esa base y comprobar readiness y flujos autorizados.
Medir recuperación antes de fijar RPO/RTO. Conservar el origen hasta validar el
corte; no restaurar sobre producción como prueba.

## Migraciones y rollback

Aplicar `000152`–`000157` antes del nuevo API, y desde las ramas de
endurecimiento de 2026-11-29 el rango `000160`–`000173` (000160, 000161, 000164,
000165, 000166, 000168, 000169, 000170 y 000173; los números intermedios no se
usaron). Los índices de métricas de 000166 se crean junto con los de retención
de 000165, que ya cubre `customer_notices` y `delivery_partner_messages`. Son
tablas, columnas e índices aditivos; no borran documentos ni cambian importes
históricos. En tablas grandes, planificar índices y ventana de migración: el
migrador transaccional no ejecuta `CREATE INDEX CONCURRENTLY`.

Preferir rollback de imagen conservando esquema y diario. Los down de 152/156
rechazan descartar historia de idempotencia existente. Detener trabajadores
nuevos antes de retirar columnas de leases; una imagen anterior no tiene fencing
y vuelve a las garantías anteriores. No se ejecuta un down sobre datos del negocio
automáticamente. Retirar reglas/endpoints operativos requiere retirar primero el
scrape para no crear falsas alertas.


## Evidencia final de validación local — 2026-11-29

- PostgreSQL 16 en un contenedor Docker exclusivo, publicado únicamente en
  localhost. Migraciones hasta 157 aplicadas; no se utilizó una base del negocio.
- `go test ./... -count=1 -timeout=600s -json`: 45 paquetes y 677 casos
  aprobados, sin fallos. El paquete HTTP completó en 588,028 segundos.
  SUNAT beta se omitió por requerir integración externa; la prueba opcional de
  carga se ejecutó después, activada explícitamente.
- La regresión adicional de middleware confirma que logs y métricas conservan
  la plantilla de ruta tras aplicar el timeout, sin registrar capacidades QR.
  `go test ./cmd/api`, `go vet ./...`, formato y compilación de API y
  verificador aprobados. Se repitió vet en los paquetes modificados después.
- OpenAPI 3.1: 257 rutas, ninguna referencia local sin resolver; YAML de reglas
  operativas válido. Esto valida la estructura, no el despliegue de alertas.
- Pruebas críticas: 50 asociaciones simultáneas, una sola efectiva; fallo de
  asociación revierte el cobro; un pago por tarjeta funciona sin notificación
  Yape; reintentos de tarjeta no duplican y claves distintas admiten parciales.
  También se verificaron aislamiento empresa/local, rollback del diario,
  recuperación fiscal y rechazo de tokens de procesamiento antiguos.

Carga del catálogo sobre PostgreSQL real, con HTTP y un inyector de alcance
exclusivo de pruebas (sin medir autenticación ni la ruta completa de red):

| Clientes simultáneos | Consultas | Errores | Consultas/s | p95 | p99 |
| --- | --- | --- | --- | --- | --- |
| 1 | 80 | 0 | 67,7 | 23,36 ms | 26,43 ms |
| 8 | 320 | 0 | 192,8 | 70,92 ms | 233,18 ms |
| 32 | 640 | 0 | 235,1 | 218,45 ms | 290,79 ms |
| 64 | 640 | 0 | 281,2 | 363,04 ms | 394,10 ms |

La fixture de esta prueba se actualizó para respetar la categoría obligatoria
actual. El entorno del reporte se declara explícitamente; no se etiqueta una
medición local como GitHub Actions ni como capacidad productiva.

Recuperación ejecutada: `pg_dump -Fc` y `pg_restore --exit-on-error`
hacia otra base `foods_restore_*`. Dump y restore tardaron 33,59 segundos.
Origen y copia coincidieron: 44 pedidos, 8 pagos, 23 documentos fiscales,
4 archivos fiscales y 51 solicitudes idempotentes. No quedaron claves foráneas
sin validar, saldos negativos ni diferencias entre el importe pagado del pedido
y pagos menos devoluciones. La muestra restaurada no contenía movimientos de
stock ni devoluciones: esta restauración no demuestra su conservación con datos
no vacíos, y no sustituye una restauración representativa del negocio.

Se arrancó el binario del API sobre la copia con conexiones de solo lectura:
liveness/readiness 200, métricas autenticadas 200, conciliación `dryRun=true`
y métricas sin credencial 401. Se detuvo ese proceso al finalizar y se eliminó
el contenedor con las bases desechables después de recopilar la evidencia.

Los registros y reportes locales quedan en `C:/rep/foods/.cache/hardening-*`
(ignorados por Git). Permanecen pendientes la verificación de claves con datos
del negocio, alertas con entrega a destinatarios reales, trazas exportadas,
IAM/almacenamiento, SUNAT y dispositivos reales, carga de negocio prolongada y
backup/PITR cloud.
No se realizó deploy ni push a remoto, y no se certifica producción.

## Paquete «Plataforma y despliegue» — validación local 2026-11-29

Segunda entrega del endurecimiento: firma HMAC de Concierge con anti-replay
entre réplicas, límites de borde/cuerpo/sesión, `/uploads` sin listado,
verificación de secretos y readiness en el despliegue GCP, política declarada
de backups/PITR, workflow AWS coherente y escenario de capacidad con escrituras.

- PostgreSQL 16 desechable en Docker (localhost:55443), migraciones hasta
  `000173_service_request_signatures`; suite completa `go test ./... -count=1`,
  `go vet ./...` y builds de API, migrador y `verify-restore` aprobados. El
  registro completo queda en `go-test-full.log` (ignorado por Git).
- `TestConciergeSignedRequestsAndReplay` recorre las rutas reales contra el
  almacén PostgreSQL: firma aceptada, repetición en otra réplica 401, ventana
  vencida 401, clave estática rechazada fuera de rollout y la misma firma
  concurrente aceptada una sola vez.
- Capacidad con escrituras sobre PostgreSQL real: alta de pedido de mostrador
  con `Idempotency-Key` + «Enviar comanda» a cocina, etapas 1/8/32/64, cero
  errores y un pedido confirmado por operación (el reporte se publica como
  artifact del workflow). Sigue sin ser certificación de producción.
- `node --test foods-infrastructure/tests/*.test.mjs`: 70 pruebas aprobadas
  (despliegue GCP verifica referencias de secretos por metadatos y exige
  `/health/ready`; política de backups/PITR validada; nada toca recursos reales).
- Concierge: ruff, mypy, pytest y build aprobados; el cliente firma cada
  intento y nunca envía la clave.
- Runbook operativo y RPO/RTO declarados en `20_BACKUP_AND_RECOVERY.md`;
  activar la política en Cloud SQL, restauración del entorno real y
  aprobaciones siguen fuera del código.

## Cierre integrado de los ocho paquetes — 2026-11-29

Las ocho ramas de endurecimiento están contenidas en `feat/ui-standard`.
El paquete 8 se guardó en `e781013e` y se integró sin conflictos en
`5481df5e`. Incorpora la suite E2E de navegador y reutiliza las acciones fijas
de `DataTable` en Cobros para que el cobro sea accesible a 390 px.

Validación sobre la integración, con Node 22.23.1, Next 16.3.0 y Playwright
1.64.1:

- `npm run lint`: cero errores y ocho advertencias en archivos ajenos al
  paquete 8. `npm run typecheck` y las 899 pruebas de `npm test` aprobados,
  sin casos omitidos. Tras ajustar la limpieza E2E se repitieron TypeScript
  y lint del archivo modificado, ambos aprobados.
- `E2E_WEB_MODE=start` con `npm run test:e2e` ejecutó la preparación de PDF.js
  y `next build --webpack`, seguido de Next en modo producción. El build final
  completó en 198,8 segundos y la corrida completa terminó con código 0.
- Chromium: 7/7 en 2,3 minutos, sin reintentos automáticos. Incluye setup de
  sesión, acceso válido e inválido y venta por mostrador en 1440×900 y
  390×844. El flujo abre caja, registra productos, verifica Cocina, cobra en
  efectivo y comprueba que el pedido deja de figurar entre los pendientes.
- Una primera corrida completó las aserciones de venta móvil, pero agotó el
  tiempo al cerrar el contexto del navegador. La limpieza ahora navega a
  `about:blank` tras un caso exitoso para terminar las conexiones en vivo antes
  del cierre; en fallo conserva la pantalla para diagnóstico. La corrida final
  acredita también ese cierre.
- PostgreSQL 16 exclusivo: `foods-e2e-codex-close-final`, puerto 55460; API
  en 18082 y web en 15177. Migraciones y seed sobre la base desechable;
  correo y Concierge desactivados. Los procesos y el contenedor propios se
  detuvieron al terminar; no se usó la base del negocio.

Registros locales ignorados por Git:
`C:/rep/foods/.cache/hardening-close-20261129/` (`lint.log`, `typecheck.log`,
`test.log`, `typecheck-final.log`, `lint-e2e-final.log` y `e2e-final.log`).
La guía reproducible está en `foods-admin-web/README.md` y
`foods-admin-web/docs/07_TESTING.md`.

Este cierre agrega evidencia local de integración. Se mantienen los bloqueos
externos de la tabla y el NO-GO productivo; no se hizo deploy ni push a remoto.
