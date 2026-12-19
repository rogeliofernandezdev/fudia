# Chat web propio desde el QR

Tercera alternativa de atención: `FUDIA_WEB`, junto a `META_CLOUD_API` y
`WHATSMEOW`. Se selecciona desde **Plataforma → Países y WhatsApp → Proveedor**.
Un solo canal inicia atenciones por país. Cambiarlo conserva los QR impresos,
los pedidos y las rutas históricas de conversaciones anteriores.

## Reservas por el chat web (2026-12-06)

Escribir **Reservar** inicia el flujo guiado de fecha, hora local, personas,
nombre, celular y notas. Se comprueba la disponibilidad antes de pedir el contacto.
Al terminar aparece una tarjeta con el mismo marco de **Tu pedido**, calendario,
horario completo de 90 minutos, contacto, personas, notas, garantía y tolerancia.
El botón **Confirmar reserva** envía la acción con la referencia del borrador;
también se conserva el mensaje explícito como alternativa. **Modificar datos**
reinicia el borrador y **Cancelar reserva** lo descarta sin afectar el pedido.

En **Locales → Reservas**, **Confirmar reservas automáticamente** está desactivado
por defecto. Activado crea la reserva **Confirmada**; desactivado crea **Pendiente**
para aprobación del equipo. Ambos modos asignan una mesa con capacidad suficiente
y sin cruces durante todo el intervalo. La comprobación se repite al guardar,
bajo bloqueo de las mesas candidatas, para resolver solicitudes simultáneas.
Las reservas activas sin mesa obligan a coordinar con el local y no permiten
prometer disponibilidad. Canceladas, no asistidas y atendidas no bloquean.
No se cobra la garantía por chat y su pago no determina la confirmación.

El recibo es otra tarjeta persistida en el mensaje, con el estado real del
backend y mesa/zona asignada. Sobrevive a recargas sin repetir la operación.
La vista previa no inventa un estado ni una mesa y puede cerrarse/reabrirse desde
**Mi reserva** sin consultar otra fuente. Si cambia la política, se vuelve a
presentar y exige otra confirmación; si se pierde el horario, se ofrece elegir
otro conservando el contacto. La misma clave recupera respuestas perdidas sin
duplicar reservas. Se reutiliza el estado y canal en vivo del chat.

El backend deriva empresa/local del QR y exige Concierge y Reservas efectivos.
Service publica el contrato `OnlineReservations`; Concierge no accede a su base.
Solo chat web, no WhatsApp. La gestión posterior de una reserva enviada se
coordina con el local. No se muestran IDs ni códigos internos.

Despliegue pendiente: aplicar migración **000180**, desplegar backend, Concierge
y frontend. La migración conserva todos los locales con aprobación manual.
Su reversión elimina únicamente la preferencia nueva.

Verificación local: suites Go y Python, Ruff, mypy, vet, compilaciones y OpenAPI;
pruebas de capacidad, cruces, concurrencia, política, idempotencia y aislamiento.
Frontend: lint, tipos, pruebas y build; navegador con el componente real y
respuestas generadas por Concierge, ambos modos a 390 px y escritorio. Sin
desbordamiento, botón de al menos 44 px, ocho envíos y nueve lecturas de estado,
sin consultas de carta ni duplicados; recargar no reenvía la reserva. PostgreSQL
temporal, sin usar la base del negocio. No se ejecutó despliegue.

## Experiencia

El QR del local ofrece tres opciones: **Delivery**, **Reserva** y **Pedido en
local** (2026-12-06). El pedido en local se registra sin mesa y conserva el flujo
de aprobación del personal antes de preparación; el cliente se acerca a caja
para pagar. No abre atención de mesa ni ofrece «Pedir cuenta». Usa el contrato
existente `pickup`, sin otra modalidad persistida. Las tres acciones iniciales
reutilizan el chat y su canal en vivo, sin consultas adicionales. Reservar sigue
la disponibilidad y política del local; solo está implementado en chat web.

