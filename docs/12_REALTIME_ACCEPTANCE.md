# Sincronización: contraste y aceptación

Referencia: `Fudia_Arquitectura_Realtime_Escenarios_01_10.md`, versión del
2026-12-12, incluidos el escenario 11 y A23–A27. Este documento distingue
inspección de código, pruebas locales y aceptación del entorno desplegado.

Actualización recibida durante el trabajo: `Fudia_Especificacion_Tecnica_Codex_v2.md`.
Se conserva la matriz A y se incorpora B01–B24. Sus ejemplos se adaptan a los
contratos reales; no autorizan cambiar reglas comerciales ni sustituir la
decisión vigente de transporte. El usuario autorizó el ensayo cloud y su entorno temporal;
se ejecuta con datos sintéticos y límites de consumo; no se ejecuta sobre restaurantes
reales. La prueba larga local de 60 minutos requiere evidencia independiente;
no se afirma realizada con las suites cortas.

Rama inspeccionada: `feature/change-layout`. Base:
`6de5626b189705ae7a218552f6e4b0a3c51561df`. Árbol inicialmente limpio.

## Decisiones vigentes

- PostgreSQL conserva la verdad y genera los UUID persistidos. Los comandos
  pasan por la API. Se reutilizan las tablas y contratos existentes.
- Firestore distribuye DTO completos por fuente y principal autorizados;
  `async_signals` y Cloud Tasks ya implementan la entrega durable. No se añade
  un segundo outbox de eventos ni se sustituye esto por notificaciones parciales.
- La regla 18 prevalece sobre las recomendaciones de reconciliar al reconectar:
  conectar, reconectar y renovar credenciales no releen pantallas. Solo carga
  inicial, acciones del usuario, respuestas parciales y cambios pendientes con
  pestaña oculta autorizan las lecturas previstas por la regla 17.
- No se reintroducen SSE, polling ni compatibilidad con ellos en el rollback.
  Excepción autorizada desde el 2026-12-15: el chatbot de `gcp-dev` migró a una
  VM dedicada con SSE directo; el resto de módulos conserva Firestore. Ver
  [`foods-infrastructure/docs/16_CHAT_VM.md`](../foods-infrastructure/docs/16_CHAT_VM.md).
- El chat real es una ruta, no un widget flotante. Su conversación necesita
  recibir mensajes aunque todavía no exista pedido; el seguimiento del pedido
  es una fuente separada y su ciclo de vida debe respetar esa distinción.
- El sistema ofrece pedidos a centrales, no a todos los motorizados. La primera
  central acepta atómicamente; después asigna el enlace privado del motorizado.
- El usuario confirmó el 2026-12-12 mantener el flujo vigente: «Recogí» también
  inicia el trayecto. No se separan «Llegué», «Recogí» y «En camino» ni se migran
  pedidos para crear esas etapas. A17 se evalúa contra esta decisión aprobada.

## Inventario inicial y brechas detectadas

Las rutas siguientes son relativas a la raíz. `web` abrevia `foods-admin-web/src`
y `api` abrevia `foods-backend/internal`.
Este inventario describe el punto de partida; las matrices y las evidencias
posteriores indican qué brechas se corrigieron y verificaron.

