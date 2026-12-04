# Modelo de datos

Costos históricos de ventas (migración 000178):
`order_item_cost_snapshots` referencia una línea del pedido y su empresa/local,
guarda categoría, costo total nullable y fecha de captura. Se escribe después
del consumo en la transacción del pedido; no reconstruye costos anteriores.
Definición de reconocimiento y acceso:
[`22_PROFITABILITY_REPORT.md`](22_PROFITABILITY_REPORT.md).

Toda entidad persistida usa id uuid PRIMARY KEY DEFAULT gen_random_uuid().
PostgreSQL genera el identificador. Toda entidad de negocio lleva organization_id;
las operaciones de local llevan también location_id.

Fechas se guardan en UTC; importes monetarios usan numeric, nunca flotantes.

## Delivery Fudia: centrales y despacho (migraciones 000113, 000117 y 000118)

Todas las centrales activas reciben ofertas simultáneas de locales con Delivery
Fudia. El distrito del local y las antiguas filas de cobertura no restringen
la selección. Los datos históricos se conservan; detalles y aceptación exclusiva
en [15_DELIVERY_GEOGRAPHY.md](15_DELIVERY_GEOGRAPHY.md).

Delivery Fudia se gestiona globalmente:

- La plataforma registra las centrales de reparto en `delivery_partners`: nombre,
  WhatsApp con código de país (solo dígitos, único) y `priority`, el orden global.
  Una central nueva queda al final. Sus operadores (`delivery_partner_operators`,
  correo único y contraseña bcrypt) entran a su panel con sesiones de 12 horas
  (`delivery_partner_sessions`, solo el hash del token); sus acciones quedan en
  `delivery_partner_operator_actions` (migración 000128).
- La plataforma activa Delivery Fudia por empresa en
  `organization_delivery_settings.enabled`. Todos los locales de la empresa lo
  usan. Sin fila equivale a delivery propio: Fudia solo recibe el pedido.
- La migración 000117 retiró la configuración por local (`location_delivery_settings`
  y `location_delivery_partners`). Las empresas que ya usaban Delivery Fudia en
  algún local quedaron activadas.

Cuando cocina inicia la preparación de un pedido de delivery (estado `preparando`,
o `listo` si no pasa por estación) de una empresa con Delivery Fudia, se abre un
`delivery_dispatches` (uno por pedido) y el pedido se ofrece **a la vez a todas
las centrales activas** (desde 2026-11-14; antes se ofrecía al
confirmar y en cascada). `delivery_dispatch_offers` guarda cada oferta con su
`action_token` (generado por PostgreSQL, viaja en los botones y el panel) y su
vencimiento (3 minutos desde que se muestra o se envía; 5 minutos si el mensaje
nunca se pudo enviar). La `priority` solo ordena el historial. La primera central
que acepta se queda con el pedido bajo el bloqueo pedido → despacho → central;
las demás ofertas se retiran y sus botones responden `taken` (doble clic:
`already_accepted`). Si todas rechazan o vencen, el despacho queda `unassigned`
y el barrido abre otra vuelta para todas las centrales cada 2 minutos, hasta 3
vueltas; recién al agotarlas (o sin centrales activas) se publica
`delivery_unassigned` a caja (2026-11-23). «Usar delivery propio» lo deja en
`own` y retira las ofertas, solo mientras ninguna central aceptó; «Reintentar»
manual queda para Plataforma. Si cocina ya terminó, la central recibe de inmediato «listo para recoger».
El motorizado, la liberación, las alertas de recogida y la entrega fallida
(migración 000126) se describen en `15_DELIVERY_GEOGRAPHY.md`. «Recoger» pasa el
pedido a `en_camino` por el caso de uso de Orders y el despacho a `picked_up`.
«Entregado» (solo en el panel web, migración 000125) pasa el pedido a
`entregado` y el despacho a `delivered`; la cuenta se cierra solo si ya estaba
pagada. Un pedido cancelado cierra el despacho y avisa a la central que había aceptado.
Un delivery con central asignada (`accepted`, `picked_up` o `delivered`) ya no se
cancela una vez `listo`, `en_camino` o `entregado`: `409
delivery_in_progress_not_cancellable`. El delivery propio conserva sus reglas.

`delivery_partner_messages` es la bandeja de salida hacia las centrales (`offer`,
`ready`, `cancelled`, uno por oferta y tipo), reclamada por Concierge como
`customer_notices`. El backend nunca llama a Meta. Orders avisa al despacho
después de cada commit (`delivery/contracts.OrderDispatch`, mejor esfuerzo) y un
barrido cada 20 s en `cmd/api` (también al reclamar la bandeja) corrige lo que
falte: despachos por crear, ofertas vencidas, «listo» por enviar y cancelaciones.
`orders` expone `deliveryDispatchStatus` y `deliveryPartnerName` en su lectura.
El estado del pedido (`orders.status`) no cambia por el despacho, salvo el paso a
`en_camino` al recoger; `SyncServiceStatus` no lo toca.

Cobro (migración 000116): la central paga al local solo el pedido. Al aceptar se
guarda el envío en `delivery_dispatches.partner_fee` y Orders lo descuenta del
pedido (`delivery_fee=0`, `total=subtotal`, auditoría
`order.delivery_fee_to_partner`; `fee_released=true`), de modo que cobro,
comprobante y reportes cuadran con lo que cobra el local. No se descuenta si lo
cobrado ya supera el costo del pedido. Si el local vuelve a su delivery propio,
el envío regresa al pedido (`order.delivery_fee_restored`). Ambos pasos corren
en la misma transacción que el despacho. Si ya había pagos antes de aceptar,
se conserva el envío y se deja el reparto al local (`payment_conflict`), sin
asignar una central ni marcar un descuento inexistente. Los mensajes a la central
calculan lo que cobra al cliente como `subtotal + partner_fee`, y la lectura del
pedido expone `deliveryPartnerFee`.

## Enlace/QR de delivery por local (migración 000115)

`location_delivery_links` guarda un token por local (32 hex, generado por
PostgreSQL, único). Se resuelve igual que el QR de una mesa en
`/v1/public/tables/{token}` y en las rutas de Concierge, con
`serviceType=delivery`, nombre «Delivery» y sin mesa. Abre el WhatsApp de Fudia
ya ligado al local para pedir delivery o recojo sin haber escaneado antes una
mesa. No es una fila de `tables`: no ocupa mesas, no aparece en Mesas ni cuenta
en el límite del plan. Con ese token, Concierge solo crea pedidos por
`delivery-orders`. Pedido de mesa, cuenta y llamado al mozo responden
`409 delivery_link_only`. Regenerarlo invalida el token anterior.

## Responsabilidad de la atención

`orders.waiter_id` identifica al usuario que tomó la comanda manual de la mesa.
Se deriva de la sesión, está protegido por FK `(waiter_id, organization_id)` y
permanece independiente de `created_by` y de los autores de pagos. Editar o cobrar
no lo sustituye. La asignación termina con ese servicio; una nueva ocupación de
la misma mesa pertenece a un pedido nuevo con su propio mozo. La migración 72
vincula las comandas históricas manuales de Salón a su creador de la misma empresa;
no inventa responsables de WhatsApp ni de registros sin autor.

## Comandas del bot: guardadas hasta «Enviar comanda» (migración 000107)

Los pedidos de Fudia Concierge no van directo a Cocina. Se comportan como «Guardar
comanda»: mesa por QR, QR de mostrador (panaderías y pastelerías sin mesa), recojo y
delivery se crean con `orders.status='nuevo'` y sus `order_service_items` en
`nuevo` («Sin enviar»), que el KDS no lista. Una ronda del bot sobre una cuenta ya
enviada guarda sus ítems en `nuevo` (`HoldRoundItems`) aunque el pedido siga
confirmado. `POST /v1/admin/orders/{id}/send` (`SendUnsent`) los pasa a
confirmado/listo con `created_at=now()` (el ticket de Cocina cuenta desde el envío),
recalcula el estado, asigna `orders.waiter_id` a quien envía si no había responsable
y avisa `order_sent` al cliente. En mesa (canal `salon` o `whatsapp`) con responsable
solo ese mozo puede enviar. `concierge_order_requests` guarda ahora `customer_phone`
y `round_id` para avisar a cada WhatsApp por su ronda; `customer_notices` admite
`order_sent` y deduplica por `(order_id,kind,dedupe_key)` (la ronda).
La migración 000114 agrega `order_on_the_way`: el paso a `en_camino` de un
delivery creado por Concierge avisa una vez «va en camino» (lo despacha el
personal o lo recoge una central de Delivery Fudia).

## Prerregistro de clientes de WhatsApp

Los pedidos de Fudia Concierge (mesa por QR, recojo y delivery) prerregistran al
comensal en `customers` de la empresa, dentro de la transacción del pedido
(`RegisterConciergeCustomer`). Se compara solo el número en dígitos: reutiliza un
cliente activo con el mismo número, también si fue guardado sin código de país
(«987654321» frente a «51987654321»); si no existe crea uno con
`preferred_channel='whatsapp'`, teléfono `+<dígitos>` y nombre del pedido o
«Cliente WhatsApp ####». No hay índice único por teléfono: un `pg_advisory_xact_lock`
por empresa y número evita duplicados concurrentes. El pedido nuevo guarda
`orders.customer_id`; una ronda sumada a una comanda abierta registra al cliente
sin reemplazar el cliente de esa comanda.

## Venta por mostrador (migración 000102)

`tables.service_type` (`table` | `counter`, `domain.ServiceType` en Service,
publicado en `service/contracts`) es el tipo de atención de la mesa; la migración
deja todas las mesas existentes como `table`. No hay módulo ni tabla nueva ni
columna booleana adicional, y el tipo no depende del nombre.

- El QR es el mismo. `concierge/application.Submit` es el único punto que decide
  el flujo según `QRContext.ServiceType`: `table` conserva la cuenta abierta, la
  ocupación y las rondas (`SubmitTable`); `counter` llama a
  `Orders.SubmitCounter`.
- Un pedido de mostrador se guarda con `channel='mostrador'`, sin `table_id`
  ni mozo, `status='confirmado'` y enviado a preparación como los demás. Usa el
  mismo registro de los pedidos sin mesa de Concierge (`submitWithoutTable`):
  idempotencia por `requestId` en `concierge_delivery_requests`, prerregistro
  del cliente, consumo de inventario/recetas y auditoría
  `concierge.counter_order.created` con `counterTableId`. El QR se valida con
  `FOR SHARE` (`ShareCounterQR`): varios clientes piden a la vez y el QR nunca se
  bloquea por pedidos abiertos; un cambio de tipo en curso espera.