El mismo enlace público del QR resuelve el país y abre `/chat/{qr}` directamente,
sin lanzador flotante ni login. La referencia aprobada es una conversación clara
familiar (2026-11-09; la primera versión era oscura) con los verdes de WhatsApp
(2026-11-12): fondo cálido, cabecera verde con texto blanco para el
restaurante, mensajes recibidos en blanco a la izquierda y enviados
en verde claro a la derecha, horas y escritura fija abajo. Identidad propia, sin
logotipos ni fondos copiados de WhatsApp.
Al abrir el chat solo aparece un saludo corto que invita a tocar «Carta» o a
escribir (2026-11-13): no repite el logo ni el local de la cabecera, no lista
la carta en texto y la carta con fotos no se abre sola. El comensal la pide con
el atajo «Carta»; antes llegaban a la vez el logo, la carta en texto y las
tarjetas, y resultaba redundante y confuso.
Carta con imágenes reales del catálogo, búsqueda, Agregar, opciones de combos y
modificadores, carrito y confirmación explícita. No se muestran precios inventados.
La descripción del producto se guarda con el editor enriquecido del admin
(«<p>…</p>»): la tarjeta de la carta la muestra con `plainText` y Concierge la
convierte a texto plano al recibir la carta (`src/domain/text.py`), así ni el
comensal ni el asistente ven etiquetas (2026-12-02).
El QR decide mesa, mostrador o pedido del local; nunca lo decide el texto del cliente.

Los pedidos de mesa/mostrador pueden registrarse sin teléfono. En mostrador se
solicita el nombre. El QR del local conserva el flujo de recojo/delivery, cuyos
datos de contacto siguen siendo obligatorios cuando el backend los requiere.
Para delivery existe el atajo «Ubicación» (compartir ubicación), que solicita
permiso al navegador solo al pulsarlo; la cotización la calcula el backend.
Las actualizaciones llegan mientras el chat esté abierto; no hay notificaciones
push fuera del navegador. No se han implementado adjuntos, audio ni videollamadas.

Armar el pedido no cierra el panel abierto: «Agregar» deja la carta a la vista
para sumar varios platos seguidos y quitar un plato deja «Mi pedido» abierto.
Cada toque deja una sola burbuja, la respuesta del local con el plato, lo que
lleva el pedido y el siguiente paso («Agregué 1 × Lomo saltado a tu pedido.
Llevas 2 productos · S/ 65.00. ¿Deseas agregar algo más o confirmar tu
pedido?»); el toque en sí no se repite como mensaje del comensal. Enviar un
texto o confirmar cierran el panel para mostrar la respuesta.

«Mi pedido» muestra los platos y el desglose Subtotal, Delivery y Total desde
el servidor. Al abrirlo se prepara el resumen; la única acción final es
«Confirmar pedido» dentro de la misma tarjeta (2026-11-13), sin una tarjeta
de confirmación adicional ni el botón «Revisar para confirmar». Preparar el
resumen no registra un pedido. Si falta contacto, forma de entrega o ubicación,
el chat los solicita antes de habilitar Confirmar. Una tarifa aún no cotizada
o fuera de cobertura queda pendiente; no se presenta como delivery gratis.

Si el comensal sigue pidiendo en la misma conversación de delivery/recojo, la
confirmación añade los platos al pedido activo, conservando un solo envío.
La tarjeta distingue «Ya registrado» (solo lectura) y «Por agregar». El
asistente pregunta si desea algo más y espera su respuesta; no prepara otro
resumen inmediatamente después de agregar por texto. El resumen web siempre
se muestra en la tarjeta, también cuando la conversación se maneja por texto.
Los pedidos de delivery que aún están `listo` sin motorizado asignado ni pagos
registrados también admiten adiciones en el mismo envío (un solo costo de
delivery). Cuando el delivery ya salió con motorizado, tiene despacho asignado o
tiene un pago registrado, no se mezcla en «Mi pedido» y explica con claridad que
debe coordinarse con el personal sin crear otro envío silenciosamente. En
**Pedido en local** (`recojo`), cuando el pedido anterior ya está listo para
recoger o tiene un pago registrado, los nuevos platos inician un pedido
independiente mostrando solo el nuevo pedido en «Mi pedido». Desplegar backend
antes de Concierge y frontend; no requiere migración. Las versiones nuevas
comprueban `supportsAdditions` del backend.

El estado se consulta cada 1,2 s mientras el local responde, cada 4 s durante el
minuto siguiente a la última actividad y cada 12 s con el chat quieto; al volver
a la pestaña se consulta de inmediato. En Concierge esa consulta reutiliza por
30 s la mesa del QR y recuerda el estado de los mensajes ya terminados, de modo
que un chat en reposo no llama a foods-backend en cada consulta. Enviar un
mensaje, abrir la carta o las opciones siempre vuelve a validar el QR.

## Sesión, permisos e idempotencia

- BFF del mismo origen, peticiones POST y rechazo de origen externo. El origen
  del navegador se compara con el host que pidió (`X-Forwarded-Host` o `Host`),
  no con la URL interna del servidor: detrás del proxy público esa URL es
  `0.0.0.0:puerto` y rechazaría todos los chats. La cookie es `Secure` cuando
  el origen del navegador es HTTPS.