| Escenario | Implementación real | Comportamiento y brecha | Riesgo / intervención |
| --- | --- | --- | --- |
| 1. Comanda | `web/modules/operations/orders`, `web/modules/operations/salon`, `web/shared/live/confirmed-queries.ts` | Pedido completo confirma Query y memoria; cancela lecturas anteriores. | Conservar helpers y verificar regresiones. |
| 2. Mesas | `api/modules/service`, `api/modules/orders`, migraciones de ocupación | Asignación protegida por transacción y bloqueo; salón recibe su fuente del local. | Ejecutar concurrencia con PostgreSQL aislado. |
| 3. Cocina | `web/modules/operations/kitchen`, `api/platform/livestate/topics.go` | La fuente es la consulta del tablero, también vacío; no depende de IDs visibles. | Verificar llegada sobre tablero vacío. |
| 4. Mozo | `web/modules/operations/orders/presentation/order-detail-dialog.tsx` | Detalle observado por ID; entrega → cierre → cobro validado en API. | Verificar botones y caché compartida. |
| 5. Cobro | `api/platform/database/idempotency.go`, `web/shared/api/client.ts` | Efectos y respuesta son transaccionales; cliente conserva intentos inciertos. El diario se liberaba antes de consumir el cuerpo HTTP. | Corregir respuesta cortada después de cabeceras 2xx. |
| 6. Listas | `web/modules/operations/orders/application`, `web/shared/live/confirmed-queries.ts` | Helpers conservan detalle y refrescan otras fuentes una vez cuando el resultado es parcial. | No calcular contadores/páginas incompletos en cliente. |
| 7. Otros dispositivos | `web/shared/live/{firestore-channel,live-responses}.ts`, `api/platform/livestate` | DTO autorizados, versiones decimales, CAS, broker compartido entre pestañas. | Verificar duplicados, versiones y múltiples fuentes. |
| 8. Reconexión | `web/shared/live`, `web/providers/providers.tsx` | Sin refetch por foco/reconexión ni intervalos HTTP. | Estado de conexión debe reflejar canal y fuentes; mantener formularios. |
| 9. Chat | `web/modules/concierge-web`, `fudia-concierge/src/services/customer_notices.py`, `fudia-concierge/src/infrastructure/web_live.py` | Mensajes deterministas, historial y listener de conversación; seguimiento bajo demanda. | Comprobar limpieza y estado terminal sin cortar conversación activa. |
| 10. Central/motorizado | `web/modules/delivery-panel`, `api/modules/delivery` | Central acepta/asigna; motorizado recoge/entrega. Respuestas parciales. Motorizado invalidaba Query sin invalidar memoria. | Una sola lectura autoritativa tras respuesta parcial; conservar borradores. |
| 11. Resiliencia | `api/platform/asyncsignals`, `api/modules/reporting/infrastructure/postgres/operations.go` | Señales durables y recuperación Scheduler existentes. Faltan edad original de señales, espera entre fallos y métricas de esta bandeja. | Reintentos persistidos, independencia entre canales y alertas sin PII. |

## Contratos, seguridad y operación existentes

- REST/OpenAPI: `foods-backend/api/live.yaml` y contrato raíz. Bootstrap JSON
  finito con identidad Firebase; no flujo SSE.
- Firestore: `liveUsers/{uid}/queries/{source}` y `liveAccess/{uid}`. Reglas
  en `foods-infrastructure/firestore/firestore.rules`, denegación por defecto,
  solo lectura del documento propio con grant y claims válidos. Sin listados
  ni escrituras desde el navegador. Los DTO se reconstruyen con la autorización
  del endpoint real, también para centrales y enlaces privados.
- `version` del sobre es la revisión monotónica de la fuente.
  Los documentos son estado actual; los hitos se conservan en las bandejas y
  mensajes del chat. La retención efímera no reemplaza el historial de negocio.

Desde esta implementación se distinguen dos revisiones: el sobre Firestore
mantiene su `version` de fuente y `Order.version` es la revisión del pedido
persistida por PostgreSQL (migración 191). Ambas son cadenas decimales. El
cliente compara pedido por ID, además de la revisión de fuente: una respuesta
HTTP v8 no sustituye un pedido v9 ya recibido. No se aplica un watermark global
entre pedidos diferentes ni se deduplica por actor.
- Las migraciones 183–189 implementan señales, fuentes, tareas de reservas,
  principales externos y vinculación privada. Índices, TTL y recuperación:
  `foods-infrastructure/docs/15_EVENT_RUNTIME.md`.
- Las mutaciones parciales permiten una lectura por fuente activa. Los DTO
  completos confirmados se aplican sin GET adicional. No se promete cero
  lecturas Firestore ni ahorro monetario sin medición del entorno.

## Evidencias y cierre

### Correcciones compartidas ejecutadas

1. `foods-admin-web/src/shared/api/client.ts` y
   `src/modules/platform/infrastructure/platform-api.ts` conservan el intento
   hasta consumir JSON válido o recibir 204. Prueba:
   `node --test tests/idempotency-pending.test.mjs`, **15 aprobadas**; incluye
   stream interrumpido, JSON cortado y cuerpo vacío después de cabeceras 200.
   El servidor simulado registra un efecto y el reintento recupera la misma clave.
