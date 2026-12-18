# API

## Hora de referencia del calendario de reservas (2026-12-08)

GET /v1/admin/reservations agrega observedAt con la hora del snapshot de PostgreSQL,
tanto en lista como en calendario. Se obtiene junto con los defaults del local
en la transacción de lectura existente, sin otra consulta ni reloj por fila.
Los clientes lo anclan a la recepción del resultado para que un reloj local
adelantado o atrasado no cambie el comienzo o duración visual de la tolerancia.
La conversión de startsAt y la zona horaria del local no se modifican. La
autorización, disponibilidad, bloqueo y barrido de No asistió siguen en backend.

## Próximo cambio horario del plano de Salón (2026-12-07)

GET /v1/admin/orders/floor agrega observedAt (hora de PostgreSQL) y nextChangeAt
(opcional): el próximo inicio o fin de bloqueo por reserva pendiente/confirmada
del mismo local, con mesa activa. Se excluyen tolerancia cero, estados terminales
y esperas vencidas; el fin usa el mínimo de duración y tolerancia. Las mesas y
este plazo se leen en un batch, sin consultas por mesa ni escrituras periódicas.
Las tareas de reservas publican los cambios horarios por Firestore. El cliente
no programa relecturas HTTP por nextChangeAt: el reloj visual se mantiene local.

## Disponibilidad administrativa por intervalo (2026-12-07)

`GET /v1/admin/reservations/availability` requiere `reservations.manage` y deriva
empresa/local de la sesión. Parámetros: `startsAt` RFC3339, `durationMinutes`
(15–360), `guests` (1–100), `excludeId` opcional al editar. Una sentencia devuelve
las mesas activas de tipo table con id, nombre, capacidad y `available`, sin datos
de otros clientes ni límite de 100 mesas. Comparte la expresión de conflicto
con alta, edición y selección de mesas de Concierge. Se reserva el intervalo
semiabierto `[inicio, inicio + duración)`, sin sumar tolerancia: 08:30 cruza
08:00–09:00; 09:00 es contiguo y se permite. Estados pending/confirmed/seated
bloquean; terminales liberan. Las cuentas abiertas y clientes aún sentados también
bloquean un intervalo que contiene el momento actual; su ocupación sin fin conocido
no impide programar un intervalo futuro. El guardado vuelve a validar bajo el
candado de mesa y la exclusión de PostgreSQL. Conflicto: 409 `reservation_conflict`.

## Calendario administrativo de reservas (2026-12-07)

`Reservation.canEdit` proyecta si está Pendiente/Confirmada y aún no inició.
PATCH exige además `reservations.manage`, empresa y local de la sesión. Relee
estado y hora original bajo bloqueo y la escritura comprueba `starts_at >
clock_timestamp()`; una reserva que ya inició devuelve 409
`reservation_not_editable`, aunque se intente moverla a una fecha futura. La
repetición idempotente de una edición confirmada mantiene su recibo original.
Las acciones de asistencia y garantías conservan sus transiciones propias.

`GET /v1/admin/reservations?view=calendar&from=YYYY-MM-DD&to=YYYY-MM-DD`
reutiliza `reservations.read`, empresa y local de la sesión, búsqueda `q` y
estado `status`. El período es semiabierto, de 1 a 42 días del local. Su zona
IANA se toma de `locations`, nunca del navegador. Incluye reservas cuyo intervalo
se cruza con el período, incluso si empiezan antes. Devuelve todas ordenadas por
inicio; `page` y `pageSize` no recortan el calendario. `items`, `total`, `page=1`,
`pageSize=total` y los valores por defecto mantienen la forma de la lista.
Rangos ausentes, invertidos, excesivos o mal formados devuelven 400
`invalid_reservation_range`. La lista ordinaria conserva su contrato paginado.

Reservas, cantidad y preferencias se leen en una transacción de solo lectura
con aislamiento repetible; el calendario no hace consultas por día o reserva.
La prueba `reservation_calendar_integration_test.go` cubre más de 100 reservas,
límites de medianoche, cruce de día, filtros y aislamiento de empresa/local.

## Solicitudes de reserva desde el chat web (2026-12-06)

`GET /v1/integrations/concierge/{token}/reservation-options`,
`POST .../reservation-availability` y `POST .../reservations` consumen el contrato
`service/contracts.OnlineReservations`. HMAC, empresa/local derivados del QR y
módulos efectivos Concierge y Reservas se validan en backend. OpenAPI documenta
los DTO completos. Fechas y final del intervalo usan la zona IANA del local.

La disponibilidad del chatbot (desde 2026-12-11) no compara personas con sillas;
conserva `guests` (1–100) y comprueba todo el intervalo semiabierto de 90
minutos. Pending/confirmed/seated bloquean; terminales no. Una reserva activa sin
mesa obliga a coordinación manual. Al crear se bloquea el conjunto de mesas
candidatas ordenado por UUID en una consulta y se relee disponibilidad después
de cualquier espera. Se asigna la menor mesa libre sin cruces, aunque su cantidad
de sillas sea menor que `guests`. No se modifica la cantidad configurada de sillas.
La validación administrativa de mesas conserva su política propia. No hay N+1.

Migración 000180 agrega `locations.reservation_auto_confirm DEFAULT false`.
LocationInput permite omitirlo para preservar la preferencia al actualizar;
`false` explícito la desactiva. Solo la reserva web respeta esta opción: apagada
crea pending, encendida confirmed. La garantía queda independiente y sin cobrar.
Se revalida la política aceptada y el horario futuro antes de crear.

