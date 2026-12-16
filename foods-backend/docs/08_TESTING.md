# Pruebas

`TestConciergeReservationIgnoresSeatCountAndPreservesOverlapAndAdjacentSlots`
verifica disponibilidad y creación para ocho personas con una mesa de cuatro
sillas, preservando ambas cantidades y los conflictos/horarios contiguos.
La prueba concurrente usa grupos de 2, 5, 8 y 100 personas: una mesa libre sigue
teniendo un solo ganador. La política administrativa de capacidad se prueba aparte.

`reservation_schedule_integration_test.go` contrasta consulta de disponibilidad y
alta para intervalos anteriores, contenidos, envolventes y contiguos (08:00–09:00,
rechazo de 08:30 y permiso a las 09:00), sin sumar tolerancia. Cubre excluir la propia
reserva, capacidad, empresa ajena, estados terminales, más de 100 mesas, clientes
aún sentados fuera de su duración (permiten nuevas reservas sin cerrar su cuenta)
y cuentas abiertas de atención sin reserva con productos ya entregados.
Ejecutar con PostgreSQL temporal y todas las migraciones.
`reservation_future_schedule_integration_test.go` verifica que disponibilidad y
creación rechacen ayer, hace un minuto y hace un segundo, y acepten un horario
futuro sin guardar ninguna de las solicitudes pasadas.
`TestConciergeSharesManualReservationDurationConflicts` prueba el mismo ejemplo
entre canales: una reserva manual de 08:00–09:00 bloquea la disponibilidad y la
confirmación del chatbot a las 08:30, y permite ambas a las 09:00.

`TestRecipePricingSettingsPersistForCompanyAndPreserveMenuPrices` verifica el
35 % inicial de la migración 000174, persistencia por empresa compartida entre
locales, aislamiento de otra empresa, validación de porcentajes, rechazo sin
`organizations.manage` o con Recetas deshabilitado, y conservación del precio
manual de Carta. Ejecutar con PostgreSQL efímero y todas las migraciones.

Reservas y ocupación (migración 000151): `reservation_availability_integration_test.go`
comprueba horario, duración, tolerancia antes del barrido, estados terminales,
nombre del cliente y dos asignaciones simultáneas a la misma mesa.
`table_account_flow_integration_test.go` verifica bloqueo con nombre, aislamiento,
vínculo con la cuenta, cierre sin asistencia anticipada, pago parcial y asistencia
con liberación antes del fin del horario. `reservation_seating_integration_test.go`
comprueba que el horario transcurrido no complete una atención aún en mesa.
Ejecutar en PostgreSQL temporal con la migración aplicada.

`delivery/application/TestPickupRequiresConfirmedPayment` verifica el bloqueo de
recogida sin pago completo, preparación pendiente, despacho manual, cancelación e
idempotencia. `TestDeliveryPartnerPanel` recorre con cobros reales de caja el
pedido listo sin pagar, abono parcial, pago completo y devolución antes de recoger;
comprueba `paymentConfirmed` y que un rechazo no cambie pedido ni despacho.
`TestDeliveryFudiaPartnerCascade` verifica que el pedido se ofrece a todas las
centrales recién cuando cocina inicia la preparación, la aceptación exclusiva y
el bloqueo de cancelación con central asignada. `TestDeliveryFudiaCourierFlow`
cubre motorizado, liberación, alertas de recogida y entrega fallida
(`15_DELIVERY_GEOGRAPHY.md`). `delivery/domain/TestSettleFailedDelivery` fija el
reparto 100 % al motorizado y 50/50 con validación, tope y límite mensual.

## Puerta completa de integración

`TestRecipeConsumptionUnitsPersistConvertConsumeAndReverse` verifica gramos/kg,
ml/l, edición conservando unidad, cantidades de 0.5 g, merma, costo, consumo,
reversa, snapshots de ajustes y compatibilidad con clientes anteriores. Comprueba
rechazo de unidades incompatibles/ajenas, aislamiento entre empresas y reversión
de migración sin pérdida de precisión. Dominio usa conversiones decimales exactas;
`TestPurchaseLedgerPreservesSubGramBalances` cubre reposición y devolución después
de un consumo fraccionario.

GitHub Actions ejecuta las migraciones y `go test ./...` con `DATABASE_URL`
apuntando a PostgreSQL 18 durante toda la suite. Esa es la puerta completa para
cambios de autorización, caja y cobros. Ejecutar casos seleccionados con base y
luego la suite general sin esa variable no equivale a CI: las integraciones
omiten su ejecución si no hay base. Usar siempre una base efímera, nunca datos
del negocio, y verificar también `go vet ./...` y los builds de API y migrador.

Los escenarios que simulan un cajero declaran explícitamente `cash.manage`
mediante `grantCashManagementForPaymentTest`, únicamente para ese actor. El
fixture general de inventario no recibe permisos de caja. Las pruebas de mozos
conservan sus permisos propios y la validación de que el colaborador solo cobra
las atenciones vinculadas a él por la comanda.

`cash_register_permissions_integration_test.go` verifica con cookie real que
Cajero no crea, edita ni desactiva cajas, pero conserva consulta, apertura y
cierre de su turno. El administrador configura cajas y sigue sin poder desactivar
un turno abierto. La migración 94 se comprueba idempotente, limitada al rol
reservado (no al nombre o `cash.manage`) y reversible sin quitar operación.