2. `src/modules/delivery-panel/{infrastructure/panel-api.ts,presentation/courier-panel.tsx}`
   coordinan invalidación de Query/memoria y cercan lecturas anteriores.
   `node --test tests/delivery-sync.test.mjs`, **2 aprobadas**. Navegador con
   `FUDIA_COURIER_SYNC_BROWSER=1 node --test tests/courier-sync-browser.test.mjs`:
   **aprobado a 390 y 1440 px**, una lectura inicial, una por respuesta parcial,
   cero periódicas durante diez minutos simulados, cero al terminar y un cleanup.
   Pantalla real, HTTP/Firestore sintéticos de loopback; no certifica IAM real.
3. `foods-backend/internal/platform/asyncsignals` conserva fallos con espera
   persistida, ACK/fallo condicionado a revisión e independencia entre canales
   y destinos. Migración **190** aplicada únicamente en
   `127.0.0.1:55480/foods_realtime_test`. Las tres pruebas de recuperación SQL
   aprobaron; las pruebas de alerta, endpoint de métricas y adaptación de backlog
   al evaluador también. `TestFanoutAttemptsOtherPublishersAndRetainsAllFailures`
   cubre múltiples destinos. La prueba transaccional down/up de la 190 conserva
   una señal pendiente y termina en ROLLBACK.

### Validaciones generales

- `npm test`: **1.035 aprobadas, 11 optativas omitidas, cero fallos**. La nueva
  prueba optativa del motorizado se ejecutó separadamente después de esta suite.
- `npm run typecheck`: aprobado. `npm run lint`: cero errores, cinco advertencias
  en archivos ajenos a los cambios. El build y las puertas backend se registran
  al finalizar, sin repetir suites que ya aprobaron.
- `go test -p 2 ./...`: todas las suites salvo dos casos de fechas aprobaron.
  La base inicial heredó America/Lima de Windows; esos casos comparan texto UTC.
  Se repiten exclusivamente `TestProductUpdatePersistsCommercialDataAndDestination`
  y `TestSalesDateFiltersUseLastPaymentDay` con `timezone=UTC` explícito.

Ambos casos de fechas aprobaron en la repetición aislada con UTC; no se cambió
el producto para corregir una diferencia del entorno de prueba. `go vet ./...`
y `go build ./...` aprobaron. Build frontend de las correcciones compartidas
aprobado. El delta posterior de Pedidos tiene sus comprobaciones específicas.

### Escenario 1: implementación y evidencia v2

- `orders-manager.tsx` y `salon-manager.tsx` conservan el detalle montado detrás
  de Comanda, inerte mientras está la hija. Confirmar o cancelar la hija vuelve
  al mismo nodo, consulta y estado del padre. No hay rediseño ni CSS nuevo.
- `orders.revision` se genera en SQL al insertar/actualizar; la API entrega
  `Order.version` en detalle, listas y el pedido de Salón. Aplicar migraciones
  190 y 191 antes del API, luego frontend. La revisión de pedido no es una
  nueva identidad ni sustituye la revisión de otras entidades.
- `OrderUpdateInput.expectedVersion` es opcional para compatibilidad. Se compara
  bajo el bloqueo existente y devuelve `409 order_changed` antes de reemplazar
  productos. El campo omitido no altera hashes idempotentes de clientes antiguos.
- La comanda conserva su borrador y advierte cambios remotos. Las adiciones
  siguen siendo adiciones independientes; stock, precios y límites se validan
  en backend, sin convertir toda adición concurrente en un conflicto artificial.
- `cacheConfirmedOrder` y los helpers compartidos conservan la revisión más
  reciente entre respuesta HTTP, Query y memoria. También actualizan por ID
  las filas presentes y preservan referencias de las demás. Solo se confirma
  la página completa si no cambiaron pertenencia, orden ni contadores; la
  bandeja Por atender y cambios de estado/alcance conservan su lectura puntual.
  Salón conserva una lectura de su snapshot porque incluye reservas y reloj
  del servidor que el DTO del pedido no reemplaza.