La clave idempotente deriva de conversación/solicitud y se limita al local.
Reserva, cliente prerregistrado y recibo se guardan en la misma transacción;
el reintento recupera el recibo antes de revalidar fecha/política. El recibo
incluye datos reconocibles, mesa/zona y estado real, nunca IDs/códigos internos.
Pruebas cubren simultaneidad entre grupos de distinto tamaño, cruces, política, zona, depósito,
aislamiento y reversión transaccional de la migración.

## Bandeja de Pedidos

La bandeja inicia en «Todos» (sin `status`). El catálogo de estados operativos
no incluye «Abiertos» ni agrupaciones adicionales. `listo` («Por entregar»)
incluye los deliveries `en_camino`: cada fila publica `operationalStatus`
para la columna y conserva `status` para las acciones y el detalle del reparto.
Solo la recepción del cliente pasa el delivery a «Entregado»; la salida del
local y el cobro mantienen sus transiciones actuales. Los filtros antiguos
`abiertos` y `en_camino` siguen aceptándose por compatibilidad.

Los conteos por canal respetan búsqueda y estado, pero abarcan todos los
canales antes de paginar. Los estados disponibles respetan búsqueda y canal,
más el elegido aunque no tenga coincidencias. Primero se listan pedidos por
atender y después entregados/cancelados; cada grupo va por fecha descendente,
sin depender del cierre de cuenta ni del pago. La migración 000146 agrega
el índice de ese orden sin retirar el anterior durante el despliegue gradual.

### Cola de atención del Dashboard (2026-12-06)

`GET /v1/admin/orders?attention=true&page=1&pageSize=6` devuelve hasta seis
pendientes del local activo; con otra paginación sirve el enlace «Ver todos».
Es optativo: omitir `attention` conserva el listado habitual. La selección se
calcula antes de paginar, sin ventana de fecha y con organización/local de sesión.
Excluye entregados (aunque deban dinero), cancelados, finalizados y en camino.

Orden: preparación atrasada, listo para entregar/despachar, nuevo por confirmar,
confirmado/en preparación. El atraso exige un plato aún preparando con inicio
real y `products.prep_minutes > 0`; su vencimiento es inicio + minutos, igual que
Cocina. No se deduce un límite si falta alguno. Los platos entregados/listos ya
no generan atraso. En cada grupo se usa `attention.since` ascendente: vencimiento
más antiguo, última preparación pendiente que quedó lista o inicio de espera de
las líneas pendientes. Desempate estable por creación e id. En datos históricos
sin líneas de servicio se usan las rondas; sin ellas se conserva creación como
referencia de espera y no se inventa una hora de preparación.

La fila publica `attention.{reason,label,since}`, con etiquetas de dominio. Los
conteos y opciones respetan el mismo alcance, búsqueda y estado. Las lecturas van
en el batch existente; preparación/rondas se agregan por conjunto, sin consultas
por fila. Editar o cobrar no reinicia el reloj: nunca usa `orders.updated_at`.
No necesita migración ni nuevos permisos.

## Adiciones a delivery y recojo de Concierge

`POST /v1/integrations/concierge/{token}/delivery-orders` acepta `orderId` y
`expectedOrderTotal` para agregar exclusivamente platos nuevos al pedido de esa
conversación. Bajo bloqueo de pedido se revalidan empresa/local, asociación a
la conversación, estado Nuevo/Confirmado/En preparación, ausencia de pagos y
de cierre o reparto coordinado. No se busca ni agrupa por teléfono.
Conserva pedido, platos anteriores y tarifa de envío; cada adición tiene su
propio `requestId` idempotente, ronda de cocina y auditoría. Solo sus platos
quedan Sin enviar hasta revisión de caja. Un total previo cambiado responde
`order_changed` y exige nuevo resumen, sin crear otro pedido como alternativa.
El estado del pedido publica sus productos y `supportsAdditions`; Concierge
no envía una adición a un backend que no declare esta capacidad.

La creación de artículos desde Compras y las altas de catálogo desde entradas
de Inventario rechazan nombres ya registrados en productos o insumos de la
empresa, incluidos inactivos. Se ignoran mayúsculas y espacios repetidos;
distintas empresas mantienen catálogos independientes. Responde
`409 inventory_item_name_taken`. La validación se realiza dentro de la
transacción con bloqueo por empresa y nombre, para impedir altas simultáneas
duplicadas. Vincular un producto existente sigue reutilizando su ficha.

`PATCH /v1/admin/inventory/items/{id}/settings` acepta `name` opcional (1–160
caracteres tras quitar espacios de los extremos). Con `inventory.manage`, edita
el artículo de la empresa y los niveles del local activo en una sola transacción.
Un producto vinculado se renombra a través del contrato de Menu; conserva sus
identificadores, precios, recetas, existencias y documentos anteriores.
El mismo bloqueo por nombre protege creación y edición; el propio artículo y
su producto vinculado no cuentan como duplicados. Un conflicto responde
`409 inventory_item_name_taken`, sin guardar tampoco los niveles. Omitir `name`
conserva el comportamiento de los clientes anteriores.

`GET /v1/admin/orders/{id}` y su equivalente operativo incluyen
`paymentReferences` en el detalle: números de operación ingresados al cobrar,
con el nombre del medio de pago y en orden de registro. La proyección omite
referencias vacías y conserva las de cobros luego devueltos como historial.
Se lee en el mismo batch del pedido, con su empresa y local de sesión; no
modifica los permisos de Caja ni expone identificadores de pagos en pantalla.