`cash_collaborators_integration_test.go` recorre rutas con cookie real para
asignación de mozo, exclusión de administradores/actor/inactivos/otros locales,
duplicados y otro turno, capacidad de sesión sin `cash.manage`, cobros individual
y dividido, límites de lectura temporal y rechazo de operaciones administrativas.
Comprueba atribución, saldo con dos autores simultáneos, doble cobro completo,
revocación/historial y cierre. Una barrera real de filas pone un cierre delante
de un cobro ya autorizado: el cobro espera y se rechaza después del cierre sin
persistir ni provocar interbloqueo. Se ejecuta en PostgreSQL 16 temporal.
`billing/application/collection_test.go` cubre autorización administrativa,
asignación temporal y fallos de permisos/base sin conceder permisos permanentes.

Medios de pago: `payment_methods_total_limit_integration_test.go` comprueba que
un inactivo consume plaza, que los filtros no alteran la capacidad y que tres
altas concurrentes con dos plazas disponibles terminan en cuatro registros y
un rechazo 409. Las pruebas de país verifican cuatro medios para Perú y solo
Efectivo/Tarjeta para otros países. El ciclo administrativo inicia con tres filas
de prueba para permitir el cuarto registro; desactivar no libera plazas.

`company_admin_locations_integration_test.go` verifica con PostgreSQL temporal
que el administrador de empresa ve los tres locales con una sola asignación,
incluye un local recién creado y cambia mediante la cookie real sin perder
permisos, perfil ni opciones de Caja. Comprueba autorización de reserva, login
con el local original inactivo, rechazo de otra empresa/local inactivo y
revocación inmediata. Un rol personalizado con el mismo nombre o `users.manage`
permanece limitado a su asignación; un administrador inactivo no concede acceso.

`inventory/application/location_settings_test.go` comprueba niveles enteros para
unidades contables, fracciones medibles, normalización y rechazo si falta la
metadata de la unidad. `inventory_settings_units_integration_test.go` comprueba
el catálogo en el listado real, 400 sin escritura para botellas y aceptación de
fracciones en kg; requiere PostgreSQL efímero.

Artículos por local: `inventory/domain/item_admin_test.go` fija los mensajes de
bloqueo para desactivar y cambiar la unidad.
`inventory_location_items_integration_test.go` (PostgreSQL efímero) verifica
que un artículo nuevo solo aparece en su local, la búsqueda y el alta desde otro
local, el 403 al renombrar sin permiso en el otro local, niveles aislados,
desactivación con existencia 0 que conserva el kárdex y no afecta al otro local,
reactivación por transferencia recibida, la corrección de unidad sin convertir
(saldo, entradas, recetas en la propia unidad y auditoría), el bloqueo por receta
en otra unidad o por decimales con unidad contable, y que cambiar la unidad
oculta las presentaciones salvo la base sin bloquear ni borrar (la base pasa a
predeterminada, el aviso las nombra y la auditoría las registra). No existe
eliminación física de artículos ni acción para quitar presentaciones.

El dashboard verifica ventas por categoría con dos decimales y solo pedidos
totalmente pagados. La regresión de cantidades fraccionarias comprueba el
redondeo después de sumar, en hoy/7/30 días, sin modificar cantidades ni precios
persistidos. Ejecutar con PostgreSQL temporal para no omitir la integración.

`payment_ticket_integration_test.go` comprueba identidad real del restaurante,
perfil del local, aislamiento empresa/local y consulta sin escrituras. La prueba
de pagos verifica identidad y nombres remotos después del pago dividido confirmado.

`cash_report_integration_test.go` verifica productos sin duplicación por cobros
parciales/divididos, cantidades/precios, movimientos, autores, medios de pago,
fechas UTC, instantánea persistida, conteo y cierre repetido. Simula fallo al
persistir el informe para comprobar rollback del cierre y del conteo. Cambiar
nombres después de cerrar no modifica el documento emitido. Cubre aislamiento
empresa/local, permisos reales, sesión anónima y cierre ciego antes/después del
cierre. La migración 79 y la suite se ejecutan en PostgreSQL temporal.

`product_availability_history_test.go` verifica motivo obligatorio y longitud,
snapshot anterior/nuevo, autor persistido, hora UTC, no-op sin duplicar historial,
rollback ante fallo de auditoría, cadena completa con cambios concurrentes,
paginación de días anteriores, legado sin datos inventados, aislamiento por
empresa/local y permisos de lectura/escritura para Admin y Operación.
La migración 78 de índice se comprueba arriba/abajo en PostgreSQL temporal.

Las pruebas de alta de producto verifican cantidad inicial positiva, 15 porciones
en el local/día correcto, listados reales, ajustes y Agotado/Reactivar posteriores,
edición comercial sin sobrescribir cantidades, permisos y aislamiento. PostgreSQL
temporal comprueba rollback completo si fallan disponibilidad o auditoría.
Todas crean el producto con una categoría activa (`seedProductCategory`); las
unitarias de `menu/application` y `menu/domain` verifican que falte, esté vacía o
mal formada (`category_required`), que una categoría inactiva o ajena se rechace
dentro de la transacción (`invalid_category`) y que la edición permita conservar la
categoría actual del producto.

