# Runbooks de operación

## Sincronización retrasada (2026-12-12)

`live_signals_stalled` se evalúa con las métricas `fudia_async_signal_*`:
señal más antigua mayor de 120 s o al menos cinco fallos de encolado. Revisar
primero si funcionan Scheduler, las colas Tasks y los destinos OIDC. Consultar
los metadatos `created_at`, `attempts`, `next_attempt_at`, `last_error_code` de
`async_signals` mediante acceso operativo autorizado; no volcar `payload`,
sesiones ni capacidades a logs. Se conservan las señales y el reintento se
ejecuta por los mecanismos existentes, sin sondear desde los navegadores.

Si la bandeja SQL está vacía y la pantalla sigue atrasada, comprobar edad y
fallos de la cola Tasks y los endpoints de publicación: el ACK de encolado no
significa que un navegador recibió el cambio. Resolver IAM/red/configuración
y permitir los reintentos; no borrar señales ni recrear comandos de negocio.
El evaluador emite una resolución al desaparecer la condición. Sin transporte
y destinatarios de correo configurados se informa `mailing_alerts_unconfigured`;
no afirmar que se enviaron alertas externas por observar solo la métrica.

Procedimientos por alerta de `operations/alerts.rules.yml`. Complementan la
sección «Operación y recuperación» de
[17_PRODUCTION_HARDENING.md](17_PRODUCTION_HARDENING.md), que sigue siendo la
referencia para DB caída, avisos estancados, error fiscal, asociación incierta
de Fudia Pay y restauración; aquí se citan, no se repiten. Fecha: 2026-11-29.

Responsables, teléfonos y horarios de guardia **no están aprobados**: este
documento usa roles. Antes de activar la guardia, registrar nombres y contactos
en el gestor de secretos o en la herramienta de guardia (nunca en el repositorio).

## Severidades

| Severidad | Significado | Respuesta | Canal |
| --- | --- | --- | --- |
| P0 | API o base inalcanzables; ningún restaurante puede operar o hay riesgo de pérdida de datos | Inmediata, 24/7; reconocer en 15 min | Correo de guardia + canal secundario, recordatorio cada hora |
| P1 | Un flujo de negocio degradado: comprobantes, delivery, avisos al cliente, errores 5xx sostenidos | Reconocer en 30 min en horario de operación de restaurantes | Correo de guardia + canal secundario, recordatorio cada 4 h |
| P2 | Riesgo o deterioro sin impacto inmediato: latencia, disco, certificados, correos, backups sin verificar | Siguiente día hábil | Correo del equipo, una vez al día |

Una alerta sube de severidad si dura más de lo previsto o si un restaurante
reporta impacto. El enrutamiento, agrupación, inhibición y reenvío están en
`operations/alertmanager.example.yml` (solo variables de entorno; sin secretos).

## Roles

- **Guardia técnica (backend):** recibe P0/P1, diagnostica, mitiga y decide rollback.
- **Responsable de infraestructura:** Cloud Run, Cloud SQL, backups, red, certificados.
- **Soporte a restaurantes:** comunica a los restaurantes afectados con la plantilla de abajo.
- **Responsable fiscal/contable:** decide sobre comprobantes rechazados, notas de crédito y plazos SUNAT.
- **Responsable de producto:** aprueba comunicaciones masivas y cierres de incidentes P0.

## Flujo común de un incidente

1. **Reconocer** la alerta en Alertmanager (silencio con comentario y autor, nunca sin plazo).
2. **Delimitar**: `/health/ready`, `fudia_db_up`, `fudia_ready` y los logs por
   `correlation_id`/`trace_id`. Toda línea de log con contexto lleva
   `request_id`, `correlation_id`, `trace_id`, `organization_id` y `location_id`;
   los trabajadores llevan `job` y, por elemento, la fila que procesan
   (comprobante, despacho) como `correlation_id`. Los errores registran
   `error_type`, `error_kind`, `error_code` y `sql_state`, nunca mensajes crudos.
3. **Notificar** por rol: P0 → guardia, infraestructura y soporte; P1 → guardia y
   soporte si hay restaurantes afectados; P2 → equipo.
4. **Mitigar** con la acción menos invasiva: reintento del mismo documento,
   reanudar el consumidor, rollback de imagen. Nunca crear cobros, correlativos
   ni pedidos nuevos para reparar uno existente.
5. **Rollback**: preferir volver a la revisión anterior de Cloud Run conservando
   esquema (ver «Migraciones y rollback» en el documento 17). No ejecutar `down`
   de migraciones sobre datos del negocio.
6. **Escalar** si en 30 min (P0) o 2 h (P1) no hay mitigación: responsable de
   infraestructura, luego responsable de producto.