- OpenAPI publica `version` y `expectedVersion`. No se cambian importes,
  permisos, estados comerciales ni el contrato de creación.
- `TestOrderRevisionIsDurableMonotonicAndReturnedByAPI`: aprobado, con rollback
  de escritura, versión creciente, JSON real y edición obsoleta rechazada sin
  alterar notas ni revisión. Matriz idempotente de pedidos, cuenta de mesa,
  cocina y mostrador aprobadas con la 191 en PostgreSQL aislado.
- `scenario-1-frontend-final.log`: **25 pruebas aprobadas**. Incluye v9 antes
  de v8, proyección vieja tras escritura, fila actualizada sin GET, páginas que
  requieren recuperación, mismo padre a 390/1440 px y borrador ante cambio
  remoto/error/doble clic/reintento con la misma clave.
- Lint del delta, vet de Pedidos/HTTP y build de API aprobados. Build frontend
  del delta aprobado, incluido TypeScript. Se reutilizan las suites anteriores.

### Escenarios 2–4

Escenario 2 reutiliza `TestSalonTableOpeningIsSerializedAndChannelScoped`,
`TestTablesAndZonesAreIsolatedByLocation` y
`TestTableAccountPreparationAppendPaymentAndAutomaticRelease`, ejecutados con
PostgreSQL en la suite general y el delta de Pedidos. No se duplicó el modelo
de ocupación existente.

`scenarios-3-4-browser.log`: **tres pruebas aprobadas** (las dos pruebas de
comanda ya ejecutadas se omitieron deliberadamente). Cocina vacía recibe una
card desde su fuente activa a 390/1440 px, cero GET por el DTO. Se probaron
también transiciones y error de cocina. El mozo entrega y cierra cuenta en
Pedidos y Salón a 390 px: mismo modal, cero GET adicionales del detalle y
«Cobrar saldo» visible solo al cerrar.

### Escenarios 5–11: evidencia adicional

- `scenarios-5-8-browser.log`: tres pruebas aprobadas. Cinco pestañas comparten
  un cliente remoto sintético, una sexta recibe el último DTO al incorporarse
  y otra asume el liderazgo al cerrar la principal. Las seis pantallas del
  ensayo de modales mantienen diez minutos virtuales sin GET periódicos,
  también desconectadas; reconectar no relee. Central y vinculación WhatsApp
  reciben DTO sin borrar el formulario a 390/1440 px.
- `central-empty-browser.log`: central inicialmente vacía recibe su primera
  oferta a 390/1440 px, cero GET por llegada y cero listeners adicionales.
- `scenario-9-python.log`: trece pruebas aprobadas de avisos deterministas,
  relay, historial, seguimiento y bootstrap. No se modificó Concierge.
  `scenario-9-lifecycle.log` y `final-live-unit.log` comprueban que el seguimiento
  terminal deja de anunciar su fuente inmediatamente, conserva la tarjeta y
  solo una reapertura explícita consulta un nuevo pedido. La conversación
  conserva su canal independiente.
- Caja, Cocina, Salón y central reutilizan `Status` para distinguir navegador
  sin conexión, canal reconectando, error de consulta y canal en vivo.
  No hay sondas HTTP de salud. `scenario-11-browser.log` comprueba Caja y central
  a 390/1440 px, incluyendo offline/online nativo y 503 de consulta, sin GET al
  cambiar la conectividad. No se ha certificado la pantalla Cocina con esta
  secuencia exacta de red; comparte el componente probado.
- `live-auth-browser.log`: bootstrap 401 y 403 hacen una petición, cero reintentos
  en diez minutos virtuales y cero clientes Firebase. Se distingue sesión
  vencida de acceso denegado. Un error transitorio del SDK sigue su recuperación
  técnica; nunca activa polling ni una relectura de datos de pantalla.
- `final-live-unit.log`: dieciocho pruebas aprobadas del delta final. Lint del
  delta final aprobado sin errores ni advertencias. Las suites amplias anteriores
  no se relanzan por cada ajuste menor.