El onboarding (`platform_mvp_integration_test.go`) verifica la precarga de
`seed_operational_defaults`: categoría «General» (`both`), «Mesa 1» y «Mesa 2» en
«Principal» para 2 personas, libres y con QR, modalidad `dine_in`, sin productos,
pedidos ni turnos; un reintento directo de `SeedOperationalDefaults` no duplica
filas ni sobrescribe la modalidad, y una zona fuera de las plantillas se crea en
el mismo lote junto con su mesa. `platform_onboarding_regression_test.go` fuerza
un fallo en la auditoría final y comprueba que no queda empresa, categoría, mesas
ni puesta en marcha. Las unitarias de `platformadmin` cubren los valores e
invariantes de la precarga y que el paso corre dentro de la transacción con
rollback ante fallo.
Las unitarias también comprueban que empresa y roles son una llamada cada uno,
que el rol de administrador asignado es el devuelto por `SeedRoles` y que un
fallo dentro del batch de `CreateTenant` se atribuye a su paso
(`create_location` → `location_code_already_registered`). La integración
reintenta `SeedRoles` sin duplicar roles, valida el orden de sus ids y que el
local quede enlazado al perfil fiscal configurado.

Probar invariantes, casos de uso, contrato HTTP y persistencia. Puertas: go test,
go vet, validación OpenAPI y build.

`user_capacity_integration_test.go` verifica rechazo de altas/reactivaciones al
alcanzar `max_users`, conservación del estado tras rechazo, edición y
desactivación permitidas, cupo liberado, idempotencia, aislamiento, plan ilimitado
y suscripción ausente. Dos reactivaciones o alta/reactivación concurrentes
comparten el último cupo sin superar el límite. Ejecutar en PostgreSQL temporal.

`inventory_units_integration_test.go` verifica catálogo inicial para nuevas
empresas, Bolsa/Paquete, alta y duplicados, aislamiento, FK y validación de
unidades de artículos/entradas, auditoría y permisos de Compras/Inventario.
La migración 76 conserva códigos históricos y cantidades al subir/bajar en
PostgreSQL temporal. Las unidades nuevas no se comparten con otros tenants.

`table_batch_test.go` protege una sola consulta para cualquier tamaño del lote.
La integración en PostgreSQL temporal verifica orden, QR únicos, auditoría
atómica, zonas y nombres inválidos, aislamiento por local, concurrencia y rollback
si falla la auditoría. Las pruebas del servidor verifican que el deadline de
procesamiento vence antes del límite de respuesta y permite enviar un error JSON.

`product_update_integration_test.go` comprueba actualizaciones exitosas con
Cocina, Barra y Sin preparación, datos comerciales persistidos y auditoría.
Cubre la conservación de destino/tipo omitidos, rechazo de destinos inválidos
y aislamiento entre empresas. Se ejecuta con PostgreSQL temporal.

Las pruebas de catálogo de roles cubren alcance efectivo por plan, dependencias,
contadores visibles, permisos compartidos, acceso total de Plataforma, rechazo
de asignaciones fuera del plan y conservación de permisos ocultos al editar.
La integración verifica el alta Emprende con Menús y combos y la migración 74
(up/down, módulos ausentes/inactivos/activos y suscripción cancelada) en
PostgreSQL temporal, sin modificar datos del negocio.

La migración 75 verifica Inventario y Compras en Emprende: altas nuevas, módulos
ausentes/inactivos/activos, suscripciones trial/active/past_due/cancelled,
idempotencia, aislamiento de otros planes, precios/límites/contratos intactos y
rollback con habilitaciones previas y ediciones posteriores. Roles y catálogos
presentan ambos módulos sin conceder acciones nuevas a los otros perfiles.

La migración 90 verifica la matriz acumulativa de planes, precios/límites
intactos, paso de Emprende con abastecimiento al plan no vendible, Emprende sin
abastecimiento, suscripción cancelada intacta, Compras/Costos/Concierge en
Impulso y Escala, y rollback sin sobrescribir ediciones posteriores. El catálogo
de roles de Emprende expone Concierge y oculta Inventario, Compras, Kardex y
Costos.

`concierge_usage_integration_test.go` cubre el límite mensual de Concierge:
conteo idempotente por `conversationId`, modo `measure` sin bloqueo ni aviso
pasado el tope, `warn` con aviso al porcentaje y al 100 % sin bloquear,
`enforce` con 409 explícito sin cortar la conversación en curso, rechazos
contados aparte, excepción propia/ilimitada/del plan y cambio del tope del plan
aplicados sin redeploy, tokens Lite/Flash idempotentes por turno, reporte de una
conversación no registrada sin bloqueo e historial. Ocho aperturas concurrentes
con tope 3 abren exactamente 3. Una sesión real de administrador de empresa
recibe 403 en todas las rutas de Plataforma (incluidos planes) sin aplicar
escrituras, y contexto, suscripción, planes disponibles y Concierge settings no
exponen topes, modo ni uso. La migración 91 se prueba down/up (topes base,
`emprende-abastecimiento` = Emprende, `legacy` ilimitado, política única en
`measure`/80 %). `concierge/domain/usage_test.go` prueba tope efectivo, bloqueo
y avisos. Ejecutar en PostgreSQL temporal.

## Combinaciones y conversiones de compra

