# Cloud Tasks y DTO en vivo en Firestore

Decisión del 2026-12-10 para `gcp-dev`. PostgreSQL y Redis permanecen en la
VM privada descrita en [14_DATA_VM.md](14_DATA_VM.md). Las escrituras y la
autorización definitiva siguen en foods-backend. Firestore conserva proyecciones
efímeras completas de las lecturas autorizadas, no instrucciones para releer API.
Nota del 2026-12-15: el chatbot migró a su VM dedicada con SSE directo; ver
[16_CHAT_VM.md](16_CHAT_VM.md). Este documento describe el resto de módulos y el
modo histórico de Concierge.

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

La recuperación conserva Firestore como único canal de pantallas (decisión del
2026-12-12). Con las colas pausadas solo se restauran revisiones compatibles
con Firestore de API, frontend y Concierge mediante
`gcloud run services update-traffic SERVICIO --to-revisions REVISION=100`.
No reactivar SSE, polling ni el worker continuo como respaldo. Conservar
proyecto/región explícitos, las tablas 183–189 y los secretos existentes.
No ejecutar consumidores duplicados sobre el mismo inbox.

No ensayar un rollback completo con conversaciones de clientes en curso.
El ensayo seguro pausa/reanuda colas y verifica retención, sin reactivar dos
consumidores. Revisar backlog, edad de tarea, respuestas 401/503, leases
vencidos, fallos de publicación y accesos denegados sin registrar tokens,
payloads de conversaciones ni URLs con capacidades.

## Evidencia de activación