- `final-frontend-build.log`: build final aprobado, incluida comprobación
  TypeScript, con las correcciones de chat y conectividad. `git diff --check`
  aprobado. Los resultados backend anteriores siguen vigentes: no se modificó
  su código tras esas verificaciones.
- `live-strict-browser.log`: montaje doble real de React Strict Mode, veinte
  cambios distintos aplicados en orden, un listener máximo, cero lecturas de
  datos y un bootstrap. Tras desmontar: cero clientes, cero listeners y cero
  callbacks tardíos. El SDK/DTO es sintético; los veinte cambios no son veinte
  pagos registrados en PostgreSQL.

### Matriz A: alcance real de la evidencia

**Local** significa evidencia ejecutada con PostgreSQL aislado o transporte
sintético, según se indica. **Parcial** no equivale a aceptación integral.
**Pendiente** necesita el ensayo concreto. Ninguna fila certifica producción.

| ID | Resultado | Evidencia / límite |
| --- | --- | --- |
| A01 | Local | Comanda, mismo padre y fila estable sin GET; fuente Salón requiere snapshot puntual justificado. |
| A02 | Local | `TestSalonTableOpeningIsSerializedAndChannelScoped`, PostgreSQL. |
| A03 | Local | Cocina vacía, primera card a 390/1440, sin GET. |
| A04 | Local | Mozo entrega/cierra; mismo modal y botón de cobro, Pedidos/Salón. |
| A05 | Local | Matriz idempotente de pagos y concurrencia de saldo/productos, PostgreSQL. |
| A06 | Local | Pago SQL retira fila de pendientes, contador 20→19 y detalle conservado; fuente paginada oficial, cero GET del observador. |
| A07 | Local | Veinte pagos SQL observados por dos sesiones autorizadas y tres pestañas; API/SDK reales y Firestore/Auth emulados. |
| A08 | Local | Tests de pestaña oculta: marca y una lectura al volver solo si quedó pendiente. |
| A09 | Local | Pago mientras cajero está offline y tres ciclos de red con SDK/emulador reales; converge sin GET de pantalla. Cloud no certificado. |
| A10 | Local | Avisos Python deterministas, sin llamada a Gemini en el generador. |
| A11 | Local | Redis real, consumidor reiniciado sin ACK, tres hitos, API/React/SDK y emuladores oficiales: historial sin duplicados ni GET al reconectar o reparar. |
| A12 | Local | Fuente de seguimiento terminal/desmontada se retira; reapertura explícita distingue pedido nuevo. |
| A13 | No aplica | El chat es una ruta; no existe widget flotante. |
| A14 | Local | Central vacía recibe oferta por DTO sin GET, 390/1440. |
| A15 | Local | `TestDeliveryAcceptanceGuardHasOneWinnerWithoutApplicationLock`, PostgreSQL. |
| A16 | Local | Flujo SQL de motorizado: asignación, central ajena rechazada y revocación del enlace anterior. |
| A17 | Local | El usuario aprobó conservar «Recogí» como inicio del trayecto; flujo vigente probado en SQL y navegador, sin crear tres etapas. |
| A18 | Local | API multiempresa y fuentes privadas probadas; reglas reales ejecutadas en emulador: deniega otra empresa/local/usuario, escrituras, listados y grants vencidos. |
| A19 | Local | Señal confirmada sobrevive publicador fallido y se recupera; no simula una caída del servicio cloud real. |
| A20 | Local | CAS del publicador, versiones de fuente/pedido y relay idempotente; no retrocede v9 ante v8. |
| A21 | Local | Montaje doble real bajo Strict Mode y veinte renders/cambios, un listener máximo y cleanup completo. |
| A22 | Local | Dos pestañas con Providers/SessionProvider/ContextSwitcher/AdminShell reales: cambio de empresa/local y logout limpian datos y canal. Identidad/HTTP sintéticos; aislamiento API probado aparte. |
| A23 | Local | `TestDurableSignalRecoversAfterCommitAndFailedPublisher`, SQL real y emisor simulado. |
| A24 | Local | Secuencia de red de Cocina a 390/1440 aprobada, además de Caja/central; mantiene datos, muestra aviso y recibe DTO, sin GET al reconectar. |
| A25 | Local | Corte real del cuerpo HTTP después del COMMIT de un pago SQL, doble reintento con misma clave y mismo pago recuperado; veinte efectos para veinte pedidos. |
| A26 | Local | Migración 192 detecta 180 s inyectados después del ACK de Tasks, reencola con cooldown y publica por el SDK sin GET. Ver límites de la prueba cloud. |
| A27 | Local | Señales atascadas llegan a métricas y evaluador de alerta con deduplicación/resolución. No se envió correo externo. |