`inventory_combinations_integration_test.go` prueba siembra para nuevas
empresas, filtro por unidad, catálogo y artículos aislados, altas de tipos y
pares, conflictos de código, varias conversiones por artículo, una preferencia,
recepción de cinco paquetes de diez botellas (50), venta por botella (49),
bolsas de 0.5 kg, stock cero al crear, factores históricos intactos y rollback
completo ante combinación inválida o fallo de auditoría. Migración 77 se prueba
down/up sobre PostgreSQL temporal, conservando UUID, factor y saldo. Las rutas
de catálogo y conversión rechazan escritura de usuarios de solo lectura.

## Cuenta de mesa y estaciones

La suite incluye atención completa con Cocina/Barra/Sin preparación, exclusión de directos del KDS, entrega por producto, consumo adicional solo en cuenta Abierta, idempotencia y entrega completa antes de cerrar/cobrar. Se bloquea cierre/cobro con productos pendientes, incluidos agregados obsoletos y cuentas históricas cerradas prematuramente, sin persistir pagos. Después del cierre se rechaza consumo adicional; pago parcial mantiene mesa ocupada y pago completo la libera automáticamente. Se prueba tenant/local, mozo asignado y cierre/cobro concurrentes. Migración 73 se valida en PostgreSQL efímero, nunca con datos del negocio.

`table_account_safety_integration_test.go` prueba las rutas de preparación con
sesión y rol Cocinero reales: pedidos y rondas de Barra/Sin preparación no pueden
mutarse mediante la compatibilidad histórica de Cocina, aunque sus instantáneas
ya estén entregadas. Conserva pedidos/rondas verdaderamente históricos.
La cancelación verifica sin preparación sin servir, mesa reutilizable, reversión
de stock sin duplicados y bloqueo por preparación, entrega, pago, finalización,
transporte, otro mozo u otro local; incluye cuentas mixtas y estados agregados
desactualizados.

`product_list_integration_test.go` comprueba 15 porciones, descuento de 3 y
reversión, saldo separado por local y día en zona horaria distinta de UTC,
inventario fraccionario con unidad, Sin control null, agotado manual, inactividad,
horario y ausencia de cupo del día. Conserva la descripción para editar.

## Delivery y recojo de Concierge

`TestConciergeDeliveryAndPickupOrders` también agrega platos al mismo pedido
En preparación, conserva el envío aunque cambien las tarifas, mantiene los
platos anteriores en su estado y deja solo los nuevos Sin enviar. Cuatro
reintentos concurrentes conservan total y número de pedidos. Rechaza total
desactualizado, otra conversación y pedido En camino sin crear otro registro.

`pickup_channels_integration_test.go` verifica que el alias histórico
`mostrador` y `recojo` comparten filtros y conteos de Pedidos/Cocina, lectura de
POS y altas canónicas, sin reescribir los pedidos antiguos ni mezclar empresas
o locales. El dashboard prueba agregación conjunta de cobros de ambos códigos.
`orders/domain/channels_test.go` protege la única opción «Recojo en local» y la
compatibilidad. La integración requiere PostgreSQL efímero.

`delivery_dispatch_integration_test.go` (Delivery Fudia, migración 000113)
cubre: alta de centrales con teléfono normalizado y duplicado rechazado; orden
global (vacío 400, incompleto 409, completo 200); empresa sin Delivery Fudia por
defecto y su activación; empresa inexistente 404; empresa desactivada sin
despacho; oferta a la 1.ª central al crear un delivery
confirmado con detalle del pedido; botón de otro número ignorado; rechazo que
pasa a la 2.ª; aceptación tardía `taken`; vencimiento por barrido que deja el
despacho sin asignar con aviso a caja; «Reintentar» desde la 1.ª; aceptación
idempotente; «Recoger» antes de cocina `not_ready`; lectura del pedido con central;
«listo para recoger» al terminar cocina; «Recoger» que pasa el pedido a en camino
(doble toque sin efecto); historial; delivery propio que retira la oferta;
cancelación con aviso a la central que aceptó y aislamiento entre empresas.
`delivery/domain/dispatch_test.go` valida teléfonos, configuración y estados.
`delivery_link_integration_test.go` (migración 000115) cubre: sin enlace al
inicio; generación del token; resolución pública con `serviceType=delivery`;
carta con el token; pedido de mesa y cuenta rechazados con `delivery_link_only`;
recojo sin mesa; apertura de conversación de delivery; regenerar invalida el
token anterior (resolución pública y carta) y otra empresa no lo ve ni lo regenera.

`delivery/domain/fees_test.go` prueba la distancia en línea recta redondeada a
0.01 km, la elección del primer rango que cubre la distancia, la ausencia de
cobertura sin rangos o más allá del mayor límite y la validación de rangos
(límites, decimales, duplicados y máximo de 10).
`concierge_delivery_integration_test.go` cubre: sin ubicación ni rangos solo hay
recojo; opciones y cotización dentro y fuera de cobertura; tarifa aceptada
desactualizada rechazada con `delivery_fee_changed`; pedido delivery sin mesa con
precios del catálogo, envío y distancia guardados; reintento idempotente con el
mismo pedido aunque cambien las tarifas; pedido de recojo sin dirección ni envío;
estado visible solo para la conversación dueña y `active=false` al cancelar. Se
ejecuta con `DATABASE_URL` de una base efímera (CI), nunca con datos del negocio.