7. **Cerrar**: alerta resuelta 30 min, métricas en rango, restaurantes informados
   del cierre, registro del incidente (inicio, detección, impacto, causa,
   acciones, pendientes) y revisión sin culpables en P0/P1 dentro de 5 días hábiles.

## Plantilla de comunicación a restaurantes

Texto simple, sin códigos internos ni identificadores técnicos (AGENTS regla 15).

> **Asunto:** Fudia — [Incidencia en curso | Incidencia resuelta]: [servicio afectado]
>
> Hola, [nombre del restaurante]:
>
> Desde las [hora] detectamos [descripción en lenguaje simple, p. ej. «demoras en
> el envío de boletas a SUNAT»]. Afecta a [qué pueden y qué no pueden hacer].
>
> Mientras tanto: [acción concreta, p. ej. «pueden seguir cobrando normalmente; las
> boletas se enviarán solas cuando el servicio se recupere»].
>
> Les escribiremos de nuevo a las [hora] o cuando se resuelva.
>
> Equipo Fudia

Para el cierre: hora de resolución, qué quedó pendiente (si algo) y si deben
hacer algo. No prometer plazos sin confirmar con el rol responsable.

## Observabilidad disponible

- **Cabeceras:** el API acepta `X-Request-ID` y `X-Correlation-ID` (8–64
  caracteres `[A-Za-z0-9._:-]`; otros valores se reemplazan) y `traceparent` W3C;
  responde siempre `X-Request-ID` (y `X-Correlation-ID` si difiere). Las
  respuestas de error exponen ese id como `correlationId`.
- **Trazas:** opcionales. Solo con `OTEL_EXPORTER_OTLP_ENDPOINT` (o
  `OTEL_EXPORTER_OTLP_TRACES_ENDPOINT`) se exportan spans OTLP/HTTP: servidor
  HTTP por plantilla de ruta, trabajos y sentencias PostgreSQL (verbo y SQLSTATE,
  sin SQL ni argumentos). Muestreo con `OTEL_TRACES_SAMPLER`/`_ARG` (recomendado
  `parentbased_traceidratio` y `0.1`). Con `GOOGLE_CLOUD_PROJECT` los logs
  incluyen `logging.googleapis.com/trace` para abrir log y traza juntos.
- **Métricas** (`GET /internal/operations/metrics`, clave operativa): responde
  200 aunque la base no responda. Familias nuevas: `fudia_build_info`,
  `fudia_db_up`, `fudia_ready`, `fudia_operational_metrics_up`,
  `fudia_db_pool_{idle,total,acquires_total,canceled_acquires_total,acquire_duration_seconds_total,empty_acquire_wait_seconds_total}`,
  y por cola (`customer`, `delivery`, `fiscal`, `mailing`):
  `fudia_outbox_{pending,dead,retrying}_count`, `fudia_outbox_oldest_age_seconds`,
  `fudia_outbox_published_recent_count`, `fudia_outbox_published_after_retry_recent_count`,
  `fudia_outbox_publish_latency_{avg,max}_seconds` (ventana de 15 min, desde la
  creación de la fila hasta la confirmación del consumidor, la aceptación de
  SUNAT o la entrega del correo) y `fudia_fiscal_rejected_recent_count`.
  Sin etiquetas por empresa, local, usuario o pedido.
- **Terminación:** con SIGTERM `/health/ready` responde 503, el proceso sigue
  atendiendo `SHUTDOWN_DRAIN_SECONDS` (default 2) y luego espera hasta 7 s a las
  peticiones en curso. Con la gracia de 10 s de Cloud Run no superar 3 s de drenaje.

## Alertas

### FudiaTargetDown

También cubre `FudiaProbeFailed` (sonda externa). **P0.**

- Comprobar `curl -fsS https://<api>/health/live` y `/health/ready`.
- Cloud Run: estado de la revisión activa, reinicios, errores de arranque
  (`database_unavailable`, `configuration_unavailable`) en los logs.
- Si solo falla el scrape: ¿cambió `FUDIA_OPERATIONS_KEY` sin actualizar Prometheus?
- Rollback: volver el tráfico a la revisión anterior si coincide con un despliegue.
- Notificar: guardia + infraestructura + soporte (plantilla) si dura más de 5 min.
- Cerrar cuando la sonda y el scrape lleven 30 min en verde.

### FudiaNotReady

**P1.** Una instancia reporta `fudia_ready=0` con la base disponible: terminación
que no avanza. Revisar logs `api_draining`, `api_shutdown_incomplete`; si persiste,
reiniciar la instancia (nueva revisión sin cambios). Valores altos de
`SHUTDOWN_DRAIN_SECONDS` prolongan este estado.