### Matriz B: aceptación ampliada

| ID | Resultado | Evidencia / límite |
| --- | --- | --- |
| B01 | Local | Identidad DOM del padre conservada; cero GET del detalle, lista estable parcheada por ID. |
| B02 | Local | HTTP v8 tras pedido v9 y sobre más nuevo con agregado viejo: v9 permanece. |
| B03 | No aplica | El contrato distribuye DTO completos, no patches. Las respuestas parciales de escritura invalidan ambas cachés y leen una vez. |
| B04 | Local | Dos pestañas de la misma sesión real reciben veinte pagos; la segunda comparte el cliente SDK y no descarta sus propios cambios. Firestore/Auth emulados. |
| B05 | Local | Cocina vacía recibe primera card. |
| B06 | Local | HTTP atrasado no sustituye un DTO ni una escritura confirmada. |
| B07 | Local | Pedido pagado sale de pendientes mientras el mismo modal conserva su entidad oficial y saldo cero. |
| B08 | Local | Lista paginada de veinte cuentas pasa a diecinueve al pagar; contador y filtro desde DTO autorizado, cero GET del observador. |
| B09 | Local | Respuesta cortada después del pago SQL y dos reintentos simultáneos recuperan el mismo ID; SQL confirma ausencia de cobro duplicado. |
| B10 | Local | `TestConcurrentPaymentBatchCannotDoubleChargeSameBalance` y prueba de productos, PostgreSQL. |
| B11 | Local | Veinte pagos distintos, veinte filas SQL, total 800.00; listeners constantes [4,3] entre las dos sesiones y cero listener remoto en pestaña seguidora. |
| B12 | Local | Strict Mode real, veinte renders/cambios, cero clientes/listeners/callbacks al desmontar. |
| B13 | Local | Recorrido navegador con cambio de empresa/local y logout en dos pestañas, sin fuentes del ámbito anterior; API/transportes sintéticos en este caso. |
| B14 | Local | Avisos ocultos marcan y al volver se agrupan; alertas con sonido mantienen excepción explícita. |
| B15 | Local | SDK real contra emulador: pago durante desconexión y tres ciclos offline/online, convergencia sin GET de pantalla. 401/403 definitivos no reintentan. |
| B16 | Cloud | Monitoring: cero instancias activas e inactivas a las 22:55 UTC. Primera petición 22:57:23, nueva instancia AUTOSCALING y HTTP 200 en 629 ms. Una muestra; no p95 de arranque. |
| B17 | Local | Sin seguimiento abierto no hay fuente; `available:false` deshabilita la consulta. La conversación puede seguir activa. |
| B18 | Local | Retiro inmediato de fuente terminal, conservación de tarjeta y cleanup. |
| B19 | Local | Redis/cola reales, pérdida de ACK tras enviar, nuevo consumidor y tres hitos entregados una vez; recarga recupera historial y el cierre deja cero apps Firebase. |
| B20 | Local | Bandeja vacía de central, llegada por DTO sin GET ni listener por fila. |
| B21 | Local | Enlace reemplazado/central ajena rechazados sin avance del pedido, SQL. |
| B22 | Local | Firestore real emulado: escritura aplicada con ACK perdido; nueva instancia del publicador reintenta sin otra escritura ni regresión por tarea antigua. No se mató un proceso cloud. |
| B23 | Local | Borrador intacto, aviso remoto, error y reintento; edición obsoleta rechazada 409 en SQL. |
| B24 | Cloud | Ensayo h7mws aprobado, ventana 150.001 ms; métricas/límites/fallos y alcance registrados en el informe cloud. El ensayo local de 60 min fue excluido por el usuario. |

