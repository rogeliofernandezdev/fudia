# VM dedicada del chatbot: migración activa en gcp-dev

Fecha: 2026-12-15, America/Lima. Solicitud expresa del usuario: migrar el chatbot
a una VM dedicada y usar SSE directo para el chat web. El usuario confirmó que
aún no tiene dominio y autorizó aceptar las condiciones de Let's Encrypt para
emitir el certificado sobre la IP fija. `fudia-os.chat` es una opción futura;
no se compró ni se configuró como dominio propio.

## Estado y alcance real

**Migración del chatbot a la VM completada y sirviendo tráfico en `gcp-dev`.**
El tráfico HTTP de `fudia-concierge-dev` y `fudia-concierge-tasks-dev` pasa por
revisiones del proxy finito `fudia-chat-edge` que reenvían a la VM; el frontend
`fudia-web-dev` usa la imagen con SSE directo contra la IP pública de la VM.
Cloud Tasks sigue siendo la cola durable y el backend Go sigue siendo la fuente
de verdad. PostgreSQL y Redis de `fudia-data-dev` no se modificaron; el Redis
propio de la VM (`fudia-chat-dev`) recibió una copia verificada de las claves
`fudia:concierge:` y `fudia:web:`.

La excepción SSE aplica **exclusivamente al chatbot**. Caja, cocina, salón,
pedidos, notificaciones y demás módulos conservan Firestore como único canal, sin
sondeo ni respaldo SSE. La VM de PostgreSQL/Redis anterior continúa intacta.

Repositorio revisado: rama `feature/change-layout`, HEAD `440d5fc7`. Los cambios
locales anteriores del usuario en Concierge y frontend se conservaron; algunos
cambios de flujo de pedido siguen sin commit ni push. La configuración
`gcp/chat-vm/config.json` quedó con `"active": true`: los próximos despliegues
de Concierge que haga CI usarán la VM y los del frontend incluirán el origen SSE
de la VM. Esta integración de CI se validó por partes con la identidad de
despliegue (metadatos, SSH por IAP/OS Login, actualizador root y etiquetas),
sin hacer commit ni push.

## Recursos creados

Configuración no secreta: [`gcp/chat-vm/config.json`](../gcp/chat-vm/config.json).

| Recurso | Configuración efectiva |
| --- | --- |
| Proyecto | `project-fb804674-13ae-4b1f-b63` |
| Identidad operadora | Cuenta Fudia ya autenticada en gcloud |
| VM | `fudia-chat-dev`, ID `3242635053792792120` |
| Zona y tamaño | `us-central1-a`, `e2-small`, 2 GiB, CPU compartida |
| Sistema | Ubuntu 24.04 LTS, imagen `ubuntu-2404-noble-amd64-v20261210` |
| Disco | 20 GB `pd-balanced`, conservado al eliminar la VM |
| VPC y subred | `fudia-dev` / `fudia-chat-dev`, `10.60.3.0/28` |
| IP interna reservada | `10.60.3.2` |
| IPv4 pública reservada | `34.55.195.18`, recurso `fudia-chat-dev-public` |
| Cuenta runtime | `fudia-chat-vm-dev@project-fb804674-13ae-4b1f-b63.iam.gserviceaccount.com` |
| Cuenta edge | `fudia-chat-edge-dev@project-fb804674-13ae-4b1f-b63.iam.gserviceaccount.com` |
| Secreto propio | `chat-vm-runtime-fudia-dev:1`, contraseña Redis generada en la VM |
| Backups propios | `gs://fudia-chat-backups-dev-64178523363` |
| Imagen final Concierge | `fudia-concierge:vm-sse-20261215-2`, digest `sha256:9038c68b02f2c6f49e3416add446143cdb79eb5dfbc23a5967887d2c9f308aea` |
| Imagen final frontend | `fudia-web:vm-sse-20261215-2` |
| Imagen edge | `fudia-chat-edge:20261215-2` |

