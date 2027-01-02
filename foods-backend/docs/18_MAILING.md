# Correo de la plataforma

Funcionalidad global de envío de correo con tipos catálogo, switch por tipo y
bandeja de salida con reintentos. La activación y recuperación de cuentas
usan esta misma bandeja.

## Catálogo y switches

| Tipo | Etiqueta | Qué envía hoy |
| --- | --- | --- |
| `signup` | Registro de usuario | Enlace de activación para un nuevo acceso de Personal y roles o de Plataforma. El alta manual de personal conserva su bienvenida. |
| `password_recovery` | Recuperación de contraseña | Enlace para restablecer la contraseña de una cuenta de empresa habilitada. |
| `ops_alert` | Alertas operativas | Condiciones críticas al personal configurado |

El catálogo vive en `mailing/domain`; agregar un tipo exige migración y no se
hardcodea en el frontend: la pantalla lo recibe de
`GET /v1/platform/mailing/settings` (solo administrador de plataforma) junto
con `enabled` y `transport`, que explican el estado efectivo:

- `PATCH /v1/platform/mailing/settings/{type}` activa o desactiva un tipo
  (tabla `mailing_settings`, migración `000158`).
- `MAILING_ENABLED=false` (entorno) es el **kill-switch global**: anula todos
  los switches y hace que `Send` se salte en silencio, sin encolar. Sirve para
  silenciar la plataforma sin tocar la base.
- Sin transporte configurado tampoco se encola: un correo inalcanzable no
  debe quedarse pendiente para siempre.

`GET /v1/platform/mailing/messages` pagina la bandeja
(pendiente/entregado/agotado) para verificar la entrega; el estado usa las
mismas etiquetas suaves del sistema visual (`Status`).

## Bandeja de salida

`mailing_messages` sigue el patrón de las bandejas existentes: el caso de uso
solo encola (sin red dentro de transacciones de negocio), el barrido reclama
con `FOR UPDATE SKIP LOCKED` y lease de dos minutos, entrega y marca; un fallo
agenda reintento con backoff exponencial (1→30 min con jitter) y tras 5
intentos el mensaje pasa a `dead` para revisión.

Fencing (migración `000164`, 2026-11-29): el reclamo **consume el intento**
(`attempts+1`) y genera un `processing_token` con `gen_random_uuid()`. Solo
quien conserva ese token marca entregado, fallido o libera el mensaje; un
despachador antiguo recibe `ErrLeaseLost` y no escribe. Un despachador que cae
a mitad del envío gasta su intento: al vencer la concesión otro lo retoma y,
agotados los 5, el siguiente reclamo lo pasa a `dead` en vez de reintentarlo
para siempre. Si en una tanda ya pasó media concesión, los mensajes aún no
enviados se liberan devolviendo su intento. Los logs no incluyen el
destinatario ni el texto del error del proveedor (solo tipo, id técnico,
intentos y clase de error); `last_error` guarda hasta 300 caracteres para la
pantalla de Plataforma.

`Enqueue` y la consulta del switch usan la transacción del llamador cuando el
contexto la trae. La bienvenida de registro se encola **en la transacción del
alta del usuario**, junto con su auditoría (`user.created`/`user.updated`): un
rollback no deja correo ni auditoría, y un commit nunca pierde ninguno. El
envío sigue siendo asíncrono; kill-switch, switch apagado o correo mal formado
solo omiten la bienvenida. Un fallo de la base al encolar o auditar sí falla el
guardado con `user_unavailable`, porque la transacción ya no puede confirmarse.

## Activación y recuperación por enlace

En Personal y roles y en Plataforma, el alta por correo reserva el acceso y
encola una invitación que vence en 24 horas. La persona abre el enlace, define
su contraseña e inicia sesión. Si el correo de activación está apagado, el
alta por correo se revierte y la interfaz permite elegir contraseña manual.

`POST /v1/auth/password-links` responde de forma genérica para correos con
y sin cuenta. Para una cuenta pendiente emite una nueva invitación y para
una cuenta habilitada emite un enlace de recuperación de una hora. Si un
correo tiene cuentas en varias empresas, cada mensaje identifica la empresa
correspondiente. Se aplica un límite por dirección y correo, y el enlace
vigente solo se reemplaza después de dos minutos. El restablecimiento público
corresponde a cuentas de empresa.

El enlace viaja en el fragmento de la URL de la aplicación. Abrirlo solo
muestra el formulario. El POST de confirmación exige un token vigente,
guarda la contraseña, invalida el enlace, revoca sesiones y audita el cambio
en una transacción. PostgreSQL conserva el hash del token y cualquier cambio
de correo, contraseña o estado de acceso invalida el enlace pendiente. El
texto que contiene el enlace queda cifrado en la bandeja hasta el despacho.