### Ampliación de aceptación local (2026-12-12)

El usuario pidió avanzar con lo pendiente exceptuando el ensayo local de
60 minutos y confirmó conservar el flujo actual del motorizado. Se ejecutó:

- `firestore-rules-emulator.log`: reglas versionadas reales con emulador
  oficial 1.19.8, descargado y verificado contra el checksum de la CLI instalada.
  Proyecto fijo `demo-fudia-live`, puertos loopback, sin recursos cloud.
- `payments-emulator-final.log`: API Go, sesiones/permisos reales, PostgreSQL
  aislado y SDK Firebase contra Auth/Firestore emulados. Comanda pasa de 40 a
  48 sin GET del cajero. Veinte pagos SQL, tres pestañas/dos identidades, filtros
  y contador 20→19→0, detalle pagado conservado, listeners constantes [4,3] y
  cero cliente remoto en pestaña seguidora de la misma identidad. El proxy corta
  el primer cuerpo HTTP después del COMMIT; dos reintentos recuperan el mismo
  pago. SQL confirma veinte filas, veinte pedidos y total 800.00. Un pago ocurrió
  con cajero offline; reconexión y tres ciclos adicionales convergen sin GET
  de pantalla. No hubo bancos, clientes reales ni mensajes externos.
- `publisher-emulator.log`: el publicador pierde el ACK tras un commit real
  del emulador; otra instancia reintenta la misma revisión y una antigua.
  Persisten versión 101 y payload correcto, solo dos commits en total.
- `session-scope-browser.log`: componentes reales de sesión, shell y selector
  en dos pestañas, con HTTP/identidades/canal sintéticos. Cambiar empresa/local
  descarta fuentes anteriores; cerrar sesión hace un DELETE y limpia Query,
  memoria del canal y suscripción. Backend multiempresa se probó aparte en SQL.
- `kitchen-connection-browser.log`: Cocina a 390/1440 distingue offline y canal
  reconectando; recupera la primera card por DTO con cero GET adicionales.
- `chat-three-milestones.log`: tres hitos pendientes tras fallo de cola;
  recuperación en orden, historial conservado y reentrega con otro consumidor
  sin duplicados ni llamadas al modelo. Store y cola en memoria: no certifica
  por sí solo Redis ni el recorrido completo del chat desplegado.
- Lint del delta, vet de `cmd/api`/`livestate`, ruff y mypy del nuevo caso Python
  aprobados. Build wheel de Concierge aprobado. El build desde sdist encontró
  un límite de longitud de ruta de Windows; wheel directo con el mismo origen
  aprobó. No hubo cambios nuevos de código productivo tras el build frontend
  anterior, por lo que no se repitieron suites y builds generales.

Estado de las 51 filas: **47 con evidencia local, dos con evidencia cloud
(B16, B24) y dos no aplicables (A13, B03)**.
No es un porcentaje de preparación productiva: varios criterios comparten
evidencia y emulador no equivale a entorno desplegado.

### Ampliación con Redis y diagnóstico posterior a Tasks

- `chat-redis-channel.log`: Redis 7.4.12 dedicado en loopback, base 15;
  API privada real, cola/lock/store/outbound reales, React y SDK con emuladores
  Auth/Firestore. Se retiene la proyección, se envía un hito y se pierde el ACK;
  clientes Redis nuevos recuperan XPENDING y los tres hitos sin duplicar burbujas.
  Repetir el relay no crea entregas; reconectar y reparar no releen estado HTTP.
  La recarga explícita recupera el historial una vez y el cierre deja cero apps.
- `firestore-buffer-browser.log`: corrige el aviso ya encolado cuando se corta
  la red durante la ventana de agrupación. Permanece en memoria hasta reconectar;
  entrega una vez el DTO, sin GET ni callbacks tras cerrar la suscripción.
- `projection-delivery-tests.log`: una mutación revertida no ensucia fuentes;
  el ACK de Tasks no oculta edad pendiente. Métrica, alerta independiente,
  cooldown durable, aislamiento y ACK cercado por revisión aprobados.