`identity/application` verifica que, con el acceso leído al autenticar, la
petición autoriza sin otra consulta, rechaza permisos no otorgados, no reutiliza
el acceso para otro local y deja pasar al administrador de plataforma.
`orders/application` comprueba que la preparación precarga todos los productos en
una consulta, salta los modificadores de productos que no los tienen, sigue
rechazando modificadores ajenos y productos no disponibles, y usa las consultas
individuales para productos fuera de la precarga. `inventory/application`
comprueba un único bloqueo ordenado para todos los productos del pedido y el
error `product_unavailable` cuando falta alguno. La integración existente cubre
la inserción en lote con combos, modificadores, recetas y Concierge.

`inventory_presentation_content_integration_test.go` verifica el catálogo con
`countable`, que las combinaciones expongan `unitCountable` (también al crear
una nueva), que un «Paquete = 0,001 botellas» se rechace con
`invalid_presentation_content` sin dejar el artículo a medias, que «Paquete = 6
botellas» se acepte, que agregar después una presentación fraccionaria también
se rechace y que una bolsa de 0,5 kg siga permitida. Las unitarias de
`inventory/domain` y `inventory/application` cubren la regla y que la
presentación rechazada nunca se guarda.

## Venta por mostrador

`counter_service_integration_test.go` recorre, con PostgreSQL efímero, los
escenarios acordados: alta de mesa (tipo por defecto) y de mostrador, tipo
inválido, edición del tipo ida y vuelta (omitirlo conserva el actual; con cuenta
abierta responde 409), QR público de ambos tipos, flujo de mesa intacto (segunda
ronda en la misma cuenta y cuenta solicitada), pedido de mostrador por QR sin
mesa y enviado a preparación, idempotencia del `requestId`, otro cliente con el
mismo QR, ocho pedidos simultáneos (seis clientes y un `requestId` repetido →
siete pedidos, sin interbloqueo), mostrador fuera del mapa de Salón y sin
ocupación, alta del cajero `mostrador` sin mesa y rechazo de una cuenta de Salón
en un mostrador, comanda en Cocina con origen y producto Sin preparación fuera del
KDS, consumo y reversión de porciones al cancelar, bandeja del POS con origen,
productos y estados, cobro antes de preparar, prerregistro sin duplicados,
consentimiento (pregunta única, respuesta, idempotencia, retiro con evidencia y
cliente inexistente) y aislamiento entre empresas.
`pickup_channels_integration_test.go` comprueba que `mostrador` se conserva en
el alta con `origin=counter`. Unitarias: `orders/domain/counter_test.go`
(origen y `TableRequirement`), `service/domain` (tipo por defecto y valores
válidos), `billing/domain/payment_readiness_test.go` y
`customers/application` (validación del consentimiento).

## Avisos al personal

`staff_notices_integration_test.go` recorre, con PostgreSQL efímero, la campana
con tres roles reales (mozo con `tables.read`, cajero con `cash.manage`, cocinero
sin audiencias): pedido por QR de mesa y su reintento (un solo aviso), ronda
adicional (otro aviso), venta por mostrador solo para caja, cuenta pedida para
mozos y caja sin duplicar el reintento, llamado al mozo solo para mozos, comanda
de mostrador lista para ambos, campana vacía para cocina y para otra empresa,
lectura por usuario de un aviso compartido, 404 al marcar un aviso no visible o
ajeno y «marcar todo» por usuario. Unitarias en `notifications/domain`
(audiencias por permisos, normalización y textos de cada aviso). La limpieza de
`seedInventoryScope` borra `staff_notices` antes que pedidos y locales.

`customer_notices_integration_test.go` cubre el aviso «pedido listo» al cliente:
sin aviso antes de terminar Cocina, aviso único para el pedido de mostrador de
Concierge con código, forma de entrega, teléfono, conversación, empresa y local;
ninguno para mesa ni para el mostrador registrado por el personal; 401 sin clave
de Concierge; reclamo reservado, vencido y vuelto a entregar; confirmación
idempotente y 404 para un aviso inexistente. Unitarias en
`notifications/domain/customer_test.go` (canales que avisan y validación).

## Cobertura geográfica y consistencia de Delivery Fudia

La migración 000118 y las regresiones de reasignación, pagos, rollback del costo de
envío, desactivación, oferta sin filtro de distritos y aceptación concurrente se describen en
[15_DELIVERY_GEOGRAPHY.md](15_DELIVERY_GEOGRAPHY.md). Ejecutar la suite completa
con PostgreSQL temporal; los permisos de administración de centrales se prueban con cookie real
de empresa, no solo llamando directamente a handlers.

## SUNAT 1033 y duplicados de Fudia Pay (2026-11-29)

- `einvoicing/providers/sunat/recovery_test.go`, con un servidor SOAP local
  que distingue `sendBill` y `getStatusCdr`: timeout del primer envío, 1033 en
  el reintento, consulta con RUC/tipo/serie/número y usuario SOL, y ACCEPTED
  con el CDR guardado y la misma firma; consulta inexistente (beta), red
  caída, fault, sin CDR y CDR de otro número o receptor quedan como error
  reintentable (`ports.UnconfirmedError`), nunca REJECTED; CDR observado o
  rechazado conserva el resultado real; 2017, 2800 y 3105 siguen REJECTED sin
  consultar. `einvoicing/application/process_test.go` comprueba que el error
  no confirmado deja ERROR con su mensaje.
