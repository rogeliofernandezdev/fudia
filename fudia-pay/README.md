# Qanlo (Fudia Pay)

Aplicación nativa de Android que detecta las notificaciones de pagos recibidos
por **Yape** y **Plin** en el teléfono del restaurante y las envía al backend de
Fudia, donde Caja las revisa, las asocia a una venta y las confirma. No es una
transacción bancaria: es una alerta detectada que el cajero confirma.

## Cómo funciona

1. El administrador genera un **código temporal** de vinculación en
   `foods-admin-web` › Locales › Editar local › Dispositivos de pago › «Vincular dispositivo»
   y lo muestra como QR.
2. En el Android del local se instala Fudia Pay, se escanea el QR y el backend
   devuelve la credencial del dispositivo y el restaurante/local asociado.
   La credencial se guarda cifrada con Keystore y no se vuelve a mostrar.
3. El operador activa **el acceso a notificaciones** desde la configuración de
   Android (permiso explícito del sistema).
4. Cada notificación de Yape o Plin se procesa con un parser por proveedor,
   entra a una cola local persistente y **se envía al instante desde el propio
   servicio de escucha**, sin abrir la app. WorkManager queda de respaldo
   (sin red o backend caído) con reintentos con backoff y un barrido cada
   15 minutos; al reenlazarse el servicio también vacía lo pendiente.
5. El backend deduplica por dispositivo y clave de evento, expone los pagos
   detectados en Caja y el cajero los confirma con el flujo de pagos existente.

## Requisitos

- Android Studio (JDK 17), Gradle 8.9, `minSdk 24`, `targetSdk 35`.
- Un backend de Fudia accesible por HTTPS con la funcionalidad de
  vinculación activa (`FOODS_API_URL` del despliegue).

## Compilar y probar

```bash
gradle :app:testDebugUnitTest -PfoodsApiUrl=https://fudia-api-dev-589674811408.us-central1.run.app/
gradle :app:lintDebug :app:assembleDebug -PfoodsApiUrl=https://fudia-api-dev-589674811408.us-central1.run.app/
gradle :app:assembleRelease -PfoodsApiUrl=https://tu-api-de-produccion/
```

Los comandos de depuración apuntan al nuevo proyecto de desarrollo de Fudia.
La URL HTTPS real es obligatoria al compilar ambas variantes. Sin
`foodsApiUrl`, o con los antiguos servidores de ejemplo, la generación del APK
se detiene con un error de configuración. Se evita así un APK que lee el QR
correcto pero recibe un 404 ajeno a Fudia. La URL se obtiene del despliegue del
backend y debe corresponder al mismo entorno que la web que genera el QR.

El APK se instala directamente en el Android del local
(`adb install -r app/build/outputs/apk/debug/app-debug.apk`).

**Permisos restringidos (HONOR/Huawei/Xiaomi/Oppo):** al instalar el APK por
fuera de la tienda, MagicOS/HyperOS/ColorOS bloquea permisos delicados. En el
teléfono: Ajustes › Apps › Gestionar apps › Fudia Pay › menú ⋮ ›
**«Permitir ajustes restringidos»** → confirma. Después, el acceso a
notificaciones se puede activar con normalidad. Es un paso único por teléfono.

**Vida del servicio en teléfonos con batería agresiva:** el permiso de escucha
puede estar concedido con el servicio muerto. Por eso:

- Tras **actualizar el APK, abre Fudia Pay una vez**: MagicOS no reconecta el
  `NotificationListenerService` solo y el sistema no reenvía notificaciones
  anteriores al reenlace.
- El envío no depende de WorkManager: en segundo plano Android y MagicOS
  aplazan sus trabajos hasta que se abre la app, por eso el listener (que el
  sistema mantiene enlazado con prioridad alta) envía cada pago él mismo.
- El servicio se **reenlaza solo** cuando Android lo desconecta
  (`onListenerDisconnected` → `requestRebind`), sin abrir la app.