Activado el 2026-12-10, America/Lima. Código `72ba8e14`,
[release foods-gcp 251 aprobado](https://github.com/rogeliofernandezdev/fudia/actions/runs/48709188038).
El job SQL terminó correctamente y una lectura posterior de PostgreSQL real
confirmó las migraciones `000183`, `000184` y `000185`.

| Servicio | Revisión promovida |
| --- | --- |
| Backend | `fudia-api-dev-00276-boy` |
| Concierge HTTP | `fudia-concierge-dev-00079-gov` |
| Procesador Tasks | `fudia-concierge-tasks-dev-00001-biq` |
| Frontend | `fudia-web-dev-00393-ziw` |
| Imágenes | `fudia-processor-dev-00031-nez` |

Ambas colas quedaron `RUNNING`; el pool anterior está Ready con
`manualInstanceCount=0`, y Tasks tiene mínimo cero y máximo dos instancias.
Los tres jobs Scheduler están `ENABLED` y registraron entrega HTTP `204`
con OIDC real. El endpoint interno del API devolvió `401` sin autenticación.
TTL de `queries` y `liveAccess` activo, payload sin índices y protección de
borrado Firestore habilitada. Las diez variables nuevas de eventos quedaron
guardadas en GitHub Environment `gcp-dev`, sin extraer sus otras variables.

Prueba final con Chromium a 390 px contra los servicios desplegados:

- Sesión pública creada por el flujo legítimo del chat de desarrollo.
- DTO completo leído desde Firestore con la identidad Firebase de ese visitante.
- Tres pestañas, un cliente activo, actualización de mensaje y respuesta por
  Cloud Tasks, **cero lecturas API** de estado/carta/seguimiento por el cambio.
- Cierre de la principal, relevo y segunda actualización en las restantes,
  también sin releer la API.
- Otro visitante legítimo recibió `403` al leer el documento del primero.
- Sin errores JavaScript. Sin pedidos, reservas, pagos ni WhatsApp externo.

Se ensayó pausa/reanudación de ambas colas sin purgar tareas ni reactivar el
worker antiguo. No se ejecutó una reversión completa del release activo.
Los dos contenedores de datos sintéticos locales fueron retirados. El gate de
WhatsApp/Meta permanece separado: esta prueba certifica el transporte de eventos
desplegado y no una entrega externa a clientes.

Ampliación de concurrencia: el release frontend `b0be0c47`
([foods-gcp 252](https://github.com/rogeliofernandezdev/fudia/actions/runs/48715281109))
corrige la competencia de la cookie de visitante durante la primera apertura
simultánea de restaurantes. La prueba real posterior aprobó dos visitantes
independientes por dos restaurantes (cuatro chats simultáneos), cuatro
identidades Firebase, respuestas aisladas, lecturas cruzadas rechazadas con
`403`, cero relecturas API por cambio y cero errores JavaScript.

Campana y toast verificados en GCP el 2026-12-11 (America/Lima), con la sesión
administrativa iniciada por el usuario en La Rosa Chorrillana, sede central:

- Dos llamados sintéticos de asistencia desde el chat público de Mesa 14.
- Cada aviso apareció en el toast superior derecho y en la campana; el contador
  pasó de tres avisos sin leer a cuatro, sin recargar la pantalla.
- Abrir el aviso navegó a Salón y lo marcó leído. Al finalizar quedaron leídos
  únicamente los dos avisos propios; los tres avisos anteriores se conservaron
  sin leer. El contador final se confirmó nuevamente en Dashboard.
- En la segunda llegada se observó Network de Chrome con el filtro `notices`:
  **0 solicitudes del feed**, mientras el aviso y el contador se actualizaban.
  Los DTO llegaron por Firestore, sin una relectura API por el evento.
- Sin errores JavaScript registrados. Se cerraron DevTools y se restauró la
  pantalla inicial; sin pedidos, reservas, pagos ni WhatsApp externo.

Esta comprobación en GCP observó campana, toast, navegación y lectura.
La ampliación local del 2026-12-11 con los componentes reales verificó los
13 tipos de aviso (14 casos con Yape y Plin separados), PCM y frecuencias del
AudioContext nativo, deduplicación, silencio y relevo entre pestañas. Solo se
simuló la visibilidad para la política de segundo plano; no certifica el
altavoz físico del usuario ni sustituye una recepción de pagos externa.
La corrección del contador actualiza Query y el DTO en memoria conjuntamente;
incluye reversión segura si llega otro aviso mientras falla una lectura.
Prueba reproducible: `foods-admin-web/tests/notice-runtime-browser.test.mjs`.

Corrección desplegada: commit `41e8e632`, revisión Cloud Run
`fudia-web-dev-00397-cid`, 100 % del tráfico. El flujo
[foods-gcp](https://github.com/rogeliofernandezdev/fudia/actions/runs/48734602651)
aprobó lint, typecheck, pruebas, build y despliegue del frontend; los demás
componentes quedaron sin cambios. La regresión local completa aprobó los 14
casos y cero errores JavaScript; sus WAV y métricas quedaron en la caché local.

Reprueba real posterior en Chrome con la sesión administrativa existente:
un nuevo llamado de asistencia desde Mesa 14 respondió `200`; la campana pasó
de dos a tres sin leer. Se abrió únicamente ese aviso y el contador quedó en
dos en las doce muestras de accesibilidad posteriores, sin rebote observado.
Se restauró «Mi restaurante», la pantalla que estaba abierta al iniciar esta
reprueba. No se marcaron los dos avisos anteriores ni se crearon pedidos,
reservas, pagos o mensajes de WhatsApp externos.


### Entrega posterior a la aceptación de Tasks (2026-12-12)

Aplicar 190–192 antes del API nuevo. La aceptación de Tasks y la publicación en
Firestore tienen métricas independientes. La migración 192 conserva la edad
pendiente en `live_read_models` hasta confirmar Firestore; el reconcile existente
recupera fuentes con más de 120 s en lotes de 100 y cooldown durable de 60 s.
Revisar `fudia_live_projection_oldest_age_seconds` y `live_projection_stalled`
aunque la bandeja de señales esté vacía. No modificar la política del navegador
ni introducir HTTP recurrente para diagnosticar el canal. Runbook y rollback:
`../../foods-backend/docs/19_RUNBOOKS.md`.