- `paydetect_dedupe_integration_test.go` (PostgreSQL efímero, migraciones
  000160 y 000161): copia de otro teléfono, emparejamiento uno a uno de pagos
  iguales, pagos distintos conservados, número de operación, reportes
  concurrentes, avisos de campana escritos en la transacción del reporte,
  asociaciones concurrentes sobre original y copia (un solo cobro) e índice
  único de `payment_id`. El ciclo bajada/subida de ambas migraciones y la
  verificación previa de 000160 con cobros repetidos se probaron con `psql`
  dentro de una transacción revertida.

## Correlación, trazas, métricas operativas y terminación (2026-11-29)

`internal/platform/observability/correlation_test.go` comprueba que
`X-Request-ID`/`X-Correlation-ID` solo se aceptan con 8–64 caracteres
`[A-Za-z0-9._:-]`, que el handler de slog agrega identificadores sin duplicar
claves, que un `traceparent` válido conserva su trace id y uno inválido o
ausente genera otro, que los trabajos se correlacionan por la fila procesada y
que `ErrorAttrs` no filtra mensajes, direcciones ni credenciales. Sin
`OTEL_EXPORTER_OTLP_ENDPOINT` no hay tracer; con un colector `httptest` los spans
continúan la traza del llamador y llegan por OTLP/HTTP a `/v1/traces`.

En `cmd/api`: `correlation_test.go` verifica que un log del caso de uso y la
línea de acceso comparten `request_id`, `correlation_id`, `trace_id`, empresa y
local, sin registrar la URL concreta; `shutdown_test.go`, que tras SIGTERM
readiness responde 503 de inmediato, liveness sigue en 200 y `Shutdown` empieza
recién después del drenaje, y que drenaje + cierre por defecto quedan bajo los
10 s de Cloud Run; `operations_metrics_test.go` valida el formato de exposición
(un `TYPE` por familia, muestras contiguas) y, con `DATABASE_URL`, el endpoint
completo sobre la base migrada (colas `customer`/`delivery`/`fiscal`/`mailing`,
latencias, reintentos, esperas del pool, sin etiquetas por empresa y
`fudia_ready 0` al terminar).

Reglas y Alertmanager se validan con las herramientas oficiales (runbooks en
[19_RUNBOOKS.md](19_RUNBOOKS.md)):

```
docker run --rm --entrypoint promtool -v "$PWD/operations:/ops:ro" prom/prometheus:v3.5.0 check rules /ops/alerts.rules.yml
# Sustituir las variables ${...} por valores de prueba en una copia temporal y:
docker run --rm --entrypoint amtool -v "<copia>:/am:ro" prom/alertmanager:v0.28.1 check-config /am/alertmanager.yml
```

## Bandejas, retención y reencolado (migraciones 000164–000165)

Con PostgreSQL 16 desechable (`docs/18_MAILING.md`):

- `outbox_hardening_integration_test.go`: un aviso al cliente insertado en una
  transacción revertida no persiste; tras el commit sin publicar nada el barrido
  lo encuentra; dos workers reclaman a la vez avisos al cliente y mensajes a
  centrales sin repetir ninguno, y una concesión vencida se recupera con un
  intento más. Un trigger sintético que hace fallar `staff_notices` solo para la
  empresa de prueba comprueba que pedidos de mostrador/mesa y llamados de
  Concierge se revierten con su aviso (y un reintento del pedido no avisa otra
  vez). La retención borra solo filas terminales vencidas (no pendientes, en
  concesión ni solicitudes sin completar) y respeta `0` y el piso de 1 día; el
  reencolado en vista previa no cambia datos ni audita, rechaza operador con
  correo, comprobantes y lotes mayores a 50, y al aplicarse deja la fila de
  `operation_repairs` con los intentos previos.
- `user_audit_mail_tx_integration_test.go`: alta de usuario con auditoría y
  bienvenida en la misma transacción; si la auditoría falla no queda usuario ni
  correo.
- `mailing/infrastructure/postgres`: el reclamo incrementa intentos y emite
  token; un token antiguo no marca entregado/fallido; la caída a mitad del envío
  termina en `dead` al agotar el presupuesto; dos reclamos concurrentes no se
  solapan; el estado de alertas decide un solo aviso de apertura y uno de
  resolución con cuatro evaluadores simultáneos.
- `cmd/api/operations_test.go`: el reencolado exige la clave operativa y
  rechaza comprobantes antes de consultar la base.

## Consistencia en base de datos (2026-11-29, migraciones 000168–000170)

`hardening_consistency_integration_test.go` (PostgreSQL efímero):

- `TestDeliveryAcceptanceGuardHasOneWinnerWithoutApplicationLock`: cinco
  centrales aceptan a la vez el mismo despacho llamando al repositorio sin
  `LockOfferByToken`; gana una, las demás reciben `ErrOfferTaken`, no quedan
  ofertas pendientes, el despacho queda con la central ganadora y una segunda
  oferta aceptada viola `delivery_dispatch_offers_one_accepted_idx`.