POS acepta `cash.manage` o una asignación activa en `cash_shift_users` para
registrar cobros individuales/divididos. Mantiene un turno abierto obligatorio,
alcance empresa/local y bloqueo del pedido. `GET pos/access` (Admin y Operación)
solo devuelve el turno mínimo del usuario o null. `SessionContext.cashCollection`
es una capacidad temporal, independiente de roles, `permissions` y `menuAccess`.
La lectura temporal incluye cuentas abiertas con saldo y pagos del turno; las
lecturas permanentes ya autorizadas se conservan. Selector y asignación excluyen
administradores, autoasignaciones, inactivos y usuarios ajenos al local. Retirar y
cerrar revocan bajo bloqueo transaccional y conservan las filas históricas.

El catálogo administrable de medios de pago expone `catalogTotal` y
`catalogLimit` junto a la paginación. El total del catálogo incluye inactivos y
no cambia con filtros; `total` sigue siendo el resultado filtrado. Un quinto
registro se rechaza con `409 payment_method_limit` bajo bloqueo de empresa,
también ante altas concurrentes. Editar o desactivar conserva el registro y su
historial. La precarga crea cuatro medios en Perú y dos en otros países.

`POSOrderDetail.receiptContext` expone identidad actual de empresa/local,
dirección/teléfono y moneda/zona del perfil fiscal del local, con el mismo permiso
`orders.read` y alcance de sesión. Permite un ticket operativo de pago de 80 mm;
no emite un comprobante fiscal ni genera series/SUNAT. Leer el detalle no registra
pagos. No requiere migración ni amplía permisos.

REST JSON descrito en api/openapi.yaml. Los errores usan código estable, mensaje
seguro y correlationId. Paginación, filtros, idempotencia y concurrencia se
definen en OpenAPI antes del frontend.

`GET /v1/admin/locations/available` devuelve los locales activos autorizados por
la sesión: todos los de la misma empresa para el rol reservado Administrador de
empresa; solo los asignados para otros roles. `POST /v1/admin/switch-context`
valida nuevamente el destino y conserva la sesión opaca. La autorización después
del cambio aplica el mismo alcance, sin conceder acceso de plataforma. No requiere
migración ni modificar manualmente asignaciones existentes.

Inventario expone `InventoryItem.unitCountable` desde el catálogo de unidades de
la empresa. El PATCH de niveles rechaza fracciones en mínimo u óptimo
con `400 fractional_inventory_settings` para unidades contables, antes de
normalizar mínimo ≤ óptimo. Las medibles admiten decimales. No convierte
existencias ni niveles históricos y conserva alcance de empresa/local y permisos.
El frontend ya no expone ni envía `reorderPoint`. El atributo permanece obsoleto
en el contrato para clientes anteriores; al omitirlo se iguala al mínimo, de modo
que un valor histórico no limite el óptimo. No se elimina la columna ni se
reescriben registros al desplegar.

## Registro por lote de mesas

`POST /v1/admin/tables/batch` exige `tables.manage` y sesión de empresa/local.
Acepta hasta 500 filas y conserva el orden de entrada en la respuesta. Valida
zonas activas bajo bloqueo compartido, inserta todo el lote y registra una sola
auditoría con los UUID creados en una única sentencia SQL transaccional. No hay
consultas por fila ni auditoría después del guardado. Cualquier conflicto o fallo
de auditoría revierte todo el lote. Los UUID y tokens QR se generan en PostgreSQL.
No requiere migración ni cambia los permisos existentes.

El token QR (32 caracteres hexadecimales) se deriva de `gen_random_uuid()`, que
es nativo de PostgreSQL y usa su generador criptográfico, en el alta individual,
el lote y la regeneración. No se usa `pgcrypto.gen_random_bytes`: una base
restaurada desde un volcado puede dejar `pgcrypto` en un esquema fuera del
`search_path` (por ejemplo `extensions`), y entonces todo registro de mesas
fallaba con 503 aunque el resto de la aplicación funcionara.

Errores 503 del lote: `tables_not_saved` indica que PostgreSQL rechazó la
sentencia y no se guardó nada, por lo que se puede reintentar; `tables_unavailable`
queda para resultados no confirmados (cancelación, corte o conexión). Los 409
siguen siendo `table_conflict` y el alta individual ya no presenta un error
técnico como nombre duplicado. Toda respuesta 5xx construida con
`apperror.Wrap` registra `api_error` con el mismo `correlation_id` de la
respuesta, `sql_state` y el mensaje de PostgreSQL; el cliente solo recibe el
mensaje seguro.

La API cancela el procesamiento a los 30 s y conserva 35 s para responder; el
BFF espera hasta 40 s. La conexión PostgreSQL usa 5 s como límite por defecto
si `connect_timeout` no está configurado. Estos límites no garantizan respuesta
si se corta la red después del commit: el cliente no reintenta escrituras y
presenta el resultado como no confirmado, conservando borrador y refrescando
el listado antes de una posible repetición.

## Resumen administrativo del restaurante