[VM en consola](https://console.cloud.google.com/compute/instancesDetail/zones/us-central1-a/instances/fudia-chat-dev?project=project-fb804674-13ae-4b1f-b63).
[Comprobación pública](https://34.55.195.18/health/edge) devuelve el `/ready`
real del chatbot (`status: ready`, `liveChannel: true`).

## Tráfico y revisiones activas

| Servicio Cloud Run | Revisión activa | Tráfico | Función |
| --- | --- | --- | --- |
| `fudia-concierge-dev` | `fudia-concierge-dev-00095-wic` (tag `vm-forward`) | 100 % | Proxy finito hacia la VM; reenvía webhook, web-chat y WhatsApp interno |
| `fudia-concierge-tasks-dev` | `fudia-concierge-tasks-dev-00016-xeq` (tag `vm-forward`) | 100 % | Proxy finito con puente OIDC para tareas existentes y reconciliación |
| `fudia-web-dev` | `fudia-web-dev-00424-ham` (tag `vm-sse`) | 100 % | Frontend con SSE directo a la VM y CSP `connect-src` exacto |
| `fudia-api-dev` | `fudia-api-dev-00296-soc` | 100 % | Sin cambios; backend Go |

Revisiones anteriores conservadas para reversión:

- `fudia-concierge-dev-00091-buf` (tags `candidate`, `deployed`; tráfico 0 %).
- `fudia-concierge-tasks-dev-00013-buv` (tags `candidate`, `deployed`; tráfico 0 %).
- `fudia-web-dev-00421-dof` (tags `candidate`, `deployed`; tráfico 0 %).
- `fudia-concierge-dev-chatvm-edge-20261215` (tag `vm-maintenance`): revisión
  edge en modo mantenimiento, devuelve 503 con `Retry-After`; sirve para una
  ventana de mantenimiento controlada.

Las colas `fudia-events-dev` y `fudia-live-dev` quedaron `RUNNING`; el job
`fudia-concierge-reconcile-dev` quedó `ENABLED`. El proxy edge no expone SSE:
las rutas `/api/chat/live/*` devuelven 404 y el navegador conecta directo a la
VM. El puente de tareas reemplaza la credencial entrante por un token OIDC de
`fudia-chat-edge-dev` con audiencia `https://34.55.195.18`; la VM verifica
firma, audiencia y correo exacto. Las tareas nuevas creadas por la VM usan la
misma identidad `fudia-chat-edge-dev` (con `actAs` del SA de la VM sobre ese
SA) y apuntan directo a la VM.

## Transporte SSE del chatbot

- Tickets de un uso, TTL de 60 s, almacenados solo por hash; el control usa un
  token separado también hasheado. La capability y el visitante se revalidan
  contra Redis antes de abrir o controlar el flujo.
- Límites: 2 conexiones por sesión, 200 globales, 32 frames por cola local,
  4 MiB de stream, 64 eventos y 4 MiB por evento; un cliente lento se cierra sin
  bloquear a los demás. Los límites de admisión se evalúan atómicamente en Lua.
- Entrega completa de DTO por fuente (`state`, `menu`, `tracking`) en un stream
  Redis capado con recuperación por snapshot y `Last-Event-ID` ligado al `uid`.
  Un solo `SUBSCRIBE`/`PUBSUB` por proceso; `idle` y `suspended` cierran por
  inactividad o pestaña oculta sin sondeo HTTP. Heartbeat cada 30 s.
- CORS y CSP exactos para los orígenes del chat (`WEB_CHAT_URL`,
  `SSE_ALLOWED_ORIGINS`); el navegador usa `credentials: omit`, bearer de un uso
  y `Last-Event-ID`; no se permite stream a través del BFF.
- La interfaz comparte una sola conexión por QR/pestaña entre conversación,
  carta y seguimiento; las escrituras siguen por HTTP al BFF. No hay polling ni
  respaldo Firestore para el chat.

Variables relevantes en `/opt/fudia-chat/application.json` (solo referencias,
sin valores secretos): `LIVE_TRANSPORT=sse`, `SSE_ENABLED=true`,
`SSE_PUBLIC_URL=https://34.55.195.18`, `SSE_ALLOWED_ORIGINS` con el frontend
principal y el tag de prueba, `CLOUD_TASKS_TARGET=https://34.55.195.18`,
`CLOUD_TASKS_QUEUE=…/queues/fudia-events-dev`,
`CLOUD_TASKS_IDENTITY=fudia-chat-edge-dev@project-fb804674-13ae-4b1f-b63.iam.gserviceaccount.com`.

## Aislamiento y secretos

- Secure Boot, vTPM e integrity monitoring habilitados.
- OS Login y bloqueo de claves SSH del proyecto. SSH ingress solo desde IAP
  `35.235.240.0/20`, dirigido al tag exclusivo de la VM. Las conexiones
  operativas usan OS Login; las claves de servicio se gestionan por OS Login con
  caducidad y no se versionó ninguna clave privada.
- `PasswordAuthentication`, `KbdInteractiveAuthentication` y `PermitRootLogin`
  desactivados. Solo 80 y 443 públicos. Redis publica exclusivamente
  `127.0.0.1:6379`; FastAPI escucha en `127.0.0.1:8010`. Los puertos del agente
  de métricas están bloqueados por firewall aunque el agente escuche en el host.
- La cuenta runtime de la VM tiene Log Writer, Metric Writer, el rol propio
  `fudiaChatInference` (solo `aiplatform.endpoints.predict` y
  `serviceusage.services.use`), lectura de Artifact Registry en el repositorio,
  Object Creator/Viewer solo en su bucket, Accessor/Version Adder solo en su
  secreto Redis y en los secretos referenciados de WhatsApp/integración, y
  `iam.serviceAccounts.actAs` (`fudiaChatTaskIdentity`) solo sobre
  `fudia-tasks-dev` (histórico) y `fudia-chat-edge-dev`. No tiene acceso a
  PostgreSQL, Firestore, Gemini admin, firma de identidades ni claves JSON.
- La cuenta `fudia-chat-edge-dev` no tiene roles de proyecto amplios; solo
  ejecuta el proxy finito y obtiene tokens OIDC propios para la VM.
- La cuenta de despliegue `fudia-github-deploy` conserva sus roles de CI y suma
  permisos mínimos para la VM: rol de proyecto `fudiaChatVmDeployProject`
  (`compute.projects.get`, `compute.zoneOperations.get`),
  `roles/iap.tunnelResourceAccessor`, y sobre la instancia exclusivamente
  `fudiaChatVmDeploy` (`get`, `setMetadata`, `setLabels`) y
  `roles/compute.osAdminLogin`; `roles/iam.serviceAccountUser` sobre la cuenta
  runtime de la VM. No se le otorgó administración general de Compute.
- El helper usa ADC de metadata y mantiene tokens en memoria. El secreto Redis
  se recupera por versión numérica; un 403 no genera otra contraseña. Redis
  recibe un hash ACL en `/run/fudia-chat/redis.conf`, no el texto de la
  contraseña. Datos en disco cifrado administrado por GCE.
- Nginx no registra URL, query string, Authorization ni contenido de chats.
  Logs Docker: máximo tres archivos de 10 MB; journal: 100 MB persistentes y
  50 MB temporales. Certbot conserva su rotación de logs.

## Servicios y TLS

`bootstrap.sh` instala Nginx, Docker/Compose, Redis 7.2 y el agente oficial de
Google. Redis queda fijado por digest en `/opt/fudia-chat/redis-image`.
`fudia-chat-data.service` materializa su configuración en tmpfs y arranca
Compose tras cada arranque; el contenedor usa UID 999, filesystem de solo
lectura, sin capacidades, `no-new-privileges`, máximo 640 MiB y 0,5 CPU. Redis:
`maxmemory 384mb`, `noeviction`, AOF `everysec` y snapshots.

`fudia-chat-app.service` ejecuta la imagen Python por digest con usuario no root,
filesystem raíz de solo lectura, sin capacidades, `no-new-privileges`, 768 MiB,
1 CPU, 128 PID y `/tmp` tmpfs de 32 MiB. Expone únicamente `127.0.0.1:8010`;
`docker` se mantiene con credenciales solo en tmpfs `/run/fudia-chat`.

Nginx devuelve 404 a `/metrics`, `/docs` y `/openapi.json`; HTTP redirige 308 a
HTTPS excepto el challenge ACME. `/health/edge` hace proxy a `/ready` de la
aplicación. `/api/chat/live/events` tiene `proxy_buffering off`, cache y gzip
desactivados, timeout de lectura de 90 s y límite de conexiones; las rutas
aplicativas permitidas usan rate limit y timeout de 600 s. `/webhook` reenvía a
la VM sin autenticar mediante la clave de integración (valida firma Meta).
`/internal/tasks/*` solo se alcanza a través del proxy edge de Cloud Run, que
valida la identidad OIDC del lado de la VM.

Certbot **5.11.0**, instalado en un virtualenv propio, emitió un certificado
Let's Encrypt con SAN de IP. Certificado observado:

- Emisor: `Let's Encrypt YE2`.
- Inicio: 2026-12-15 11:28:34 UTC.
- Vencimiento: 2026-12-22 03:28:33 UTC, equivalente a 2026-12-21 22:28:33 Lima.
- `fudia-chat-cert-renew.timer` revisa cada cuatro horas con desfase aleatorio
  de hasta quince minutos. El deploy hook valida y recarga Nginx.
- El primer ensayo de emisión staging pasó. El primer ensayo de renovación
  staging falló con `authorization must be pending`; la repetición acotada con
  `--no-random-sleep-on-renew` pasó, incluido el hook. El certificado confiable
  actual se conservó. La renovación productiva futura todavía no ha vencido ni
  se afirma ejecutada.

Los certificados de IP de corta duración y el modo webroot están documentados
por [Let's Encrypt](https://letsencrypt.org/2026/03/11/shorter-certs-certbot/).
Las dependencias exactas instaladas están en
`/opt/fudia-chat/certbot-requirements.lock` dentro de la VM.

## Respaldos, recuperación y observabilidad

El bucket es privado, con uniform access, prevención de acceso público,
versionado y retención mínima de siete días sin bloqueo irreversible. No se
añadió política de eliminación automática.

`fudia-chat-backup.timer` corre diariamente a las 06:15 Lima, con hasta cinco
minutos de desfase. El helper obtiene BGSAVE, sube el RDB sin sobrescribir
objetos, vuelve a descargarlo, compara SHA-256 y ejecuta `redis-check-rdb`.
La E/S se hace en streaming y la comprobación usa como máximo 256 MiB. Solo al
aprobar se actualiza el marcador `last-verified-backup`.

Se ensayó `runtime.py backup-restore` con un arranque Redis aislado, sin red,
filesystem de solo lectura y máximo 256 MiB; el ensayo actual pasó con datos
sintéticos de infraestructura. Backups verificados:
`redis/20261215T123051Z/dump.rdb` (ensayo), `redis/20261215T123413Z/dump.rdb`
(helper) y `redis/20261215T150045Z/dump.rdb` (**datos migrados**, 523 claves
verificadas). El marcador local quedó en `20261215T150045Z` y el watchdog pasó.

La migración de datos usó `migrate-redis.py`: exporta solo prefijos
`fudia:concierge:` y `fudia:web:` con `DUMP` + vencimiento absoluto, rechaza
locks, leases y pendientes activos, limita el archivo a 64 MiB y nunca imprime
payloads. En el corte se exportaron **523 claves** (522 strings + 1 stream,
129 581 bytes serializados, 0 locks, 0 leases HTTP, 0 pendientes de stream),
se importaron en la VM con `RESTORE … ABSTTL REPLACE` y se verificaron
**523/523** contra el archivo. El archivo temporal se retiró de ambas VMs.

AOF `everysec` no garantiza pérdida cero. Si se pierde toda la VM/disco, el
RPO externo inicial es hasta aproximadamente un día más el atraso del backup.
El RTO productivo y la recuperación con conversaciones reales bajo carga no
están certificados.

El agente envía métricas efectivas de CPU, memoria y disco. Se mantienen cuatro
políticas propias: CPU >70 %, memoria usada >75 % y disco usado >80 % durante
cinco minutos; y fallo del watchdog de certificado/backup/servicios. El
watchdog revisa cada hora: certificado con al menos 48 horas restantes, backup
verificado de menos de 30 horas, servicios activos y timers habilitados. Sus
errores emiten únicamente códigos técnicos sin secretos.

[Panel de la VM](https://console.cloud.google.com/monitoring/dashboards/builder/13e7b715-1202-465b-9a76-6d0ea7ad3586?project=project-fb804674-13ae-4b1f-b63).
Las políticas crean incidentes en Monitoring. **No tienen canal externo de
notificación**: hace falta acordar destinatario/canal para avisos por correo o
teléfono. No se enviaron mensajes externos.

## Reproducción y operación

Fuentes: [`gcp/chat-vm/`](../gcp/chat-vm/).

1. `provision.ps1` sin argumentos muestra el inventario deseado. `-Apply` crea
   únicamente recursos faltantes y configura bindings; no reconcilia cambios de
   tamaño/red de una VM existente.
2. El startup de GCE ejecuta `bootstrap.sh`; recupera `runtime.py` desde
   metadata no secreta. Su marcador evita repetir instalación en reinicios.
3. Después del bootstrap se copió por IAP `enable-ip-tls.sh` y se ejecutó como
   root; la autorización de términos Let's Encrypt de esta instancia ya fue
   recibida. Luego se ejecutó `harden.sh` y `monitoring.ps1` con la identidad
   operadora (token temporal en memoria, sin credenciales guardadas).
4. `verify.sh` es una comprobación manual de infraestructura (dato sintético,
   reinicio Redis, AOF, backup/restore y limpieza del dato). No ejecutarlo con
   carga real sin ventana de mantenimiento autorizada.
5. `application.py` (`materialize`/`pull`) materializa `/run/fudia-chat/application.env`
   desde referencias de Secret Manager y descarga la imagen por digest.
   `install-application.sh` instala/actualiza el servicio systemd de la app;
   `activate-nginx.sh` activa las rutas de aplicación en Nginx.
6. `/usr/local/sbin/fudia-chat-release` (`release.py`) es la puerta root de
   release: valida el digest del registro, descarga mientras la revisión previa
   sigue sirviendo, reinicia, exige `/ready` 200 y restaura automáticamente la
   imagen anterior si la candidata falla. Espera el descriptor en metadata
   `chat-release` (`image` por digest + `sha` de 40 hex) y guarda
   `application.previous.json`.
7. `deploy.mjs` de CI (`config.active: true`) construye/publica la imagen por
   SHA, escribe `chat-release`, invoca el actualizador root por IAP/OS Login y
   actualiza las etiquetas `fudia-commit`/`fudia-component` de la VM.
   `concierge-deploy.mjs` y `deploy.mjs` usan `configuration.mjs` para decidir
   este camino y el origen SSE del frontend. Los cambios de CI siguen sin
   commit ni push.
8. `edge_proxy.py` + `Dockerfile.edge` construyen el proxy finito reutilizando
   la imagen Python de Concierge por digest. No implementa SSE ni almacena
   credenciales; el puente de tareas obtiene un token OIDC de corta duración en
   memoria.
9. `probe-application.py` ejecuta una prueba sintética de 100 conexiones SSE a
   través de TLS/Nginx, valida entrega sin cruces entre sesiones y limpia sus
   propias claves. Se corrió dentro del contenedor final y devolvió 100/100,
   p50 3,32 ms, p95 5,58 ms y 0 entregas cruzadas.
10. Para un corte manual usando `migrate-redis.py`: pausar colas y scheduler,
    llevar tráfico a la revisión de mantenimiento/edge sin escritores, confirmar
    inventario sin locks/leases/pendientes, exportar en la VM de datos con
    `--side=data`, transferir por IAP con hash verificado, limpiar la base
    aislada de la VM del chat, importar con `--writers-drained --side=chat`, verificar
    con `verify`, arrancar la app y recién entonces mover tráfico y reanudar
    colas/scheduler.

El helper operativo usa ADC de metadata; no descargar ni imprimir secretos. Para
comprobar Redis autenticado usar `sudo python3 /opt/fudia-chat/runtime.py check`.
La configuración no secreta de la app está en metadata `chat-app-config`; el
archivo `/opt/fudia-chat/application.json` tiene modo 600 y solo referencias.

## Evidencia de verificación

- Pruebas de infraestructura Node: **80/80** aprobadas.
- `ruff check .` y `mypy src config` de Concierge: aprobados; `pytest -q`:
  **456 passed, 37 skipped**; pruebas de transporte SSE con Redis 7.2 local
  desechable (`FUDIA_SSE_TEST_REDIS=redis://127.0.0.1:16379/15`): **13/13**.
- Frontend: **1079** pruebas (1055 aprobadas, 24 omitidas por entorno), lint,
  typecheck y build de imágenes revisados; el build final incluye CSP hacia
  `https://34.55.195.18`.
- VM final: `/ready` 200 con `queue`, `sessionStore`, `foodsBackend` y
  `liveChannel` en true; `https://34.55.195.18/health/edge` 200.
- Prueba SSE sintética del contenedor final: 100 conexiones, 100 entregas,
  0 cruces entre sesiones, p50 3,32 ms, p95 5,58 ms.
- Prueba real con Chromium contra `https://fudia-web-dev-qm5lbpfizq-uc.a.run.app`:
  sesión y estado por el BFF; un único stream `text/event-stream` directo a
  `https://34.55.195.18`; `POST /subscriptions` 204; cero lecturas Firestore del
  chat y cero polling; mensaje respondido en ~2,5 s por SSE sin errores JS.
- Corte de datos: 523 claves exportadas/importadas/verificadas 523/523; 0
  locks/leases/pendientes; backup verificado
  `redis/20261215T150045Z/dump.rdb`; watchdog y timers activos.
- Puente OIDC edge→VM probado con tarea sintética inexistente: respuesta 204;
  la VM rechaza identidad fudia-tasks-dev tras el cambio y acepta únicamente la
  identidad configurada; tráfico Cloud Run 100 % en las revisiones nuevas;
  colas `RUNNING`; scheduler `ENABLED`.
- Actualizador root probado con la identidad de despliegue: metadata
  `chat-release`, `sudo /usr/local/sbin/fudia-chat-release` → `VM release ready`,
  y etiquetas de instancia actualizadas. Permiso temporal de impersonación de
  pruebas retirado después de validar.
- HTTPS externo validado sin excepciones de certificado; HTTP devuelve 308.
- TCP público 22, 6379, 8010, 20201 y 20202: inaccesibles en las pruebas
  externas.
- La revisión anterior de Cloud Run recibió 0 % de tráfico tras el corte; la
  VM de datos y su Redis no recibieron cambios del nuevo tráfico.

## Costos y tareas pendientes

Con 730 horas, tarifa pública sin descuentos de `e2-small` en us-central1:
aproximadamente USD 12,23/mes de cómputo, más USD 3,65/mes por IPv4 pública.
Subtotal VM+IPv4: USD 15,88/mes. **No incluye** disco, respaldos, tráfico, logs,
métricas/alertas, impuestos ni servicios existentes. No es una factura ni tope
de gasto. Fuentes: [cómputo](https://cloud.google.com/products/compute/pricing/general-purpose),
[IPv4](https://cloud.google.com/vpc/network-pricing),
[discos](https://cloud.google.com/compute/disks-image-pricing).
No se demuestra ahorro mientras siga existiendo la infraestructura previa de
Cloud Run como respaldo.

Pendientes explícitos antes de considerar producción plena:

1. Validar capacidad real de 2 GiB con carga representativa de varios
   restaurantes (el ensayo de 100 SSE es sintético y local).
2. Configurar canal externo de notificación para incidentes de Monitoring.
3. Observar una renovación productiva del certificado de IP (vence el
   2026-12-22) y su watchdog.
4. Probar el despliegue CI completo en un push real cuando se decida commitear;
   el camino y los permisos mínimos ya se validaron por partes.
5. Definir política de reversión con datos nuevos: volver tráfico a Cloud Run
   no reconcilia escrituras hechas en la VM; requiere migración inversa o
   congelar y reconciliar antes.
6. Retirar o mantener las revisiones/imágenes previas de Cloud Run y la VM de
   datos según decisión explícita; no se borró ningún recurso.
7. Alinear la documentación histórica de otros módulos que aún describe SSE
   como modo de compatibilidad; la excepción activa es solo el chatbot en
   `gcp-dev`.

## Reversión de esta preparación

El runtime anterior no se eliminó. Para reversión de emergencia sin escrituras
nuevas en la VM: pausar colas/scheduler, devolver tráfico de
`fudia-concierge-dev` a `fudia-concierge-dev-00091-buf`, de
`fudia-concierge-tasks-dev` a `fudia-concierge-tasks-dev-00013-buv` y de
`fudia-web-dev` a `fudia-web-dev-00421-dof`, y reanudar. Si ya hubo escrituras
en la VM, reconciliar primero las claves `fudia:concierge:`/`fudia:web:` de
vuelta al Redis de datos; restaurar solo tráfico no restaura esos datos.
Detener la VM conserva disco e IP; la IP reservada y el disco siguen facturando.
Eliminar VM, bucket, secretos, objetos o reservas de IP requiere otra decisión
explícita.
