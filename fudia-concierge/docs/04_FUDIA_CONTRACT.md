# Contrato con Fudia

Los endpoints de integración autentican con firma HMAC-SHA256
(`X-Fudia-Signature`, `X-Fudia-Timestamp`, `X-Fudia-Nonce`, generados por
`src/infrastructure/request_signing.py`): el backend acepta cada firma una sola
vez dentro de una ventana de ±5 minutos. `FUDIA_CONCIERGE_API_KEY` sigue siendo
el secreto compartido y nunca viaja; la cabecera estática
`X-Fudia-Concierge-Key` solo se acepta durante el rollout
(`FUDIA_CONCIERGE_LEGACY_AUTH`). El QR no sustituye esta credencial.

## Reservas por chat web

Todos los endpoints exigen HMAC y módulos efectivos Concierge y Reservas;
empresa/local se derivan del QR. OpenAPI es la frontera oficial.

- `GET .../{token}/reservation-options`: datos del local, país, fecha actual,
  zona IANA, moneda, garantía, tolerancia, duración y `autoConfirm`.
- `POST .../{token}/reservation-availability`: fecha/hora local y personas;
  devuelve disponibilidad, duración y fecha/hora finales. No expone reservas ajenas.
  Desde 2026-12-11 no compara personas con sillas, ni al consultar ni al crear;
  conserva el tamaño del grupo y protege los cruces y el alcance del QR.
- `POST .../{token}/reservations`: conversación/solicitud idempotentes, contacto,
  fecha/hora, personas, notas y política aceptada (`expectedAutoConfirm`, garantía,
  tolerancia). Asigna la menor mesa libre sin cruces de reservas activas en
  90 minutos y revalida bajo bloqueo. `autoConfirm` decide confirmed/pending.
  Devuelve recibo humano con estado, mesa/zona, horario completo, contacto y política.
  La garantía no se cobra ni confirma el pago. Migración backend 000180.

`reservation_policy_changed` exige revisar/confirmar otra vez;
`reservation_unavailable` exige otro horario. Reservas activas sin mesa impiden
prometer disponibilidad. Reintentos mantienen cuerpo y clave, con nueva firma
HMAC, y recuperan el recibo de la misma transacción. No devuelven IDs/códigos.
Web expone `reservationPreview` en el estado existente y `reservation` por mensaje;
la acción de confirmación verifica la referencia vigente antes del POST.

## Carta

GET /v1/integrations/concierge/{token}/menu

q busca por palabras en nombre, descripción o categoría, sin distinguir mayúsculas ni tildes y con plurales simples («ceviches», «aji»); basta una palabra y los productos con más coincidencias van primero. Las palabras de relleno («¿qué tienes para hoy?», «quiero comer») se ignoran: una búsqueda hecha solo de ellas devuelve la carta completa. productId revalida una selección exacta.
Cada producto trae `recommended`: los que el local marcó «Recomendar en la carta digital» llegan primero y
el especialista de carta los presenta como «Recomendados de la casa»; nunca se recomienda otro producto.
Cada producto trae también `remaining`: porciones o unidades que quedan hoy en el local, o `null` si no controla cantidad.
Al agregar al carrito (producto suelto, con modificadores o combo y cada opción elegida), Concierge suma lo que ya está en el carrito y, si se pasa, responde `insufficient_stock` con `available` e `inCart` sin agregar nada; el agente dice cuántos quedan y pregunta si agrega esa cantidad.
Es una validación temprana: al confirmar, foods-backend vuelve a validar con bloqueo y responde `insufficient_stock` o `insufficient_portions` si otra mesa pidió antes.

Dentro de un mismo turno del agente, `TurnScopedFudia` (`src/services/turn_cache.py`) reutiliza
las lecturas idénticas de carta: `search_menu`, `get_product`, `get_combo`, `get_modifiers` y
`get_delivery_options`, con la misma clave de método y argumentos. Las llamadas concurrentes
iguales comparten una petición, un fallo nunca se reutiliza y cualquier escritura (pedido,
cuenta, cotización, derivación, consentimiento) descarta el memo. Estado del pedido, derivación,
cliente y mesa siempre consultan al backend, y el memo muere al terminar el turno: no hay caché
entre mensajes. Un turno de combo (buscar, ver opciones y agregar dos veces) bajó de 8 a 5 GET
(2026-11-04).

El ahorro de IA del 2026-12-11 no amplía ese memo ni crea caché entre mensajes.
`show_menu` lee el mismo endpoint vigente y renderiza su respuesta localmente.
La caché implícita de instrucciones del proveedor no sustituye estas consultas
ni la revalidación bajo bloqueo al confirmar. Un plato mostrado antes de
agotarse puede seguir en el historial, pero no se acepta por ese historial.