### FudiaDatabaseUnreachable

**P0.** Seguir «Ante DB caída» del documento 17. Además: estado de Cloud SQL
(mantenimiento, failover, CPU, conexiones), credencial y red del conector.
No aumentar conexiones sin revisar el presupuesto de réplicas. Comunicar a
restaurantes: no pueden registrar pedidos ni cobros en Fudia; anotar en papel y
registrar después. Escalar a infraestructura de inmediato.

### FudiaOperationalMetricsFailing

**P2.** La consulta de bandejas falla con la base disponible: revisar el log
`operational_metrics_failed` (`sql_state`); suele ser una migración no aplicada
(p. ej. 000166) o un tiempo de espera. Mientras tanto, las alertas de bandejas,
comprobantes y delivery no disparan: revisar a mano `/internal/operations/reconciliation`.

### FudiaAPIErrors

**P1.** Agrupar los 5xx por `route` en `fudia_http_requests_total`; buscar
`api_error` por `request_id` y `error_code`/`sql_state`. Si coincide con un
despliegue, rollback de imagen. Si es una dependencia (SUNAT, Concierge), aislarla.

### FudiaAPILatency

**P2.** Identificar la ruta con `fudia_http_duration_seconds_bucket`, los logs
`http_request_slow` y, con trazas activas, el span de base más lento. Revisar
`FudiaPoolSaturated` antes de cambiar índices o conexiones.

### FudiaPoolSaturated

También `FudiaPoolAcquireCanceled` (**P1**: peticiones abandonadas esperando
conexión). Ver `db_pool_saturated` en logs y
`rate(fudia_db_pool_empty_acquire_wait_seconds_total[5m])`. Buscar consultas
largas en Cloud SQL (`pg_stat_activity`). Subir `DATABASE_MAX_CONNS` solo si
réplicas × conexiones cabe en el límite de la instancia.

### FudiaDatabaseDiskHigh

También `FudiaDatabaseDiskCritical` (**P1** sobre 90 %). Métrica
`cloudsql.googleapis.com/database/disk/utilization` (Managed Prometheus:
`cloudsql_googleapis_com:database_disk_utilization`). Revisar crecimiento por
tabla, WAL y backups en disco; activar el aumento automático de almacenamiento o
ampliar el disco (infraestructura). No borrar datos del negocio.

### FudiaOutboxStalled

También `FudiaOutboxRetrying` y `FudiaOutboxPublishSlow`. **P1.** Seguir
«Ante avisos estancados» del documento 17: consumidor Concierge, lease y backoff.
Reanudar conserva IDs y deduplicación. Comunicar a restaurantes con delivery o
recojo si los clientes no reciben avisos.

### FudiaOutboxExhausted

**P1.** Nuevos avisos agotaron sus intentos en la última hora. Listar con
`/internal/operations/reconciliation` (`customer_notice_exhausted`,
`delivery_message_exhausted`). No reenviar avisos caducados sin revisar si aún
corresponde informar al cliente. El contador total no vuelve a cero: la regla
mira solo los agotados nuevos.

### FudiaFiscalDocumentsExhausted

**P1.** Seguir «Ante error fiscal» del documento 17: consultar el mismo
documento y su XML/CDR, revisar credenciales y respuesta del proveedor, y usar
`POST /v1/admin/fiscal-documents/{id}/retry` (concede otro presupuesto de 12
intentos). Nunca emitir otro correlativo para resolver un timeout. Informar al
responsable fiscal si se acerca el plazo legal de envío.

### FudiaFiscalBacklog

También `FudiaFiscalFailing` (**P2**). Emisión detenida: logs del trabajo
`fiscal_document` por `correlation_id` (id del comprobante) y `fiscal_sweep`.
Comprobar estado de SUNAT/OSE y certificados digitales. Un lease abandonado se
recupera en 5 min. Comunicar a restaurantes: pueden seguir cobrando; las boletas
se enviarán al recuperarse.

### FudiaFiscalRejected

**P2.** Rechazo de SUNAT: no se corrige con reintentos. El responsable fiscal
decide corrección de datos o nota de crédito; soporte informa al restaurante.

### FudiaDeliveryStalled

**P1.** Despachos `searching`/`accepted` sin cambios hace más de 10 min
(`delivery_stalled` en conciliación). Revisar el barrido (`delivery_sweep`,
`delivery_dispatch` por id de pedido), el panel de centrales y el avance de la
cascada. Reintento manual: `POST /v1/admin/orders/{id}/delivery-dispatch/retry`
(administrador de plataforma). Avisar al restaurante para coordinar por teléfono.

### FudiaDetectedPaymentsAwaitingReview