- Abrir la página no cuenta una conversación: la bienvenida es determinista y
  la conversación se registra en foods-backend con la primera interacción del
  comensal (mensaje, botón o ubicación). Si foods-backend la rechaza, el chat
  responde que no puede tomar el pedido «por este chat» y lo vuelve a consultar
  en la siguiente interacción.
- Cada escaneo lleva su propia referencia (`/chat/{qr}?s=…`, generada por
  Concierge en `/start`); recargar la página la repite. Un escaneo nuevo solo
  abre otro contexto cuando la atención de ese QR terminó (cuenta cerrada, tres
  horas sin mensajes o el chat ya pasó a delivery/recojo). Con la atención
  vigente conserva carrito, confirmación y conversación, sin otra bienvenida.
  Así el comensal vuelve a su mesa reescaneando, y recargar el chat desde casa
  no lo sienta en una mesa.
- Las sesiones nuevas se limitan por QR (`WEB_CHAT_SESSION_LIMIT` por
  `WEB_CHAT_SESSION_WINDOW_SECONDS`, 60 cada 10 minutos por defecto). Al
  superarlo, quien abre el chat por primera vez ve «Hay muchas personas abriendo
  este chat…»; las sesiones ya abiertas siguen funcionando.
- `FUDIA_CONCIERGE_API_KEY` solo en el servidor; nunca `NEXT_PUBLIC_`.
- Cookies firmadas, HttpOnly, SameSite=Lax, Secure con HTTPS. Una identidad de
  navegador y una capacidad opaca distinta por QR/canal. No se usa un teléfono ficticio.
- La apertura inicial se coordina entre pestañas mediante Web Locks. Si un
  navegador nuevo abre varios restaurantes simultáneamente, todas las
  capacidades se vinculan a la misma cookie de visitante ya establecida; no
  compiten por reemplazarla ni invalidan los otros chats. Regresión de navegador:
  `foods-admin-web/tests/web-chat-concurrent-browser.test.mjs`.
- Redis vincula la capacidad al visitante, QR y ruta; renovar la página conserva
  el carrito. El historial conversacional y las capacidades son efímeros.
- El backend Go resuelve empresa/local y autoriza cada operación. Un texto con
  otro QR no puede cambiar el alcance de esta sesión web.
- Los botones entran en la misma cola y herramientas deterministas de Concierge.
  El journal y los locks cercados existentes siguen protegiendo los efectos.
- Reintentar conserva el identificador del mensaje. El outbox deduplica la
  entrega web. Confirmar exige además la referencia del resumen vigente;
  una pestaña desactualizada no confirma un carrito diferente.
- PostgreSQL sigue generando todos los UUID persistidos. La identidad web no
  acredita un teléfono ni se fusiona con un cliente existente por un número escrito.

## Configuración y despliegue

1. Aplicar `000123_fudia_web_channel` y `000124_web_partner_transport`.
2. En Concierge HTTP **y worker**, configurar `WEB_CHAT_URL` con el origen HTTPS
   público de foods-admin-web, sin ruta ni query. En desarrollo se admite localhost.
   En GCP no hace falta registrarla: el despliegue de Concierge toma la URL del
   servicio `GCP_FRONTEND_SERVICE` ya desplegado, igual que el frontend toma la
   del backend. La variable `WEB_CHAT_URL` del Environment solo se define para
   usar un dominio propio, y entonces prevalece.
   Opcional, solo en el HTTP: `WEB_CHAT_SESSION_LIMIT` y
   `WEB_CHAT_SESSION_WINDOW_SECONDS` si un enlace de delivery muy difundido
   necesita más de 60 sesiones nuevas cada 10 minutos. El proxy público debe
   conservar el `Host` del dominio o enviar `X-Forwarded-Host`.
3. En el servidor de foods-admin-web, configurar `FUDIA_CONCIERGE_URL` y la misma
   `FUDIA_CONCIERGE_API_KEY` que Concierge/backend. Nunca enviar esta clave al navegador.
4. En GCP, agregar la referencia existente de esa clave a `GCP_FRONTEND_SECRETS`
   y permitir a la identidad del frontend leer ese secreto. El desplegador acepta
   esa referencia; el workflow de Concierge propaga `WEB_CHAT_URL` al HTTP y worker.
   Si el frontend aún no existe al desplegar Concierge, este queda sin origen
   web: desplegar el frontend y volver a desplegar Concierge.