## Conversaciones y consumo

POST /v1/integrations/concierge/{token}/conversations

Cuerpo `{conversationId, kind: table|delivery}`. Registra y cuenta una atención
por empresa y mes; es idempotente por `conversationId` (201 nueva, 200 ya
registrada). En modo `enforce` con el tope mensual alcanzado responde
`409 concierge_conversation_limit_reached` solo para conversaciones nuevas.
Con `kind=table`, si la comanda abierta de la mesa lleva más de 3 horas sin
rondas nuevas responde `409 table_account_stale` (cuenta anterior sin cerrar;
foods-backend ya avisó al personal). `POST .../orders` responde lo mismo para
una ronda sobre esa cuenta.

POST /v1/integrations/concierge/{token}/conversations/{conversationId}/usage

Cuerpo `{requestId, tiers: [{tier: lite|flash, inputTokens, outputTokens}]}`.
Guarda los tokens del turno, idempotente por `requestId` y nivel; responde 204 y
nunca bloquea. Concierge usa `requestId = <referencia del mensaje>:<intento>`.
Topes, modo y uso solo se consultan en Plataforma; Concierge no los conoce.

## Rondas

POST /v1/integrations/concierge/{token}/orders

foods-backend deriva organización, local y mesa desde el QR y recalcula precios y disponibilidad. conversationId permanece estable durante la conversación. requestId identifica idempotentemente cada ronda; repetirlo recupera la misma operación y una ronda posterior usa otro requestId.

La primera ronda abre la comanda. Las posteriores se agregan al mismo consumo y crean tickets KDS independientes.

## Estado del pedido

GET /v1/integrations/concierge/{token}/orders/{orderId}?conversationId=...

Devuelve código, canal, estado, totales, estado de pago y `active`. Solo responde para pedidos creados por esa conversación (404 en otro caso). `active=false` significa que la atención terminó: cuenta de mesa pagada y entregada, o delivery/recojo entregado o cancelado.

## Delivery y recojo

GET /v1/integrations/concierge/{token}/delivery-options

Recojo siempre disponible; `deliveryAvailable` exige ubicación del local y al menos un rango. Incluye dirección y teléfono del local, alcance máximo y rangos `{maxDistanceKm, fee}`.

POST /v1/integrations/concierge/{token}/delivery-quote

Cuerpo `{latitude, longitude}` (la ubicación nunca viaja en la URL). Devuelve `covered`, `distanceKm` (línea recta, 0.01 km), `fee`, `maxDistanceKm`. `409 delivery_unavailable` si el local no tiene delivery.

POST /v1/integrations/concierge/{token}/delivery-orders

Cuerpo `{fulfillment: delivery|pickup, customerName, customerPhone, conversationId, requestId, items, address?, reference?, latitude?, longitude?, quotedFee?}`. foods-backend recalcula precios, distancia y tarifa: `409 delivery_out_of_range` o `409 delivery_fee_changed` si la tarifa aceptada ya no es la vigente. `requestId` es idempotente: repetirlo devuelve el mismo pedido aunque las tarifas hayan cambiado. Crea un pedido `delivery` o `recojo` sin mesa en estado `nuevo`: queda guardado hasta que el personal pulsa «Enviar comanda» (migración 000107). En un local con Delivery Fudia, al confirmarse se ofrece a sus centrales (`09_DELIVERY_PARTNERS.md`).

## Cuenta

POST /v1/integrations/concierge/{token}/bill

Devuelve el consumo acumulado real, moneda, productos, total, pagos registrados, saldo pendiente y estado de pago. Registra la solicitud de cuenta, pero no registra un pago. requestId identifica idempotentemente cada solicitud: repetirlo devuelve la cuenta vigente sin registrar otra solicitud; si se omite, cada llamada se registra.

## Adiciones al pedido activo

Delivery/recojo admite `orderId` y `expectedOrderTotal` opcionales: agregan solo
los productos nuevos al pedido activo de la misma conversación y local. El
backend conserva su envío original, verifica estado/cobros/reparto y compara el
total previo bajo bloqueo. `order_changed` exige revisar otra vez; un rechazo
nunca se resuelve creando otro pedido. El GET de estado incluye `items` y
`supportsAdditions`; si falta esta capacidad, Concierge solicita ayuda al personal.

## Prerregistro del cliente

Al crear un pedido de mesa (`/orders`) o de recojo/delivery, foods-backend usa el
`customerPhone` del cuerpo para prerregistrar al comensal en `customers` de la
empresa del QR, dentro de la misma transacción del pedido: reutiliza el cliente si
el número ya existe (también guardado sin código de país) y si no lo crea con canal
preferido WhatsApp. El pedido nuevo queda enlazado (`orders.customer_id`); una ronda
que se suma a una comanda abierta registra al cliente sin cambiar el cliente de esa
comanda. Concierge no hace llamadas adicionales para esto.