- `TestDeliveryUnassignedNoticeRollsBackWithDispatch` y
  `TestReservationNoShowNoticeRollsBackWithExpiry`: un publicador que guarda el
  aviso y luego falla demuestra que el rollback no deja despacho, vencimiento
  ni aviso; con el publicador real ambos se confirman juntos.
- `TestReservationOverlapExclusionHasOneWinner`: dos altas simultáneas sin
  validación de aplicación terminan en una reserva y un `ErrConflict`; por HTTP,
  una 201 y otra `reservation_conflict`; horarios contiguos y reservas
  canceladas no bloquean.
- `TestStockMovementSourceIdentityKeepsOneMovementPerEvent`: el mismo consumo
  dos veces en su transacción descuenta una vez; ronda, cancelación y ediciones
  siguen; la misma línea de recepción o devolución es una repetición, otra línea
  se aplica, y el saldo coincide con la suma del Kárdex.
- `TestDeliveryOrderCreatesDoNotExhaustASmallPool`: ocho altas de delivery con
  punto en el mapa sobre un pool de dos conexiones terminan sin esperar otra
  conexión (la distancia se lee con la transacción abierta).

`inventory/application/TestPurchaseLedgerTreatsRepeatedLineAsReplay` cubre la
repetición del libro de compras sin base.

## Matriz de idempotencia por módulo — 2026-11-29

`idempotency_matrix_integration_test.go` aplica a cada escritura con
`Idempotency-Key` el mismo arnés (`checkIdempotentWrite`) sobre PostgreSQL real:
un fallo inyectado al confirmar (trigger sobre `operation_requests`) revierte el
efecto y no consume la clave; 20 solicitudes simultáneas con la misma clave dejan
un solo efecto y la misma respuesta; la repetición devuelve la instantánea
original; la misma clave con otros datos responde 409
`idempotency_payload_conflict` sin efecto; una clave nueva repite el efecto solo
donde es legítimo (cobros parciales, movimientos, gastos, entradas, ajustes,
transferencias, recepciones, devoluciones, reservas y ediciones). Cubre alta,
edición, cancelación (las porciones vuelven una sola vez), envío a cocina, cierre
de cuenta y finalización de pedidos; apertura, movimiento y cierre de caja,
cobros, cobro y devolución de garantía; gastos y su anulación (la repetición
devuelve el gasto anulado); inventario; compras (aprobación, recepción y
devolución) y reservas. La misma clave desde otro actor y desde otra empresa crea
su propio pedido. Las pruebas existentes suman la repetición con clave de la
entrega de propinas por cabecera, el reintento fiscal manual, el reintento manual
de despacho y el cobro SaaS; `TestOperationJournalConcurrencyRollbackAndIsolation`
agrega otro actor y otra empresa.

## Aislamiento entre empresas y locales (2026-11-29)

`tenant_isolation_integration_test.go` arma dos empresas con dos locales, roles
predeterminados y plan Escala. Siembra en el local víctima un recurso de cada
tipo (pedido, pago, turno y caja, reserva, mesa, zona, producto, combo,
categoría, cliente, proveedor, artículo, orden y recepción de compra, gasto y su
categoría, tipo de cambio, perfil fiscal, comprobante, aviso, dispositivo y
notificación de Fudia Pay, derivación de Concierge, rol y usuario), con nombres
que contienen un marcador. El inventario de rutas sale de `routes.go` y cada
patrón se comprueba contra el `ServeMux` real: una ruta nueva con parámetros que
no esté clasificada en `isolationRoutes` hace fallar la prueba. Cada ruta de
empresa se ataca con el Administrador de empresa de A contra recursos de B, y
las de recursos por local con el Gerente y el Mesero de A1 contra A2. Se exige
403/404 (en escrituras también 400/409/422), cuerpos sin el marcador, sin
identificadores ajenos ni detalles internos, y huellas MD5 idénticas de todas
las filas de B y de A2 antes y después. Las rutas de Plataforma deben responder
403 a usuarios de empresa; las de credencial propia (Concierge, dispositivo,
central, motorizado, QR, trabajador) quedan clasificadas como externas. Las
imágenes firmadas responden `direct_upload_unavailable` sin Storage local. Halló
y corrigió `GET /v1/admin/cash-shifts/{id}/users`, que devolvía 200 con lista
vacía a quien lee todos los turnos para un turno ajeno; ahora 404.

`TestLocationManagerCannotEscalate` cubre la regla de no escalamiento: el
Gerente de local no asigna Administrador de empresa, roles con permisos que no
tiene ni locales que no administra; no edita, cambia la contraseña ni desactiva
al Administrador de empresa ni a usuarios de otro local; no agrega permisos a
roles; no opera locales ajenos (desactivar, enlace de delivery, Fudia Pay,
series). Verifica `access-scope` y `manageable`, y que el Administrador de
empresa conserve todo. `TestLoginRateLimitedByClientAddress` comprueba 30
intentos por dirección, la agrupación IPv6 /64 y que otra red no se afecta.
Unitarias: `identity/domain/access_scope_test.go` y
`platform/httpapi/clientip_test.go` (saltos confiables, cabeceras falsificadas y
clave del BFF).

## Plataforma y despliegue (endurecimiento 2026-11-29)