5. Seleccionar **Chat web de Fudia** y activar el canal del país. No pide número
   ni vinculación de dispositivo. El servicio verifica que el origen esté configurado.

Meta y whatsmeow conservan sus credenciales y conexiones para sus conversaciones
históricas. Para centrales de delivery, que siguen atendiendo por WhatsApp, se
conserva una ruta externa del país: nunca se les envía a un visitante del chat.
Cuando el origen del cliente es web, se usa el último transporte WhatsApp
registrado del país (se prefiere el actual si existe). Debe seguir configurado y
conectado. Sin un transporte externo no se pueden contactar centrales por WhatsApp;
el personal debe gestionar el reparto. Los botones autenticados de centrales
pueden completar una operación por su ruta histórica; los chats nuevos de
clientes siguen exigiendo el canal activo.

El chat propio evita enviar los mensajes del cliente por Meta/whatsmeow. Gemini,
Redis, backend, imágenes y alojamiento mantienen sus costos correspondientes.

## Verificación local

`fudia-concierge/tests/test_web_chat.py` comprueba precio del backend, confirmación,
reintentos, aislamiento de QR/visitante, Redis y deduplicación de salida.
`foods-admin-web/tests/web-chat-bff.test.mjs` comprueba origen, cookies y que
credenciales/identidad del navegador no se conviertan en autoridad.
`web_chat_integration_test.go` valida dos países sin número y avisos anónimos
ligados al origen real en PostgreSQL.

La vista `tests/web_chat_preview.py` es exclusivamente una fixture local de QA:
restaurante ficticio, Redis temporal, herramientas/cola reales y ninguna llamada
al modelo o pedido a un restaurante real. No se despliega ni se importa desde producción.
La validación de viewport no reemplaza una prueba con teclado y áreas seguras en
un teléfono físico.


### Resultado de revisión, 2026-11-08

- Backend: suite completa con PostgreSQL 17; arquitectura, vet y build correctos.
  Migraciones 123–124 aplicadas solo en una base temporal. Flujos de delivery,
  país y web repetidos tras aplicar la 124, correctos.
- Concierge: 312 pruebas correctas, 1 prueba de carga omitida; Redis real para
  integración y web. Ruff sin errores, mypy correcto (63 archivos), wheel y sdist generados.
- Frontend: 729 pruebas correctas; 53 comprobaciones de contrato, BFF y tokens
  repetidas tras los últimos cambios. TypeScript y build correctos. Lint sin
  errores; conserva 7 advertencias anteriores ajenas al chat.
- Infraestructura: 64 pruebas correctas.
- Navegador: 390×844, 390×480 y 1280×800. Sin desbordamiento horizontal;
  en móvil, controles comprobados de al menos 44 px y escritura siempre visible.
  Flujo probado con restaurante ficticio: agregar, revisar moneda/total, confirmar,
  recargar y conservar historial sin repetir la bienvenida ni registrar otro pedido.
- No se enviaron mensajes a números reales, no se llamó a Gemini en la fixture,
  no se desplegó y no se modificó la base habitual. Falta la prueba con teclado
  y áreas seguras en un teléfono físico.

### Solicitud de cuenta y entrega (2026-11-14)

La solicitud de cuenta exige que el mozo haya entregado todos los productos de
la mesa, incluidas las rondas adicionales. Desde 2026-12-02 un pedido QR con
mesa es una cuenta de mesa: el mozo puede entregar sin cobro previo, así que el
orden es entrega → «Pedir cuenta» → el mozo cierra la cuenta → Caja cobra. «Listo» en Cocina no es entrega.
foods-backend responde `409 products_not_delivered` antes de registrar la
solicitud o avisar al personal si queda algo por entregar. El estado del pedido
publica `canRequestBill`; el chat web lo consulta en sus sondeos y oculta «Pedir
cuenta» mientras sea falso, falte el estado vigente o haya carrito sin confirmar.
La misma validación del backend protege la solicitud escrita y los botones antiguos.

### Llamar mozo en mesa (2026-12-18)

En el QR de mesa (`mode === "table"`), la barra inferior incluye el atajo
**«Llamar mozo»** siempre activo, antes o después de pedir (no aparece en
mostrador ni en delivery). Al pulsarlo envía `request_human`, registra el
llamado y pasa a **«Mozo avisado»** (deshabilitado para evitar envíos repetidos)
mientras siga pendiente. En `foods-backend`, si la mesa ya tiene una cuenta
abierta con mozo asignado activo con permiso de salón (`tables.read`), el aviso
`assistance_requested` se dirige solo a ese mozo (`staff_notices.target_user_id`,
migración `000201`); si aún no tiene pedido o no hay mozo asignado elegible,
llega a todos los mozos del local (`AudienceService`). Al marcarse leído el aviso
en la campana se resuelve el `concierge_handoffs` pendiente, sale de la campana
de los demás mozos y Concierge limpia `handoffPending` en el siguiente estado.