- El cajero registra la misma venta desde Pedidos con `POST /v1/admin/orders`
  `channel=mostrador`, sin elegir un mostrador físico.
- `domain.Origin` expone `origin=counter`; las lecturas siguen normalizando el
  canal a `recojo` (pestañas, filtros, conteos, dashboard y propinas sin
  cambios). Los pedidos históricos `mostrador` se leen con el mismo origen.
- `domain.TableRequirement` reemplaza las validaciones de mesa del alta: Salón
  exige una mesa tradicional (`counter_not_table` si es un mostrador), el resto
  nunca ocupa mesa. Salón y el dashboard excluyen los mostradores del mapa y del
  conteo de mesas.
- Cobro: `billing/domain.PaymentReady` centraliza cuándo se cobra. La venta por
  mostrador se cobra en cualquier estado activo (preparación y pago son
  independientes); Salón sigue exigiendo cuenta cerrada y entregas, y recojo y
  delivery el estado Por entregar o posterior.
- Consumo concurrente: `LockQuantityProducts` usa `FOR NO KEY UPDATE`. Con
  `FOR UPDATE`, dos pedidos simultáneos del mismo producto se interbloqueaban
  (40P01) con el `KEY SHARE` que la FK de `order_items` ya había tomado.

## Consentimiento promocional por WhatsApp (migración 000102)

`customers.marketing_consent` sigue siendo el valor vigente por empresa (quien
rechaza o retira queda en `false` y fuera de campañas).
`customer_marketing_consents` guarda cada evento con empresa, local, cliente,
`decision` (`asked`, `granted`, `declined`, `withdrawn`), `source` (`whatsapp`,
`admin`), evidencia (texto literal del cliente o «Actualizado en Clientes»),
conversación, autor y fecha; `request_id` es único por empresa para que los
reintentos no dupliquen evidencia. `asked` se registra una sola vez por cliente
y empresa. El estado expuesto (`marketingConsentStatus`) es el último evento;
sin eventos, `granted` si el valor ya estaba activo y `pending` si no. Editar el
interruptor en Clientes registra el evento `admin` en la misma transacción.

## Avisos al personal (migración 000103)

`staff_notices` alimenta la campana del panel. Cada fila pertenece a una empresa
y un local, tiene `kind` (`table_order`, `counter_order`, `delivery_order`,
`pickup_order`, `order_ready`, `bill_requested`, `assistance_requested`),
`audience` (`service`, `cashier`, `all`), título y detalle ya redactados, y
opcionalmente `order_id` (FK con `ON DELETE CASCADE`) y `table_id`.
`dedupe_key` es único por empresa: un reintento del mismo evento (mismo pedido y
`requestId`, misma comanda lista, misma solicitud de atención) no duplica el aviso.
`staff_notice_reads` guarda la lectura por usuario: un aviso compartido sigue sin
leer para cada mozo o cajero hasta que lo abra.

| Evento | Publica | Audiencia |
| --- | --- | --- |
| Pedido o ronda por QR de mesa | Concierge | `service` |
| Venta por mostrador desde su QR | Concierge | `cashier` |
| Delivery o recojo por WhatsApp | Concierge | `cashier` |
| Cuenta pedida (solo si se registró la solicitud) | Concierge | `all` |
| Llamado al personal (handoff) | Concierge | `service` |
| Comanda de Cocina/Barra lista | Orders | `service` con mesa; `all` sin mesa |
| Cuenta anterior sin cerrar (`stale_account`, migración 000106): un QR nuevo llega a una mesa cuya comanda abierta lleva más de 3 h sin rondas | Concierge | `all` |
| Reserva vencida sin llegada (`reservation_no_show`, migración 000149) | Service (barrido de reservas) | `cashier` |

Las audiencias se resuelven al leer con la autorización de Identity en el local:
`tables.read` ve `service`, `cash.manage` ve `cashier`, y cualquiera de las dos ve
`all`. La lectura cubre las últimas 24 horas (30 avisos como máximo) y solo lista
los pendientes: un aviso sale de la campana y del contador cuando su pedido ya se
atendió (comanda lista → en camino o entregado; cuenta pedida → pedido completado;
pedido nuevo → la cocina ya marcó lista esa comanda, es decir, existe un aviso
`order_ready` posterior del mismo pedido, el pedido ya se entregó sin ítems por
enviar, o se completó; cualquier pedido cancelado). Los pedidos por QR llegan ya confirmados y cada ronda avisa sobre el
mismo pedido, por eso el pedido nuevo no se resuelve por estado. Los llamados al
mozo siguen visibles sus 24 horas. Marcar como leído no aplica este filtro. Los avisos
se publican después del commit del evento con mejor esfuerzo: un fallo no revierte
el pedido ni la cuenta. Los textos los redacta `notifications/domain`; los
módulos que publican solo entregan los hechos mediante `notifications/contracts`.
Los pedidos registrados por el propio personal desde Pedidos no generan avisos.

### Avisos al cliente por WhatsApp (migración 000104)

`customer_notices` es la bandeja de salida de los avisos «pedido listo». Cuando
Cocina/Barra marca lista una comanda y con ello el pedido queda `listo`, Orders
registra un aviso si el pedido es de mostrador o recojo y tiene una conversación
de Concierge (`concierge_delivery_requests`). Guarda el teléfono y la
conversación del pedido; `UNIQUE (order_id, kind)` avisa una sola vez. Concierge
reclama con `FOR UPDATE SKIP LOCKED` (reserva de 60 s en `claimed_until`, máximo
5 intentos, avisos de las últimas 2 horas, pedidos no cancelados) y confirma con
`status='dispatched'`. Los textos los redacta Concierge; el backend entrega
código, forma de entrega (`counter`/`pickup`), empresa y local. Mesa, delivery y
pedidos registrados por el personal no avisan al cliente.

## Reservas: estados, mesa y cliente (2026-11-28, migración 000151)

- `seated` se muestra «En mesa» y exige mesa: `PATCH .../status` acepta
  `tableId` o usa la que ya tenía la reserva (`seat_table_required`).
- `reservations.order_id` vincula una reserva con su cuenta, con FK por empresa
  e índice único. Orders la asocia mediante el contrato de Service, dentro de
  la transacción y bajo el bloqueo de la mesa. Una cuenta cancelada admite
  reemplazo, sin completar la asistencia.
- `attended` («Asistió») se persiste al finalizar la cuenta vinculada: entregas
  completas, cuenta cerrada y pago completo. Cambiar el horario no lo produce.
  Sigue siendo de solo lectura para el cliente y se puede filtrar. El cambio
  y su auditoría participan en la transacción del cierre o cobro.
- Desde su inicio, una reserva pendiente o confirmada bloquea abrir una cuenta
  de mesa (personal y QR), mostrando el nombre de quien reservó. El bloqueo
  termina al vencer el intervalo o la tolerancia de llegada, lo que ocurra
  antes; «En mesa» conserva la ocupación hasta completar su cuenta. Ubicar al
  cliente exige una mesa disponible con capacidad, sin otra reserva solapada.
- La migración enlaza cuentas anteriores solo si hay una única coincidencia
  entre mesa, empresa, local y horario de apertura; no adivina asociaciones
  históricas ambiguas. Desplegar la migración antes del API y el frontend.
- Al crear o editar sin `customerId`, la reserva prerregistra a quien reserva en
  `customers` por su teléfono (7 dígitos o más) y enlaza `reservations.customer_id`
  en la misma transacción: reutiliza el cliente activo cuyo número coincide con o
  sin código de país, o lo crea con nombre y teléfono tal como se escribieron
  (`preferred_channel='phone'`). Comparte el candado consultivo de Concierge
  (`concierge_customer|empresa|dígitos`) para no duplicar el número entre
  reservas y pedidos. Sin teléfono no crea cliente.
- Migración 000169 (2026-11-29): la restricción `reservations_table_no_overlap`
  (`EXCLUDE USING gist`, extensión `btree_gist`) impide en la base dos reservas
  activas (`pending`, `confirmed`, `seated`) de la misma mesa con horarios
  cruzados. Repite `Overlaps`: intervalo semiabierto `[inicio, inicio +
  duración)`, sin tolerancia; horarios contiguos y reservas canceladas, sin
  asistencia o atendidas no bloquean. El rango se arma en UTC sin zona porque
  `timestamptz + interval` no es inmutable. La aplicación conserva su bloqueo de
  mesa y su validación; tanto la validación de la aplicación como la carrera
  detectada por la base responden 409 `reservation_conflict` en alta y
  edición, y «En mesa» 409 `table_unavailable`. La migración rechaza aplicarse si ya existen pares
  cruzados y no los modifica. Límite conocido: «En mesa» ignora una reserva
  pendiente cuya tolerancia venció; hasta que el barrido (cada minuto) la pase a
  «No asistió», la restricción todavía la cuenta y sentar a otra reserva en ese
  mismo horario responde 409.

## Reservas: hora y tolerancia de llegada (migración 000149, 2026-11-26)

`reservations.starts_at` guarda fecha y hora (la interfaz las pide en campos
separados «Fecha» y «Hora»). `locations.reservation_tolerance_minutes` (0–240,
15 por defecto) es cuánto se espera al cliente después de esa hora; se edita en
Locales › Reservas y `GET /v1/admin/reservations` la entrega como
`defaultToleranceMinutes`. Cada reserva copia el valor al crearse
(`reservations.tolerance_minutes`) y puede ajustarlo; editar sin
`toleranceMinutes` conserva el de la reserva.

El API corre un barrido cada minuto (`cmd/api`, `sweepReservations`): una reserva
`pending` o `confirmed` con `starts_at + tolerance_minutes <= now()` pasa a
`no_show` («No asistió») y marca `expired_at` (el CHECK exige `status='no_show'`).
Una sola sentencia toma hasta 200 reservas con `FOR UPDATE SKIP LOCKED` y repite
la condición de estado, así que varias instancias del API, una edición o un
«Sentar» simultáneo no se pisan. Por cada reserva vencida registra la auditoría
`reservation.no_show_expired` y publica el aviso `reservation_no_show` para caja
(«Reserva cancelada: <cliente> no llegó», detalle hora local · personas · mesa;
`dedupe_key` por reserva). El aviso es de mejor esfuerzo. La API expone
`expired=true` para distinguirla de un «No asistió» marcado a mano. La migración
dejó como `no_show` (sin aviso) las reservas abiertas que ya estaban vencidas.