`GET /v1/admin/dashboard` exige `dashboard.read` y alcance de empresa/local de
la sesión. Los agregados se leen en una transacción de solo lectura con snapshot
repetible: indicadores, gráfico, productos y `operations` describen la misma
instantánea. Cualquier error de lectura responde 503, nunca listas vacías falsas.
`businessDate` usa la zona horaria del local; las reservas de hoy usan esa fecha.
`period` (`today` por defecto, `7d` o `30d`; otro valor responde 400) define la
ventana de `salesNet`, `paidOrders`, `averageTicket`, `topProducts`, `trend` y los
desgloses `salesByChannel`, `salesByPaymentMethod` y `salesByCategory`.
`hourlySales`, reservas y `operations` siempre son del momento actual.
`topProducts`, `salesByCategory` y el reporte de Productos solo cuentan líneas de
carta (`item_type` `product` o `combo`): la garantía de reserva retenida suma en
Ventas, pero no es un plato ni tiene categoría (como en Rentabilidad).
Cada fila de `topProducts` trae `productId` (el producto del catálogo más vendido
con ese nombre; `null` para ítems sin producto) e `imageUrl`: la versión mediana
de la foto, firmada por el catálogo mediante el contrato publicado
`menu/contracts.ProductPhotos` **después** de cerrar la instantánea (la firma es
E/S remota). La foto es opcional: si el almacenamiento no responde se conserva la
URL guardada o `null`, sin fallar el resumen.
`paidOrders` cuenta pedidos no cancelados cuyos cobros, netos de devoluciones,
cubren el total y cuyo último cobro cae en la ventana: cada pedido cuenta una sola
vez, en el periodo en que se terminó de pagar, aunque tenga abonos de días
anteriores. `averageTicket` promedia los totales de esos pedidos y los productos
más vendidos usan la misma definición, ordenados por importe. `previous` repite
ventas, pedidos y promedio para la ventana de comparación **cortada a la misma
hora local**: el mismo día de la semana anterior hasta esta hora para `today` y la
ventana inmediatamente anterior de igual duración hasta el mismo instante de hace
7 o 30 días; nunca se compara un día en curso con uno completo. `trend` es por hora
para `today` (horas con movimientos de hoy o de la comparación) y por día para 7 y
30 días (todos los días, con 0 cuando no hubo ventas); `trend.now` indica el tramo
en curso y cada punto trae `previous` completo como referencia del gráfico.
`criticalStock` suma los artículos activos en el local seleccionado que Inventario
muestra como «Sin stock»
(existencia ≤ 0) o «Stock bajo» (mínimo > 0 y existencia ≤ mínimo), con el mínimo
del local si está configurado y si no el del artículo; la disponibilidad de
productos con control por inventario usa ese mismo mínimo. Solo incluye artículos
asignados y activos en ese local, o con saldo anterior sin asignación explícita;
excluye los desactivados en el local y los que solo se usan en otros locales.
`operations.tablesOccupied` solo cuenta mesas de servicio (`service_type='table'`),
igual que `tablesTotal`; `tablesBillRequested` cuenta las ocupadas con la cuenta
pedida, y `tableMinutesAverage`/`oldestTable` miden desde el primer pedido aún
activo de cada mesa (null sin mesas ocupadas). La ocupación es la misma del plano
del Salón: cualquier canal con la mesa asignada, incluidos los pedidos por QR
(`whatsapp`) hasta entregarse. `GET /pos/orders` acepta `channel` para cotejar
Ventas con el dashboard: Salón y WhatsApp se filtran por separado, y Recojo
incluye mostrador. `q` continúa buscando solo pedido, cliente o mesa;
`channelOptions` viaja en el mismo listado, sin otra consulta de catálogo.
En `salesByChannel`,
`orders` y `averageTicket` usan la definición de `paidOrders`; su suma es
`paidOrders`. Canal y medio de
pago restan las devoluciones en el canal y medio del cobro que revierten; las
categorías usan la misma definición de pedido pagado que los productos.
`salesByCategory[].revenue` se serializa como decimal con dos decimales: el
redondeo se aplica al agregado final, no a cada línea ni a los valores almacenados.
Se conserva la integridad de `salesNet` ante ajustes/devoluciones existentes.
`operations` consolida saldos de pedidos no cancelados ni finalizados (también
anteriores), pagos parciales, mesas activas ocupadas, colas de cocina y delivery,
cajas activas, turnos abiertos y productos agotados. El efectivo esperado suma
aperturas y movimientos de efectivo de los turnos abiertos, no pagos con tarjeta.
Si hay una caja ciega y el usuario no tiene `cash.expected.read` ni privilegio
administrador, `cashBalance` es null. La disponibilidad respeta cupos por día,
inventario, control manual, horarios y opciones requeridas de menús/combos.
No requiere nuevas tablas ni migraciones. El panel consolida el local seleccionado,
no suma locales ni monedas distintas.

El historial de Ventas consume `GET /v1/admin/pos/orders?paymentStatus=paid` y
abre su detalle mediante `GET /v1/admin/pos/orders/{id}`, con `orders.read` y
alcance de empresa/local. Devuelve productos, subtotal, delivery, total y pagos
netos de devoluciones. Cada pago incluye `methodName` desde el catálogo de su
empresa, incluso si el medio quedó inactivo; no se reconstruyen nombres en cliente.
El listado incluye `paymentMethods`: nombres únicos ordenados del catálogo de la
empresa para pagos con importe neto positivo. Incluye medios ahora inactivos,
excluye cobros totalmente devueltos y devuelve `[]` cuando no hay cobros vigentes.
El agregado SQL respeta empresa/local y no exige consultas adicionales por fila;
pagos divididos conservan todos sus medios en una única venta paginada.

## Responsable de la atención en mesa