## Venta por mostrador

`GET /v1/public/tables/{token}` incluye `serviceType` (`table` | `counter`).
Con un QR de mostrador, `POST .../orders` crea un pedido independiente por cada
`requestId` (`channel=recojo`, `origin=counter`, sin mesa) y exige
`customerName`; `POST .../bill` responde `409 counter_has_no_bill`. El backend
decide el flujo por el QR, nunca por un campo del cuerpo.

## Avisos al cliente («en preparación» y «pedido listo»)

Cuando el personal pulsa «Enviar comanda» sobre lo que el cliente pidió por el bot
(`kind:"order_sent"`, uno por ronda y WhatsApp) y cuando Cocina/Barra deja listo todo
un pedido de mostrador, recojo o delivery creado por Concierge (`kind:"order_ready"`),
foods-backend registra un aviso en su bandeja de salida. Estas rutas
son globales (sin `{token}`) y usan la misma firma HMAC que el resto de
integraciones:

- `GET /v1/integrations/concierge/notices/pending?limit=20` reserva hasta 50
  avisos por 60 s y devuelve `{items:[{id, kind:"order_ready"|"order_sent"|"order_on_the_way"|"delivery_contact_request"|"order_completed", orderId,
  orderCode, fulfillment:"counter"|"pickup"|"table"|"delivery", customerPhone, conversationId,
  organizationName, locationName, createdAt}]}`. Un reclamo no confirmado vence
  y el aviso vuelve (máximo 5 intentos, avisos de las últimas 2 horas, pedidos no
  cancelados).
- `POST /v1/integrations/concierge/notices/{id}/dispatched` confirma que el aviso
  ya está encolado; es idempotente (`204`), `404` si no existe.

foods-backend solo entrega hechos; Concierge redacta el mensaje. Los pedidos de
mesa (los entrega el mozo) y los registrados por el personal no
generan aviso de «listo». Delivery avisa que está listo y que se está coordinando
su salida, sin pedir al cliente que lo recoja. Los avisos vuelven al chat web o
WhatsApp de origen. Un delivery pedido por el bot también avisa
`order_on_the_way` («va en camino», una vez) cuando sale del local, y
`delivery_contact_request` (una vez) cuando el repartidor de la central marca
«No pude entregar» en su enlace: llegó, llamó al número del pedido y no ubicó al
cliente. Al pagarse y cerrarse el pedido (`completed_at`), cada conversación de
Concierge del pedido recibe `order_completed` (una vez por conversación) con la
confirmación de pago y agradecimiento. Concierge solo le pide devolver o contestar la llamada del repartidor;
no ofrece cancelar ni promete reembolsos. Un tipo de aviso que esta versión no
conoce se omite sin bloquear los demás.

## Centrales de Delivery Fudia

- `GET /v1/integrations/concierge/delivery-messages/pending?limit=20` avanza los
  despachos a centrales y reserva hasta 50 mensajes por 60 s:
  `{items:[{id, kind:"offer"|"ready"|"cancelled", partnerName, partnerPhone,
  actionToken, expiresInSeconds, orderCode, organizationName, locationName,
  locationAddress, customerName, customerPhone, address, reference, latitude,
  longitude, distanceKm, notes, items:[{quantity,name,note}], currencySymbol,
  subtotal, deliveryFee, total, createdAt}]}`.
- `POST /v1/integrations/concierge/delivery-messages/{id}/dispatched` confirma el
  envío (`204`, idempotente); para una oferta inicia sus 3 minutos.
- `POST /v1/integrations/concierge/delivery-actions` con
  `{action:"accept"|"reject"|"pickup", token, phone}` devuelve `{outcome,
  orderCode, organizationName, locationName}`; repetirlo no duplica el efecto.

Detalle, botones y plantillas de Meta en `09_DELIVERY_PARTNERS.md`.

## Cliente y consentimiento promocional

POST /v1/integrations/concierge/{token}/customer

Cuerpo `{customerPhone}` (el número nunca viaja en la URL). Devuelve `known`,
`customerName` y `marketingConsent` (`pending`, `asked`, `granted`,
`declined`, `withdrawn`) en la empresa del QR.

POST /v1/integrations/concierge/{token}/marketing-consent

Cuerpo `{customerPhone, conversationId, requestId, decision, evidence}` con
`decision` `asked|granted|declined|withdrawn`. Idempotente por `requestId`;
`asked` se registra una sola vez por cliente y empresa. `404
customer_not_found` si el número aún no es cliente de esa empresa.