- **Congelador de HONOR** (2026-11-20, causa de «después de un rato deja de
  enviar»): `HnFreezerController` congela el proceso (`cgroup.freeze = 1`)
  aunque la app esté exenta de batería. Android le entrega la notificación,
  pero no se ejecuta hasta que algo descongela la app: un Plin enviado a las
  20:21 llegó a Caja a las 20:27, al abrirla. PowerGenie (`PG_ash`,
  `dumpsys powergenius -a`) decide por **tipo de app**: a Fudia Pay la marca
  `app_type_unknown` y la hiberna **aunque tenga un servicio en primer plano**
  (2026-11-21: 37 min congelada con `FgService:|connectedDevice`). Solo la
  descongelan abrir el panel de notificaciones (`panel_open_notification`),
  datos de red (`net_packet`), su propia alarma (`bc_notify_…`, alineada por
  HONOR a ventanas de 5 min) y un **push de Google**
  (`bc_notify_com.google.android.c2dm.intent.RECEIVE`), igual que WhatsApp.
  Por eso, desde el 2026-11-21:
  - **Push silencioso (FCM):** el backend lo envía mientras Caja está abierta
    (cada 30 s) y con el modal de cobro abierto (cada 10 s), con un límite de
    uno cada 10 s por teléfono. `WakeMessagingService` espera 1,5 s a que
    Android entregue lo retenido y repasa listener y cola. El token se
    registra con `PUT /v1/mobile/push-token` al abrir la app, en cada barrido
    y al renovarse; se borra al desvincular o al revocar en Caja.
  - **Alarma de respaldo** (`WakeAlarm`, inexacta, cada 5 min, rearmada al
    reiniciar o actualizar): cubre la noche, la falta de red para el push y
    los teléfonos sin Google Play Services (Huawei).
  - Se retiró el servicio en primer plano `ListeningService` y su aviso fijo
    «Detectando pagos»: no impedía el congelamiento. La app borra su canal.
  Firebase se configura al compilar (`-PfcmProjectId`, `-PfcmAppId`,
  `-PfcmApiKey`, `-PfcmSenderId`, de la consola de Firebase › app Android
  `com.fudia.pay`); sin ellos el APK funciona solo con la alarma. Diagnóstico:
  `adb logcat -b all | grep -E "ash_trans: com.fudia.pay|HnFreezerController.*<uid>"`
  muestra cada congelamiento y su motivo; una prueba solo vale con la pantalla
  apagada más de 30 min, nunca justo después de instalar.
- **Listener zombi** (visto el 2026-11-20 en HONOR DNP-NX9, MagicOS/Android
  15): Android mantiene el servicio enlazado («Live notification listeners»)
  pero vacía su lista interna de habilitados («All notification listeners (0)
  enabled for current profiles») y deja de entregarle avisos, sin ningún
  callback; la app se ve «conectada» y no llega nada. El barrido del worker
  llama a `verifyDelivery()`: si el listener no ve notificaciones activas y
  lleva 10 min sin entregas ni reconexiones, desactiva y reactiva su propio
  componente (`setComponentEnabledSetting`, `DONT_KILL_APP`), lo que provoca
  `PACKAGE_CHANGED` y Android reconstruye la lista completa (lo mismo que
  reinstalar el APK). Como máximo una vez cada 30 min; al arrancar, la app
  restaura el componente si quedó desactivado. Al reconectar, el listener
  procesa los pagos de Yape/Plin que siguen en la bandeja (clave idempotente).
  Diagnóstico: `adb shell dumpsys notification | grep -A2 "listeners ("`; en
  HONOR los `Log.d` se filtran: `adb shell setprop log.tag.FudiaPay D`.
- La pantalla de inicio muestra la **salud real** de la detección (sin
  permiso, «Conectando» si el servicio no está conectado, o «Activa») y pide
  excluir la app de la **optimización de batería** solo cuando falta; en
  ajustes de marca conviene además activar «Iniciar automáticamente» y fijar
  la app en recientes.