La garantía es opcional y por defecto no hay costo. `locations.reservation_deposit_amount`
(0 = sin garantía) es el valor que toma cada reserva nueva; se edita en Locales ›
Reservas y `GET /v1/admin/reservations` lo entrega como `defaultDepositAmount`.
`reservations.deposit_amount` guarda la garantía de cada reserva (`depositAmount`
en el API, texto con hasta dos decimales; `"0"` la quita, omitido la toma del
local al crear o conserva la actual al editar). Una vez cobrada, editar la reserva
ya no cambia el importe.

### Cobro de la garantía en Caja (migración 000150, 2026-11-26)

La garantía es un cobro real (`payments`) del turno que la recibe, sin pedido
todavía: `payments.order_id` admite NULL solo con `reservation_id` (CHECK
`payments_order_or_reservation_check`) y hay como máximo una por reserva
(`payments_one_deposit_per_reservation_idx`). Así el efectivo entra al cuadre
(movimiento `reservation_deposit`) y Yape, Plin o tarjeta suman a su medio en el
reporte del turno, que la lista como «Garantía de reserva» mientras no tenga
pedido. El Dashboard no la cuenta como venta hasta que tiene pedido.

- **Cobrar:** `POST /v1/admin/reservations/{id}/deposit` (`method`, `reference`,
  `shiftId` como en Cobros; exige `reservations.manage` y turno de cobro). Solo
  reservas `pending` o `confirmed` con garantía mayor que cero y sin cobrar.
- **Descontar:** `GET /v1/admin/pos/orders/{id}` entrega en `deposits` las
  garantías cobradas, sin pedido, de reservas abiertas o sentadas de hoy (día
  local); `suggested` marca la de la mesa del pedido. `POST /v1/admin/payments`
  con `depositPaymentId` pasa ese cobro al pedido (`deposit_outcome='applied'`),
  sienta la reserva y cobra el resto; si la garantía salda la cuenta, `amount`
  puede ser 0. Una garantía mayor que el saldo se rechaza
  (`deposit_exceeds_remaining`): se cobra la cuenta completa y se devuelve.
  La boleta del consumo sale por el total.
- **Devolver:** `POST /v1/admin/reservations/{id}/deposit/refund`, o al cancelar
  con `PATCH …/status {"status":"cancelled","deposit":"refund"}`: devolución
  normal (`payment_refunds`) desde el turno del usuario y, en efectivo, el
  movimiento `reservation_deposit_refund`.
- **Retener:** al cancelar con `"deposit":"retain"`, o cuando la reserva pasa a
  «No asistió», se crea una venta de mostrador entregada y cerrada con una línea
  sin producto «Garantía de reserva no utilizada» (`order_items.item_type =
  'reservation_deposit'`, única excepción a `order_items_product_required`), el
  cobro pasa a ese pedido (`deposit_outcome='retained'`) y, con facturación
  electrónica activa y configurada, se pide su boleta (mejor esfuerzo; por
  encima del monto que exige documento del cliente queda sin boleta). Cancelar
  una reserva con garantía cobrada sin indicar `deposit` responde 409
  `deposit_decision_required`. El barrido de cada minuto retiene las garantías
  de reservas `no_show` o `cancelled` que sigan sin pedido, y el aviso
  `reservation_no_show` agrega «Garantía retenida S/ 50.00».
- **Reservas** expone `depositStatus` (`none`, `pending`, `paid`, `applied`,
  `retained`, `refunded`), `depositMethodName` y `depositDocument` (serie-correlativo
  de la boleta de una garantía retenida).

Avisar al cliente por WhatsApp queda pendiente: las reservas se registran desde
el panel y no tienen conversación de Concierge, y `customer_notices` exige un
pedido.

## Entrega y cierre de pedidos de mesa

La mesa solo tiene estados Libre/Ocupada. El primer pedido guardado crea una
atención y asigna al mozo; abrir su formulario no ocupa la mesa.

La cuenta es independiente de la preparación: Abierta → Por cobrar → Pagada.
`bill_closed_at/by` registra «Cerrar cuenta». `completed_at` finaliza la atención
y libera la mesa solo cuando cuenta cerrada, pago neto completo y todos los
productos entregados coinciden. Cobro individual, dividido, cierre y entrega
evalúan la misma regla bajo bloqueo del pedido. Cerrar cuenta y cobrar exigen
estado Entregado y ausencia de productos pendientes en todas las rondas.
No hay reapertura después del cierre ni botón adicional para liberar la mesa.

Cuenta de mesa (2026-12-02): los pedidos QR (canal `whatsapp`, chat web o
WhatsApp) asociados a una mesa siguen la misma regla que Salón
(`domain.TableAccount`): el mozo entrega sin cobro previo, el cliente pide la
cuenta, el mozo la cierra y Caja cobra; la mesa sigue ocupada hasta finalizar.
Las consultas de cuenta abierta, cobro listo (`posPaymentReadySQL`) y cierre
usan el mismo criterio. El canal guardado no cambia (reportes «vía WhatsApp»).

Fuera de una cuenta de mesa (mostrador, recojo, delivery y pedidos de chat sin
mesa) primero se cobra y luego se entrega (2026-11-14): `PATCH /orders/{id}/status` a Entregado con saldo
pendiente responde 409 `payment_required_before_delivery` («Cobra el pedido antes
de entregarlo»). La confirmación de la central de Delivery Fudia (panel del
repartidor) no pasa por esa transición y no se bloquea.

Todo delivery se cobra en caja antes de salir (2026-11-25): `PATCH
/orders/{id}/status` a En camino con saldo pendiente responde 409
`payment_required_before_dispatch` («Falta cobrar en caja»). El repartidor de
Delivery Fudia ya exigía el pago confirmado para «Recogí el pedido».

`GET /operations/orders` (Pedidos) excluye lo entregado y pagado (saldo en cero,
`paid_amount >= total`): ya terminó y se consulta en Ventas. Lo pagado que aún se
prepara, como mostrador, sigue visible.

En Delivery Fudia (despacho `searching`, `accepted`, `picked_up` o `delivered`) el
recojo y la entrega los marca el repartidor desde su enlace, o la central desde su
panel; eso es lo que ve el cliente en el chat. Caja solo cobra, y el cobro deja el
pedido en Pagado. `PATCH /orders/{id}/status` a En camino o Entregado responde 409
`delivery_handled_by_partner`. El delivery propio sigue despachando y entregando
desde caja hasta que tenga su propio panel de repartidores.

`orders.paid_amount` (migración 000110) guarda el cobrado neto del pedido (cobros
menos devoluciones). Lo recalculan triggers de `payments` y `payment_refunds` en la
misma transacción del documento; ningún código lo escribe. Lo usa el listado de POS
para filtrar «por cobrar» y totalizar (índice parcial `orders_pos_unpaid_idx`).
Ver `05_DATABASE_GUIDELINES.md`.

`products.service_destination` (`kitchen`, `bar`, `direct`; el catálogo único `menu/domain.ServiceDestinations` entrega `label` y `shortLabel`, y `direct` se muestra como «Sin preparación (lo entrega el mozo)», antes «Entrega directa») configura Cocina, Barra o Sin preparación sin
inferirlo de nombres/categorías ni del control de cantidad. Cada venta conserva
una copia de destino, producto, cantidad y estado en `order_service_items`.
Cocina y Barra avanzan Pendiente → Preparando → Por entregar → Entregado; Sin preparación
entra directamente en Por entregar y solo el responsable confirma Entregado.
`order_service_items.preparing_started_at` (migración 000148) guarda cuándo la
estación empezó a preparar el plato: se fija al pasar a Preparando, se conserva si
el plato vuelve de Por entregar a preparación y se limpia si la línea vuelve a
«sin enviar». Con `products.prep_minutes` la comanda de Cocina entrega por plato
`prepMinutes` y `preparingSince` para mostrar el tiempo restante.
Cada plato avanza solo y sin saltar estados (2026-11-26): `PATCH
/kitchen/tickets/{id}/items/{itemId}/status` lo empieza (confirmado → preparando), lo
termina (preparando → listo) o lo devuelve de listo a preparando; confirmado → listo se
rechaza con `kitchen_item_unavailable`. Sobre la comanda, «Iniciar» empieza los platos
que esperan aunque otro ya esté en marcha y «Marcar listo» exige que todos hayan
empezado (`kitchen_plates_not_started`). El primer plato empezado tiene el mismo efecto
que «Iniciar» (auditoría y oferta a Delivery Fudia) y el último listo, el de «Marcar
listo». Lo pedido después entra en una ronda nueva: comanda propia, sin depender de
las anteriores.
Los componentes de un combo conservan tareas separadas, pero una sola línea
comercial y su precio.

`products.featured` es «Recomendar en la carta digital»: la carta pública del QR
(`/v1/integrations/concierge/{token}/menu`) lo expone como `recommended` y lista
esos productos primero. Las vistas operativas (POS, Comanda y sus combos) no lo
usan para ordenar: conservan categoría y nombre.

La misma carta expone `remaining`: porciones (`portion_quantity - sold_quantity`
del día) o unidades de stock que quedan en el local, o `null` con
`quantity_control='none'`. Concierge lo usa para no aceptar en el carrito más de
lo disponible; la validación definitiva sigue en `ApplyOrderQuantityDelta` al
crear el pedido (`insufficient_stock` / `insufficient_portions`).

«Agregar productos» conserva la misma cuenta y agrega exclusivamente líneas
nuevas y una ronda identificada por `request_key` para evitar duplicados.
No modifica ni reenvía productos preparados/entregados. Solo una cuenta Abierta
admite más consumo y recalcula el saldo. Por cobrar no admite nuevos productos,
incluso con pagos parciales. No permite cancelación simple cuando existe preparación
o entrega.

La migración 73 conserva destinos anteriores (preparados a Cocina y mercadería
a Sin preparación), conserva atenciones históricas y marca cuentas con pagos
anteriores como cerradas para cobro. Las migraciones 70/71 preservan sus
reconciliaciones históricas; no se reabren cuentas finalizadas.

Cada organización configura la moneda ISO 4217, posición del símbolo, precisión,
nombre y tasa del impuesto general, y si el precio publicado ya lo incluye.
Los documentos conservan una copia de estos valores al emitirse para evitar que
un cambio de configuración altere el historial.

El catálogo seleccionable se genera desde «List One: Current Currency & Funds»
de SIX, agencia oficial de mantenimiento de ISO 4217. Se deduplica por código y
excluye metales preciosos, unidades de fondos, códigos de prueba y `XXX`; no se
mantienen subconjuntos manuales en los frontends.

## Disponibilidad de productos

