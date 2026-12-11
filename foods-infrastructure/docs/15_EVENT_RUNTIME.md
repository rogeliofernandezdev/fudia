# Cloud Tasks y DTO en vivo en Firestore

Decisión del 2026-12-10 para `gcp-dev`. PostgreSQL y Redis permanecen en la
VM privada descrita en [14_DATA_VM.md](14_DATA_VM.md). Las escrituras y la
autorización definitiva siguen en foods-backend. Firestore conserva proyecciones
efímeras completas de las lecturas autorizadas, no instrucciones para releer API.

## Flujo y garantías

- Concierge guarda el inbox durable, secuencia, lease y diario de recuperación
  en Redis. Cloud Tasks despierta el mismo procesador por petición HTTP, con
  orden por conversación, fencing, reintentos e idempotencia. No se elimina el
  inbox al crear una tarea; el ACK ocurre al completar el envío persistido.
- Backend registra señales en PostgreSQL. Tras el commit encola el trabajo;
  Scheduler reconcilia señales que no llegaron a encolarse. No se mantiene una
  transacción SQL durante firmas IAM, llamadas externas o escrituras Firestore.
- Cada fuente suscrita recibe el DTO completo del endpoint autorizado. La
  proyección vuelve a validar sesión, empresa, local y permisos actuales.
  Versiones decimales en cadena y CAS impiden regresiones; payloads grandes
  usan gzip. La continuación paginada y el throttle conservan el último cambio.
- Reservas programan tareas por revisión para inicio, preaviso y vencimiento;
  tareas antiguas o duplicadas son inofensivas. Los contadores del navegador
  avanzan localmente, sin consultar cada segundo.
- Un cliente Firebase por perfil comparte sus fuentes mediante Web Locks y
  BroadcastChannel. Cerrar o congelar la pestaña principal permite el relevo.
  Los DTO se aplican directamente a la caché de consultas. Las pantallas ocultas
  posponen sus lecturas; campana y pagos conservan las alertas con sonido.
- Los grants cortos se revocan por sesión. Reglas Firestore permiten únicamente
  `get` del documento propio con grant activo y claims coincidentes. Listados
  y escrituras del navegador quedan denegados. Tokens solo en memoria.

## Configuración reproducible

Variables públicas y nombres de recursos:
[event-runtime-dev.variables.example.json](../gcp/event-runtime-dev.variables.example.json).
Sustituir únicamente el marcador de API key Firebase por la clave pública
restringida. No colocar valores de Secret Manager en estas variables.
Conservar las referencias VM, cuentas runtime, red y CA vigentes.

`gcp/event-runtime.mjs` genera el plan de APIs, colas, IAM, TTL y Scheduler.
`gcp/firebase-live-setup.ps1` configura Firebase, publica las reglas revisadas y
restringe la API key a Identity Toolkit, Secure Token y Firestore. Las reglas e
índices versionados están en `firestore/`. Verificar el resultado de las
operaciones asíncronas de TTL e índices antes de dar el cambio por finalizado.

| Recurso | Configuración |
| --- | --- |
| Cola de procesamiento | `fudia-events-dev`, 20/s, 8 concurrentes |
| Cola de proyecciones | `fudia-live-dev`, 20/s, 8 concurrentes |
| Reintentos | Sin máximo de intentos ni duración; backoff 1–60 s |
| Procesador HTTP | `fudia-concierge-tasks-dev`, mínimo 0, máximo 2 |
| Caller OIDC | `fudia-tasks-dev@project-fb804674-13ae-4b1f-b63.iam.gserviceaccount.com` |
| Reconciliación Concierge | `fudia-concierge-reconcile-dev`, cada minuto |
| Reconciliación backend | `fudia-live-reconcile-dev`, cada minuto |
| Mantenimiento backend | `fudia-live-housekeeping-dev`, minuto 17 de cada hora |