## Estructura

```
app/src/main/java/com/fudia/pay/
  core/network    cliente HTTP (Retrofit/OkHttp) e interceptor de credencial
  core/security   credencial cifrada con Keystore
  features/
    pairing       bienvenida, escaneo del QR y activación del dispositivo
    notifications NotificationListenerService y parsers por proveedor
    payments      eventos detectados y su cola local (Room)
    sync          envío de la cola (PaymentSyncer), WorkManager, push FCM y alarma de respaldo
    settings      inicio, historial y configuración
```

## Interfaz

Qanlo usa el índigo de Fudia y los colores de Yape y Plin. Sus cuatro destinos
están disponibles desde el inicio, sin una pantalla de autenticación de usuario.

- **Inicio** muestra los importes y la actividad que este teléfono detectó en
  el día, con la hora de Perú. Caja sigue confirmando los cobros.
- **Movimientos** conserva los eventos del teléfono y permite filtrar por Yape
  y Plin. Los estados locales distinguen los avisos por enviar de los que el
  servidor ya recibió. Los eventos anteriores que ya salieron de la cola quedan
  disponibles en Caja.
- **Dispositivo** reúne la vinculación con QR, los permisos de Android, los
  pagos por enviar y una comprobación de conexión bajo demanda.
- **Alertas** muestra incidencias de vinculación, conectividad, permisos,
  batería y envíos pendientes.

Al desvincular se borra el historial del teléfono junto con su cola local
previa confirmación. La migración Room 2 a 3 conserva los eventos pendientes
de la vinculación existente.

El icono del lanzador es adaptativo: fondo blanco y el logo con 22 % de margen
por lado (`drawable/ic_launcher_foreground.xml`), para que ninguna máscara lo
recorte.

La bienvenida muestra una sola acción por estado: «Vincular restaurante» (azul,
48 dp) con la instrucción de Caja debajo; con el escáner abierto, solo el
escáner y «Volver»; sin permiso de cámara, «Conceder cámara»; al vincular,
«Continuar».

La pantalla de escaneo (2026-12-03) conserva la cabecera compartida y muestra
solo «Escanea el QR», el visor con esquinas blancas y «Volver». La ruta al QR
se consulta al pulsar «¿Dónde encuentro el QR?», sin instrucciones repetidas ni
franja permanente dentro del visor. Los estados de apertura y vinculación
aparecen sobre la cámara; un error muestra su mensaje y «Volver a escanear»,
que rearma la lectura sin salir. Durante el canje se pausa la cámara y se
bloquea «Volver»; al salir o pasar a segundo plano se libera la cámara. No
cambia Inicio ni la bienvenida.

Al leer el QR, la app avisa el escaneo (`POST /v1/mobile/pair/scan`, con el
modelo del teléfono) y luego canjea el código: así Caja muestra «Vinculando…»
como WhatsApp Web y cierra su modal sola al terminar. Los errores muestran el
mensaje del backend («El código de vinculación ya se usó. Genera otro.»), sin
códigos HTTP.

## Contrato con el backend

El parser recoge el número de operación cuando la notificación incluye una
referencia explícita («Número de operación», «N° de operación», «Operación» o
«Código de operación»). También lee el texto expandido; no usa la clave de
Android, el importe ni códigos de seguridad como sustitutos. Si no existe una
referencia inequívoca, reporta el pago sin número y Caja muestra «No informado».
La cola Room versión 2 conserva los eventos pendientes mediante migración.
Requiere desplegar primero la migración 000135 y la API con `operationNumber`.

`foods-backend/api/openapi.yaml` › *Fudia Pay*. El dispositivo se autentica con
su credencial revocable; el backend resuelve empresa y local; la plataforma del
dispositivo se declara como `ANDROID` o `IOS` (solo Android en esta etapa).

Detalle de la funcionalidad en `foods-backend/docs/16_FUDIA_PAY.md`.