Los cambios manuales posteriores se conservan en `audit_log` con
`action='product.availability_updated'`, empresa, local, producto, motivo y autor.
La metadata registra fecha operativa, cupo anterior/nuevo, vendidos y estado
manual anterior/nuevo, además del nombre del autor como instantánea. El guardado
es atómico con disponibilidad. No se sobrescribe ni reconstruye el historial
anterior; los registros sin detalle permanecen identificados como históricos.
La migración 78 añade un índice parcial por alcance, producto y fecha/UUID.

`products` es el catálogo único de todo lo que se vende. Platos, bebidas,
mercadería física, menús y opciones de combo se identifican por `ProductId`.
Pedido y detalle de pedido conservan siempre esa referencia; no existe un segundo
catálogo vendible dentro de Inventario.

Producto describe **qué se vende**: nombre, precio, categoría, imagen, estado y
demás datos comerciales. La categoría es obligatoria al crear y editar en Carta
(`NormalizeProductCategory` + `ProductCategoryAvailable`): sin categoría responde
`category_required`; una categoría inexistente, de otra empresa o inactiva responde
`invalid_category`. Al editar se acepta la categoría que el producto ya tiene aunque
esté inactiva. La categoría se bloquea con `FOR SHARE` mientras se guarda, para que
no se desactive en paralelo. `products.category_id` sigue admitiendo `NULL` solo
para productos históricos; no hay migración de datos. Además separa dos clasificaciones independientes:
`products.product_type` describe si el producto es preparado o mercadería de
reventa, mientras `products.quantity_control` describe de dónde sale su
disponibilidad. La categoría sigue siendo comercial y no determina ninguna de
esas dos dimensiones. Producto no almacena cantidad; la cantidad pertenece al
local.

### Tipo de producto

| Valor | Significado |
| --- | --- |
| `prepared` | Plato, bebida u otro producto preparado por el restaurante. |
| `retail` | Mercadería vendible recibida físicamente, como gaseosas, agua o snacks. |

El tipo no se infiere por el nombre de la categoría. `product_scope`
(`prepared`, `retail` o `both`) es informativo y **no se pide al usuario**:
se deduce del formulario de origen (Carta → `prepared`; Compras o Inventario →
`retail`) y el backend lo amplía a `both` en la misma transacción cuando la
categoría recibe un producto del otro tipo (alta o edición en Carta, y
**Nuevo producto vendible** en Inventario). Así «Bebidas» acepta una limonada
`prepared` y una gaseosa `retail` sin bloquear ni ocultar la categoría.
Inventario acepta cualquier categoría activa de la organización. La ruta de
atención no depende de la categoría: la decide `service_destination` del
producto. El alta comercial normal usa `prepared` por defecto; **Inventario > Nuevo
producto vendible** fuerza `retail` en backend para que ese atajo nunca cree
un plato preparado.

### Control de cantidad por producto

| Valor | Significado | Fuente de la cantidad |
| --- | --- | --- |
| `none` | La venta no depende de una cantidad administrada. | No aplica |
| `portions` | Producto preparado por porciones, por ejemplo Ají de gallina. | `product_availability.portion_quantity - sold_quantity` por local y fecha |
| `inventory` | Mercadería física, por ejemplo Coca-Cola o agua mineral. | `stock_balances` del local |

Las porciones iniciales se registran junto al alta del producto mediante
`initialPortionQuantity`: producto, disponibilidad y auditoría son atómicos.
La cantidad se guarda en `product_availability` para la fecha actual según la
zona horaria del local de la sesión. Los ajustes posteriores, Agotado y Reactivar
se gestionan desde Disponibilidad. No existe un cupo predeterminado en
`products`: cada día/local tiene su cantidad real. El cupo
`portion_quantity` nunca puede reducirse por debajo de `sold_quantity`; esta
invariante se valida en backend bajo bloqueo transaccional para no competir con
la creación, edición o reversa de pedidos.

La mercadería física y los insumos de producción se reponen únicamente mediante
documentos de Inventario. `inventory_items` es el catálogo físico: puede
representar un insumo interno como carne, papa o aceite sin `product_id`, o una
mercadería vendible como una gaseosa enlazada 1:1 a `products`. El vínculo
`inventory_items.product_id` es opcional y no constituye otro catálogo comercial.

Cada `inventory_item` define una **unidad base de stock** (por ejemplo botella,
lata, unidad, kg o litro). `inventory_presentations` define formas reutilizables
de recibir esa mercadería: unidad base (factor 1), paquete o caja con un factor
de conversión. Una entrada de 5 cajas x 12 de un producto cuya unidad base es
botella aumenta el saldo y el Kárdex en 60 botellas. El documento de entrada
conserva la cantidad recibida, la presentación y el factor utilizados.

### Unidades de consumo de recetas (migración 000134)

La unidad base sigue perteneciendo al artículo de Inventario. Cada fila de receta
puede guardar `consumption_unit`, `consumption_quantity` y `consumption_factor`;
`quantity` conserva su equivalencia en unidad base para consumo, merma y costeo.
Por ejemplo, 200 g de carne se guardan como 0.2 kg, y 0.5 g como 0.0005 kg. El
editor conserva y muestra la cantidad/unidad elegidas, sin ceros de relleno.

`inventory_measurement_units` es el catálogo de familias, factores decimales y
sugerencias: Peso (kg en Inventario, g en Recetas), Volumen (l/ml) y Unidades.
El catálogo por empresa incorpora esos metadatos solo para sus unidades reales.
Unidades contables y personalizadas se usan consigo mismas: botella→unidad,
kg→litro o envase→volumen no tienen equivalencia universal. Las presentaciones
de compra siguen conservando su conversión particular por artículo.

Menu normaliza mediante `inventory/contracts.RecipeUnitResolver`, compuesto en
`cmd/api`, dentro de la transacción de guardado. Inventario valida empresa,
artículo activo, unidad y familia; calcula con racionales decimales y rechaza
cantidades no representables. Se conserva el factor como instantánea. El par
`consumptionUnit`/`consumptionQuantity` del API es opcional para clientes anteriores;
sin él, `quantity` sigue significando unidad base. La lectura conserva esos
campos históricos y agrega los campos de consumo. Guardar no mueve existencias.

Las cantidades base de recetas, saldos, movimientos y snapshots de ajustes
admiten seis decimales (`numeric(17,6)`), conservando once cifras enteras. El
consumo agrega necesidades antes de redondear; entradas, recepciones,
devoluciones y transferencias conservan los restos de receta al actualizar
saldos. La merma aplica la fórmula estándar por rendimiento (`cantidad / (1 - merma / 100)`) y conserva la precisión monetaria.
La migración no convierte cantidades históricas; las recetas anteriores quedan
en su unidad base. La reversión se rechaza si descartaría conversiones o precisión.

`inventory_units` es el catálogo de unidades base por empresa. La migración 76
copia `inventory_unit_templates` para empresas existentes y un trigger inicializa
las nuevas; incluye Paquete y Bolsa. Conserva todos los códigos históricos y no
convierte existencias. La FK `(organization_id,unit)` de `inventory_items` impide
usar unidades ajenas o inexistentes. Compras e Inventario comparten el catálogo;
crear una unidad es auditable y no altera unidades de artículos anteriores.
Al crear una unidad el cliente envía solo el nombre (2026-11-30): el backend
deriva el código interno del nombre (minúsculas, sin tildes, guiones; `-2`, `-3`…
si ya existe) y rechaza con `inventory_unit_name_taken` un nombre repetido en la
empresa sin distinguir mayúsculas, tildes ni espacios. Un bloqueo consultivo por
empresa serializa las altas. El código sirve de abreviatura (`kg`, `und`) y nunca
es aleatorio.

`inventory_units.countable` (migración 92) marca las unidades que se cuentan por
piezas: `und`, `botella`, `lata`, `paquete`, `bolsa` y `caja`. Kilos, gramos,
litros, mililitros y las unidades que crea cada empresa quedan como medibles. En
una unidad contable, una presentación distinta de la unidad base debe contener
al menos 1 (por ejemplo, «Paquete = 6 botellas»); si no, responde 400
`invalid_presentation_content`. Las medibles admiten fracciones (una bolsa de
0,5 kg). La regla vive en `ensurePresentation`, así que aplica al crear un
artículo desde Compras, al agregar una presentación y al registrar una entrada;
se valida en la misma consulta que la combinación unidad–presentación. La
migración solo clasifica el catálogo: no corrige presentaciones ni stock ya
guardados. Origen: un «Paquete = 0,001 botellas» convirtió 2 paquetes en 0,002
botellas y un costo promedio de 10 000 por botella.

### Flujo de Inventario

El flujo principal de mercadería física comienza en **Inventario > Nueva entrada**:

1. Si el artículo de inventario existe, se selecciona su `InventoryItemId` y
   se registra la nueva entrada.
2. Si la mercadería se vende directamente, **Nuevo producto vendible** crea
   `Product` + `inventory_item`, exige una categoría activa (si era
   `prepared` pasa a `both`), exige precio de venta y registra
   `product_type='retail'` + `quantity_control='inventory'` de forma automática.
3. Si es un ingrediente interno, **Nuevo insumo** crea únicamente
   `inventory_item`; no crea `Product` ni exige precio de venta.
4. Se resuelve la presentación de ingreso. La unidad base siempre existe; una
   presentación nueva como paquete x 6 o caja x 12 queda disponible para futuras
   entradas del mismo producto.
5. Artículo de inventario, posible Producto vinculado, presentación, saldo,
   documento de entrada y movimiento de Kárdex se guardan en una sola transacción.
6. Si cualquier paso falla, la transacción hace rollback y no queda un artículo,
   presentación o saldo parcial.
7. Las reposiciones posteriores usan siempre el mismo `InventoryItemId`.

### Artículos por local (migración 000145, 2026-11-24)

La ficha de un artículo (`inventory_items`: nombre, unidad base, presentaciones y
vínculo con Carta) es de la empresa; todo lo demás es del local. Una fila en
`inventory_location_settings` significa que el local **usa** el artículo y su
columna `active` lo oculta solo en ese local, conservando kárdex y documentos.

- **Crear:** el alta desde Compras asigna el artículo únicamente al local activo.
  Los demás locales no lo ven en Inventario ni en sus selectores.
- **Agregar existente:** `GET /purchase-assignable-items?q=` busca artículos de
  la empresa que el local no usa (o desactivó) y `POST
  /purchase-inventory-items/{id}/assignment` los agrega o reactiva, en lugar de
  crear duplicados. Auditoría `inventory.item_assigned`.
- **Movimientos:** el disparador `stock_movement_assigns_inventory_item` asigna
  (o reactiva) el artículo en el local de cualquier movimiento: recepción,
  transferencia recibida, consumo de receta o reversa. Las operaciones desde un
  local (ajustes, entradas, transferencias de salida, órdenes de compra)
  rechazan artículos desactivados en ese local.