- `concierge_signature_integration_test.go` recorre las rutas reales de
  Concierge con el almacén anti-replay de PostgreSQL: firma válida,
  repetición en otra réplica (401 `concierge_request_replayed`), firma fuera
  de la ventana (401 `concierge_request_expired`), clave estática rechazada
  sin rollout y aceptada con `FUDIA_CONCIERGE_LEGACY_AUTH`, y la misma firma
  llegando a dos réplicas a la vez (solo una gana). Las pruebas existentes
  del bot conservan la clave estática bajo ese modo rollout.
- `platform/httpapi/edge_test.go` fija la clasificación de rutas de borde, la
  IP de cliente según los saltos de proxy de confianza, el 429 con
  `Retry-After`, los buckets por token hasheado (nunca el token en claro) y
  el límite de cuerpo 413 para cuerpos con y sin `Content-Length`.
- `platform/ratelimit/aggregating_test.go` acota las escrituras compartidas
  por lote, la exactitud de límites ≤20 en dos réplicas, el sobregiro máximo
  entre réplicas, el fallo cerrado ante error del almacén, el arrastre de
  hits no sincronizados y la memoria acotada por buckets.
- `uploads_test.go` sirve archivos y responde 404 a `/uploads/`,
  subdirectorios y rutas escapadas, con `nosniff`.
- `rate_limits_integration_test.go` comprueba `AddHits` por lotes contra
  PostgreSQL real: primer lote, tope al límite+1 y reinicio de ventana.
- Capacidad con escrituras: `TestCapacityWriteOrders`
  (`capacity_writes_integration_test.go`) mide, con PostgreSQL real y el
  inyector de alcance exclusivo de pruebas, la operación de negocio completa
  alta de pedido de mostrador con `Idempotency-Key` + «Enviar comanda» a
  cocina, en etapas 1/8/32/64 clientes, exige cero errores y valida que la
  base conserve un pedido confirmado por cada operación aceptada. Publica
  `capacity-writes-report.json` junto al `capacity-report.json` de lecturas
  (`FUDIA_LOAD_TEST=1`).
- `foods-infrastructure/tests/cloud-run-deploy.test.mjs` cubre el despliegue
  GCP: verificación de referencias de secretos (metadatos, sin valores) antes
  de construir, smoke que exige `/health` con la versión y `/health/ready`,
  y bloqueo de promoción tras fallos. `cloudsql-backup.test.mjs` valida la
  política declarada de backups/PITR. Requieren `node --test`, sin recursos
  de nube.

## Cola de atención del Dashboard (2026-12-06)

`TestOrderAttentionQueue` usa PostgreSQL real y la bandeja HTTP: seis prioridades
seleccionadas antes de paginar, orden por atraso/listo/nuevo/preparación, espera
según su reloj, pendiente del día anterior, total/conteos de toda la cola,
segunda página y filtros por búsqueda, canal y estado. Verifica aislamiento de
empresa y local, exclusión de entregados con saldo, cancelados, finalizados y
en camino; tiempos o inicios desconocidos no producen atrasos ficticios. Editar
el pedido no cambia la hora de listo. Al entregar uno aparece el siguiente.
Sin `attention=true` se conserva el listado habitual y no se publica metadata
de prioridad; con la cola vacía se devuelve un arreglo vacío y total cero.

## Cobros por productos (migración 000181)

`payment_items_test.go` cubre cantidades, productos ajenos, duplicados,
redondeo fraccionario y liberación de cantidades por devolución completa.
`itemized_payments_integration_test.go` verifica sobre PostgreSQL real que dos
personas reciban comprobantes distintos, reintentos no dupliquen el pago,
fallos fiscales reviertan las asignaciones y dos cajeros no cobren el mismo
producto. El último cobro libera la mesa; pagos antiguos por monto conservan
su comportamiento. Usar exclusivamente una base desechable migrada.

`customer_live_integration_test.go` comprueba que los cambios de cliente y
dirección solo se notifican después del commit, llegan a locales de la misma
empresa y no a otra empresa, sin duplicar el aviso transaccional. Requiere
PostgreSQL temporal con la migración 000186. `livestate/topics_test.go` verifica
las dependencias de detalles mutables y el agrupamiento de reportes de caja.

## Turno automático de cobro (2026-12-15)

`TestAdministratorCollectsOnlyInAssignedShift` comprueba con sesión real que ni
una ni varias cajas ajenas sustituyen la asignación del usuario. Después de abrir
su propio turno, el administrador cobra sin `shiftId`, tanto individual como en
varios medios; pagos y movimientos conservan su UUID de autor y su turno. Un ID
ajeno se rechaza y cerrar el turno impide nuevos cobros. La respuesta de acceso
no habilita la selección manual.

`billing/application/collection_assignment_test.go` cubre el turno de cada
operador, asignación retirada, incompatibilidad de selecciones antiguas y fallo
explícito de la consulta sin recurrir a otra caja. La regresión existente de
colaboradores conserva al mozo como autor y al cajero como responsable del turno.
`TestBenefitsUseAssignedShiftWithOtherRegistersOpen` verifica la misma atribución
en beneficios y en los cobros individuales y divididos posteriores.
Validación de esta regla: suite completa `go test ./... -count=1` con PostgreSQL
18 desechable y todas las migraciones, `go vet ./...`, `go build ./...`, contrato
YAML validado y 47 pruebas existentes del cliente (Cobros, pagos detectados y
equipo de Caja), sin fallos. No requiere migración ni cambios de roles.