**P2.** La asociación Yape/Plin es opcional. Seguir «Ante una asociación
incierta de Fudia Pay» del documento 17. Nunca asociar por coincidencia de monto.

### FudiaMailingDead

También `FudiaMailingBacklog` y `FudiaMailingAlertsUnconfigured`. **P2.** Revisar
`GET /v1/platform/mailing/messages` (agotados), transporte y credenciales del
proveedor (`docs/18_MAILING.md`), y `MAILING_OPS_RECIPIENTS`. El correo es de
mejor esfuerzo: no bloquea altas ni operación.

### FudiaBackupFailed

También `FudiaBackupTooOld` (sin backup correcto en 26 h). **P1.** Revisar
Cloud SQL → Backups, el error del último intento, espacio y ventana de
mantenimiento; lanzar un backup bajo demanda. Mientras no haya backup reciente,
no ejecutar migraciones ni despliegues con cambios de esquema.

### FudiaBackupMissing

**P2.** Fuente de las métricas `fudia_backup_last_success_timestamp_seconds` y
`fudia_backup_last_run_failed` (etiqueta `database_id`): **pendiente en
infraestructura**. Cloud SQL no publica la antigüedad del último backup como
métrica de Cloud Monitoring; se propone un Cloud Run Job programado que consulte
`gcloud sql backups list --instance=<instancia> --limit=1` y publique ambas
métricas (Pushgateway o métrica personalizada leída por Managed Prometheus).
Mientras no exista, esta alerta recuerda que los backups no se verifican.

### FudiaCertificateExpiring

También `FudiaCertificateExpiringCritical` (**P1** a 3 días). Requiere el job
`fudia-blackbox` (blackbox_exporter, módulo `http_2xx` sobre la URL pública).
Con certificados administrados de Google, revisar el estado del mapeo de
dominio y los registros DNS; con certificado propio, renovarlo e instalarlo.

## Revisiones de pedido y edición concurrente (2026-12-12)

Aplicar migraciones 190–192 antes de publicar el API compatible, luego frontend.
`orders.revision` se asigna/incrementa en PostgreSQL; OpenAPI lo expone como
`Order.version`, cadena decimal. El sobre de la fuente Firestore conserva su
revisión independiente. Una respuesta HTTP atrasada no debe sustituir un pedido
de mayor versión. La edición con `expectedVersion` obsoleta devuelve
`409 order_changed` bajo el bloqueo existente, sin reemplazar líneas. El campo
es opcional para clientes antiguos y no altera su hash idempotente cuando se omite.

Rollback: publicar primero frontend y API que no lean `orders.revision`; después
retirar 191 si corresponde. Su down elimina solo columna y trigger de revisión,
sin eliminar pedidos, líneas ni pagos. Al reaplicar se asignan revisiones nuevas;
no mantener clientes nuevos activos mientras se retira esa columna. El ensayo
transaccional local comparó todos los campos de negocio antes/después del down/up
y finalizó en ROLLBACK. Evidencia y límites de aceptación:
`../../docs/12_REALTIME_ACCEPTANCE.md`. Ningún rollback habilita SSE ni polling.


## Entrega de proyecciones después de Cloud Tasks (2026-12-12)

La migración 192 conserva `dirty_since` y `dirty_revision` en cada fuente activa.
La aceptación de Tasks no borra esa marca: solo un commit Firestore confirmado
permite el ACK, condicionado a la revisión observada. Una revisión anterior no
puede ocultar una mutación nueva. Una revocación de acceso confirmada vence la
fuente, evitando alertar por un suscriptor que ya no está autorizado.

`fudia_live_projection_pending_count` y
`fudia_live_projection_oldest_age_seconds` distinguen este tramo de la bandeja
`async_signals`. La condición `live_projection_stalled` alerta por más de 120 s,
aunque Tasks haya aceptado y retirado la señal. El Scheduler existente
`POST /internal/live/reconcile` reencola hasta 100 fuentes con una espera
persistida de 60 s entre reparaciones. No añade polling ni relecturas del cliente.

Ante la alerta, revisar IAM de Firestore, respuestas de `/internal/live/publish`
y edad de fuentes sin publicar. Restaurar el publicador y usar el reconcile
protegido existente; no borrar bandejas para ocultar el atraso. El ensayo local
inyectó 180 s después del ACK de Tasks y verificó reparación y render sin GET.

Rollback de 192: retirar primero el API que usa estos campos y después ejecutar
su down. Elimina diagnóstico, índices y funciones de reparación, conserva
fuentes/payloads, pedidos y pagos. Down/up transaccional aprobado terminando en
ROLLBACK. Conservar 190/191 si el código activo todavía las necesita.