Crear una comanda manual de Salón asigna `orders.waiter_id` al usuario autenticado de la empresa;
el cliente no puede elegirlo ni sustituirlo en una edición. `Order` expone
`waiterId`, `waiterName` y `collectedByNames` en Pedidos, Salón y detalle de POS.
Los nombres de cobro proceden exclusivamente de `payments.created_by`; no se
atribuyen al abridor de caja ni al mozo. Un pago dividido conserva todos sus autores.
Las proyecciones SQL respetan empresa/local y no hacen peticiones por cada fila.

Editar, cancelar, enviar a cocina o confirmar la entrega de una mesa asignada
exige `orders.manage` y ser su mozo. Otro usuario recibe 403
`order_assigned_to_another_waiter`, incluso con un permiso amplio. La propiedad
se verifica bajo el mismo bloqueo de pedido que protege la mutación. La lectura
sigue disponible con `orders.read`. Cocina conserva `kitchen.manage` para preparar
y POS exige permiso administrativo o autorización temporal, además de asignación
a turno abierto para cobrar: no cambian el mozo.
Los pedidos sin asignación conservan sus permisos anteriores; no se asigna un mozo
ficticio a WhatsApp. La asignación pertenece al pedido/servicio, no a la mesa permanente.

Un administrador de plataforma que opera un tenant ajeno no se convierte en mozo
de esa empresa: no se persiste una asignación que cruce la frontera del tenant.

La migración 000072 agrega una FK por empresa y vincula las comandas históricas
manuales de Salón a su autor original cuando pertenece a la misma empresa.

## Alta manual de delivery

Los tipos manuales son `mostrador` (venta por mostrador), `recojo` («Recojo en
local») y `delivery`, publicados en `manualChannelOptions`. Mostrador no es una
modalidad de entrega separada: el catálogo `channelOptions` de pestañas lo
omite y las lecturas de Pedidos, Cocina y POS lo devuelven como `recojo` con
`origin=counter`. Desde la venta por mostrador (2026-11-02) el alta con
`mostrador` se guarda como `mostrador` (antes se normalizaba a `recojo`). Los filtros `recojo` y `mostrador` incluyen ambos
códigos en Pedidos/Cocina; los conteos y el desglose del dashboard los suman una
sola vez bajo `recojo`. No se reescribe la base ni se pierde auditoría. El origen
WhatsApp y sus vínculos de Concierge permanecen intactos, sin inferirlos desde
la modalidad de entrega. No requiere migración.

Las pestañas de Pedidos y Cocina son tipos de atención: `channelOptions` de
`GET /v1/admin/orders` y del KDS es `domain.ServiceChannels` (Salón, Recojo en
local, Delivery). El canal guardado no cambia: `whatsapp` sigue identificando el
pedido QR de mesa creado por Concierge, pero `domain.ServiceChannel` lo agrupa en
`salon` para `channelCounts`, y el filtro `channel=salon` incluye `whatsapp` en
Pedidos y Cocina. `domain.Channels` (con WhatsApp) se mantiene para validación,
etiquetas e historial de otros módulos. `statusOptions` (2026-11-20) solo lista,
en el orden del catálogo `domain.Statuses`, los estados con al menos un pedido
para la búsqueda y el canal pedidos (sin aplicar el filtro de estado), más el
estado elegido aunque ya no tenga pedidos; «Todos los estados» y «Abiertos» los
agrega la interfaz.

`POST /v1/admin/orders` conserva `orders.manage` y el alcance de empresa/local
derivado de la sesión. Delivery requiere nombre, teléfono válido de 7 a 15 dígitos
y dirección; el número admite `+` inicial y separadores habituales. El envío es
no negativo y no puede asociarse una mesa. `sendToKitchen=true` registra el estado
Confirmado para la cola existente de Cocina. Precios, composición y disponibilidad
se revalidan en backend; el cliente no necesita enviar precios ni nombres comerciales.
No se requieren tablas ni migraciones nuevas para esta capacidad. Despacho y cobro
conservan sus endpoints, permisos y transacciones actuales. En un local con
Delivery Fudia, el pedido confirmado se ofrece a sus centrales (sección siguiente);
zonas por polígono y seguimiento geográfico siguen fuera de este alcance.

## Lookups de catálogo

`GET /v1/admin/product-availability` (y su alias de Operación) incluye en cada
producto `description` (cadena vacía si no tiene) y `allergens` (nombres
legibles asignados al producto, lista vacía si no tiene) para la ficha del plato
en la carta de la comanda; no se necesita otra consulta ni un catálogo local.

`PATCH /v1/admin/product-availability/{productId}` (y su alias de Operación)
exige `menu.manage` y `reason` no vacío de hasta 240 caracteres para cambios
manuales de cupo o Agotado/Reactivar. Estado y cantidad conservan sus invariantes;
el motivo no sustituye `note`. Guarda valores anteriores/nuevos, porciones
vendidas al cambiar, fecha operativa, autor y motivo en `audit_log` dentro de
la misma transacción: si falla auditoría no cambia disponibilidad. Un reintento
con el mismo estado/cupo/nota no crea otro cambio. La hora usa `clock_timestamp()`
después de bloquear el producto para ordenar cambios concurrentes correctamente.

`GET /v1/admin/product-availability/{productId}/history` y el alias de Operación
exigen `menu.read`, filtran empresa/local de sesión y producto y paginan todos
los días en orden descendente estable. Conteo y filas comparten snapshot.
Los eventos antiguos sin metadata devuelven null, sin inventar valores/motivos.
La migración 78 añade solo un índice parcial de lectura; no altera cantidades.