- **Listado:** `GET /inventory?status=active|inactive|all` muestra solo los
  artículos del local (asignados, o con saldo en datos anteriores sin fila).
  El selector de Compras y `GET /inventory/products?scope=location` (Ajustes y
  Transferencias) también se limitan al local; sin `scope`, ese mismo endpoint
  lista toda la empresa porque las recetas son de la empresa.
- **Desactivar / activar:** `PATCH /inventory/items/{id}/status` solo afecta al
  local activo. Desactivar exige existencia 0 en el local, ninguna orden de
  compra del local sin recibir (`draft`, `pending_approval`, `approved`,
  `partially_received`) y ninguna receta activa que lo use. Un producto de Carta
  vinculado sigue a la venta y se ve agotado en ese local.
- **Sin eliminación física:** un artículo nunca se borra, ni siquiera si no
  tiene uso; se desactiva por local y se reactiva cuando se necesite. Así se
  conserva la auditoría y una nueva alta con el mismo nombre ofrece reactivar
  el existente en lugar de duplicarlo.
- **Unidad base:** `PATCH /inventory/items/{id}/settings` acepta `unit`. Sin
  historial el cambio es libre; con historial es una **corrección**: las
  cantidades conservan sus números y se leen en la nueva unidad en todos los
  locales. Por eso solo se permite entre medidas distintas (kg→botella): entre
  dos pesos o dos volúmenes (kg↔g, l↔ml) se bloquea con historial, porque
  exigiría convertir cantidades, costos y recetas. También se bloquea con órdenes de compra sin recibir,
  recetas que consumen en otra unidad o decimales si la nueva unidad es
  contable. Las recetas que consumen en la propia unidad y las entradas
  manuales pasan a la nueva unidad.
  `GET /inventory/items/{id}/unit-change?unit=` anticipa el modo, los bloqueos
  y `hiddenPresentations`. Auditoría `inventory.unit_changed` con `from`, `to`,
  `mode` y `hiddenPresentations`.
- **Cambios de empresa desde un local:** renombrar o cambiar la unidad de un
  artículo que otro local usa exige `inventory.manage` también en ese local (403 `inventory_item_other_locations`).
- **Presentaciones (2026-11-24):** no hay acción para quitarlas. Al cambiar la
  unidad base, todas salvo la base se ocultan (`active=false`), porque
  «Paquete · 20 kilogramos» leído como «Paquete · 20 unidades» casi nunca es
  correcto; nunca bloquean el cambio. La base pasa a predeterminada. Las
  compras y entradas anteriores conservan su presentación, y volver a crearla
  en Compras reactiva la misma fila.

La migración asigna cada artículo a los locales donde tiene documentos y retira
las asignaciones que la migración 42 creó en locales que nunca lo usaron; un
artículo sin ningún uso conserva sus asignaciones porque no se sabe dónde nació.
La bajada elimina el disparador y la columna, pero no restaura las asignaciones
retiradas.

#### Valorización de entradas y ajustes

Una entrada (`POST /inventory/entries`) o un ajuste de entrada acepta `unitCost`,
el costo por unidad base. Con costo, el promedio se recalcula como en una
recepción: `(saldo × promedio + cantidad × costo) / saldo resultante`; el Kárdex
valoriza el movimiento a ese costo y el saldo al nuevo promedio. Sin costo, la
entrada usa el promedio vigente. Si el artículo todavía no tiene promedio
(`average_unit_cost = 0`), el costo es obligatorio (`unit_cost_required`): de lo
contrario esa existencia valdría cero y bajaría el promedio de la próxima compra.
Las salidas siempre salen al promedio e ignoran `unitCost`.

`minimumStock` es opcional en una entrada: solo cambia el mínimo configurado del
local (y el del artículo al revincular un producto) cuando se envía. Un artículo
nuevo sin ese campo queda con mínimo 0.

El alta `POST /purchase-inventory-items` acepta `optimalStock` opcional junto al
mínimo y guarda ambos en `inventory_location_settings` para el local activo,
dentro de la misma transacción del artículo o vínculo. Comparte validación y
persistencia con la edición de niveles de Inventario: unidades contables solo
con enteros, niveles no negativos menores que 100000000000 y óptimo al menos
igual al mínimo. Omitir el óptimo usa el mínimo; no se crean movimientos y el
saldo inicial continúa en 0. No requiere migración.

Cantidades, saldos y niveles se validan contra el rango de las columnas
`numeric(14,3)` (menores que 100000000000) y los costos contra `numeric(14,4)`
(menores que 10000000000). Un saldo resultante fuera de rango responde
`stock_limit_exceeded` en lugar de un error de base de datos.

El Kárdex no expone códigos generados por la base (`REC-…`, `OC-…`, `DEV-…`,
`TRF-…`, `ENT-…`, `PED-…`). `sourceReference` es legible: «Recepción de compra ·
Proveedor», «Devolución de compra · Proveedor» o «Corrección de compra ·
Proveedor», «Transferencia · Origen → Destino», «Entrada manual», «Ajuste de
inventario» y «Pedido · Mesa N / Recojo en local / Delivery / WhatsApp». Las
notas guardan solo el texto del usuario (notas de recepción, motivo de la
devolución, nota de la transferencia); la migración 88 quitó esos códigos de las
notas históricas.

La búsqueda de Inventario (`q`) compara nombre y SKU de forma literal: `%` y `_`
no actúan como comodines. Los listados desempatan por id para que la paginación
sea estable con nombres repetidos.

El selector «Producto existente» muestra únicamente productos activos con
`quantity_control='inventory'`. Los productos con `none` o `portions` no son
elegibles para una entrada y registrar stock nunca cambia implícitamente el modo
de control de un plato o producto preparado. La mercadería física nueva se crea
desde **Inventario > Nueva entrada > Nuevo producto físico** o desde Compras.

#### Vincular un producto existente al inventario

Un restaurante puede empezar solo con Productos y Disponibilidad y luego controlar
existencias sin rehacer su catálogo. `GET /purchase-linkable-products` lista
productos activos con `none` o `portions`, sin combo ni receta activa.
`POST /purchase-inventory-items` con `productId` ejecuta, en una transacción y de
forma explícita (nunca como efecto de registrar stock):

1. Bloquea el producto y rechaza combos (`product_link_combo`), productos con
   receta activa (`product_link_recipe`: su stock ya se descuenta por ingredientes)
   y productos en pedidos abiertos (`quantity_control_open_orders`).
2. Cambia `quantity_control` a `inventory` y `product_type` a `retail`; la
   categoría de Carta que lo contiene pasa a `both`. Conserva nombre, precio,
   categoría, imagen, destino de atención e historial; el historial de porciones
   queda como lectura en Disponibilidad. A diferencia de la edición en Productos,
   no lo bloquean las ventas anteriores por porciones.
3. Crea o reutiliza su `inventory_item` (1:1 con el producto) con la unidad y las
   presentaciones elegidas y saldo 0, sin movimiento de Kárdex. La existencia real
   entra solo por una recepción de compra o un documento de Inventario.

#### Valorización de devoluciones y correcciones de compra

`receipt_correction` y `supplier_return` salen del saldo al costo de la recepción
original (`purchase_receipt_items.unit_cost / units_per_presentation`), no al
promedio: el costo promedio se recalcula como
`(valor actual − cantidad × costo de recepción) / saldo restante`. Así una
recepción registrada por error no deja su precio dentro del promedio. Si parte de
la mercadería ya se consumió al promedio, el valor restante nunca baja de cero; con
saldo cero se conserva el último promedio.

La pantalla de Productos permanece dedicada al catálogo comercial: alta de
platos y edición de nombre, precio, categoría, imagen y estado. Para productos
físicos existentes muestra su condición de Inventario físico, pero las entradas,
presentaciones y existencias se administran desde Inventario.

### Venta y concurrencia

Al crear un pedido, el backend calcula uso de cantidades únicamente por
`ProductId`. Para productos directos usa el `product_id` de la línea;
para combos usa los `ProductId` seleccionados en sus opciones.

- `portions`: bloquea el registro diario y aumenta `sold_quantity`.
- `inventory`: bloquea el saldo físico con `FOR UPDATE`, valida que la
  existencia alcance y descuenta el stock.
- editar un pedido aplica solo el delta entre la versión anterior y la nueva;
- cancelar un pedido revierte las cantidades consumidas;
- nunca se confirma una operación que produzca stock negativo.

La actualización de pedido, el descuento/restauración y el movimiento de Kárdex
comparten la misma transacción. Esto evita sobreventa cuando dos pedidos intentan
consumir simultáneamente el último stock.

El movimiento de Kárdex de un pedido guarda el pedido en `source_id` y el Kárdex
muestra su código como referencia; la nota solo describe el motivo («Salida
automática por venta», «Reversa de venta» o «Ajuste por edición del pedido») y
nunca repite el identificador interno. La migración `000086_kardex_order_notes`
convierte las notas históricas «Pedido <uuid>» al mismo formato, solo cuando la
nota coincide exactamente con el `source_id` del movimiento.

### Transferencias entre locales

El local destino se valida en PostgreSQL y, desde ese momento, la transferencia
usa el identificador canónico que devuelve la base (PostgreSQL acepta el mismo
UUID en mayúsculas o sin guiones). Con ese identificador se rechaza transferir
al mismo local y se ubican los saldos bloqueados de origen y destino; si alguno
de los dos saldos no aparece, la transferencia se revierte en lugar de asumir
existencia cero.

### Resolución de disponibilidad

Orden de precedencia:

1. Producto inactivo: no vendible.
2. Override manual `sold_out` del local/día: agotado.
3. Horario o vigencia comercial fuera de rango: no disponible.
4. `none`: disponible.
5. `portions`: disponible si quedan porciones.
6. `inventory`: disponible si el saldo físico del local es mayor que cero.
7. Un combo exige suficientes opciones disponibles en cada grupo obligatorio.

Los clientes consumen este resultado; no duplican la fórmula ni calculan stock
por su cuenta.

### Tablas del modelo