## Transportes

| Modo | Uso | Configuración |
| --- | --- | --- |
| `smtp` | Local con MailHog y autoalojado | `MAILING_SMTP_HOST/PORT/USERNAME/PASSWORD/FROM` |
| `cloudflare` | Cloudflare Email Sending desde Cloud Run | `MAILING_CLOUDFLARE_ACCOUNT_ID`, `MAILING_CLOUDFLARE_SENDER`, `MAILING_CLOUDFLARE_API_TOKEN` |
| `http` | API compatible con Brevo desde Cloud Run | `MAILING_HTTP_URL/KEY/SENDER` |

Para enlaces, configurar además `MAILING_APP_URL` con el origen público del
admin web y `MAILING_LINK_MASTER_KEY` con una clave base64 de 32 bytes. Para
rotar la clave usar `MAILING_LINK_KEY_VERSION` y `MAILING_LINK_PREVIOUS_KEYS`.
Solo desarrollo local admite un origen HTTP de loopback.

### Cloudflare Email Sending

1. Dar de alta el dominio en Compute → Email Service → Email Sending. Cloudflare
   publica los registros de envío en el DNS del dominio. Crear un token limitado
   a la cuenta remitente con el permiso `Email Sending: Edit`.
   [Configuración de Cloudflare](https://developers.cloudflare.com/email-service/get-started/send-emails/)
2. En el entorno del workflow de Cloud Run, activar `GCP_MAILING_ENABLED=true`
   y seleccionar `GCP_MAILING_TRANSPORT=cloudflare`. Indicar el ID de cuenta
   en `GCP_MAILING_CLOUDFLARE_ACCOUNT_ID`, la dirección de envío en
   `GCP_MAILING_CLOUDFLARE_SENDER` y el origen del admin en
   `GCP_MAILING_APP_URL`.
3. Agregar referencias versionadas para `MAILING_CLOUDFLARE_API_TOKEN` y
   `MAILING_LINK_MASTER_KEY` en `GCP_BACKEND_SECRETS` y conceder acceso a la
   identidad del backend.
4. Registrar una cuenta de prueba autorizada, confirmar que el correo llega y
   que el enlace permite iniciar sesión. Plataforma → Correos registra la
   aceptación de la API. El registro de actividad de Cloudflare muestra el
   resultado final de entrega. Los rechazos permanentes se cierran en la
   bandeja y los errores transitorios conservan el reintento.
   [Respuestas de la API](https://developers.cloudflare.com/email-service/api/send-emails/rest-api/#response)

Workers Free admite destinos verificados en la cuenta. Workers Paid permite
enviar a usuarios externos y aplica una cuota diaria por cuenta, que aumenta
según el historial de envío. [Límites de Cloudflare](https://developers.cloudflare.com/email-service/platform/limits/)

### API compatible con Brevo

Autenticar el dominio remitente con Brevo y publicar en Cloudflare DNS los
registros que indique. Los CNAME de DKIM usan solo DNS y requieren desactivar
el aplanamiento de esos registros. [Autenticación del dominio](https://help.brevo.com/hc/en-us/articles/35337929909778-Set-up-your-domain-in-Brevo)

En Cloud Run, activar `GCP_MAILING_ENABLED` y usar `GCP_MAILING_TRANSPORT=http`
(valor predeterminado). Configurar `GCP_MAILING_HTTP_SENDER=acceso@fudia-os.com`
y `GCP_MAILING_APP_URL` con el origen del admin. Dar de alta el remitente
**FudIA <acceso@fudia-os.com>** una vez autenticado el dominio en Brevo.
`GCP_MAILING_HTTP_URL` usa el endpoint transaccional de Brevo por defecto.
Agregar `MAILING_HTTP_KEY` y `MAILING_LINK_MASTER_KEY` a `GCP_BACKEND_SECRETS`
como referencias versionadas. Para el transporte HTTP se usa una clave de la
pestaña «Claves API y MCP» de Brevo.

En el despliegue con un servicio separado de proyecciones, el API encola los
mensajes y Cloud Scheduler llama a la reconciliación de ese servicio para
despacharlos. Ambos reciben la configuración de correo y las mismas referencias
versionadas bajo la identidad de ejecución del backend.

Prueba local con buzón desechable:

```
docker run -d --name mailhog -p 1025:1025 -p 8025:8025 mailhog/mailhog
# .env: MAILING_ENABLED=true, MAILING_TRANSPORT=smtp, MAILING_SMTP_HOST=localhost, MAILING_SMTP_PORT=1025
# Añadir MAILING_APP_URL=http://localhost:5175 y MAILING_LINK_MASTER_KEY.
# Crear un integrante con acceso en Personal y roles; ver el correo en http://localhost:8025
```

## Alertas operativas

`mailing/application.Alerts` evalúa cada `MAILING_ALERT_MINUTES` (default 5)
las condiciones respaldadas en la base, alineadas con
`operations/alerts.rules.yml`:

- eventos agotados o bandeja estancada (> 300 s), incluida la cola fiscal;
- comprobantes fiscales agotados o emisión detenida;
- pool PostgreSQL sobre 90 % de su límite.

Las reglas de tasa 5xx y latencia p95 viven en métricas de proceso y quedan
para un collector futuro; este evaluador no las duplica. Los destinatarios
vienen de `MAILING_OPS_RECIPIENTS` (nunca del repositorio ni del llamador).

Estado compartido (migración `000164`): `mailing_alert_states` guarda por
condición `open`/`resolved` y la última notificación. Cada condición se evalúa
en una transacción que bloquea su fila, cambia el estado y encola el correo:
réplicas y reinicios deciden un solo aviso por ventana de silencio (30 min).
Cuando la condición deja de cumplirse se envía **una** notificación de
resolución («Fudia · Resuelta: …»); si reaparece es una apertura nueva. Un
correo que no logra encolar revierte el cambio de estado y se reintenta en la
siguiente pasada. La primera evaluación corre al arrancar.

Configuración incompleta: con `MAILING_ENABLED` apagado, sin transporte o sin
destinatarios el evaluador no falla en silencio: registra una sola vez
`mailing_alerts_unconfigured` con el motivo (`mailing_disabled`,
`transport_unavailable`, `no_recipients`), no toca el estado (las condiciones
abiertas se avisan al configurarlo) y `GET /internal/operations/metrics`
expone `fudia_mailing_alerts_unconfigured 1`.

## Retención y reencolado manual

Un trabajo horario (`internal/platform/maintenance`, arrancado en `cmd/api`)
borra en lotes de 500 filas, hasta 20 lotes por tabla y pasada, con
`FOR UPDATE SKIP LOCKED`:

| Variable | Default | Filas |
| --- | --- | --- |
| `FUDIA_RETENTION_NOTICE_DAYS` | 90 | `customer_notices` y `delivery_partner_messages` despachados, o agotados (5 intentos o ventana de 2 h) sin concesión viva |
| `FUDIA_RETENTION_MAIL_DAYS` | 90 | `mailing_messages` `delivered`/`dead` |
| `FUDIA_RETENTION_OPERATION_DAYS` | 180 | `operation_requests` completadas |

`0` desactiva cada grupo. Nunca borra pendientes vigentes ni filas en
concesión ni solicitudes sin completar. La retención del diario idempotente
debe superar la ventana de reintento de los clientes (el diario del admin web
conserva un intento incierto 15 minutos; se aplica un piso de 1 día) y lo que
el negocio necesite para reconstruir respuestas de documentos; ajustarla a la
baja solo con esa revisión. La migración `000165` agrega los índices parciales
de borrado.

`POST /internal/operations/reconciliation/requeue` (clave
`FUDIA_OPERATIONS_KEY`) reencola elementos agotados: `customer_notice`,
`delivery_message` (solo dentro de su ventana de 2 h: un aviso caducado no se
reenvía) y `mailing` (`dead`). Es vista previa por defecto; con
`"dryRun":false` exige `operator` (o cabecera `X-Fudia-Operator`), una
etiqueta sin correo ni datos personales, admite `ticket` corto, acepta hasta 50
elementos y escribe la fila de `operation_repairs` con los intentos previos en
la misma transacción. Los comprobantes fiscales no se reencolan aquí: usan
`POST /v1/admin/fiscal-documents/{id}/retry`, que conserva serie y número.

## Extremos y límites conocidos

- La activación usa el asunto «Bienvenido a FudIA» (botón «Crear mi contraseña»)
  con fotografía editorial de restaurante (`restaurant-ambiance.jpg`), resumen de
  capacidades y saludo cálido; la recuperación usa «Recupera tu acceso a FudIA»
  (botón «Restablecer contraseña») con cabecera de seguridad de alto contraste y
  garantías de protección de sesión. Ambos comparten la plantilla HTML de marca
  con barra superior blanca, logotipo oficial de `fudia-os.com`, paleta Dinely y
  respaldo en texto plano UTF-8 para Brevo y Cloudflare; omiten el saludo
  personal si el nombre está vacío o corresponde a una etiqueta genérica del
  equipo de FudIA. Los demás envíos y el transporte SMTP usan texto plano UTF-8.
- `docs/17` mantiene la trazabilidad del endurecimiento: la entrega real a
  destinatarios externos sigue requiriendo credenciales del proveedor elegido.