`POST /v1/admin/products` exige `menu.manage` y `initialPortionQuantity` entera
positiva cuando `quantityControl=portions`. Sin control e Inventario no aceptan
ese campo. Producto, porciones de hoy del local de sesión y auditoría se confirman
en una transacción; cualquier fallo revierte todos los registros. La fecha se
deriva de la zona del local en PostgreSQL, nunca del navegador. PATCH comercial
no admite cantidad inicial ni modifica la cantidad diaria; Disponibilidad conserva
los ajustes y el control de Agotado/Reactivar. No requiere migración.

Los endpoints usados por autocompletes exponen `q`, `page` y `pageSize` y devuelven `items`, `total`, `page` y `pageSize`. El backend nunca obliga al frontend a descargar el catálogo completo: la apertura puede pedir una página pequeña y las búsquedas posteriores recorren la paginación según necesidad.

## Filtros por fecha

- `GET /v1/admin/pos/orders` admite `from` y `to` sobre `orders.created_at`,
  consistente con la fecha visible de Ventas. Aplica el mismo rango al conteo y
  al listado paginado; admite límites independientes y rechaza rangos invertidos
  con 400 `invalid_order_date_filter`. Sin fechas conserva el historial completo.
- Los filtros `from` y `to` reciben fechas ISO (`YYYY-MM-DD`) y se validan; un
  valor con otro formato responde 400.
- Cuando el campo filtrado es un `timestamptz` (`created_at`), los límites se
  interpretan en la zona horaria del local activo: `from` es la medianoche local
  de ese día y `to` es exclusivo hasta la medianoche local del día siguiente.
  Nunca se compara un `timestamptz` directamente contra `::date`, porque eso
  aplica la zona de la sesión de PostgreSQL (UTC) y desplaza los días.
- Los campos que ya son fechas de negocio (`business_date`) se comparan
  directamente.

## Fechas auditables de Caja

`GET /v1/admin/cash-shifts/{id}/report` requiere `cash.read` y alcance de empresa
y local. Devuelve identidad, turno, productos de pedidos con cobros, cada pago
con medio/autor/referencia, movimientos con motivo/autor, denominaciones y
totales monetarios decimales. `EXISTS` evita duplicar productos por pagos
divididos. Los valores de productos son del pedido completo: no se prorratean
como cobros del turno. Reversos se atribuyen al turno donde se registraron.
Los turnos abiertos se leen en una instantánea consistente; los cerrados nuevos
devuelven la copia persistida. Los cierres antiguos se reconstruyen y se
identifican mediante `persisted=false`, sin inventar una instantánea histórica.
En cierre ciego, sin `cash.expected.read`, el informe abierto responde 403 y
solo queda disponible después del cierre. Ninguna consulta registra movimientos.
El cierre conserva su respuesta `CashShift`, pero guarda el informe antes de
confirmar la transacción. Fallar en el informe revierte también el cierre.
Despliegue: aplicar migración 79 y actualizar/recrear el backend; ejecutar solo
migraciones no incorpora rutas nuevas a una imagen antigua.

Los timestamps `CashShift.openedAt`, `CashShift.closedAt` y
`CashMovement.createdAt` se serializan en RFC 3339 UTC con sufijo `Z` y precisión
de microsegundos, independientemente de la zona horaria de la sesión PostgreSQL.
`closedAt` permanece null mientras el turno esté abierto. `businessDate` es una
fecha de operación distinta y no reemplaza apertura ni cierre. Las lecturas de
cajas, turno actual, historial y detalle usan la misma proyección. No cambia
el instante almacenado ni se necesita una migración.

## Cuenta de mesa y destinos de atención

`GET /v1/admin/products` devuelve `ProductListItem`: añade `availableQuantity`
e `inventoryUnit` a los datos comerciales. Se calcula en una consulta paginada,
por empresa y local de sesión, con la fecha local para las porciones. No cuenta
cupos de otros días ni existencias de otros locales. Sin control devuelve null;
agotado, inactivo o fuera de horario devuelve cero para controles con cantidad.
La descripción permanece en el contrato para editar sin perder información.