| Tabla | Propósito |
| --- | --- |
| `products` | Catálogo comercial único; separa `product_type` de `quantity_control`. |
| `product_availability` | Porciones, vendidos y override manual por local/día. |
| `inventory_items` | Catálogo físico: insumos internos o mercadería vendible; `product_id` es opcional y `unit` define la unidad base. |
| `inventory_location_settings` | Asignación del artículo a cada local (la fila existe si el local lo usa), `active` por local y niveles mínimo/óptimo del local. |
| `inventory_presentations` | Presentaciones reutilizables de ingreso y su factor hacia la unidad base. |
| `stock_balances` | Saldo físico actual por local e item interno, siempre expresado en unidad base. |
| `inventory_entries` | Documento auditable: cantidad recibida, presentación, factor y equivalencia en unidad base. |
| `stock_movements` | Kárdex: entradas, ventas, reversas y ajustes, con saldo resultante. `sequence_number` (identidad, migración 87) fija el orden de registro: los movimientos de una misma transacción comparten `created_at`, y el Kárdex ordena por fecha y luego por esa secuencia. |
| `menu_combos` | Identifica productos compuestos vendidos como menú o combo. |
| `menu_combo_groups` | Grupos de elección del combo. |
| `menu_combo_options` | Productos existentes usados como alternativas del combo. |

`stock_balances` se modifica dentro de la misma transacción que registra el
`stock_movements` correspondiente. El saldo tiene una restricción de base de
datos que impide valores negativos.

### Identidad del evento de Kárdex (migración 000170, 2026-11-29)

`stock_movements.source_line` y el índice único parcial
`stock_movements_source_event_idx` (`organization_id, source_type, source_id,
source_line, inventory_item_id, movement_type`) aseguran que un mismo evento de
origen deje un solo movimiento:

| Origen | `source_line` | Secuencias legítimas |
| --- | --- | --- |
| `inventory_entry`, `inventory_adjustment` | vacío: una línea por documento | cada entrada o ajuste es otro documento |
| `inventory_transfer` | vacío: un artículo una vez por transferencia | salida y entrada difieren en el tipo |
| `purchase_receipt` | línea de la orden de compra | recepciones parciales son otros documentos |
| `purchase_return` | línea de la recepción devuelta | devoluciones parciales son otros documentos |
| `order` | `tx:<pg_current_xact_id()>` | alta, cada ronda, edición y cancelación son transacciones distintas bajo el bloqueo del pedido |

Repetir el evento es una repetición idempotente: el consumo de pedidos inserta
el movimiento con `ON CONFLICT DO NOTHING` y actualiza el saldo en la misma
sentencia solo si lo insertó; `PurchaseLedger` consulta `MovementRecorded` con
el saldo bloqueado y no vuelve a sumar ni restar. Entradas, ajustes y
transferencias crean su documento en la misma transacción: un conflicto ahí
solo puede ser un error de programación y revierte todo. El reintento de una
petición sigue cubierto por la idempotencia de cada operación; la identidad de
Kárdex es el respaldo de la base. Los movimientos históricos de pedidos,
recepciones y devoluciones no guardaron su línea: quedan con `source_line=''` y
fuera del índice (no se reescribe la tabla). La migración rechaza aplicarse si
las entradas, ajustes o transferencias históricas ya tienen repetidos.

## Alérgenos

- `allergens` combina el catálogo base compartido (`organization_id` NULL,
  sembrado en `000005`) con alérgenos propios de cada empresa
  (`organization_id` con FK a `organizations`).
- `normalize_allergen_name(text)` es la única definición de «mismo nombre»:
  recorta, colapsa espacios, pasa a minúsculas y quita tildes y diéresis
  (la ñ se conserva). `normalized_name` es una columna generada con esa función.
- Índices únicos parciales: `normalized_name` entre los compartidos y
  `(organization_id, normalized_name)` entre los propios. El alta inserta solo si
  no existe un equivalente compartido ni propio; cualquier carrera termina en
  `409 allergen_conflict`.
- `GET /v1/admin/allergens` devuelve compartidos y propios de la empresa
  actual; nunca los de otra empresa. Dos empresas pueden registrar el mismo
  nombre propio. `products.allergens` sigue guardando los nombres (`text[]`).

## Historial de recepción de una orden de compra

`GET /v1/admin/purchase-orders/{id}` devuelve `history`: las recepciones
(`purchase_receipts`, `kind=receipt`) de la orden y las correcciones o
devoluciones (`purchase_returns`, `kind=receipt_correction|supplier_return`)
hechas sobre ellas, de la más antigua a la más reciente, siempre con alcance de
empresa y local. Cada evento trae código, recepción de origen (`receiptId`),
motivo, notas, usuario, fecha y cantidad de artículos. El frontend ya no lista
recepciones de forma global: la bandeja de Recepciones muestra órdenes
recibibles y el historial vive en el detalle de cada orden. `GET
/v1/admin/purchase-receipts` se conserva por compatibilidad.

## Configuración inicial de una empresa

El onboarding de una organización crea en una sola transacción la empresa, su perfil fiscal por defecto, el local principal, el administrador, los roles predefinidos, la suscripción y los módulos permitidos por el plan. Además copia desde plantillas persistidas en base de datos los medios de pago, categorías iniciales de gasto, una zona `Principal` y una `Caja principal` para el primer local.

Para reducir idas y vueltas a una base remota, el onboarding agrupa sus
escrituras:

| Paso | Antes | Ahora |
| --- | --- | --- |
| Empresa, perfil fiscal, local y administrador (`CreateTenant`) | 4 consultas | 1 `pgx.Batch` de 4 sentencias |
| Roles predefinidos (`SeedRoles`) | 12 consultas | 1 sentencia con `jsonb_array_elements` |
| Precarga operativa (`SeedOperationalDefaults`) | 7 consultas | 1 `pgx.Batch` de 6 sentencias |

`CreateTenant` no puede ser una única sentencia con CTE: el perfil fiscal lo crea
el trigger `organizations_default_fiscal_profile` y otra CTE de la misma
sentencia no vería esa fila. Dentro del batch cada sentencia sí ve la anterior y
ubica la empresa por su `tax_id` único. Si una sentencia falla, el repositorio
devuelve `TenantCreateError` con el paso (`create_organization`,
`configure_fiscal_profile`, `create_location` o `create_administrator`), así los
logs y los mensajes de conflicto (identificación fiscal, correo o código de local
duplicados) se conservan. `SeedRoles` usa `ON CONFLICT DO NOTHING` y devuelve los
ids en el orden de los roles, también los ya existentes, por lo que un reintento
no duplica roles.

Medido contra la base remota de desarrollo dentro de una transacción revertida
(20 rondas, latencia de ~150-230 ms por consulta): empresa + roles bajaron de
2.835 ms a 376 ms en promedio y la precarga operativa de 2.211 ms a 286 ms.

El paso `seed_operational_defaults` (`SeedOperationalDefaults`) completa la
precarga del restaurante a partir de `platformadmin/domain.NewTenantOperationalDefaults`:

| Registro | Valor inicial |
| --- | --- |
| Categoría de productos | «General», activa y con `product_scope='both'` para platos y mercadería. |
| Mesas | «Mesa 1» y «Mesa 2» en la zona «Principal» del primer local, activas, para 2 personas y con QR habilitado. Quedan libres porque la ocupación se deriva de pedidos abiertos. |
| Modalidad de atención | `organization_operational_setup.service_mode='dine_in'` (Salón), con `completed_at` nulo. |

El paso inserta cada tipo de registro con una sola sentencia de conjunto
(plantillas con `INSERT … SELECT`, mesas con `unnest`) y envía las seis sentencias
(gastos, zonas, cajas, categoría, mesas y puesta en marcha) en un único
`pgx.Batch` dentro de la transacción: una ida y vuelta a la base en lugar de siete.
La sentencia de zonas agrega la zona de las mesas solo si las plantillas no la
traen. Todas las sentencias del paso usan las restricciones únicas existentes con
`ON CONFLICT DO NOTHING` (`menu_categories(organization_id,name)`,
`zones(organization_id,location_id,name)`, `tables(organization_id,location_id,name)`
y la clave de `organization_operational_setup`): un reintento no duplica filas ni
sobrescribe una modalidad ya elegida. Comparte la transacción del onboarding, así
que un fallo posterior (suscripción, rol o auditoría) revierte también la precarga.
Solo se aplica a empresas nuevas: no existe migración de datos para empresas
existentes.

Estas filas son configuración inicial editable, no datos comerciales de ejemplo. No se crean productos, proveedores, recetas, clientes, pedidos, turnos de caja ni movimientos ficticios.

`organization_operational_setup` conserva el avance de la puesta en marcha por
empresa. Las empresas nuevas inician en Salón; el tipo de atención puede cambiarse
a mostrador, salón o mixto desde la puesta en marcha; salón y mixto
exigen al menos una mesa activa. Para finalizar también se requiere una
categoría activa, un producto activo asociado a categoría y una caja activa en
el local. Usuarios adicionales, inventario, recetas y proveedores son pasos
opcionales y solo se presentan cuando el plan habilita sus módulos. Por ello el
plan básico no depende de recetas para comenzar a vender.

## Medios de pago

`payment_methods` es el catálogo de medios de pago por empresa y constituye la única fuente de verdad para Cobros y Gastos. Cada fila define código estable, nombre visible, estado, disponibilidad para ventas o gastos y si el medio representa movimiento físico de efectivo. `payments` y `expenses` referencian el catálogo mediante clave foránea compuesta `(organization_id, code)`.

Los valores iniciales se siembran durante la migración, pero la lógica de aplicación no contiene una lista cerrada de medios de pago.

Una empresa puede registrar como máximo **4 medios en total**, incluidos los
inactivos (`MaxPaymentMethods`). Crear un quinto responde `payment_method_limit`;
desactivar uno no libera una plaza. Se puede editar un medio existente. La
validación bloquea la fila de empresa antes de contar e insertar para serializar
altas concurrentes. El listado expone `catalogTotal` y `catalogLimit` sin depender
de búsqueda, estado ni paginación.

`payment_method_templates` se agrupa por `country_code`: Perú (`PE`) precarga
Efectivo, Tarjeta, Yape y Plin; los demás países, Efectivo y Tarjeta. El país se
toma del perfil fiscal predeterminado de la empresa. La migración 93 deshabilita
las plantillas generales adicionales para futuras precargas; no borra ni modifica
medios de empresas existentes ni su historial. Los catálogos históricos con más
de cuatro filas conservan sus registros, pero no admiten nuevas altas. El límite
anterior de cuatro activos se conserva para sus activaciones.

El cobro del POS lee el catálogo en `GET /v1/admin/payment-methods/operational?usage=sales`
(activos y habilitados para ventas, en su orden). Nombre e indicador `affectsCash`
vienen del catálogo: solo un medio que impacta caja anuncia y suma el efectivo
esperado del turno, y los pagos devueltos exponen `methodName` y `affectsCash`.

## Gastos operativos

