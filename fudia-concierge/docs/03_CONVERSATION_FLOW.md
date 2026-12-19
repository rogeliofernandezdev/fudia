# Flujo conversacional

## QR del local: opciones de inicio (2026-12-06)

En chat web ofrece Delivery, Reserva y Pedido en local. El pedido en local usa
`set_fulfillment(type=pickup)`: no asigna mesa ni abre una cuenta de salón. El
personal recibe el pedido para revisarlo y confirmarlo; el cliente se acerca a
caja para pagar. La reserva conserva su flujo guiado y permisos del backend.
Los botones de pedido usan las herramientas deterministas existentes sin llamar
al modelo. WhatsApp conserva delivery y pedido en local; reservas solo en web.

## Solicitar una reserva por chat web (2026-12-06)

Desde 2026-12-11 la cantidad de personas se conserva (1–100) sin compararla con
las sillas de la mesa. La disponibilidad y la creación comprueban horarios,
ocupación y reservas cruzadas; un rechazo ofrece otra fecha u hora y no invita
a reducir el grupo para alcanzar un número de sillas. Se mantiene la pregunta
por las personas, el resumen y la confirmación explícita.

Verificado en GCP el 2026-12-11 con el commit `5b2daf0b` y
[CI completo](https://github.com/rogeliofernandezdev/fudia/actions/runs/48745236964):
backend `00278-tep`, Concierge HTTP `00083-ben` y Tasks `00005-wil`, todos con
100 % del tráfico. En el chat web a 390 px, el flujo preguntó por las personas y
aceptó 100 antes de pedir el contacto; el borrador se canceló sin crear una
reserva y sin errores JavaScript. La integración con PostgreSQL guardó 8 personas
en una mesa de 4 sillas, mantuvo los rechazos por cruces y comprobó un único
ganador entre solicitudes concurrentes con grupos distintos.

En `FUDIA_WEB`, «Reservar» inicia un flujo determinista anterior al router y al
filtro aritmético. Pide fecha `AAAA-MM-DD`, hora `HH:MM` y personas. Consulta una
vez la disponibilidad y, si no existe, pide otra fecha sin solicitar contacto.
Después pide nombre completo, celular y notas («Sin notas» las omite), reutilizando
contacto ya proporcionado sin verificar identidad ni consultar perfiles ajenos.
El carrito y su confirmación se conservan.

`reservationPreview` se deriva del borrador local y alimenta una tarjeta como
Tu pedido. La acción `confirm_reservation` exige `confirmation_ref` vigente;
también se acepta el mensaje exacto «Confirmar reserva». «Sí» y «Confirmar pedido»
no crean la reserva. La tarjeta indica aprobación manual o automática. Modificar
datos reinicia el borrador; Cancelar reserva lo descarta, nunca cancela registros.

La política se consulta una vez al empezar. El backend revalida política, fecha,
ocupación y cruces bajo bloqueo al crear. Un cambio de política exige revisión
y confirmación nuevas; perder el horario vuelve a fecha conservando el contacto.
`local_effect("reservation")` guarda cada avance; `create_reservation` guarda
cuerpo y clave antes del POST. La recuperación repite esa operación sin modelo
ni duplicados. Outbox persiste el recibo en el mismo mensaje (`reservation`),
deduplicado con su clave; no se infiere de texto ni se adjunta a otros mensajes.
Mensajes antiguos conservan su representación textual. El local utiliza su
pantalla y canal de reservas existentes, sin consultas por mesa ni polling nuevo.

## Inicio

El QR pasa por `/start/{token}`: Concierge valida la mesa y abre WhatsApp con un
mensaje amable y un código corto de la mesa, sin el token técnico:

> ¡Hola! 👋 Quiero ver la carta.
> Mesa 7 · K7P2

- WhatsApp no transporta datos ocultos y al escanear aún no se conoce el número
  del cliente: el primer mensaje es lo único que une el escaneo con el chat. Por
  eso lleva la referencia de la mesa.
- El código (4 caracteres sin 0/O/1/I/L, con al menos una letra y un número) se
  guarda en Redis (`fudia:concierge:startcode:{CÓDIGO}` → token del QR) durante
  `START_CODE_TTL_SECONDS` (600 s por defecto) con `SET NX`: un código vigente nunca
  se reasigna. Se resuelve antes del LLM, en cualquier parte del mensaje y sin
  distinguir mayúsculas; luego el token se valida en foods-backend como siempre.
- Si el cliente borra el mensaje y escribe otra cosa, el bot no adivina la mesa:
  sin contexto responde «Para atenderte en tu mesa, vuelve a escanear el QR y envía
  el mensaje tal como aparece.». Un mensaje de inicio con el código vencido recibe
  «Ese código de mesa ya venció…» y no reabre un local ni sienta al cliente.
- Si Redis no puede emitir el código, `/start` usa el mensaje anterior
  `FUDIA:<token>`; ese formato se sigue aceptando para QR y enlaces antiguos.
- Al abrir la mesa, la respuesta es determinista, sin modelo: el saludo, la
  carta real de `search_menu` (query vacío) y «¿Qué deseas pedir?». La carta se
  arma en `build_carta` (`src/services/carta.py`). Si hay menús o combos
  disponibles, cada uno va primero con su nombre y precio y, debajo, todos los
  platos que incluye (`get_combo`) agrupados por su categoría en orden de
  tiempos (entradas, sopas, segundos, bebidas y postres, según el nombre de la
  categoría con `category_course`; dentro de cada una, el orden de foods-backend),
  sin precio propio
  porque el del menú los cubre (solo se indica un recargo, «(+S/ 3.00)»);
  después «Extras» con los platos que no forman parte de ningún menú, también por
  categoría. Un plato del menú no se repite en Extras. Sin menús, van primero
  «Recomendados de la casa:» y luego cada categoría en el orden de foods-backend.
  Solo se listan los productos `available` o `low`; los demás (porciones del día
  sin cargar, sin stock, fuera de horario o agotados a mano) no aparecen. Si no
  queda nada que pedir, se responde «Hoy no tenemos platos disponibles.» y se
  ofrece avisar al personal. Un combo agotado no aparece y sus platos disponibles
  van a sus categorías; si el detalle de un combo falla, se muestra como plato
  suelto. `render_carta` arma este texto y lo comparten la bienvenida y
  `search_menu` (`cartaText`). El nombre de la mesa pasa por `table_label`, que
  no repite «Mesa». Ejemplo:

  ```
  🍽️ Bienvenido a La Panchita
  📍 Mesa 7

  🍱 Menú (S/ 12.00)
  🥗 Entradas:
  - Causa Rellena
  🍛 Segundos:
  - Ají de gallina
  - Lomo Saltado

  ➕ Extras
  🐟 Marino:
  - Ceviche (S/ 25.00)

  ¿Qué deseas pedir?
  ```

  La respuesta se limita a 3500 caracteres (WhatsApp corta en 4096): si no cabe
  todo, cierra con «Hay N opciones más. Escríbeme una categoría o un plato y te
  muestro el resto.». Si la carta falla
  o está vacía, se envía solo el saludo y la mesa queda abierta igual. El modelo
  atiende a partir del primer mensaje que escribe el cliente.
- El número del cliente queda prerregistrado en foods-backend al confirmar su
  primer pedido (ver `04_FUDIA_CONTRACT.md`).

## Atención y rondas

Desde 2026-12-11, una petición de carta completa usa `show_menu`: conserva el
formato de bienvenida, menús, extras, precios y páginas y devuelve la lectura
vigente sin pedir al modelo que la copie. Las recomendaciones siguen usando
`search_menu` y descripciones reales; no mencionar picante o alérgenos no prueba
su ausencia. Mostrar la carta junto con otras acciones no interrumpe esas acciones.
No hay caché nueva de catálogo entre mensajes.

1. Resolver la mesa.
2. Consultar la carta con search_menu por nombre, descripción o categoría; query vacío permite consultar la carta. Preguntas generales («¿qué tienes para hoy?», «quiero comer») usan query vacío. Si un query no coincide con nada, la tool devuelve `matched=false` junto con la carta completa, para que el agente nunca concluya que no hay productos; solo `menuEmpty=true` indica una carta vacía. La carta completa trae además `combos` con los grupos y opciones de cada combo, y marca con `includedInCombo` los platos que ya son opción de uno: el agente los muestra dentro del combo y no como platos sueltos. Para mostrar la carta completa el agente envía `cartaText` tal cual, el mismo texto que la bienvenida; `noneAvailable=true` indica que hoy no hay nada que pedir. Los productos agotados nunca se listan ni se ofrecen; si el cliente pregunta por uno, el agente dice que hoy está agotado y ofrece lo que sí hay.
   Si la búsqueda no coincide o todas sus coincidencias están agotadas/fuera de
   horario, `search_menu` consulta la carta completa y devuelve `unavailable=true`
   y `cartaText`. Tanto `menu` como `order` avisan en una línea y muestran ese
   texto íntegro, con combos, opciones y extras disponibles, sin elegir solo dos
   o tres alternativas. Una salvaguarda en `_processor` usa
   `unavailable_carta_reply` para evitar que el modelo vuelva a resumirla. No
   sustituye productos ni cambia el carrito; si el turno incluye otras acciones,
   conserva su respuesta y añade la carta sin repetir esas acciones, si ambas
   caben en los 4096 caracteres de WhatsApp. No recorta confirmaciones ni errores
   para hacerle espacio; en ese caso prevalece la respuesta de las acciones.
   Sin opciones
   disponibles se informa y se ofrece avisar al personal, sin una lista vacía.
   Regresión real: «Quiero pedir un chaufa» cuando no existe en la carta.
3. Agregar únicamente IDs devueltos por Fudia.
4. Revalidar producto, combo o modificadores.
5. Revisar el carrito temporal de la ronda.
6. prepare_confirmation fija una clave idempotente para esa ronda.
7. El cliente confirma explícitamente.
8. confirm_order envía la ronda a foods-backend, que la guarda como comanda sin enviar (`awaitingStaff`: `waiter` en mesa, `cashier` en mostrador, recojo y delivery). El bot dice «Recibimos tu pedido. El mozo lo revisa y lo envía a cocina…» y nunca que ya está en cocina.
9. El carrito se vacía, pero la conversación y la comanda siguen abiertas.
10. Cada ronda aparece en el detalle de la mesa como «Sin enviar»; Cocina (KDS) la ve recién cuando el mozo pulsa «Enviar comanda». Quien la envía queda como responsable de la mesa y cada WhatsApp que pidió esa ronda recibe «⏳ Tu pedido fue recibido en cocina y pronto entrará en preparación.».

## Cuenta

1. El cliente pide la cuenta o pregunta cuánto debe.
2. Si hay productos sin confirmar, primero se resuelven.
3. request_bill consulta la comanda real de la mesa.
4. foods-backend devuelve detalle acumulado, total, pagos y saldo pendiente.
5. Concierge muestra ese resultado sin reconstruirlo desde el chat.
6. El cobro continúa en Caja/POS.

## Fin de la atención en mesa

El token QR es fijo por mesa: cuando el cliente se va, el siguiente comensal usa el mismo QR. Por eso, antes de cada turno en modo mesa:

1. Si la conversación tiene un pedido (`last_order_id`), se consulta `GET .../orders/{orderId}`; `active=false` (pagado y entregado, o cancelado) termina la atención.
2. Si pasó `TABLE_IDLE_SECONDS` (3 h) desde el último mensaje, también termina, tenga o no pedido: el cliente pudo irse dejando la cuenta abierta, y ese chat ya no suma rondas a la mesa.
3. Si la sesión expiró, la memoria del cliente (último local por QR, 90 días) abre directamente el modo sin mesa.

### Cuenta anterior sin cerrar

Varios comensales de una misma mesa pueden escanear el QR y pedir a la misma
cuenta. Pero si la comanda abierta lleva más de 3 horas sin rondas nuevas, se
trata como una cuenta anterior sin cerrar: al escanear, `POST .../conversations`
(`kind=table`) responde `409 table_account_stale`, foods-backend avisa al personal
(«Mesa 3 · cuenta anterior sin cerrar») y el bot responde en texto plano
«Esta mesa tiene una cuenta anterior pendiente. Ya avisamos al personal; en un
momento te atienden y podrás pedir por aquí.» sin abrir la mesa ni tocar la
sesión. `POST .../orders` aplica la misma regla a una atención abierta antes. El
personal lo resuelve cobrando o cancelando esa cuenta, o agregando productos.

Al terminar se abre un contexto nuevo (`conversationId` nuevo, carrito, confirmación, handoff e historial vacíos, `mode=delivery`). La respuesta de ese turno empieza con un aviso: la atención en mesa terminó y puede pedir para recojo o delivery. Un nuevo QR vuelve siempre al modo mesa.

## Conversaciones y límite mensual

Cada contexto nuevo es una conversación que foods-backend cuenta por empresa y
mes: el QR de una mesa (`kind=table`) y el paso a recojo o delivery tras la
mesa (`kind=delivery`). Antes de cambiar la sesión, Concierge llama a
`POST .../conversations` con un `conversationId` derivado del mensaje que la
abre, de modo que reprocesar ese mensaje no cuenta dos veces.

- Si foods-backend responde `409 concierge_conversation_limit_reached` (modo
  `enforce` con el tope del mes alcanzado), el bot responde en texto plano
  «En este momento no podemos tomar tu pedido por WhatsApp. Por favor, pide
  directamente al personal del restaurante en tu mesa.» (o, para delivery,
  «…Te esperamos en el local para atenderte en mesa.») y no modifica la sesión.
  Nunca menciona topes ni planes.
- Una conversación en curso nunca se corta: sus mensajes no vuelven a pasar
  por el tope; solo se evalúa al abrir una nueva.
- Cualquier otro fallo al registrar la conversación (foods-backend caído o con
  error): en producción, con el directorio multiproveedor activo, tampoco abre
  la atención y responde el mismo texto, porque sin ese registro no quedan
  guardados el canal y el destinatario de origen; el siguiente QR o mensaje lo
  vuelve a intentar. Sin el directorio (pruebas y modo anterior) la atención
  continúa y el primer reporte de tokens la registra y la cuenta.
- En el chat web (`FUDIA_WEB`) la bienvenida es corta (2026-11-13): «Bienvenido
  a {restaurante}.», la nota de delivery o mostrador si corresponde y «Toca
  «Carta» para ver los platos o escríbeme lo que deseas pedir.» (en mostrador
  sin nombre, la pregunta del nombre). No lleva iconos, mesa ni local, porque
  la cabecera de la página ya los muestra; no lista la carta en texto ni envía
  el logo o las páginas de la carta virtual: el comensal abre la carta con el
  atajo «Carta». Sin platos disponibles mantiene «Hoy no tenemos platos
  disponibles.». WhatsApp conserva la bienvenida con la carta completa
  (`welcome_message(..., web=True)` solo para este canal).
- En el chat web (`FUDIA_WEB`) la página abre la bienvenida por sí sola, así
  que la conversación no se registra al abrirla sino con la primera interacción
  del comensal (`conversation_counted` en la sesión). El rechazo usa el mismo
  texto con «por este chat». Reabrir el mismo QR con la atención vigente no abre
  otro contexto ni cuenta otra conversación (ver `docs/11_WEB_CHAT.md`).
- Después de cada turno con llamadas al modelo, Concierge reporta los tokens por
  nivel (`lite`/`flash`) en `POST .../conversations/{conversationId}/usage`
  (best effort, un intento, no retrasa la respuesta si falla).

## Venta por mostrador

Un QR de mostrador (`serviceType=counter` en `/v1/public/tables/{token}`) usa el
mismo inicio por `/start` («Mostrador · K7P2»: el nombre del mostrador, sin
«Mesa») y abre `mode="counter"`. La bienvenida es la misma carta con «📍
Mostrador» y la línea «Pide aquí, recoge en el mostrador y paga en caja.». Antes
de responder, Concierge consulta al cliente por su número
(`POST .../customer`): si ya tiene nombre lo saluda («Hola, Ana.») y cierra con
«¿Qué deseas pedir?»; si es nuevo (o solo tiene el nombre genérico «Cliente
WhatsApp ####») cierra con «Para empezar, ¿a nombre de quién va el pedido?».

1. El cliente arma el carrito como en mesa.
2. `set_delivery_details` guarda solo `customerName`; `prepare_confirmation` y
   `confirm_order` responden `customer_name_required` mientras falte.
3. `confirm_order` envía la ronda al mismo `POST .../orders` con `customerName`;
   foods-backend crea un pedido independiente porque el QR es de mostrador.
4. El carrito se vacía y el siguiente envío es otro pedido con otro `requestId`.

No hay cuenta (`request_bill` → `counter_has_no_bill`), delivery
(`set_fulfillment` → `counter_pickup_only`) ni fin de atención por pedido: la
sesión sigue en mostrador hasta otro QR o hasta que expire. El bloque «[Estado
de la atención]» indica «Modo: venta por mostrador» y si falta el nombre.

## Enlace de delivery del local

El enlace/QR de delivery de un local (`serviceType=delivery`) usa el mismo inicio
por `/start` («¡Hola! 👋 Quiero pedir delivery.» + «Delivery · K7P2»). Abre
directamente `mode="delivery"` ligado a ese local, sin haber pasado por una mesa,
y cuenta una conversación de tipo `delivery`. La bienvenida es la carta con
«🛵 <local>» y la línea «Pide aquí para delivery o para recoger en el local.»;
saluda por su nombre al cliente conocido. Desde ahí sigue el flujo de delivery y
recojo de siempre. La memoria del último local queda en ese enlace, así que un
chat posterior sin QR vuelve a tomar delivery de ese local.

## Aviso «recibido en cocina» (`order_sent`)

Los pedidos del bot esperan «Enviar comanda» del personal (mozo en mesa; caja en
mostrador, recojo y delivery). Al enviarlo (pasa a «Por preparar» en Cocina),
foods-backend deja un aviso `order_sent` por ronda y conversación, y el cliente
recibe, en texto plano y sin el modelo:

```
⏳ Tu pedido fue recibido en cocina y pronto entrará en preparación.
En breve te lo llevamos a la mesa.
```

Sin mesa lleva el código («⏳ Tu pedido PED-0142 fue recibido en cocina y pronto
entrará en preparación.») y cierra con «Te lo enviaremos apenas esté listo.»
(delivery), «Te avisaremos cuando esté listo para recoger.» (recojo) o «…listo
en el mostrador.» (mostrador). Usa la misma bandeja, ventana de 24 h y reintentos
que «pedido listo».

## Aviso de pedido cancelado (`order_cancelled`)

Si el personal cancela un pedido desde el local (por ejemplo en Caja mientras
sigue en «Por preparar» y sin pagos registrados), foods-backend deja un aviso
`order_cancelled` por conversación participante y el cliente recibe:

```
❌ Tu pedido PED-0142 fue cancelado.
¿Deseas hacer un nuevo pedido?
```

En mesa omite el código («❌ Tu pedido fue cancelado.»). Al procesarlo, Concierge
limpia `last_order_id`, `confirmed_delivery`, `cart` y cualquier confirmación
pendiente para que «Mi pedido» y «Seguir pedido» se reinicien de inmediato en
el chat web.

## Aviso de pedido listo

Cuando Cocina/Barra termina todo un pedido de mostrador, recojo o delivery hecho
por el bot, el cliente recibe en su chat de origen, en texto plano y sin el modelo:

```
✅ Tu pedido PED-0142 está listo.
Recógelo en el mostrador de La Panchita · Miraflores.
```

En recojo / Pedido en local: «✅ Tu pedido PED-0142 está listo para recoger.» y «Acércate a recoger tu pedido.». En delivery: «✅ Tu pedido PED-0142 está listo.» y
«Estamos coordinando su salida. Te avisaremos cuando vaya en camino.». El aviso entra como un mensaje más de la
conversación (mismo orden y lock), queda en el historial como respuesta del
asistente y se envía aunque el cliente ya haya escaneado otro QR. Solo se envía
dentro de la ventana de 24 h de WhatsApp (23 h desde el último mensaje del
cliente); fuera de ella, o sin sesión, se descarta (`superseded`) y el personal
lo sigue viendo en la campana del panel.

## Consentimiento promocional

Tras el primer pedido confirmado en la venta por mostrador (la mesa y los
pedidos sin mesa no la muestran),
si foods-backend informa `marketingConsent=pending`, la respuesta del turno
termina con la pregunta acordada, en texto plano y sin emojis:

```
¿Te gustaría recibir ofertas, promociones y beneficios exclusivos de La Panchita por WhatsApp?

- Sí, quiero recibirlos
- No, gracias
```

La pregunta se registra (`asked`) antes de mostrarse y nunca se repite en esa
empresa. El siguiente mensaje se compara sin el modelo con las respuestas
(`consent_answer`: «sí», «Sí, quiero recibirlos», «no», «No, gracias»…); si
coincide se guarda `granted` o `declined` con el texto literal y se responde en
una línea. Cualquier otro mensaje sigue la conversación normal sin interrumpir la
compra. «Ya no quiero promociones» o «darme de baja de las ofertas»
(`asks_to_withdraw`) registra `withdrawn` en cualquier momento y en cualquier modo (mesa,
mostrador o sin mesa).

## Pedido sin mesa: recojo o delivery

1. El cliente arma el carrito con la carta real, igual que en mesa.
2. Elige recojo o delivery (`set_fulfillment`). Si el local no tiene delivery, solo se ofrece recojo.
3. Para delivery comparte su ubicación de WhatsApp. El pin se procesa sin el modelo: `POST .../delivery-quote` devuelve distancia en línea recta, costo y cobertura; el bot responde con la distancia y el costo, o con el alcance máximo si está fuera de cobertura.
4. El bot pide dirección escrita, referencia y nombre (`set_delivery_details`).
5. `prepare_confirmation` exige lo que falte (`delivery_details_required` + `missing`) y muestra productos, subtotal, envío, total y tipo de entrega.
6. Tras la confirmación explícita, `confirm_order` envía `POST .../delivery-orders` con `quotedFee` y un `requestId` persistido antes de llamar.
7. El pedido queda guardado como canal `delivery` o `recojo`; caja lo revisa y pulsa «Enviar comanda» para que entre a Cocina (el cliente recibe «en preparación»). Se paga al recibir o recoger.

Cambiar el tipo de entrega, la dirección, el nombre o la ubicación invalida una confirmación preparada. `check_order_status` consulta el estado real del último pedido en ambos modos. Para un delivery listo o en camino devuelve `deliveryInProgress=true` (delivery listo o en camino con central de Delivery Fudia asignada): el pedido está en proceso de entrega y el cliente ya no puede cancelarlo; el chat no ofrece ni acepta la cancelación por mensaje (foods-backend también la rechaza con `delivery_in_progress_not_cancellable`). Si el repartidor no ubica al cliente, llega el aviso `delivery_contact_request` pidiendo devolver o contestar su llamada.

## Contexto de cada turno

Flujos separados (2026-12-14): `order_agent.md` conserva las operaciones
compartidas y cada turno de pedido recibe exactamente uno de estos archivos:
`order_local.md`, `order_delivery.md`, `order_pickup.md`, `order_table.md`,
`order_counter.md` u `order_choice.md` (todavía sin modalidad elegida).
`services/order_flows.py` lo selecciona desde la sesión autorizada, nunca
desde el texto del cliente. Reservas mantiene su flujo en `services/reservations.py`.
Las herramientas, la confirmación explícita, el journal y la autorización
siguen compartidos; las instrucciones particulares no se mezclan entre modalidades.

Pedido en local tiene sus textos y reconocimiento en `services/local_order.py`.
Solo el chat web con `pickup` usa: «Para continuar con tu pedido, por favor
bríndame tus nombres y apellidos completos.». El contrato conserva `pickup`,
pero la conversación no lo convierte en «para recoger» ni llama «carrito» a la
lista del cliente. Si ya se pide el nombre, «qué sigue» repite esa solicitud sin
guardarse como nombre; si el cliente quita un producto (`remove_item`), se
responde de forma breve que se quitó de la lista; si cancela un pedido aún sin
confirmar (`clear_cart` o frase explícita de cancelación), se limpia la lista,
se descarta cualquier solicitud pendiente de nombre y se responde «Se ha
cancelado tu pedido.». Delivery y mostrador conservan su texto anterior; el modo
mesa mantiene sus requisitos.

Cada mensaje llega al especialista precedido por un bloque
«[Estado de la atención]» (`agent_message`), en mesa y en delivery:

- Modo: mesa abierta (mesa, local y sede) o pedido sin mesa con sus datos de
  entrega y lo que falta.
- Carrito de la ronda: una línea por producto con cantidad, opciones de combo,
  modificadores, nota y subtotal, y el total.
- Si hay una confirmación pendiente, si ya se enviaron pedidos en esta atención
  y si el personal ya fue avisado.

Junto con la conversación reciente, permite entender «otro igual», «el
segundo», «sin cebolla el lomo» o «quita la causa» sin volver a preguntar. El
bloque solo llega al modelo: el historial guarda el mensaje del cliente tal cual
y las tools que exigen confirmación explícita leen sus palabras literales.
`prompts/system.md` («Entender el contexto») pide interpretar la intención, no
las palabras sueltas, y hacer una sola pregunta corta si una referencia es
ambigua.

Cada especialista (`prompts/menu_agent.md`, `order_agent.md`,
`service_agent.md`) está organizado por intenciones del cliente (ver la carta,
buscar algo, recomendar, agregar, referirse a algo ya dicho, cambiar, confirmar,
cuenta, estado, personal) y cierra con ejemplos correcto/incorrecto tomados de
conversaciones reales. Cuando una conversación real sale mal, se agrega aquí
como ejemplo y en `evals/` como caso, para que no se repita.

## Formato de los mensajes

Las respuestas fijas y las del modelo (`prompts/system.md`) usan mensajes
breves y directos, adaptados al canal:

- Sin comillas angulares o decorativas en acciones, opciones o respuestas sugeridas.
- WhatsApp conserva texto plano, sin marcas de Markdown.
- Chat web admite negrita solo en el nombre de la acción indicada. El resumen
  se abre automáticamente al preparar la confirmación: Revisa tu pedido y toca
  **Confirmar pedido** para enviarlo. La bienvenida destaca **Carta**; **Mi pedido**
  se menciona solo cuando corresponde abrir un resumen cerrado. El renderer
  interpreta únicamente énfasis de texto, nunca HTML, y limpia las comillas de
  mensajes históricos sin alterar los mensajes del cliente.
- Varios elementos: una línea de título que termina en «:» y debajo un elemento
  por línea con «- ». Producto: «- Nombre (S/ 0.00)». Línea de pedido:
  «- 2 × Nombre». Carta con menú: «Menú (S/ 12.00)» con sus platos por
  categoría y sin precio propio y luego «Extras» con el resto, como en el ejemplo de Inicio.
- Párrafos cortos separados por una línea en blanco y una sola pregunta al final.
- Íconos con moderación, como máximo uno al inicio de un título o bloque: 🍽️
  carta, 🧾 pedido o cuenta, ✅ confirmado, 📍 mesa o ubicación, 🛵 delivery, ⏳ en
  preparación. En la carta, cada categoría lleva un ícono de comida según su
  nombre (`category_icon` en `src/services/carta.py`: 🥗 entradas, 🍛 segundos o
  fondos, 🐟 marino, 🍰 postres, 🥤 bebidas, ☕ café…, 🍴 si no reconoce el nombre),
  🍱 el menú o combo, ➕ los extras y 👨‍🍳 los recomendados. Nunca íconos en cada
  plato ni caras, manos, corazones, estrellas, fuego o celebraciones.

Como red de seguridad, `whatsapp_text` (`src/services/formatting.py`) limpia la
respuesta del modelo antes de enviarla: quita las marcas de markdown, convierte
viñetas (`*`, `•`, `·`) en «- », agrega «:» a un título que encabeza una lista y
elimina los emojis informales.

## Invariantes

- conversationId identifica la conversación; requestId identifica una ronda idempotente.
- requestId se persiste antes de llamar al backend y se reutiliza en cualquier reintento de esa ronda.
- Un mismo mensaje del cliente nunca ejecuta dos veces el modelo después de haber cambiado el carrito o el pedido.
- Mensajes y respuestas de un QR anterior no se aplican ni se envían en el contexto nuevo.
- Una nueva ronda no depende de que las anteriores sigan en estado confirmado.
- La cuenta y el saldo siempre se leen desde foods-backend.
- El modelo nunca inventa IDs, precios ni disponibilidad.
- La distancia y el costo de envío los calcula foods-backend; el modelo nunca los estima.
- Una conversación cuya atención en mesa terminó nunca vuelve a agregar rondas a esa mesa sin escanear el QR de nuevo.


## Contacto del pedido en chat web

### Continuar un pedido activo

Reescanear el mismo QR conserva la conversación vigente. En delivery/recojo,
preparar una nueva confirmación consulta el último pedido de esa conversación:
si sigue activo, los platos se añaden a él con su `orderId` y total anterior,
no crean otro pedido ni otro envío. El resumen incluye platos registrados y
nuevos, con un solo delivery. El backend decide si todavía admite cambios;
un rechazo se comunica sin crear un pedido independiente. Un pedido terminado
permite comenzar otro. Un backend sin `supportsAdditions` dirige al personal.

Al agregar por texto, el servicio web bloquea un `prepare_confirmation` que el
modelo intente en el mismo turno sin una indicación explícita de que el cliente
terminó. Pregunta si desea algo más y espera. Las confirmaciones del chat web
usan la tarjeta «Mi pedido»; las respuestas del modelo y de recuperación no
vuelven a dibujar el resumen como una burbuja de texto.

Antes de confirmar delivery, recojo o mostrador se solicitan **nombres y
apellidos**, además del celular cuando corresponde. Se conservan juntos en
`customerName`, sin adivinar cómo separar nombres o apellidos compuestos.
Si solo se indicó el primer nombre, las tools piden completar el dato y
guardan `awaiting_customer_name`. La respuesta directa se guarda sin IA y
retoma los datos pendientes o el resumen, conservando el carrito. Los nombres
completos ya proporcionados no se vuelven a pedir. El backend los utiliza para
la ficha nueva del cliente cuando se confirma y persiste el pedido.

Antes de preparar la confirmación de un pedido de delivery o recojo, las tools
comprueban el teléfono de contacto. Si falta, guardan `awaiting_contact_phone`
y piden solo ese dato, sin marcar un envío como iniciado. El país proviene del
QR validado y del canal: para Perú se aceptan los 9 dígitos del celular y se
normalizan con `51`; también se acepta un número internacional explícito.
Sin reglas nacionales conocidas se solicita el formato internacional.

La respuesta con el celular se procesa antes del filtro de operaciones
matemáticas (2026-11-13): antes, los números y el signo `+` coincidían con ese
filtro y devolvían el rechazo de alcance. Al guardar el contacto se conservan
carrito, nombre, dirección, referencia y ubicación, se vuelve a mostrar el
resumen y se permite confirmarlo. Escribir el teléfono no crea un pedido ni
verifica la identidad del comensal. Las solicitudes y respuestas de contacto
se guardan con el journal y el commit con fencing; sus reintentos no repiten
la operación ni consultan perfiles por un teléfono escrito.

## Selección multirrestaurante

En producción, antes de IA, Concierge consulta el directorio privado de
foods-backend usando el canal y la identidad autenticada. Una mesa vigente se
conserva. Después del cierre o tres horas de inactividad, un único restaurante
visitado elegible abre delivery/recojo; varios muestran opciones numeradas y
estado Redis `AWAITING_RESTAURANT_SELECTION`. Sin historial se ofrece descubrimiento
paginado del país del canal. Una respuesta numérica se valida contra las opciones
reales guardadas y el restaurante se revalida en backend antes de entrar.

Cambiar de local abre otro contexto, limpia carrito temporal, confirmaciones e
historial del contexto, sin cancelar ni mover pedidos. Una atención de mesa
vigente, un envío comercial incierto o un handoff impiden cambiar. Los números de
contacto escritos por el cliente no vinculan identidades ni permiten consultar
perfiles de terceros. Se mantienen fencing, deduplicación y secuencias existentes.

Cada QR conserva su token y redirección pública; el número se resuelve al escanear.
Los mensajes, avisos y recibos conservan el transporte de origen, incluso después
de editar el país. Meta mantiene su ventana de mensajería, distinta de las tres
horas de mesa. El gateway aplica una espera aleatoria de 2,5–5 segundos antes de
enviar cada respuesta nueva preparada por Gemini, sin ejecutar IA en Go.

### Solicitud de cuenta y entrega (2026-11-14)

La solicitud de cuenta exige que el mozo haya entregado todos los productos de
la mesa, incluidas las rondas adicionales. «Listo» en Cocina no es entrega.
foods-backend responde `409 products_not_delivered` antes de registrar la
solicitud o avisar al personal si queda algo por entregar. El estado del pedido
publica `canRequestBill`; el chat web lo consulta en sus sondeos y oculta «Pedir
cuenta» mientras sea falso, falte el estado vigente o haya carrito sin confirmar.
La misma validación del backend protege la solicitud escrita y los botones antiguos.