- `GET /v1/admin/service-destinations` entrega el catálogo de destinos; Productos también devuelve `serviceDestinationOptions`.
- `POST /v1/admin/orders/{id}/items` agrega solo consumo nuevo a cuenta Abierta con `requestKey`, cantidades y elecciones. Precios, cupos e inventario se validan en backend. Cuenta cerrada devuelve `409 order_bill_closed`; los reintentos de rondas ya confirmadas conservan idempotencia.
- `POST /v1/admin/orders/{id}/bill/close` exige todos los productos entregados y pasa la cuenta a Por cobrar sin liberar la mesa. Productos pendientes o agregado distinto de Entregado devuelven `409 products_not_delivered`. Cobros individual y dividido de Salón exigen este cierre y verifican de nuevo cada producto bajo bloqueo del pedido.
- `PATCH /v1/admin/orders/{id}/service-items/{itemId}/deliver` entrega una línea lista. Las tres mutaciones exigen `orders.manage`, tenant/local y mozo asignado.
- `POST /v1/admin/orders/{id}/items/{itemId}/cancel` (`orders.manage`, mozo asignado e `Idempotency-Key`, cuerpo opcional `{"reason"}`) retira una línea puntual que aún no entró en preparación ni fue entregada (o `direct` sin entregar), siempre que no sea el único producto del pedido ni existan pagos o beneficios en conflicto; revierte stock/porciones/lotes/receta, recalcula totales, limpia rondas vacías y devuelve el pedido completo.
- KDS admite `destination=kitchen|bar`; no devuelve Sin preparación. El identificador de ticket es opaco y separa ronda/estación. Preparar Cocina exige `kitchen.manage`; Barra exige `bar.manage`.
- `PATCH /v1/admin/kitchen/tickets/{id}/items/{itemId}/status` (`{"status":"listo"|"preparando"}`, 204) marca un plato (`order_service_items`) de una comanda de estación, con el mismo permiso que la comanda (`kitchen.manage`, o `bar.manage` con el sufijo `~bar`) y el mismo bloqueo del pedido. `listo` acepta platos confirmados o en preparación de esa ronda y estación; `preparando` solo deshace un plato listo mientras la comanda sigue abierta (si ya está lista: 409 `kitchen_ticket_ready`). Un plato ajeno o ya cambiado responde 409 `kitchen_item_unavailable`. Tras el cambio se recalculan ronda y pedido desde sus platos (`UpdateStationRound`, `SyncServiceStatus`); cuando el último plato queda listo se ejecuta la misma rutina que «Marcar listo» (auditoría `preparation.listo`, aviso `order_ready` y aviso de WhatsApp si todo el pedido quedó listo). «Marcar listo» sobre la comanda termina todos los platos pendientes, también los confirmados. `GET /v1/admin/kitchen/tickets` expone `items[].status` en comandas con instantánea de servicio e `items[].modifiers` (opciones elegidas) separados de `items[].note`.
- Opciones de producto (`/products/{id}/modifiers`): `PUT` reemplaza todos los grupos; los pedidos guardan una copia (`order_item_modifier_selections`), así que reemplazarlos no altera pedidos anteriores. `product-availability` expone `hasModifiers` para que la comanda pida las opciones antes de agregar. Al actualizar un pedido, cada plato vuelve a valorizarse con las opciones enviadas: el cliente reenvía las de las líneas existentes.
- «Encargado de barra» tiene `menu.read`, `orders.read`, `bar.manage` y acceso a Cocina/Barra. Solo Administrador de empresa incorpora automáticamente `bar.manage`; otros roles existentes conservan sus permisos. No se asigna el rol a usuarios automáticamente.
- Pagos individual/dividido, cierre y entrega bloquean la misma fila. Liberación automática exige cierre + pago completo + todos entregados. Una cuenta pagada no se amplía ni reabre.
- `POST /v1/integrations/concierge/{token}/bill` acepta `requestId`: repetirlo devuelve la cuenta vigente y no registra otra solicitud (`audit_log_concierge_bill_request_uq`). Sin `requestId` cada llamada se registra, por compatibilidad.
- Concierge conserva idempotencia por solicitud/ronda y puede ampliar la cuenta de Salón solo mientras Abierta, sin reenviar consumos anteriores. Después del cierre devuelve `409 order_bill_closed`, igual que el flujo del mozo.
- Delivery y recojo de Concierge (migración 000083): `GET .../{token}/delivery-options`, `POST .../{token}/delivery-quote` (ubicación en el cuerpo, nunca en la URL), `POST .../{token}/delivery-orders` y `GET .../{token}/orders/{orderId}?conversationId=`. La distancia es en línea recta (haversine, redondeada a 0.01 km) entre `locations.latitude/longitude` y el pin del cliente; se aplica el primer rango de `delivery_fee_tiers` cuyo límite la cubre. El pedido se crea sin mesa con canal `delivery` o `recojo` y `status=nuevo` hasta que el personal pulsa «Enviar comanda» (migración 000107); guarda `delivery_latitude`, `delivery_longitude` y `delivery_distance_km`. La tarifa aceptada (`quotedFee`) debe coincidir con la vigente (`409 delivery_fee_changed`); `requestId` es idempotente en `concierge_delivery_requests` y su reintento devuelve el mismo pedido aunque cambien las tarifas.
- Alta manual de delivery con mapa: `POST /v1/admin/orders` acepta `deliveryLatitude` y `deliveryLongitude` (ambos o ninguno, solo `delivery`; en otros canales se descartan). El servidor calcula `delivery_distance_km` desde el local activo y la deja en `null` si el local no tiene coordenadas. `POST /v1/admin/delivery-quote` (`orders.manage`, punto en el cuerpo) sugiere el costo con las mismas tarifas de Concierge; a diferencia de Concierge, el costo enviado en el alta es editable por el cajero y no se compara con la tarifa.
- `GET|PUT /v1/admin/concierge-settings/delivery-fees` (`organizations.read` / `organizations.manage`) lee y reemplaza los rangos del local activo: hasta 10, límites distintos de 0.01 a 50 km y costos de 0 a 999 con dos decimales. Una lista vacía deja solo recojo. El cálculo puro vive en `delivery/domain` y se publica en `delivery/contracts`.

## Delivery Fudia (migración 000113)

La migración 000118 agrega `coverageCodes` y `coverageLabels` al catálogo de
centrales y `districtCode` al alta/edición del local y onboarding. Solo Plataforma
escribe las zonas; `GET /v1/admin/geographic-areas?parentCode=` entrega la jerarquía
INEI de solo lectura para la sesión autenticada. Oferta a todas las centrales activas,
`payment_conflict`, permisos y atomicidad: [15_DELIVERY_GEOGRAPHY.md](15_DELIVERY_GEOGRAPHY.md).