- `projection-chain-emulator.log`: 180 s de atraso inyectado después de aceptar
  Tasks; el mismo método del Scheduler reencola y el detalle pasa 40→48 por SDK,
  sin GET. Conserva además la prueba SQL de veinte pagos y respuesta perdida.
- Migración 192: down/up transaccional conserva todas las fuentes y sus campos
  anteriores, terminando en ROLLBACK. El frontend compiló después de la corrección
  del buffer. Ruff/mypy del caso Redis y las 26 pruebas compartidas aprobaron.
- La suite Go completa se ejecutó una vez. Sus dos scanners de pedido se
  adaptaron a la revisión 191 y pasaron. Cinco casos de administrador encontraron
  datos residuales de la fixture optativa: los cinco pasaron en una base nueva
  migrada hasta 192 (`projection-clean-retry.log`). No se repitieron suites completas.

La inyección de edad acredita detección y reparación, no una espera real de tres
minutos ni latencia del proveedor cloud. El ensayo cloud fue autorizado por el
usuario y usa identidades runtime con firma sobre sí mismas; el 403 de la identidad
local no se resuelve ampliando sus permisos. Estado y evidencia desplegada en
`13_REALTIME_CLOUD_TEST_PLAN.md`. El ensayo local de 60 minutos sigue excluido.

### Rollback

190 conserva filas, IDs y revisiones de señales al retirar únicamente el
diagnóstico/reintentos; ensayo down/up aprobado dentro de una transacción.
191 retira solo la revisión agregada y su trigger. Para retirar 191 se vuelve
primero a frontend/API compatibles con el esquema anterior; no ejecutar su
down mientras el API nuevo seleccione `orders.revision`. El ensayo transaccional
`order-rollback-proof.log` aprobó down/up sobre 16 pedidos y ocho líneas,
comparando todos sus campos de negocio y terminando en ROLLBACK. Conservar pedidos,
líneas, pagos, outboxes y proyecciones. Ningún rollback habilita SSE/polling.

192 retira solo los metadatos, triggers e índices de diagnóstico/reparación.
Volver primero al API compatible con el esquema anterior; después retirar 192.
El down/up transaccional conserva las fuentes y sus payloads y termina en
ROLLBACK. La retirada no elimina datos de negocio ni autoriza polling.

Los logs de esta ejecución están en `.tmp/realtime-acceptance/` (local, ignorado
por Git). Nunca se empleó la base de un restaurante. Los despliegues temporales
autorizados y su retirada se registran en el informe cloud.
El informe cloud registra arranque real desde cero y p50/p95 de una muestra
acotada. La factura final y la atribución completa del Firestore compartido no
se midieron. Los resultados locales no se reclasifican como cloud ni como
estabilidad de una hora. El alcance exacto y las pruebas no repetidas en cloud
están en `13_REALTIME_CLOUD_TEST_PLAN.md`.


### Ensayo cloud autorizado

`fudia-acceptance-runner-1212-h7mws` aprobó: Comanda 40→48 sin releer el detalle,
veinte pagos por 800,00 sin duplicados ante respuesta perdida, contador 20→0,
detalle conservado, coordinación de pestañas, reconexión sin GET y chat con
Redis/Cloud Tasks/Firestore reales e historial conservado al recargar. Ventana
150.001 ms; 19 muestras de pagos: p50 1.013 ms y p95 1.272 ms. Arranque frío
independiente probado con cero instancias y primera respuesta 200 en 629 ms.

Se conservaron los fallos de preparación y las correcciones de las fixtures.
Ninguno de los intentos incompletos se cuenta como ensayo aprobado. No se
modificaron reglas compartidas ni permisos del usuario local. Los bindings
adicionales pertenecieron solo a secretos/colas nuevos y desaparecen al retirarlos.
Informe, consumo observado, límites y cleanup: `13_REALTIME_CLOUD_TEST_PLAN.md`.


Retirada verificada: no quedan servicios, jobs, colas, secretos ni paquetes de
imágenes del inventario temporal. Redis de prueba quedó vacío y se retiraron
sus identidades/documentos propios; se eliminó la base aislada y el contenedor
Redis local. La API operativa conserva su revisión inicial. Los cambios de
código y los informes permanecen en este árbol de trabajo, sin commit ni push.