### Recomendaciones del chef al abrir QR de mesa (2026-12-18)

Si el restaurante tiene platos marcados como «Recomendar en la carta digital»
(`featured = true`) y disponibles, la bienvenida del QR de mesa los presenta de
forma determinista: el saludo introduce las recomendaciones del chef y justo
debajo aparece el carrusel horizontal **«Recomendaciones del chef»** con foto,
categoría, descripción en texto plano, precio, botón directo **Agregar / Elegir**
y acceso **Ver carta**. Concierge reutiliza la lectura inicial de `search_menu`
en el turno de bienvenida y publica `recommendedItems` en `/state` (solo en
`mode === "table"`, hasta 8 platos disponibles), sin consultas adicionales ni
llamadas al modelo. Sin platos destacados disponibles se conserva la bienvenida
breve habitual.

### Seguir pedido (2026-11-14)

Cuando el chat de delivery o recojo ya registró un pedido, `state` publica
`trackable` y aparece el atajo «Seguir pedido» (icono de ruta). Ocupa el lugar
de «Ubicación», porque la entrega del pedido registrado ya está fija. Abre una
tarjeta con el código del pedido, una frase con lo que pasa ahora y cuatro
pasos («Recibido, Preparando, En camino, Entregado»; en recojo «Listo» en vez
de «En camino»). En delivery muestra además el mapa: local, punto de entrega,
ruta por calles (línea recta si el proveedor no responde; Google muestra un aviso) y el repartidor, que se
desliza a cada ubicación nueva, más «Sale de», «Entrega en» y el proveedor.

La tarjeta consulta `POST /internal/web-chat/tracking` cada 5 s solo mientras
está abierta, no en cada sondeo del chat. Concierge lee el pedido guardado en la
sesión (`last_order_id`); el cuerpo del navegador no elige el pedido. La
ubicación del repartidor solo llega mientras el reparto sigue en curso y tiene
menos de 15 minutos; si no hay, el chat lo dice («El repartidor aún no comparte
su ubicación») sin inventar una posición. Sin cambios de migración en
Concierge; desplegar backend (000125) antes que Concierge y frontend.

### Cancelación desde el local y nota previa a confirmar (2026-12-19)

Antes de pulsar **Confirmar pedido**, la tarjeta **Tu pedido** muestra una nota
breve indicando que una vez enviado cualquier cambio o cancelación se coordina
con el personal del local (incluyendo el teléfono real del local, `locationPhone`,
cuando está configurado en `locations.phone`). En delivery, el chat pide primero
compartir la ubicación para cotizar el envío y solo al final solicita una
referencia exacta para el repartidor, sin volver a pedir la dirección completa.
Asimismo, `TableQR` / `PublicTableContext` expone `locationPhone` para que el
asistente y los avisos de coordinación compartan el teléfono real del local
cuando corresponde. Cuando el personal cancela un pedido en Caja,
`foods-backend` publica el aviso `order_cancelled` (migración `000203`) a cada
conversación participante; Concierge informa al cliente que su pedido fue
cancelado, le ofrece hacer uno nuevo y limpia `last_order_id`,
`confirmed_delivery`, `cart` y la confirmación pendiente para que **Mi pedido**
y **Seguir pedido** se vacíen en vivo sin esperar otro mensaje ni hacer polling.
El aviso `order_sent` (al pulsar *Enviar comanda*, estado *Por preparar*) indica
que el pedido fue recibido en cocina y pronto entrará en preparación.

## Transporte de eventos (2026-12-10)

La migración a Cloud Tasks y Firestore sustituye el worker continuo de Concierge
y distribuye DTO completos por fuente autorizada. Las escrituras siguen en el
backend; PostgreSQL y Redis permanecen en la VM. Las descripciones anteriores de
Redis/SSE corresponden al modo de compatibilidad. Desde el 2026-12-15 el
chatbot de `gcp-dev` usa SSE directo en su VM dedicada; el resto de módulos
conserva Firestore. Configuración, corte, recuperación y evidencia real de
activación: [runtime de eventos](../foods-infrastructure/docs/15_EVENT_RUNTIME.md)
y [VM del chatbot](../foods-infrastructure/docs/16_CHAT_VM.md).