- Plataforma (`requirePlatformAdmin`), centrales:
  - `GET|POST /v1/platform/delivery-partners` y `PATCH
    /v1/platform/delivery-partners/{id}` registran, editan o desactivan centrales.
  - El WhatsApp exige código de país y se guarda solo con dígitos. Un número
    repetido responde 409 `delivery_partner_phone_taken`.
  - `PUT /v1/platform/delivery-partners/order` fija el orden global con todas las
    centrales. Si la lista cambió, responde 409 `delivery_partner_order_outdated`.
- Plataforma, por empresa (migración 000117): `GET|PUT
  /v1/platform/organizations/{id}/delivery` activa o desactiva Delivery Fudia
  para todos los locales de la empresa. Los locales no configuran centrales.
- Enlace/QR de delivery (migración 000115): `GET|POST /v1/admin/locations/{id}/delivery-link`
  (`organizations.read` / `organizations.manage`) lee o genera/regenera el token
  del local. Se resuelve como un QR con `serviceType=delivery`. Con él, Concierge
  solo acepta `delivery-orders`; `orders`, `bill` y `handoffs` responden
  `409 delivery_link_only`.
- Caja: `GET /v1/admin/orders/{id}/delivery-dispatch` (`orders.read`) devuelve el
  despacho con su historial de ofertas; `POST .../delivery-dispatch/retry` y
  `POST .../delivery-dispatch/own` (`orders.manage`) vuelven a ofrecer el pedido
  a todas las centrales o lo dejan para el delivery propio. La opción «Delivery»
  lee `GET /v1/admin/delivery/orders`, `/partners` y `/failed-deliveries`
  (`orders.read`, alcance de la sesión, solo lectura).
- Concierge (clave de servicio): `GET /v1/integrations/concierge/delivery-messages/pending`
  avanza los despachos y reclama los mensajes; `POST .../delivery-messages/{id}/dispatched`
  confirma el envío (inicia los 3 minutos de la oferta); `POST
  /v1/integrations/concierge/delivery-actions` aplica Aceptar, Rechazar o Recoger
  con el `actionToken` del botón y el WhatsApp que lo pulsó, que debe ser el de la
  central ofertada (si no, `outcome=not_found`). Los resultados (`accepted`,
  `already_accepted`, `rejected`, `taken`, `expired`, `cancelled`, `not_ready`,
  `picked_up`) permiten a Concierge responder; repetir un botón no duplica nada.
- Al recoger, la central paga al restaurante solo el costo del pedido (`subtotal`,
  sin envío); al entregar cobra al cliente el costo del pedido más su delivery
  (`total`) y se queda con `deliveryFee`. Caja registra el pago de la central como
  cualquier cobro; Fudia no gestiona el cobro al cliente. Fase 4: que
  caja cobre y dé por pagado un pedido de Delivery Fudia por su `subtotal`
  (resuelto en la migración 000116: al aceptar, el envío sale del total del
  pedido y vuelve si el local usa su delivery propio; `deliveryPartnerFee` en la
  lectura del pedido).

## Venta por mostrador y consentimiento promocional

- `POST /v1/admin/tables`, `PATCH /v1/admin/tables/{id}` y el lote aceptan
  `serviceType` (`table` por defecto, `counter` para venta por mostrador; otro
  valor responde 400 `invalid_service_type`). Omitirlo en la edición conserva el
  tipo actual; cambiarlo con una cuenta abierta responde 409 `table_in_use`.
  `GET /v1/public/tables/{token}` incluye `serviceType`.
- `POST /v1/integrations/concierge/{token}/orders` decide el flujo por el tipo
  del QR. Con un mostrador cada `requestId` crea un pedido independiente
  (`channel=recojo`, `origin=counter`, `customerName` obligatorio); `/bill`
  responde 409 `counter_has_no_bill`.
- `POST /v1/integrations/concierge/{token}/customer` (número en el cuerpo)
  devuelve `known`, `customerName` y `marketingConsent`.
  `POST /v1/integrations/concierge/{token}/marketing-consent` registra `asked`,
  `granted`, `declined` o `withdrawn` con evidencia; idempotente por
  `requestId`, 404 `customer_not_found` si el número no es cliente de la empresa
  del QR. Ambos exigen la credencial de Concierge y derivan la empresa del QR.
- `GET /v1/admin/pos/orders` agrega `origin` e `itemsText` (productos del
  pedido en una consulta agregada, sin consultas por fila). `Order` y
  `KitchenTicket` agregan `origin`; `Customer` agrega `marketingConsentStatus` y
  `marketingConsentUpdatedAt`.
- `POST /v1/admin/payments` (y el cobro dividido) cobran una venta por mostrador
  en cualquier estado activo; el resto de reglas de cobro no cambia.

### Solicitud de cuenta y entrega (2026-11-14)

La solicitud de cuenta exige que el mozo haya entregado todos los productos de
la mesa, incluidas las rondas adicionales. «Listo» en Cocina no es entrega.
foods-backend responde `409 products_not_delivered` antes de registrar la
solicitud o avisar al personal si queda algo por entregar. El estado del pedido
publica `canRequestBill`; el chat web lo consulta en sus sondeos y oculta «Pedir
cuenta» mientras sea falso, falte el estado vigente o haya carrito sin confirmar.
La misma validación del backend protege la solicitud escrita y los botones antiguos.
