# Correo de la plataforma

Funcionalidad global de envío de correo con tipos catálogo, switch por tipo y
bandeja de salida con reintentos. Fecha de aprobación técnica: 2026-11-29.
Alcance acordado: infraestructura + tipos `signup` (bienvenida de registro) y
`ops_alert` (alertas operativas); `password_recovery` queda registrado con su
plantilla y su switch, a la espera del flujo completo de restablecimiento
(token de un solo uso, endpoints y pantalla), que es una funcionalidad aparte.

## Catálogo y switches

| Tipo | Etiqueta | Qué envía hoy |
| --- | --- | --- |
| `signup` | Registro de usuario | Bienvenida al crear un usuario desde Usuarios y roles |
| `password_recovery` | Recuperación de contraseña | Reservado: sin flujo de reset todavía |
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
intentos el mensaje pasa a `dead` para revisión. El envío es *best effort*:
la bienvenida de registro nunca bloquea el alta del usuario (igual que la
auditoría).

## Transportes

| Modo | Uso | Configuración |
| --- | --- | --- |
| `smtp` | Local con MailHog y autoalojado | `MAILING_SMTP_HOST/PORT/USERNAME/PASSWORD/FROM` |
| `http` | **Cloud Run** (bloquea puertos SMTP salientes) | `MAILING_HTTP_URL/KEY/SENDER`, JSON compatible con Brevo |

Prueba local con buzón desechable:

```
docker run -d --name mailhog -p 1025:1025 -p 8025:8025 mailhog/mailhog
# .env: MAILING_ENABLED=true, MAILING_TRANSPORT=smtp, MAILING_SMTP_HOST=localhost, MAILING_SMTP_PORT=1025
# Crear un usuario en Usuarios y roles; ver el correo en http://localhost:8025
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
vienen de `MAILING_OPS_RECIPIENTS` (nunca del repositorio ni del llamador) y
la deduplicación es por instancia y condición con ventana de silencio de 30
minutos: con más de una réplica puede avisarse dos veces, lo aceptable para
avisos informativos. Un aviso que no logra encolar libera su ventana y se
reintenta en la siguiente pasada.

## Extremos y límites conocidos

- La bienvenida se engancha en `identity.SaveUser` (Usuarios y roles); el alta
  atómica de empresa de Plataforma crea su administrador por otra vía y no
  envía bienvenida todavía.
- El correo es texto plano UTF-8; sin HTML ni adjuntos.
- `docs/17` mantiene la trazabilidad del endurecimiento: la entrega real a
  destinatarios externos sigue requiriendo credenciales del proveedor elegido.