Los tres jobs usan POST `{}`, plazo de 300 s, OIDC con el caller exacto y
audiencia igual al origen del servicio destino. Backend y Concierge verifican
firma Google, expiración, audiencia y correo verificado. El servicio HTTP Tasks
admite entrada de red pública, pero sus operaciones internas exigen ese OIDC.
Ni una cookie de usuario ni un token Firebase autorizan una tarea.

## Orden del corte

1. Revisar versiones activas, backup VM y ausencia de un deploy concurrente.
   Crear las colas pausadas y publicar reglas restrictivas antes del cliente.
2. Construir imágenes inmutables. Aplicar migraciones 183–185 antes del API:
   señales durables, proyecciones/acceso y tareas programadas de reservas.
3. Desplegar y comprobar candidata API con configuración Tasks/Firestore.
   Concierge nuevo hace preflight real con la misma red, Redis y referencias.
4. Desplegar HTTP Concierge y procesador Tasks; comprobar `/live` y `/ready`.
   El desplegador pausa ambas colas, pone el pool anterior en cero y promueve
   las revisiones exactas. Solo entonces reanuda las dos colas.
5. Crear/activar los tres jobs Scheduler y desplegar frontend con
   `NEXT_PUBLIC_LIVE_TRANSPORT=firestore` integrado en el build.
6. Verificar DTO reales en Firestore, cero GET API por actualización, aislamiento
   y relevo entre pestañas. Salud HTTP y tests simulados no certifican este paso.

El despliegue entre servicios no es atómico. Un error deja colas pausadas o un
release parcial; inspeccionar las revisiones y el estado antes de continuar.
La detección de cambios compara HTTP y Tasks con el mismo SHA completado;
una candidata sola no completa el release. No ejecutar CI y un corte manual
simultáneamente.

## Recuperación

Pausar primero ambas colas y los tres jobs Scheduler si se necesita detener
entregas. Con proyecto y región explícitos:

```powershell
gcloud tasks queues pause fudia-events-dev --location us-central1 --project project-fb804674-13ae-4b1f-b63
gcloud tasks queues pause fudia-live-dev --location us-central1 --project project-fb804674-13ae-4b1f-b63
gcloud scheduler jobs pause fudia-concierge-reconcile-dev --location us-central1 --project project-fb804674-13ae-4b1f-b63
gcloud scheduler jobs pause fudia-live-reconcile-dev --location us-central1 --project project-fb804674-13ae-4b1f-b63
gcloud scheduler jobs pause fudia-live-housekeeping-dev --location us-central1 --project project-fb804674-13ae-4b1f-b63
```

Para regresar a Redis/SSE, con las colas pausadas restaurar las revisiones
anteriores compatibles de API, frontend y HTTP, usando
`gcloud run services update-traffic SERVICIO --to-revisions REVISION=100`.
Restaurar el worker anterior con
`gcloud run worker-pools update fudia-concierge-worker-dev --instances 1`.
Conservar proyecto/región en cada comando. Nunca activar el pool continuo y
Cloud Tasks simultáneamente sobre el mismo inbox. No revertir ni borrar tablas
183–185 durante recuperación; no copiar bases ni cambiar sus secretos.
La reversión completa del modo exige cambiar también las variables de CI;
de otro modo el siguiente push volvería a activar Tasks/Firestore.

No ensayar un rollback completo con conversaciones de clientes en curso.
El ensayo seguro pausa/reanuda colas y verifica retención, sin reactivar dos
consumidores. Revisar backlog, edad de tarea, respuestas 401/503, leases
vencidos, fallos de publicación y accesos denegados sin registrar tokens,
payloads de conversaciones ni URLs con capacidades.

## Evidencia de activación

La implementación y las pruebas locales no significan que GCP esté activado.
Registrar aquí las revisiones, el estado real de colas/jobs y las pruebas del
navegador después del corte. El gate de WhatsApp/Meta permanece separado:
las pruebas sintéticas de esta migración no envían mensajes a clientes.