Los gastos operativos son documentos del local y no reemplazan la contabilidad general.
`expense_categories` pertenece a la empresa y define el catálogo reutilizable; `expenses`
pertenece además al local activo y conserva fecha de negocio, descripción, importe exacto
`numeric`, medio de pago, referencia, notas y usuario creador.

Un gasto confirmado no se edita ni elimina. Una corrección se realiza mediante anulación
auditable, conservando usuario, fecha y motivo.

Desde la migración 000142 un gasto en efectivo nace en el turno de caja y es el
mismo registro que su egreso: `expenses.cash_shift_id` apunta al turno y el
movimiento usa `source_type='expense'` con `source_id` = gasto (índice único por
origen). Los gastos que no pasan por la caja (transferencia, billetera, tarjeta)
no tocan ningún turno. Anular un gasto del turno solo procede con el turno
abierto y devuelve el importe con un ingreso `expense_void`; un turno cerrado no
se altera. Los egresos manuales previos (`source_type='manual'`) son historial
sin gasto asociado.

## Empresa, locales y configuración financiera

La jerarquía de autoridad es `organization` → `organization_fiscal_profiles` →
`locations`. La empresa es el tenant y propietario de la configuración; cada
perfil representa una jurisdicción fiscal de esa empresa, y cada local referencia
exactamente un perfil. Así una empresa peruana empieza con PE/PEN/IGV, pero puede
abrir después un local en otra jurisdicción sin duplicar la empresa ni alterar el
histórico de sus locales peruanos.

### Perfiles fiscales por empresa y país

| Campo | Tipo | Propósito |
| --- | --- | --- |
| `organization_id` | `uuid` | Empresa propietaria; forma parte de toda consulta y restricción. |
| `country_code` | `char(2)` | País según ISO 3166-1 alfa-2; es único dentro de la empresa. |
| `currency` | `char(3)` | Moneda funcional ISO 4217 del perfil. |
| `currency_symbol` | `text` | Símbolo de presentación. |
| `currency_position` | `text` | `before` o `after`. |
| `currency_decimals` | `smallint` | Precisión de presentación. |
| `tax_name` | `text` | Nombre del impuesto general de la jurisdicción. |
| `tax_rate` | `numeric(7,6)` | Tasa exacta; `0.180000` representa 18%. |
| `tax_included` | `boolean` | Indica si el precio publicado incluye el impuesto. |
| `is_default` | `boolean` | Solo puede existir un perfil predeterminado por empresa. |

Una organización nueva recibe automáticamente el perfil predeterminado Perú
(`PE`), sol peruano (`PEN`) e IGV (`18%`). Un local nuevo hereda ese perfil, pero
puede asignarse explícitamente a otro perfil de la misma empresa. La llave foránea
compuesta impide asociar un local con la configuración de otro tenant.

### Alta de una empresa

El alta SaaS se ejecuta mediante `POST /v1/platform/organizations` y exige un
usuario con `users.platform_admin=true`. La operación crea dentro de una sola
transacción la empresa, su perfil fiscal predeterminado, el primer local, el
administrador del tenant, el rol y su asignación. Un administrador común de una
empresa nunca puede crear ni consultar otros tenants.

### Tipos de cambio

`organization_exchange_rates` conserva tasas por empresa, par de monedas y fecha
efectiva. Una tasa nunca se sobrescribe: una actualización crea una nueva fila.
Registra origen manual o proveedor, referencia externa y usuario creador. Ventas,
pagos y documentos que conviertan moneda guardan una copia de la tasa aplicada y
su identificador para mantener trazabilidad.

(2026-11-30) Ningún módulo consume todavía estas tasas: pagos, caja y
comprobantes trabajan solo en la moneda del perfil. Los endpoints
`/v1/admin/exchange-rates` se mantienen, pero el panel oculta su pestaña hasta
implementar el cobro en dólares (moneda por pago, fondo y arqueo de caja por
moneda, vuelto en moneda local).

### Reglas

- El código `currency` sigue ISO 4217; el símbolo `currency_symbol` es libre
  porque algunos países usan abreviaturas distintas al símbolo oficial.
- La configuración pertenece a la empresa y se segmenta por país. El local solo
  selecciona uno de los perfiles de su propia empresa; no redefine campos sueltos.
- (2026-11-30) Un perfil de empresa solo usa países habilitados en la
  plataforma (activos y con canal de WhatsApp activo, la misma regla del alta)
  y la moneda por defecto de ese país. `GET /v1/admin/fiscal-profiles` devuelve
  en `countryOptions` solo esos países que la empresa aún no tiene, y en
  `currencyOptions` solo sus monedas. `POST`/`PATCH` de perfiles y
  `PATCH /v1/admin/settings` rechazan otro país o moneda (`invalid_profile` /
  `invalid_settings`). Un perfil que conserva su país y moneda guardados sigue
  editable aunque la plataforma desactive ese país después.
- El país predeterminado es Perú (`PE`) y su moneda inicial es PEN; cambiar el
  perfil predeterminado sugiere la moneda vigente sin sobrescribir automáticamente
  la tasa fiscal.
- `tax_rate` se guarda como `numeric(7,6)` para soportar tasas como 0.180000 (18%)
  o 0.080000 (8%) con precisión exacta. Nunca se usa `float`.
- Cuando `tax_included` es `true`, el precio del producto ya tiene el impuesto
  incluido y el sistema lo desglosa al facturar. Cuando es `false`, el impuesto
  se calcula y suma al subtotal.
- El frontend obtiene esta configuración al iniciar sesión y la expone a
  todas las pantallas mediante un contexto/hook. Ningún componente hardcodea
  el símbolo `S/` ni el porcentaje `18%`.
- Los montos se siguen guardando en `numeric` sin redondear; el redondeo
  con `currency_decimals` es solo de presentación.
- Los catálogos de países y monedas son datos de referencia del backend. Los tipos
  de cambio son datos temporales de negocio y siempre están acotados por empresa.

### IGV reducido MYPE

Migración `000100_special_tax_rates` (2026-11-01); `000101_reduced_igv_name`
le da el nombre que usan los restaurantes. Reemplaza los regímenes por
perfil de la `000097`, que repetían el IGV del perfil y pedían escribir
porcentajes fijados por ley. Es la base de impuestos de facturación electrónica
([14_EINVOICING.md](14_EINVOICING.md)).

`tax_name`/`tax_rate` del perfil siguen siendo el **impuesto general** (IGV
18 %): el alta de empresa, Mi restaurante y los perfiles fiscales no cambian.
El **IGV reducido** es legal y por país —en Perú, MYPE de restaurantes,
hoteles y alojamientos (Leyes 31556, 32219 y 32387)— y solo reemplaza el
porcentaje del mismo impuesto mientras tiene una tasa vigente. El comprobante
muestra un solo IGV con la tasa total; el IPM no se separa.

`special_tax_regimes` (catálogo de plataforma, sin empresa)

| Campo | Tipo | Propósito |
| --- | --- | --- |
| `code` | `text` PK | Código estable, p. ej. `pe_mype_restaurants`. |
| `country_code` | `char(2)` | País donde aplica; `UNIQUE (code,country_code)`. |
| `name` | `text` | Nombre visible: «IGV reducido MYPE (restaurantes y hoteles)». |

`special_tax_rates` (periodos que registran los administradores de plataforma)

| Campo | Tipo | Propósito |
| --- | --- | --- |
| `id` | `uuid` | `gen_random_uuid()`. |
| `regime_code` | `text` | FK a `special_tax_regimes`. |
| `valid_from`, `valid_to` | `date` | Vigencia: inicio inclusive, fin exclusivo (nulo = sin fin). |
| `rate` | `numeric(7,6)` | Tasa total del comprobante (IGV + IPM). |
| `legal_basis` | `text` | Ley o norma que la fija (1 a 120 caracteres). |
| `created_by`, `created_at`, `updated_at` | | Autoría y fechas. |

Punto de partida sembrado para `pe_mype_restaurants`: 10 % en 2025, 10,5 % en
2026 y 15 % en 2027. Las prórrogas o cambios legales se registran desde
Plataforma › Impuestos (`/platform/taxes`), sin migraciones.

`organization_fiscal_profiles.special_tax_regime` (`text` nulo): régimen en
que la empresa está acogida. FK compuesta `(special_tax_regime, country_code)`
a `special_tax_regimes(code, country_code)`, de modo que un perfil no puede
acogerse a la tasa de otro país.

Reglas:

- Las vigencias de un régimen no se superponen: `EXCLUDE` con `btree_gist`
  sobre `daterange(valid_from, valid_to, '[)')` (409
  `special_tax_rate_overlap`).
- Una vigencia nueva o corregida aplica a todas las empresas acogidas a la vez.
  Lo ya emitido no cambia: los comprobantes guardan una copia del impuesto.
- Impuesto efectivo en una fecha: si el perfil está acogido y una vigencia cubre
  esa fecha, un único componente `special` con el nombre del impuesto del
  perfil y esa tasa; si no, el componente `general` con `tax_rate`.
- **Vencimiento** (`domain.SpecialTaxStatusOn`): se siguen las vigencias
  encadenadas desde hoy (cada una empieza donde termina la anterior).
  `current` si cubren más de 30 días (`SpecialTaxWarnDays`), `expiring` si
  terminan antes y `expired` si ninguna cubre hoy; en ese caso se factura con la
  tasa general hasta que Plataforma registre la nueva vigencia.
- Acogerse es una decisión del administrador de la empresa (padrón SUNAT); el
  sistema no lo infiere. Se marca al registrar la empresa (paso Fiscal del alta,
  `specialTaxRegime` en `TenantOnboardingInput`, que el primer perfil fiscal
  guarda) o después en Impuestos; ambos validan que el IGV reducido sea
  del país del perfil (`ValidateSpecialTaxRegime`, 400
  `invalid_special_tax_regime`). Se audita con `fiscal_profile.updated`; las vigencias,
  con `special_tax_rate.created|updated|deleted`.
- API de empresa: `specialTaxRegime` en `FiscalProfileInput` (400
  `invalid_special_tax_regime` si no existe para el país); el listado de perfiles
  devuelve `specialTaxRegime`, `specialTax` (estado de hoy) y
  `specialTaxRegimeOptions` con sus vigencias.
- API de plataforma (solo `platform_admin`): `GET
  /v1/platform/special-tax-regimes` (vigencias, empresas acogidas y estado),
  `POST /v1/platform/special-tax-regimes/{code}/rates`, `PATCH|DELETE
  /v1/platform/special-tax-rates/{id}`.
- Otros módulos consultan el impuesto efectivo con
  `organizations/contracts.TaxResolver`. Hoy ningún cálculo de POS ni de Ventas
  usa la tasa: el desglose lo hace facturación electrónica.

## Planes y suscripciones SaaS

`subscription_plans` es el catálogo comercial administrado por Plataforma.
Cada plan define precio mensual/anual, moneda, prueba gratuita, límites de
locales y usuarios, módulos habilitados y versión de condiciones. Los precios
del catálogo no sustituyen el precio ya contratado por una empresa.

`GET /v1/platform/organizations` (solo administrador de plataforma) lista todas
las empresas con plan, suscripción, último pago `paid` y una situación de pago
derivada en backend: `none` sin suscripción, `cancelled`, `overdue` para
`past_due`, `trial`, `due_soon` si `renews_at` cae dentro de 7 días y
`up_to_date` en otro caso. Antes de listar aplica el mismo criterio que la
lectura de la suscripción: las suscripciones `trial`/`active` con `renews_at`
vencido pasan a `past_due`. Incluye el resumen por situación sin filtros y los
catálogos de filtro.

`/v1/platform/organizations/{id}/subscription` (GET y PATCH) y
`/v1/platform/organizations/{id}/subscription/payments` (POST) permiten a
Plataforma leer, cambiar y registrar pagos de cualquier empresa sin cambiar el
contexto de sesión. Reutilizan los mismos handlers y reglas que
`/v1/platform/subscription`; sin `{id}` operan sobre la empresa de la sesión.
`/v1/admin/subscription` no acepta `{id}`, por lo que un tenant solo lee la suya.
La respuesta incluye `organization` con nombre comercial, razón social e
identificación fiscal.

`GET /v1/platform/organizations/{id}` devuelve la ficha de solo lectura de una
empresa: datos generales y fiscales, situación de pago, uso frente a los límites
del plan, resumen de la suscripción, pagos confirmados (cantidad, total y
último), administradores (rol de sistema `administrator`) y locales.

`organization_subscriptions` conserva una instantánea contractual por empresa:
plan, ciclo, precio, moneda, estado, periodo vigente, renovación automática,
prueba, cancelación y versión/fecha de aceptación de condiciones. Un cambio de
plan o ciclo toma el precio vigente del plan; cambios administrativos que no
alteran plan ni ciclo conservan el precio y las fechas del periodo existente.

`subscription_payments` registra cobros SaaS independientemente del proveedor
de pago. Un pago confirmado reactiva la suscripción, avanza el periodo desde el
fin del periodo vigente cuando corresponde y vuelve a aplicar los módulos del
plan.

Los límites `max_locations` y `max_users` se validan en backend dentro de la
misma transacción que crea el recurso. Reactivar un usuario inactivo también
valida `max_users` bajo el mismo bloqueo de suscripción: el cupo cuenta usuarios
activos de la empresa, excluyendo cuentas de Plataforma. Editar o desactivar no
consume cupo; confirmar un estado Activo ya vigente es idempotente. Un downgrade se rechaza si la empresa ya
supera los límites del plan destino. Los módulos activos de
`organization_modules` se sincronizan desde `subscription_plans.module_keys`;
solo módulos marcados como disponibles por la plataforma pueden activarse.

La migración 000074 añade `combos` a Emprende sin reemplazar otros módulos,
precios ni límites. Habilita el módulo para suscripciones existentes no
canceladas; nuevas empresas lo reciben mediante el alta normal. Conserva una
instantánea acotada de valores modificados para rollback sin sobreescribir
ediciones posteriores. La lectura del contexto también cruza módulos con el
plan: un indicador activo heredado no habilita funciones ajenas al contrato.

La migración 000075 añade `inventario` y `compras` a Emprende y habilita ambos
para sus empresas con suscripción no cancelada, incluidos módulos ausentes o
inactivos. Nuevas altas los reciben desde el catálogo remoto habitual. Conserva
los módulos previos, precios, límites, suscripciones y roles; no modifica otros
planes. Su respaldo permite rollback sin eliminar habilitaciones preexistentes
ni sobrescribir ediciones administrativas posteriores.

La migración 000090 homologa los planes acumulativos: Emprende queda con la
operación de venta y atención más `whatsapp_bot`; Impulso y Escala suman
`reservas`, `recetas`, `inventario`, `kardex`, `compras` y `costos`. Las
suscripciones Emprende no canceladas con Inventario o Compras activos pasan al
plan inactivo `emprende-abastecimiento`, copia de precio y límites de Emprende
con sus módulos previos más Concierge. Sincroniza `inventario`, `compras`,
`costos` y `whatsapp_bot` en suscripciones no canceladas de esos planes. No
cambia precios, límites, descripciones, roles ni el plan `legacy`. El rollback
restaura solo filas que no fueron editadas después.

### Límite mensual de Fudia Concierge

La migración 000091 añade `subscription_plans.max_concierge_conversations`
(NULL = ilimitado; 500/1500/4000 para emprende/impulso/escala y el valor de
Emprende en `emprende-abastecimiento`). Solo `PlatformPlanView` (catálogo de
Plataforma) lo expone; `SubscriptionPlanView`, usado en `/v1/admin/plans` y en
la suscripción de la empresa, no lo incluye.

- `concierge_usage_settings`: una sola fila con el modo global
  (`measure`/`warn`/`enforce`, inicial `measure`), `warn_percent` (inicial 80)
  y quién lo cambió.
- `organization_concierge_limits`: excepción por empresa; una fila con
  `max_conversations` NULL es ilimitada; sin fila rige el tope del plan.
- `concierge_monthly_usage`: contador por empresa y mes (zona horaria de la
  empresa) con conversaciones y rechazos. Abrir una conversación bloquea esta
  fila, de modo que dos aperturas concurrentes no superan el tope.
- `concierge_conversations`: una fila por `conversationId` de Concierge y
  empresa (`kind` `table` o `delivery`); reabrir el mismo id no cuenta otra vez.
- `concierge_token_usage`: tokens de entrada y salida por turno (`request_id`)
  y nivel (`lite`/`flash`), idempotentes por conversación, turno y nivel, y
  atribuidos al mes de la conversación.

`POST /v1/integrations/concierge/{token}/conversations` registra la atención:
201 nueva, 200 si ya existía y, solo en modo `enforce` con el tope efectivo
alcanzado, 409 `concierge_conversation_limit_reached` (el rechazo suma en
`rejected_conversations`). Las conversaciones ya registradas siempre se aceptan.
`POST .../conversations/{conversationId}/usage` guarda los tokens del turno y
nunca rechaza: una conversación desconocida se registra y cuenta sin aplicar el
tope. Las rutas `/v1/platform/concierge-usage*` y
`/v1/platform/organizations/{id}/concierge-usage` exigen administrador de
plataforma; `alert` es `none` en modo `measure`, `warning` desde el porcentaje
de aviso y `reached` al 100 %.

### Zona horaria sugerida en onboarding

`platform_countries.default_timezone` contiene una sugerencia IANA editable en
el formulario del primer local. La migración 000069 inicializa los países del
catálogo a partir de IANA tzdb; una cadena vacía indica que no existe sugerencia.
El catálogo de onboarding expone `defaultTimezone` junto a moneda y prefijo
telefónico. La elección final se valida con `time.LoadLocation` y se persiste
como zona del primer local y valor inicial de la empresa. No se restringe al país:
los locales posteriores mantienen zonas independientes. La migración no modifica
empresas ni locales existentes.

## Catálogo de combinaciones de inventario

Migración 77: `inventory_presentation_types` y `inventory_unit_combinations`
son catálogos por empresa. Plantillas en base de datos inicializan empresas
existentes y nuevas, con Paquete–Botella/Lata, Saco–Kilogramo, Bolsa–Kilogramo,
Bidón–Litro y otros pares. Conserva Caja/Paquete para las unidades de clientes
anteriores y las combinaciones históricas personalizadas.

El catálogo relaciona unidad base y tipo de presentación, sin factor universal.
`inventory_presentations.units_per_presentation` mantiene la conversión propia
del artículo; `is_default` tiene un índice único parcial por empresa/artículo.
El tipo unidad mantiene factor 1. Otros tipos admiten contenidos positivos con
tres decimales, incluso bolsa de 0.5 kg. La recepción multiplica cantidad por
contenido; las ventas descuentan la unidad base. Las instantáneas de documentos
no cambian al agregar una conversión o elegir otra predeterminada.

Las nuevas combinaciones y preferencias se guardan bajo bloqueo y auditoría
transaccional. No mueven stock. Los UUID los genera PostgreSQL. El rollback se
rechaza si hay presentaciones custom o factores incompatibles con el modelo
anterior; nunca los convierte ni descarta para forzar una reversión.

## Atribución de turnos de caja

La migración 79 incorpora `cash_shift_reports`: una instantánea JSON versionada
por empresa, local y turno, con UUID generado por PostgreSQL. Cierre, conteo,
salida del equipo, informe y auditoría se confirman en una sola transacción.
Nombres, fechas, moneda, zona horaria y líneas quedan conservados aunque
posteriormente se renombren usuarios o catálogos. El rollback de la migración
rechaza eliminar informes emitidos.

`cash_shifts.opened_by` conserva quién abrió el turno y `closed_by` registra al
usuario autenticado que lo cerró. Retirar a alguien del equipo no modifica esos
hechos. `cash_shift_users` conserva las asignaciones y sus fechas de retiro;
`activeUserNames` expone únicamente el equipo vigente del turno abierto y devuelve
un arreglo vacío al cerrar. La búsqueda de turnos admite al abridor, al autor del
cierre y a los integrantes actuales, siempre dentro de la empresa y local.


## WhatsApp multiproveedor (120–122)

`platform_whatsapp_channels` mantiene un único registro actual por país con
proveedor, revisión, verificación y marca de reconciliación. Los registros previos
se archivan sin borrado. `platform_whatsapp_channel_history` registra actor,
instantáneas y fecha. `platform_whatsapp_routes` conserva referencias inmutables
de transporte; no son otros canales operativos ni contienen credenciales.

`concierge_customer_identities` separa PN verificado de alias opacos del proveedor.
Un LID nunca se convierte a teléfono por su forma; solo evidencia autenticada
permite vincular su historial a un PN. `concierge_venue_visits` guarda identidad,
empresa/local reales, cliente existente opcional, última visita y cantidad.
`concierge_conversation_origins` fija canal y destinatario por atención; repetir
su apertura no incrementa visitas. Los UUID propios se generan en PostgreSQL.

Los avisos al cliente y a centrales fijan su canal en la creación. Cambiar la
configuración del país no cambia el remitente de una conversación o aviso antiguo.
Estos datos y la administración de números son exclusivos de Fudia.
