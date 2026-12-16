# Pruebas

Auditoría del comportamiento tras Firestore, regresiones corregidas y alcance
de las pruebas del 2026-12-13: [informe de interacción](12_FIRESTORE_BEHAVIOR_AUDIT.md).

## Fallos compartidos de sincronización (2026-12-12)

`idempotency-pending.test.mjs` corta el stream, trunca JSON y devuelve cuerpo
vacío después de cabeceras 200, tanto en cobros operativos como de Plataforma.
Simula recargar módulos conservando sessionStorage y verifica una sola operación
en el servidor simulado y recuperación con la clave original.
`delivery-sync.test.mjs` usa QueryClient/QueryObserver y memoria reales: una
respuesta parcial hace exactamente una lectura autoritativa; una lectura HTTP
anterior no reemplaza el resultado confirmado. No certifican por sí solas una
pasarela externa ni una conexión Firebase desplegada.

## Regresión de agregar consumo (2026-12-11)

`order-consumption-cache.test.mjs` comprueba que la respuesta confirmada actualiza
Query y el DTO en memoria, que una lectura anterior pendiente no la sobrescribe,
que el snapshot inicial no la revierte y que los cambios posteriores de Firestore
siguen llegando. También cubre el funcionamiento sin una fuente Firestore.

`FUDIA_ORDER_BROWSER=1 node --test tests/order-consumption-browser.test.mjs`
ejecuta los componentes reales de Pedidos, Salón, detalle y Comanda contra HTTP
sintético, sin operaciones en el restaurante. Recorre «Agregar productos» →
elegir un plato → «Agregar y enviar a cocina» → detalle actualizado a 1440 y
390 px. Comprueba producto, nuevo total, ausencia de desborde y errores JavaScript,
un solo POST y solo el GET inicial del detalle, aun sin publicar el nuevo DTO por
Firestore. `FOODS_BROWSER_PATH` permite usar un Chromium ya instalado.

La regresión de superposición (2026-12-13) verifica que el detalle y su fondo
estén realmente ocultos al abrir Comanda, con un único diálogo accesible.
Cerrar la comanda vacía vuelve al listado o plano sin reabrir el detalle.
Se comprueba en Salón y Pedidos a 1440 y 390 px. Agregar consumo conserva el
retorno al detalle actualizado; guardar una edición de Salón vuelve al plano.

## Desfase de relojes entre Reservas y Salón (2026-12-08)

server-clock.test.mjs comprueba navegadores adelantados y atrasados cuatro
minutos, comienzo exacto, cuenta regresiva, vencimiento, validación del formulario
y temporizador del hook. El helper salon-reservation-start-preview.mjs monta
Salón y Calendario reales; --clock-skew ejecuta ambos desfases a 390 y 1440 px.
Comprueba que no haya tolerancia antes del inicio, que el bloqueo y ambos
contadores coincidan, y que el plano se libere con una sola lectura al vencer.
También verifica pestaña oculta, retorno, cancelación por SSE y ausencia de
consultas por tarjeta. Las APIs del helper están aisladas; no cambia reservas
reales ni la configuración de hora del equipo.

Resultado: backend completo con PostgreSQL temporal, arquitectura, go vet y build
del API correctos. Frontend: typecheck y build de producción correctos; suite de
998 casos con 997 correctos inicialmente y un contrato de fuente actualizado
para exigir serverClockTime, verificado en las ocho pruebas dirigidas finales.
Lint del cambio limpio; quedan cinco advertencias anteriores fuera del alcance.
Navegador Edge: cuatro recorridos correctos (390/1440 px × ±4 minutos), más
retorno de pestaña oculta y cancelación por SSE; sin errores JavaScript ni
desborde horizontal. Una lectura inicial del plano y una por inicio/vencimiento,
un solo canal SSE y una fuente adicional para el calendario, sin N+1.
La comprobación del entorno publicado confirmó un desfase de aproximadamente
3 min 44 s entre el equipo y la hora HTTP/SQL del servicio. No se cambiaron la
zona horaria del local, el reloj de Windows ni datos de reservas reales.
No se desplegó; requiere backend primero y frontend después.

`floor-schedule.test.mjs` cubre 22:09 → 22:10, desfase del reloj del dispositivo,
pausa oculta, retorno, cambio de horario, cancelación, fechas inválidas y un
solo refresco por vista. `salon-reservation-start-preview.mjs` reproduce el
inicio y fin del bloqueo con SSE conectado a 390/1440 px y cuenta las peticiones.

Verificación del inicio automático (2026-12-07): backend completo con PostgreSQL
temporal migrado, arquitectura, go vet y build del API correctos. Frontend:
typecheck y build correctos; suite completa con 992 casos correctos inicialmente
y dos contratos de reloj actualizados, comprobados junto con las regresiones
en 17 pruebas dirigidas. Lint de los archivos modificados limpio; el resto
conserva cinco advertencias previas. Navegador real Edge a 390 y 1440 px,
con reloj simulado y HTTP aislado: dos reservas simultáneas, bloqueo, contador,
liberación, pausa oculta, retorno y cancelación por SSE correctos. Una carga
inicial, una lectura al inicio y una al vencer para todo el plano; un solo SSE,
sin errores JavaScript ni desborde horizontal. No se desplegó ni se modificó
la base del negocio; Cloud Tasks y Scheduler quedan para una fase posterior.

`reservation-clock.test.mjs` comprueba el comienzo exacto de la tolerancia,
cuenta regresiva, fin, tolerancia cero, offsets PostgreSQL y detención al sentar
o finalizar. El reloj duerme hasta el próximo inicio en lugar de consultar la red.
`node tests/helpers/reservation-availability-preview.mjs` verifica componentes
reales a 1440/390 px con HTTP de prueba: comienzo del reloj, cuenta regresiva sin
peticiones, bloqueo de 08:30, permiso a las 09:00, selección preservada aunque
quede deshabilitada, agrupación de cambios y guardado en el huso del local desde
un navegador en Tokio. Incluye error con reintento y catálogo vacío. Es emulación
en Edge/Chromium; no sustituye una prueba en teléfono físico.

El mismo helper comprueba la fecha mínima del local, el control nativo de hora
restaurado el 2026-12-11, el error y bloqueo de guardado para horarios pasados,
minutos exactos y controles de al menos 44 px. `--clock-only` ejecuta solo los casos de hora vencida y cambio de fecha
al volver a la pestaña; `--form-only` ejecuta solo el recorrido del formulario.
`reservation-edit-policy.test.mjs` cubre el rechazo sin margen de cinco minutos,
el instante exacto de inicio y el paso por medianoche en la zona del local.

## Informes → Rentabilidad: verificación local del 2026-12-03

Pasaron las 939 pruebas de la suite completa, 21 pruebas dirigidas,
typecheck y build de producción. Lint terminó con cero errores y siete
advertencias preexistentes; el lint de los archivos del alcance quedó limpio.

La muestra aislada `tests/helpers/reports-preview.mjs` y el recorrido
`tests/helpers/reports-qa.mjs` verificaron a 390 y 1440 px: datos, categorías,
cambio del local superior, rango inválido, vacío, error, carga, costo desconocido
y nombres largos. Todos los controles móviles habilitados conservaron al menos
44 × 44 px; los recursos cargaron sin errores JavaScript ni desborde del
documento y la última columna numérica siguió accesible con nombres largos.
Se inspeccionaron las 12 capturas de ambos anchos y la revisión visual quedó
aprobada.

La muestra usa los componentes reales de Informes con datos aislados, sin
API ni base del negocio. Esta revisión no sustituye la prueba en un teléfono
físico ni declara cerrado el módulo Reportes.

## Humo E2E con navegador, API y PostgreSQL locales

`npm run test:e2e` ejecuta `scripts/e2e-local.mjs`: crea PostgreSQL 16
desechable en Docker, aplica las migraciones, crea el administrador y los datos
de prueba, compila el API Go y levanta Next. Los puertos predeterminados son
55458 (PostgreSQL), 18080 (API) y 15175 (web); rechaza los puertos habituales
5175, 8080 y 55433 y el contenedor `foods-demo-db`. No usa la base del negocio.

Requisitos: dependencias instaladas, Docker, Go y Chromium de Playwright
(`npx playwright install chromium`). `E2E_WEB_MODE=start` compila Next y prueba
el servidor de producción; el modo predeterminado usa desarrollo. Si hay otro
stack E2E activo, elegir `E2E_CONTAINER`, `E2E_DB_PORT`, `E2E_API_PORT` y
`E2E_WEB_PORT` distintos.

`tests-e2e/playwright.config.ts` ejecuta un setup de sesión y tres casos en
escritorio 1440×900 y móvil táctil 390×844: acceso válido con cookie HttpOnly,
rechazo de credenciales inválidas y venta por mostrador. Esta última abre el
turno si hace falta, registra dos productos por la interfaz, comprueba su
llegada a Cocina, cobra en efectivo y verifica que el pedido deja de figurar
en los cobros pendientes. Son siete ejecuciones contando el setup.

Los proyectos comparten una base efímera y corren con un solo worker, sin
reintentos automáticos. No se sustituyen el API ni PostgreSQL por mocks.
El correo y Concierge están desactivados. La prueba no acredita SUNAT,
WhatsApp, impresión ni teléfonos físicos.

Tras una venta exitosa, el hook de limpieza navega a `about:blank` para
terminar las conexiones SSE antes de cerrar el contexto y la traza de
Playwright. Las aserciones del flujo se completan antes de esa navegación;
en fallo se conserva la pantalla de la aplicación para el diagnóstico.

Seed, credenciales de prueba, cookies y artefactos viven fuera del árbol
vigilado por Next, en el temporal del sistema. Se borran en éxito y se
conservan en fallo con su ruta en la consola; no versionarlos. El orquestador
detiene solo sus procesos y contenedor. `E2E_KEEP=1` conserva el stack para
diagnóstico y requiere detenerlo después. `E2E_DATABASE_URL` está reservado
a una base local desechable preparada por el operador; no apuntarlo al
entorno habitual. Esta suite es independiente de `npm test`.

`salon-reservations.test.mjs` renderiza Salón con reservas: nombre visible,
apertura bloqueada (también ante un clic obsoleto), conteo libre correcto,
comanda habilitada al ubicar al cliente con su nombre precargado y conservación
del acceso al detalle de una cuenta existente. El tablero escucha también el
tema `reservations` y se refresca tras cambios de asistencia. Incluye carga
sin caché con offsets PostgreSQL positivos/negativos, fracciones de segundo,
tolerancia cero, cruce de medianoche y fecha inválida: comprueba la hora límite
con el cálculo y formateador reales y que las demás mesas sigan disponibles.

`node tests/helpers/salon-date-preview.mjs` verifica el tablero real con HTTP
aislado: tres pestañas con el mismo contexto de usuario y un segundo contexto
de navegador, a 1440/390 px y en zonas Lima/Tokio. Comprueba ausencia de errores
JavaScript y desborde, reserva bloqueada, mesa libre disponible y una sola lectura
del plano y un canal SSE por pestaña, sin duplicar la carga al conectar.
También recarga con fecha inválida. Usa sesión y datos de prueba, sin autenticar
contra el servicio desplegado ni acceder a la base del restaurante.

## Pagos detectados

`?notices` habilita la campana y la capa global en la muestra. Después de cargar
el historial vacío, `await window.payFixture.receive('yape')` simula un pago
nuevo (también admite `plin`). Verificar una sola tarjeta, X de 44 px,
desaparición a los 8 segundos, pausas con hover/foco/pestaña oculta y que
`window.payFixture.refresh()` no vuelva a mostrar un aviso ya cerrado.
Cerrar la tarjeta no modifica el pago ni marca el aviso de la campana como
leído. Abrirlo desde la campana abre «Asociar pago a pedido» sobre la pantalla
actual (sin navegar); `?case=payment-error` muestra el error del pago y
`?case=payment-loading` su skeleton.

Comprobar `?case=missing-operation` («No informado»), `wrong-method` (un medio
con nombre Yape pero código `cash` nunca se selecciona) y `renamed-method`
(el código estable sigue seleccionando Yape aunque cambie el nombre).
El selector está siempre bloqueado y solo contiene el proveedor detectado.
El número `0012345678` de la muestra conserva sus ceros iniciales.

Después de compilar, `node tests/helpers/pay-notifications-preview.mjs` sirve
los componentes reales con datos ficticios en `http://127.0.0.1:5198`, sin sesión
ni escrituras al backend. `?table` muestra la tabla; `?provider=plin` cambia el
proveedor del detalle. `?case=` permite `long`, `empty`, `orders-error`,
`orders-loading`, `methods-error`, `methods-empty`, `detail-error`, `associated`,
`dismissed`, `suggestion`, `paid` y `over`.
Revisar desde 390 px, también con 480 px de alto: logos cargados y sin
deformaciones, ningún desborde de página, controles táctiles de 44 px, cuerpo
desplazable y confirmación fija sin texto cortado. Probar la revisión previa,
la preselección del medio según proveedor y el bloqueo al fallar el saldo o
estar pagado. El caso `over` registra solo el saldo en el adaptador ficticio;
`window.payFixture.calls` permite inspeccionar las llamadas sin guardar cobros.

## Otras comprobaciones

`delivery-dispatch.test.mjs` cubre la prioridad de incidencias/ofertas/asignaciones,
filtros por etapa, historial por fecha, búsqueda sin tildes y carga por motorizado
sin contar entregas terminadas ni ofertas. Tras build,
`node tests/helpers/delivery-dispatch-preview.mjs` sirve el panel real en
`http://localhost:5198`, con pedidos ficticios y acciones solo en memoria. Los
escenarios `?scenario=empty|error|loading|alerts|paused|long` permiten revisar
estados y nombres/direcciones extensos. No usa el backend ni modifica pedidos reales.
`?scenario=volume` agrega 63 pedidos para comprobar crecimiento automático de
10 en 10 en Despacho, Por asignar, En camino y Entregados: scroll interno en
escritorio, scroll de página a 390 px, final de resultados, búsqueda tras expandir,
reinicio en 10 al filtrar y conservación del detalle durante el sondeo. Comprobar
también «Cargar más pedidos» con teclado y foco en el primer pedido agregado.
Las pruebas de dominio verifican acumulación sin duplicados, total, final y
reducción del resultado. `button-actions.test.mjs` cubre la variante fuerte sin perder `disabled`
ni filtrar props al DOM y la paginación de tamaño fijo sin un selector inoperante.
Verificar a 390 px y escritorio: aceptar, asignar desde «Por asignar», conservar
el enlace recién generado, cambiar responsable con confirmación, volver al listado,
buscar por motorizado y consultar entregados. El viewport no certifica un teléfono físico.

`delivery-panel.test.mjs` verifica que el motorizado recoge solo con pedido
listo y `paymentConfirmed=true` (un campo ausente no habilita la acción), que en
camino tiene «Entregado» y una sola vez «No pude entregar», el nombre y el enlace
del motorizado, que liberar solo existe antes de recoger y pasa por
confirmación, los niveles de la alerta de recogida y la decisión pendiente, la
cuenta regresiva de la entrega fallida, qué suena en el panel y la respuesta de
cada resultado nuevo. Comprueba además que la central ya no recoge, entrega ni
comparte ubicación, y que `/delivery-courier/{token}` es privado, con carga, error y
estado final. También cubre el acceso de la central: la página exige la cookie
`fudia_partner_session`, el BFF reenvía y devuelve la cookie HttpOnly, el
panel vuelve al acceso ante 401 o contraseña temporal, las reglas de la
contraseña nueva (`passwordChangeProblem`) y la pestaña «Operadores» de
Plataforma (contraseña temporal visible una sola vez, restablecer con
confirmación y activar/desactivar). `order-delivery.test.mjs` cubre que un delivery con central
asignada, listo o en camino, no muestra «Cancelar», sin cambiar el delivery
propio; `delivery-fudia.test.mjs`, el mapeo del aviso histórico `delivery_pickup_delayed`.

`number-input-behavior.test.mjs` verifica avances de una unidad, fracciones,
límites y redondeo. `node tests/helpers/number-input-preview.mjs` permite probar
las flechas nativas y de teclado con campos controlados y React Hook Form,
sin sesión ni escrituras de negocio.

## Visor PDF compartido

`pdf-viewer.test.mjs` verifica versión alineada del visor oficial completo,
motor/worker locales, protocolo de transferencia, escala común de recibos de 80 mm
(ancho con tope 100 %; A4 conserva ajustar página), impresión de PDF.js, fallos,
límites de canvas y liberación de listeners/URLs. Los tests de ticket y caja
conservan el formato y contenido de sus generadores.
El harness `node tests/helpers/pdf-viewer-preview.mjs` permite comprobar el
componente real sin sesión, pagos ni escrituras de negocio: ticket, caja,
80 páginas y archivo dañado. Ver [matriz y límites](09_PDF_VIEWER.md).
La impresión Android/iPhone requiere pruebas en dispositivos físicos con sus
servicios e impresoras; cambiar el viewport no valida ese soporte.

## Subida directa de imágenes

image-upload.test.mjs verifica validación antes de autorización, bytes solo a
Storage sin cookies, file al final, rechazo de host ajeno y de archivos >5 MiB,
confirmación antes de POST/PATCH y guardado PROCESSING sin esperar READY. También
reutilización tras fallo del producto y exclusión de metadatos/URLs temporales
de los DTO de escritura. ProductDialog conserva su pie, permisos y validación.
Validar campo de imagen a 390 px/escritorio, PROCESSING/FAILED, selección inválida
y reintento. CORS/IAM/eventos y límite Storage necesitan prueba real en GCP;
los mocks locales no certifican esa configuración.

`uploads-route.test.mjs` protege GET/HEAD de fotos en el mismo origen, bytes y MIME
permitidos, UUID/nombre válido, timeouts/errores y ausencia de cookies, redirects
o contenido HTML del upstream. Usa el handler real con fetch aislado; no acredita
conectividad GCP ni sustituye subir/ver una foto tras cambiar revisión.

`feedback-success.test.mjs` protege el círculo verde con check blanco, entrada
circular desde escala grande hasta normal con rebote leve, en una capa verde
independiente del check, botón secundario neutro, separación de la X,
fundido con movimiento reducido y conservación de error/info,
autocierre y callback. `tests/helpers/feedback-preview.mjs` renderiza el componente
real con datos ilustrativos, comprueba contraste, centro del icono y geometría
desde 390 px, y muestrea la escala durante la animación sin ejecutar el API.

`button-actions.test.mjs` protege las intenciones compartidas: salir sin guardar
neutro, anular un registro rojo tenue y Continuar primario con flecha al final.
Comprueba que la variante no depende de la etiqueta y conserva envío de formularios,
accesibilidad y bloqueo durante una petición.

`comanda-catalog-layout.test.mjs` protege categorías del API, acceso persistente a
Menús y combos, selección única, recuperación de categorías, precios y bloqueo
de productos no disponibles. Verifica el fallback de fotos, controles de cantidad,
desplazamiento nativo sin barra visible y acceso a la lista completa. Verifica
acentos de categoría estables por ID (índigo, celeste, violeta y petróleo),
marca de selección independiente del color y contraste AA en cada familia,
cápsulas de cantidad compartidas y fotos de 64 px con fallback del sistema.
Tras build, `comanda-preview.mjs` renderiza la
comanda real con datos ilustrativos y comprueba 390 px, escritorio, tablet,
altura reducida, categorías extensas, menús, selección, skeleton, error y vacío.
La última categoría sigue accesible mediante scroll horizontal y la lista completa
incluye todas las categorías y menús; su acceso no se desplaza con la tira.
La barra inferior abre la revisión, sin guardar ni enviar. Las pruebas del borrador
comprueban que el control circular para plegar la hoja conserva productos y
notas, vuelve a la carta sin guardar ni cerrar la comanda y presenta un icono
chevron de 24 px, fondo índigo tenue sin borde y un área táctil de 44 px. También
comprueban disminuir/quitar sin afectar combos ni notas de otras líneas.
Protegen que Salón no ofrezca «Guardar comanda» (quitado el 2026-12-04) y que
«Enviar a cocina» envíe con `true`, bloquee clics repetidos y muestre su progreso.
Comprueba el icono de envío, radios completos en las acciones
móviles y cabecera blanca sobre marino sin quedar cubierta por el scrim abierto.
Incluye resumen móvil abierto, notas, opciones de combos, nombres largos y
ausencia de imagen; comprueba cantidades de 44 px, foco sin recortar y pie visible.
La foto del catálogo acompaña al borrador sin formar parte del payload del pedido.
No registra pedidos ni consume el API. La emulación
comprueba geometría; tacto, teclado y chrome del navegador requieren teléfono real.

`modal-standard.test.mjs` protege la cabecera solo con título y X (ningún
modal pasa `icon` a `ModalHeader`, `Modal` ni `RemoteModalSkeleton`),
contexto fuera del header, estado opcional real y acciones contiguas a la
derecha con 10 px. Audita que los Dialog de contenido no dupliquen la cabecera
ni el footer del formulario. Confirmaciones y respuestas quedan exceptuadas.
`shared-ui-preview.mjs` comprueba esa geometría en escritorio, 390 px y altura
reducida, incluyendo el pie visible al desplazar el cuerpo.
`product-dialog.test.mjs` y `shared-ui-layout.test.mjs` protegen el uso de
`ModalForm`/`ModalBody` en Producto y la X blanca sin atenuación al guardar.
Tras build, `product-modal-preview.mjs` renderiza el modal real (solo sustituye
el interior del editor de texto) con datos ilustrativos: normal/guardando,
escritorio, 390 px y altura reducida. Comprueba los márgenes 24/16 px, separación
de 10 px, pie fijo sin recortes, acciones móviles iguales y cierre bloqueado
sin cambios de color/opacidad. No consulta el API ni guarda productos.

`sales-detail.test.mjs` protege el orden mesa (o cliente), canal, atendido por y
fecha del pedido, en una franja de una fila en escritorio (`grid-auto-flow: column`);
cada sección abre con su título subrayado (2 px `primary-200`) y no repite la
línea superior de los productos; en móvil los cuatro
datos usan filas compactas etiqueta/valor con la retícula compartida `modal-record-data`;
el skeleton reproduce los cuatro datos y otros canales no inventan un mozo.
Tras el build, `node tests/helpers/sale-detail-preview.mjs .next/sale-detail-preview`
renderiza el modal real con datos ilustrativos, sin API ni escrituras.
Comprueba escritorio, 390 px, altura reducida, nombres largos, Delivery y carga:
sin recortes ni desbordes, header sin información adicional y resumen fijo visible.
Ventas también comprueba pagos reales, devoluciones, pagos vacíos y múltiples
pagos; listas sin tarjetas, resumen fuera del cuerpo y ticket visible al desplazarlo.
El test de estructura exige `ModalWorkspace`, `ModalItemList`, cantidades como texto índigo,
separador de pagos y estado único en el resumen, sin un pie de acciones vacío.
Protege «Ver resumen de pago» como `secondary` con icono `eye`, sin mutaciones.
`shared-ui-layout.test.mjs` protege el radio móvil compartido de los botones
de texto y conserva el cuadro de la X. El preview comprueba el radio real,
área táctil y ausencia de recortes en la acción inferior.
Con un tercer argumento `pos`, el mismo preview revisa el detalle de cobro:
resumen inferior fijo, pagos parciales y acciones ocultas en solo lectura.
Incluye anchos de 600, 610, 620 y 630 px para evitar recortes al pasar entre
backdrop con márgenes y pantalla completa. En móvil valida las cuatro filas
alineadas, columna común de valores, ajuste de nombres largos y resumen dentro de la pantalla.
Verifica además que las etiquetas se alineen a la primera línea de su valor,
que el contexto breve no exceda 140 px y la jerarquía real de tamaño y color entre etiquetas
y datos: etiquetas en seminegrita, valores regulares y títulos de sección en
negrita, tanto en móvil como en escritorio. La etiqueta contextual muestra
«Mesa», «Cliente» o «Venta» según el dato real, nunca la combinación ambigua.
`pos-payment-flow.test.mjs` protege esta organización y conserva los permisos
de devolución, turno requerido, cierre y separación del formulario de cobro.

`modal-typography.test.mjs` protege los roles compartidos de etiquetas 12 px / 600,
valores 14 px / 400 y secciones 16 px / 700, el título de sección compartido
`.crud-modal .modal-section-title` (mayúsculas, `ink-800`) y que pedido, venta
y cobro no redefinan la tipografía de sus `h3`, la adopción en los detalles y asistentes, y la
ausencia de pesos invertidos en estilos locales.
La excepción `modal-inline-metadata` comprueba etiqueta/valor a 14 px y mismo
interlineado, manteniendo 600/400 y fecha al extremo derecho sin recortes.
Los resúmenes monetarios y estados conservan su énfasis. Protege también la ausencia de «Cliente / Mesa»
en modales; POS y Ventas prueban mesa, cliente y venta directa por separado.

`login-layout.test.mjs` protege los tres mensajes informativos del acceso en
una sola fila, icono/texto alineados y textos completos con tipografía auxiliar.
Protege además la misma estructura centrada en móvil y escritorio, cabecera
de marca destacada sin panel lateral ni títulos añadidos, campos neutros, geometría táctil, foco
visible, scroll en viewport bajo y texto «Ingresar», conservando carga,
validación y contexto posterior. Se revisa su geometría en escritorio y móvil
desde 390 px, incluidos errores y la sesión activa, en navegador aislado.
Comprueba que Recuperar contraseña muestra solo «Próximamente», sin consultas ni
envíos, conservando foco y cierre compartido. Su hover no añade fondo, sombra ni
subrayado; el icono de mostrar contraseña tampoco añade fondo ni sombra al pasar
el cursor. Ambos mantienen foco visible con teclado. No añade recuperación por correo.

`payment-ticket.test.mjs` verifica ancho real de 80 mm, PDF/impresión con la misma
composición, negro/blanco, nombres y tildes, cantidades, pagos divididos y saldo
parcial, continuación de tickets largos, escape de HTML y ausencia de datos
fiscales inventados. `pos-payment-flow.test.mjs` comprueba que la vista previa se
abre después del API y del aviso, nunca en error ni antes de enviar. Se revisa el
PDF renderizado y el diálogo de impresión aislado; el cierre A4 no se modifica.

`cash-report.test.mjs` comprueba el resumen completo, cantidades/precios/autores,
egresos y formato del snapshot. Genera un PDF real con logo y 80 productos para
verificar varias páginas, y prueba clic explícito, doble envío, espera del API,
caché por empresa/local/turno, apertura después del aviso global, reintento de
lectura sin repetir cierre y liberación del Blob. La revisión visual con Poppler
comprueba cabeceras, tildes, tablas y pie en páginas iniciales, intermedias y
finales; extracción de texto comprueba las 80 líneas y el último producto.
El cierre protege Enter en los inputs sin bloquear saltos de línea en la
observación ni activación del botón enfocado. Se verifica altura acotada,
scroll visible y pie persistente también en resoluciones bajas desde 390 px.

`availability-history.test.mjs` prueba motivo nuevo obligatorio, longitud y
trim, validación sin API, Enter sin guardado, una petición pendiente, bloqueo de
campos/cierres, cupo separado de estado, envío después del motivo y caché por
empresa/local/producto. Comprueba lectura sin escritura, carga/error/reintento,
vacío, paginación, hora local, históricos sin inventar valores y layout compartido
desde 390 px con scroll controlado de historial. Comprueba cinco columnas,
separación entre cambio y cantidad, cupo anterior/nuevo, vendidas, ceros reales,
nulos sin valores inventados y fecha/hora sin cortes. El helper
`tests/helpers/availability-history-preview.mjs <directorio>` renderiza el modal
real con datos ilustrativos y estados normal, antiguo, carga, error, vacío y
contenido largo, a 390, 768 y 1440 px.

El mismo archivo de pruebas protege el listado de Disponibilidad: cinco
columnas agrupadas, iconos semánticos, Guardar solo después de editar, mínimo
de cupo con error asociado al campo y separación entre cupo y override manual.
Comprueba Sin control sin cantidades ficticias, inventario con unidad y «Sin
dato», restricciones de acciones derivadas, bloqueo durante envío y
consulta de historial sin permiso de escritura.

Después de `npm run build`, ejecutar desde `foods-admin-web`
`node tests/helpers/availability-page-preview.mjs .next/availability-page-preview`.
El helper renderiza el componente real y las primitivas compartidas con Plus Jakarta Sans
y CSS compilado del build. Sustituye las consultas por datos ilustrativos
aislados; no consulta ni modifica datos de restaurantes. Usa Playwright y las
variables opcionales `FOODS_PLAYWRIGHT_PATH`/`FOODS_BROWSER_PATH` para las rutas
locales. Comprueba 28 combinaciones: 390, 768, 1440 y 1546 px con estados
normal, editado, nombres/cantidades largos, solo lectura, carga, error y vacío.
Verifica ausencia de desborde en página y contenido, cinco columnas, respuesta
estrecha, área de controles de al menos 44 px, texto táctil del selector,
panel sin sombra y tono ámbar de Agotar en la cascada compilada. Guarda capturas
de normal en los cuatro anchos y de los siete estados a 390 px. Cierra navegador
y servidor temporal al terminar. Es verificación aislada de composición;
no sustituye una ruta autenticada ni la revisión de teclado, toque y áreas
seguras en un teléfono físico, que no se ha realizado en esta iteración.

`combo-quantity.test.mjs` renderiza la hoja real (`ComboEditor`) para comprobar la precarga de
«Reservar» en la selección manual y la plantilla con `availableQuantity` del API,
incluidos agotado y Sin control. Cubre límites compartidos, stock fraccionario
en opciones de unidades completas, reserva reducida, edición sin reemplazo,
caché por empresa/local, refresco sin sobrescribir valores y transporte de
`quota`. Protege la eliminación de `defaultDailyQuota` en Menús y combos. También
cubre Reservar visible en cada línea, el error junto al campo al guardar, la coma
decimal, la plantilla como primer paso, la confirmación al quitar una parte con
opciones y «Cuándo se vende» (solo Siempre y Elegir días; «Elegir días» sin días
bloqueado), las fechas convertidas con la zona del local (Lima UTC-5, Madrid con
cambio de horario) y «Fuera de fecha» en el listado. El buscador «Agregar opción» se prueba con
`buildOptionGroups`: secciones por categoría con la de la parte primero, «Sin
categoría» al final, sin repetir lo agregado y sin secciones vacías.

`combo-sale-window.test.mjs` cubre la selección de fecha en cualquiera de los dos
calendarios: completar el otro extremo, reemplazar un rango vencido, conservar
rangos de varios días, limpiar límites y volver a Siempre. Verifica 00:00 y
23:59:59.999 en Lima, el último instante incluido y la exclusión del día siguiente,
días de 23/25 horas en Madrid y el payload ISO real de guardado. La prueba de
interacción de `combo-quantity.test.mjs` exige calendarios `date` sin nuevos
controles y refresco de `combo-detail` tras guardar.

`combo-detail-modal.test.mjs` fija el detalle de Menús y combos a la anatomía
compartida (`size-md`, cabecera sin subtítulo, `modal-body`, `modal-record-data`,
`ModalItemComponents`, `ModalError`, estado en el pie), impide que el módulo
redefina cuerpo, tamaño o pesos y que vuelva a mostrar reglas de elección. Fija
también la hoja de menús: `crud-modal size-lg`, un solo `modal-body`, sin pasos ni
«Continuar», resumen del pie con el precio en `primary-700` y selección en tinte.

`purchase-response.test.mjs` utiliza las mutaciones reales de TanStack para
probar respuestas demoradas, clics repetidos, bloqueo compartido entre acciones,
ausencia de reintento automático y refresco pendiente tras éxito/error. El aviso
solo aparece después del API y no deja el detalle ni la confirmación abiertos.
`ux-refinement.test.mjs` verifica el cierre compartido de hijo a padre antes del
aviso, limpieza de registros desmontados y adopción de `onResponseClose` en todos
los modales de origen. Conserva foco, scroll y cierre explícito sin Escape/fondo.

`product-dialog.test.mjs` verifica cantidad inicial obligatoria y positiva solo
en altas con porciones, campo a ancho completo, único POST y ausencia de cantidad
en Sin control/PATCH. Conserva guardado explícito, bloqueo y reintento manual.
También exige categoría: el selector no ofrece «Sin categoría», el esquema
rechaza vacío o espacios con «Selecciona una categoría.», el campo muestra el
error con `aria-invalid`, no se guarda hasta elegir una, la categoría inactiva
solo se lista para el producto que ya la tiene y una única activa se preselecciona.

`table-batch.test.mjs` prueba una sola escritura, errores de resultado incierto
sin reintento automático, conservación del borrador, refresco de mesas y bloqueo
durante envío. También prueba el BFF con respuestas confirmadas/cortadas y la
propagación de correlación sin exponer cookies en logs. Verifica que
`tables_not_saved` conserve su mensaje específico y que el aviso 5xx muestre el
código de seguimiento.

`account-identity.test.mjs` protege los roles reales bajo el usuario, sus estados
remotos y el aislamiento de caché por usuario/empresa/local. Contexto verifica
que el selector conserve el local activo para empresa y plataforma; la empresa
se muestra por separado en la barra superior.

`plan-navigation.test.mjs` verifica Menús y combos en Emprende (Concierge es módulo sin pantalla, no aparece en el menú), abastecimiento, recetas, reservas y gastos desde Impulso como suma acumulativa, ocultación de
módulos no incluidos incluso con rol de acceso total, separación de acceso y
lectura, catálogo de Plataforma y recarga de roles/permisos al cambiar el plan.

`concierge-usage-limit.test.mjs` protege el tope mensual de Fudia Concierge, solo
de Plataforma: el plan valida y envía `maxConciergeConversations` como número o
`null` (vacío = ilimitado) y lo muestra con los demás límites; el plan que ven las
empresas (`SubscriptionPlan`, `getCurrentOrganizationSubscription`) no gana el
campo y ningún archivo fuera de `src/modules/platform` (incluido Admin › Fudia
Concierge) referencia `concierge-usage` ni el tope. Ejecuta la API real con `fetch`
simulado (rutas `concierge-usage`, máximo 100 empresas, PATCH de configuración y de
excepción), los formatos regionales («0 / N», «N / Ilimitado»), validaciones, el
mapeo central de avisos (ámbar cerca del tope, rojo tope alcanzado, «Solo
medición» en modo medir), skeleton/error/vacío de cada vista, el modal de detalle
de solo lectura y la ausencia de topes comerciales fijos en el frontend.

`delivery-fudia.test.mjs` cubre:

- La matriz del despacho (etiquetas y tonos sin rojo).
- Que no hay «Reintentar centrales» y que caja usa su delivery propio solo antes
  de que una central acepte (2026-11-23).
- El orden global (subir/bajar) y el panel por empresa.
- Que el local ya no elige modo ni centrales.
- El aviso «Ninguna central aceptó» (pantalla, enlace, tono e icono).
- Que las centrales vienen del API.
- Que el enlace usa la ruta pública del QR.
- El vacío de Plataforma.
- La opción única «Delivery» del menú, solo de Plataforma: pestañas Proveedores,
  Tarifas y Entregas fallidas, `?tab=` en inglés con caída a Pedidos y las
  redirecciones de `/delivery-apps`, `/couriers`, `/repartidores` y
  `/platform/delivery-partners`.
- El tablero de Pedidos (en curso, modo, alertas de recogida, incidencias y
  teléfono agrupado), carga/error/vacío de cada pestaña, que el restaurante solo
  consulta sus centrales y que Plataforma las administra en Proveedores.
- Que el detalle del pedido solo resume el despacho y enlaza a Delivery.

`delivery-fees.test.mjs` cubre las tarifas de envío (límites, payload, filas,
API) y que viven en Delivery › Tarifas de envío y no en la página del chatbot.

`location-plan-limit.test.mjs` comprueba además que el enlace de delivery
aparece al editar el local y que el local no guarda modo ni centrales.

Probar validaciones, permisos, filtros, errores y vacíos. Validar 390 px, escritorio
y accesibilidad. Puertas: lint, typecheck, tests y build.

Para Categorías, `category-filters.test.mjs` y `product-list.test.mjs` comprueban
búsqueda sin acentos, uso, estado, combinación, reinicio de página y filtrado del
catálogo completo. `tests/helpers/category-table-preview.mjs <directorio>` renderiza
la tabla real con datos ilustrativos a 390, 768 y 1440 px: tres filtros en lugar
del título redundante, controles táctiles de 44 px en móvil y sin desbordamiento de página.

`inventory-units.test.mjs` comprueba opciones del API sin lista fija, caché por
empresa, selección, skeleton/error/vacío, alta solo con permiso y selección de
la respuesta confirmada. Verifica envío explícito sin duplicar el POST, bloqueo
y conservación del formulario, sin anidar formularios ni guardar con Enter.

`purchase-item-dialog.test.mjs` usa el formulario y la validación reales para
comprobar «Crear y agregar» en productos e insumos. Sin unidad el botón permite
validar y muestra el dato faltante; categoría, precio y conversión inválidos no
envían. Cubre selección remota de unidad, corrección y reintento, una sola
petición ante clics rápidos, bloqueo durante envío y Enter sin creación implícita.

`purchase-categories.test.mjs` cubre el catálogo vacío con alta accesible,
`menu.manage`, categorías compatibles, selección del UUID devuelto, aislamiento
de caché por empresa, skeleton/reintento y el modal compartido de Catálogo y
Compras. No se duplica el formulario ni se genera un UUID en el cliente.

`pagination.test.mjs` protege la primitiva global en variantes completa, simple
y compacta: rango/total, límites de navegación, etiquetas e iconos, página activa
y colores compartidos. Impide volver a introducir paginadores antiguos, estilos
genéricos de pies de gestión o parches `!important` que sobrescriban la primitiva.

`tests/ux-refinement.test.mjs` verifica validación y conservación del borrador de
menús, cupos/recargos/fechas, catálogo paginado, transición directa de Cocina,
contraste del botón exitoso, geometría primaria única y uso de `Dialog` en todas
las ventanas. Incluye Tab/Shift+Tab, restauración de foco, ventanas superpuestas
y cierre exclusivamente explícito (autocierre solo en éxito).

El contrato de servicio separa preparación y cuenta. Probar destino remoto del producto, append sobre la misma cuenta Abierta sin líneas anteriores, botones por mozo, entrega completa antes de cierre/cobro, estados operativos sin modal exitoso y ajuste responsive desde 390 px. Los fixtures cobrables incluyen `billClosedAt`, estado Entregado y todos los productos entregados; Por entregar no equivale a Entregado. Rechazar cierre/cobro con Cocina, Barra o Sin preparación pendientes, incluso con estado agregado obsoleto; después del cierre no permitir consumo adicional ni con pago parcial.

Salón y Pedidos renderizan los controles reales para comprobar una única acción
«Confirmar entrega» en el pie, sin botones por producto. Un pedido mixto de Cocina,
Barra y Sin preparación debe tener todos sus productos pendientes por entregar; un estado
agregado Por entregar no permite saltar productos en preparación. Probar mozo asignado,
lectura sin permisos, bloqueo durante envío, ronda adicional con entregas previas
y transición a «Cerrar cuenta» después de servir todo. La entrega envía una sola
petición de estado, refresca las vistas afectadas y conserva el modal de error,
sin modal exitoso.

`order-delivery.test.mjs` verifica que ambos detalles (Salón/Pedidos) compartan
la cancelación de Sin preparación sin servir, oculten la acción ante preparación,
entrega, pago o finalización, respeten al mozo asignado y la bloqueen mientras
se guarda. Las comandas históricas Listas no ofrecen cancelación.

`product-list.test.mjs` verifica siete columnas y paginación compartida, nombre
sin descripción, saldo cero, inventario con unidad y Sin control con «—».
Comprueba caché por local, refresco del saldo y skeleton sin línea secundaria.
Incluye acceso al menú sin gestión: no hay botones de creación/edición/estado
ni columna de acciones en Productos y Categorías, tampoco en vacíos o skeleton.
Con gestión conserva las acciones; al perderla retira los formularios abiertos.

`assigned-permissions.test.mjs` prueba la separación menú/acciones en la
sesión para Administrador, Cocinero, Mozo y roles personalizados, sin privilegios
por nombre. Cubre permisos independientes de Mesas y Zonas, vacíos y borradores
sin autorización. `combo-quantity.test.mjs` añade lectura sin altas/edición/estado
y retiro de la hoja/confirmación al perder gestión, conservando consulta.

`inventory-settings-dialog.test.mjs` protege la estructura compartida del modal
de niveles (formulario, campos y footer), estilos responsive desde 390 px sin
CSS local, validación explícita, normalización de niveles, guardado por botón y
una sola petición pendiente. Verifica bloqueo de campos/cierres y conserva el
cierre global únicamente al comunicar la respuesta del API. El editor no lista
presentaciones ni tiene papelera; al cambiar la unidad, un único aviso nombra
las presentaciones que dejarán de ofrecerse en Compras sin bloquear Guardar.

`inventory-list.test.mjs` verifica Stock mínimo sin punto de reorden, incluidos
cero y fracciones, sin texto secundario ni CSS correctivo. Conserva nueve
columnas, paginación compartida y desplazamiento horizontal en móvil.
El formulario conserva solo mínimo y óptimo, no envía el atributo antiguo y
permite bajar el óptimo aunque el registro conserve un reorden histórico mayor.

`location-plan-limit.test.mjs` verifica «Nuevo local» deshabilitado al alcanzar
la capacidad remota del plan, primer local, límite ilimitado, guardia del handler,
lectura/paginación/inactivos, carga/error/reintento y edición sin bloquear.
Protege el refresco tras mutaciones y la consulta compartida aislada por empresa
y usuario, sin límites hardcodeados ni ampliación de permisos.

`user-plan-limit.test.mjs` verifica el cupo de usuarios activos, alta y
reactivación bloqueadas, edición/desactivación permitidas y roles independientes.
Incluye primer usuario, cupo ilimitado, búsquedas/paginación, carga/error/reintento,
permisos, refresco y cambio de cupo con confirmación abierta. Usuarios y Locales
ejercitan la misma capacidad compartida.

`purchase-presentations.test.mjs` verifica opciones remotas sin catálogo fijo,
la regla de unidades contables (contenido mínimo 1, pasos de 1, error visible,
esquema con el mismo mensaje del backend y kilos con fracciones),
preferencia por empresa/unidad sin adivinar contenido, una sola presentación
sin controles redundantes y + junto al selector. Cubre skeleton/error/vacío,
lectura sin alta, etiquetas «Unidad de inventario» / «Presentación de compra»,
nombre remoto y contenido 1 para compras individuales, creación con Nombre
únicamente, sin duplicar Paquete u otra unidad homónima. Verifica preferencia
entre opciones visibles, reutilización desde + sin POST, conservación de
conversiones anteriores y reutilización de nombres
existentes, códigos automáticos sin colisiones, selección confirmada, guardado
explícito y protección frente a doble POST. Incluye contenidos fraccionarios,
validación de conversiones históricas y transporte persistente
sin stock al crear. `purchase-item-dialog.test.mjs` comprueba la integración
del selector compartido y conservación del borrador si falla el API.

`shared-ui-layout.test.mjs` protege la eliminación de pestañas antiguas,
selección blanca, pista contrastada y contadores índigo con número blanco,
acciones alineadas en `TabsBar`, iconos obligatorios de 16 px sin ocultar en móvil,
navegación por teclado y foco itinerante,
márgenes comunes de modal, área táctil de cierre y geometría móvil sin recorte.
Protege la cabecera índigo `primary-700`, título/cierre blancos, padding vertical
de 4 px y altura mínima de 52 px. Los helpers comprueban contraste AA y permiten
que los encabezados largos crezcan sin recortar texto.
La cabecera llega al borde superior y ocupa todo el ancho del modal, sin franja
degradada ni elementos decorativos anteriores.

La comprobación visual aislada `tests/helpers/shared-ui-preview.mjs` renderiza las
primitivas React reales con sus CSS y Plus Jakarta Sans del build, usando datos ilustrativos.
No consulta ni modifica datos de restaurantes. Con Playwright disponible y, si
hace falta, `FOODS_PLAYWRIGHT_PATH`/`FOODS_BROWSER_PATH` apuntando a sus instalaciones
locales, ejecutar `node tests/helpers/shared-ui-preview.mjs .next/shared-ui-preview`.
Guarda capturas y geometría para escritorio, tablet, 390 px y viewport bajo;
comprueba desborde, cierre táctil, márgenes y pie visible después del scroll.
Para revisar solo pestañas: `node tests/helpers/shared-ui-preview.mjs .next/tabs-preview tabs`.
Incluye escritorio, tablet y móvil de 360/390 px, cinco y seis pestañas, etiquetas largas,
contadores de cero y seis cifras, una acción a ancho completo o dos en columnas
iguales en móvil, grupos de dos sin fragmentos vecinos (incluido el último par),
iconos visibles de 16 px, contraste AA y foco
en la última opción tras el desplazamiento. Con `FOODS_PREVIEW_COMPILED_CSS=1`
comprueba también los estilos compilados del build.
El navegador y el servidor temporal se cierran al terminar. No sustituye la prueba
con teléfono físico de teclado, áreas seguras y comportamiento de toque.

`modal-redesign.test.mjs` renderiza el detalle real de Pedidos/Salón mediante
`tests/helpers/order-detail-fixture.mjs`, con TanStack Query y un contexto de
sesión ilustrativo. Protege `ModalHeader` y `ModalWorkspace` compartidos, estados
de preparación/cuenta separados, resumen fuera del cuerpo desplazable y acciones
según mozo, entrega completa y permiso de cobro. Incluye carga, error recuperable,
productos vacíos y cuenta pagada; no consulta el API ni permite escrituras reales.
También protege `ModalItemList`: cantidades como texto índigo sin círculo,
producto/importe alineados sin encabezados de tabla ni borde exterior,
notas fuera del listado sobre fondo suave y resumen inferior con separador fino. «Pendiente» usa
ámbar tintado; «Cuenta abierta» usa celeste tenue con icono y texto oscuros, sin borde, sin distinguir
artificialmente productos que comparten el mismo estado.
Subtotal, Pagado y Saldo pendiente se verifican en la misma fila a 390 px.
El fondo completo del resumen usa `cloud-50`; el estado abierto destaca
con fondo `sky-100` y texto `sky-800`, distinto del índigo de Confirmado. Pagada conserva verde y Finalizada usa gris neutro; los cuatro
estados de cuenta tienen tonos distintos. No se repite el conteo agregado de unidades en el encabezado.
Ejecutar desde `foods-admin-web`: `node --test tests/modal-redesign.test.mjs`.
`tests/operational-status-standard.test.mjs` protege los pares exactos de tokens,
su contraste mínimo 4.5:1 y su correspondencia con la
[matriz obligatoria](02_DESIGN_SYSTEM.md#colores-de-operación-pedido-preparación-y-cuenta).

Después de `npm run build`, ejecutar
`node tests/helpers/order-modal-preview.mjs .next/order-modal-preview` para
generar capturas y `geometry.json` del componente real con datos ilustrativos,
Plus Jakarta Sans del build y CSS fuente de los mismos componentes. Para comprobar también
interacciones con los estilos compilados, definir `FOODS_PREVIEW_COMPILED_CSS=1`:
ambos helpers cargarán conjuntamente los CSS del build. Es una comprobación aislada
de composición, no una captura de una ruta autenticada ni garantía del orden de navegación.
Usa Playwright y las mismas variables opcionales de ruta descritas arriba.
Comprueba escritorio 1440×900, ventanas 1192×712 y 967×835, móvil 390×844,
viewport bajo 390×480, tablet táctil 768×1024, Delivery en escritorio/móvil,
skeleton y error. Mide el eje central de título/X, la primera línea de
etiqueta/nombre del mozo y el resumen inferior al mismo ancho del cuerpo. Exige que
el mozo preceda a la fecha en el DOM y comprueba los siete estados del pedido,
con contraste de texto de las píldoras de al menos 4.5:1.
Incluye Mozo sin asignar en estado Nuevo: fecha alineada al borde derecho y
Cancelar + Enviar comanda apilados, ambos a ancho completo. Comprueba que dos
botones que comparten una fila se repartan el ancho, y que una acción sola
no deje media columna vacía. `shared-ui-layout.test.mjs` protege el dueño
compartido `modal-action-layout`, sus subgrupos y la fila principal.
Verifica ausencia de desborde, panel dentro del viewport, cuenta y acciones visibles, cierre táctil de 44 px y
scroll de 20 productos conservando la posición del resumen. El formulario global
se revisa con `shared-ui-preview.mjs` en tamaños `md` y `lg`, incluido pie visible
tras recorrer campos largos. Ambos helpers cierran navegador y servidor temporal
al terminar. Estas comprobaciones aisladas no prueban la aplicación con sesión
autenticada ni sustituyen una revisión en teléfono físico.

## Dispositivo móvil de referencia

`mobile-reference-device.test.mjs` protege los defectos encontrados al recorrer
el catálogo de `page-routes.ts` y sus modales en el viewport de referencia (427 × 933,
también 390 px): pie fijo abajo en Receta y en los `form` heredados de pantalla
completa (Caja), hojas a ancho completo sin `calc(100vw - N)` (Nuevo pedido,
Nuevo cliente, gastos, usuario, roles, proveedor y canal de WhatsApp), 44 px
táctiles en QR, editor de texto, mapa, cierre del menú lateral y retorno de
`PageHeader`, márgenes de 16 px y Continuar compartido en Plataforma, retorno
y `EmptyState` en Próximamente, texto sin recortar en Mi perfil y estados
compartidos de carga, error con Reintentar y vacío en Reservas. En Compras la
variante de 760 px vuelve a aplicarse (orden, artículo y recepción a pantalla
completa, «Proveedor» en una columna, cuerpos a 16 px). Una guarda general
falla si una regla base posterior anula un `@media` del mismo archivo; `.sidebar`
de `shell.css` es la única excepción registrada y queda pendiente.

La revisión manual se hace con sesión real: un iframe del mismo origen de
427 × 933 dentro de una pestaña (comparte la cookie), animaciones desactivadas
y barras de desplazamiento superpuestas como en Android. Para carga y error se
intercepta `fetch` del iframe en las lecturas `GET /api/admin|platform/*` antes
de hidratar, sin tocar mutaciones. Mide ancho del documento, elementos fuera del
viewport, controles < 44 px (un `label` de 44 px que envuelve el input cuenta
como área táctil), textos recortados, padding de `.content` y, en modales,
rectángulo, márgenes del cuerpo y distancia del pie al borde inferior.
No sustituye una prueba en el teléfono físico.

## Rendimiento

`performance-budget.test.mjs` protege las decisiones de carga: barrels públicos
con solo re-exportaciones, `sideEffects` limitado a CSS, `optimizePackageImports`
para `@/design-system`, `@/providers`, `@/shared/management` y cada módulo,
`loading.tsx` del grupo admin con `RouteSkeleton` (solo opacidad, sin retraso y
con `prefers-reduced-motion`), `staleTimes.dynamic`, carga diferida de `qrcode`,
del buscador de combos y del editor de producto, y tamaño máximo de las imágenes
de interfaz. `source-contract.test.mjs` fija qué hojas del design system registra
el root layout.

Medición (Next 16 ya no imprime «First Load JS» en `next build`):

```bash
npm run build
npx next start --hostname localhost --port 5181
node scripts/measure-first-load.mjs http://localhost:5181
```

El script suma, en gzip, los chunks que descarga el HTML de cada ruta (incluidos
los que referencia el payload RSC) y su CSS; excluye polyfills `nomodule`. Las
rutas admin se sirven sin sesión, porque el shell valida en el cliente.

Línea base y resultado de la optimización del 18 oct 2026 (JS / CSS de primera
carga en kB gzip):

| Ruta | JS antes | JS después | CSS antes | CSS después |
| --- | ---: | ---: | ---: | ---: |
| `/login` | 281,3 | 200,7 | 32,1 | 27,0 |
| `/dashboard` | 289,6 | 189,1 | 52,8 | 36,5 |
| `/pos` | 336,6 | 189,7 | 67,0 | 35,6 |
| `/dining-room` | 336,6 | 199,6 | 67,0 | 39,5 |
| `/kitchen` | 336,6 | 181,4 | 67,0 | 34,4 |
| `/orders` | 336,6 | 226,1 | 67,0 | 42,2 |
| `/cash` | 336,6 | 233,2 | 67,0 | 36,4 |
| `/tables` | 336,6 | 226,2 | 67,0 | 34,0 |
| `/reservations` | 336,6 | 222,2 | 67,0 | 32,8 |
| `/combos` | 306,2 | 191,9 | 55,2 | 35,6 |
| `/products` | 306,2 | 228,6 | 55,2 | 32,5 |
| `/recipes` | 306,2 | 186,4 | 55,2 | 34,5 |
| `/sales` | 286,0 | 190,2 | 50,8 | 34,4 |
| `/purchases` | 297,8 | 234,4 | 54,3 | 35,8 |
| `/inventory` | 297,8 | 185,6 | 54,3 | 34,7 |
| `/customers` | 285,6 | 225,3 | 50,4 | 34,1 |
| `/settings/organization` | 283,6 | 257,6 | 49,7 | 40,2 |
| `/settings/users` | 276,2 | 223,4 | 48,8 | 34,8 |
| `/platform/onboarding` | 253,7 | 244,4 | 35,6 | 35,0 |
| `/table/[qr]` | 276,0 | 149,5 | 19,6 | 25,3 |

Hallazgos que explicaban la línea base: los barrels arrastraban react-select +
emotion (~53 kB) y el envoltorio de Mapbox (~10 kB) a todas las rutas, incluidos
login y la carta QR pública; cada ruta de Operaciones cargaba el módulo completo
(~50 kB), y `qrcode` viajaba con todas ellas. El logo (889 kB, mostrado a 36 px y
precargado en cada visita) y la imagen de login (1,1 MB a 120 px) se descargaban
en su resolución original; ahora pesan 16 kB y 66 kB. La carta QR sube 5,7 kB de
CSS por registrar las hojas compartidas en el root layout, a cambio de 126 kB
menos de JS.

En navegador (build de producción, sesión real): el toque en el menú lateral
cambia URL y muestra el skeleton en 16–80 ms; una pantalla nueva aparece hacia
los ~340 ms (React mantiene un fallback de Suspense ~300 ms; el payload RSC
tarda 10–60 ms) y una visitada en los últimos 30 s abre en 50–70 ms. Se revisaron
Dashboard, Cobros, Salón, Pedidos y Menús y combos (incluido el buscador
diferido «Agregar opción») en escritorio y, con el iframe de 427 × 933 y 390 px,
en móvil. Los sondeos de 10 s de Salón, Cocina y del saldo del catálogo se
mantienen: son comportamiento aprobado y tienen pruebas propias.

`order-timeline.test.mjs` verifica el seguimiento del pedido: hitos de salón y delivery, solo horas reales del backend (alta, cierre de cuenta, cierre de la atención), pago sin hora inventada y corte en pedidos cancelados.
`modal-redesign.test.mjs` verifica que Productos, Detalles y Seguimiento compartan
la sangría interior (16 px en escritorio, 12 px en móvil), sin cambiar las pestañas
redondeadas, la superficie o las acciones del modal.

`sales-detail.test.mjs` verifica además el agrupado identidad/atención y
pestañas/panel (pastillas compartidas y superficie común, sin tarjeta independiente),
radio original del contenedor (14 px), pista y selección con `radius-pill` compartido,
sangría interior de los paneles,
filas alineadas de «Detalles», reloj junto a la fecha, «Mesa» sin duplicar su prefijo,
conservación simultánea de cliente y mozo, etiquetas de ancho natural en escritorio,
tres pestañas visibles en móvil y cantidad con el mismo fondo oscuro y
texto blanco que el icono de pagos. La comprobación en navegador mantiene los
productos, pagos y detalles accesibles, resumen fijo y acción secundaria a
ancho completo en móvil de 390 px.
Para la regresión del pie de Ventas, verificar además anchos de 375, 412, 480 y
600 px y una altura de 400 px: el modal se acota al overlay y reserva filas para
resumen y acciones. Comprobar el límite inferior del botón, no solo su presencia en el DOM.

### Paleta compartida

Ventas (2026-11-06): `node tests/helpers/sales-page-preview.mjs`, después del
build, sirve `localhost:5196` con `SalesPage`, TanStack Query y los componentes
reales, CSS compartido compilado y CSS vigente de Ventas, con datos ilustrativos aislados. No accede al API ni registra
operaciones. Admite `?mode=loading`, `error`, `empty` y `long`. Se comprobaron
escritorio y 390×844, búsqueda con actualización del total de todo el filtro,
apertura/cierre del detalle, pestaña Pagos, fechas personalizadas y los cuatro
estados de prueba sin desbordamiento de página. El buscador conserva el área
táctil de su contenedor compuesto de 44 px. La tabla mantiene scroll horizontal
y pedido fijo; no se sustituye por tarjetas. No equivale a una prueba en hardware
físico ni valida impresión. `sales-detail.test.mjs` cubre además flechas/Home/End
en periodos y ausencia de cifras ficticias durante carga, error o cero ventas.

En la revisión de foco, probar clic y Tab en 390 px y escritorio: campos con
icono, buscador, selectores, importes con prefijo/sufijo, campos independientes,
solo lectura y errores. En `ds-input-shell`/`money-input`, el control interno
debe computar `box-shadow: none` y `outline-width: 0px`, con un solo anillo en
el contenedor. El error mantiene anillo/borde rojo; los campos independientes
conservan su propio anillo y los deshabilitados siguen sin recibir foco.

Después del build, `node tests/helpers/palette-preview.mjs` sirve en
`http://localhost:5196` las rampas reales y los componentes `Status` y `Button`.
Es una muestra aislada sin API ni operaciones del restaurante. Revisar escritorio
y 390 px: verde con menta, rojo con rosado y ámbar con crema; etiquetas e iconos
conservan el significado de cada estado. `design-tokens.test.mjs` comprueba el
contraste de texto, acciones destructivas, hover y la superficie verde de Cocina.

`node tests/helpers/palette-screens-preview.mjs` muestra en `localhost:5198`
los indicadores reales del Dashboard y la función de tarjetas de Caja, con datos
ilustrativos y animaciones detenidas. Usa los CSS fuente y la fuente del último
build. Revisar escritorio y 390 px; `?long` prueba nombres/importes largos y
`?blind` comprueba que cierre ciego no muestra cifras ni flujos de efectivo.

`node tests/helpers/salon-feedback-preview.mjs` sirve los componentes reales en
`localhost:5199/salon`, `/success`, `/confirm` y `/danger`, con datos ilustrativos
y sin operaciones. Revisar Mesas en 390 y 1280 px: «Libre» con `Status.gray`
(aprobado 2026-12-11), distinto de «Entregado» con `Status.green`,
contenedores originales, dos/cuatro columnas sin desborde. Los símbolos de
éxito y confirmación positiva deben computar `rgb(3, 192, 86)` y check blanco;
confirmación destructiva conserva el rojo, Cancelar neutro y botones móviles de 44 px.

Venta por mostrador (2026-11-02): `table-batch.test.mjs` comprueba que el alta
por lote y la edición envían `serviceType`, que la casilla «Venta por mostrador»
existe en ambas filas y que inicia desactivada. `manual-order.test.mjs` cubre
Mostrador como tipo inicial del alta manual, sin mesa, dirección ni envío.
`pos-payment-flow.test.mjs` verifica en la bandeja el origen «Mostrador», el
número con los productos, el estado de preparación y que se puede cobrar antes
de que Cocina termine, mientras Recojo sigue esperando «Por entregar».
`manual-order.test.mjs` también fija que en móvil los tres tipos del alta manual
comparten una fila y `order-channels.test.mjs` que Pedidos muestra el origen
«Mostrador» bajo el cliente cuando se oculta la columna Canal.

`notification-bell.test.mjs` fija la campana de avisos: destino de cada tipo de
aviso en orden de preferencia, enlace con `?orderId=` que abre el detalle en
Salón/Pedidos (y el cobro en POS solo para cuenta pedida) y consumo del parámetro,
tono por tipo, punto naranja solo en avisos sin leer y estado de lectura accesible, aviso emergente (portal, arriba a la derecha bajo la barra, solo con la
campana cerrada, salida hacia arriba, barra de tiempo que se pausa también con la
pestaña oculta, todo el aviso abre el detalle, sin «Ver», vibración tras
interacción, movimiento reducido), antigüedad corta y contador «99+», montaje
independiente desde el shell (el shell no consulta avisos y la campana no importa
el shell), skeleton/error/vacío y anuncio `aria-live`, refresco de 15 s solo con
`tables.read` o `cash.manage`, endpoints del contrato OpenAPI, área táctil de
44 px y rojo reservado al contador sin leer.

`notice-runtime-browser.test.mjs` monta la campana, la capa de pagos,
`LiveUpdates` y Query reales contra una API sintética local. Se ejecuta con
`FUDIA_NOTICE_BROWSER=1 node --test tests/notice-runtime-browser.test.mjs`
(Chromium de Playwright instalado; `PLAYWRIGHT_BROWSERS_PATH` si corresponde).
No crea pedidos, pagos ni reservas reales.

Cubre lectura individual/todos sin rebote del contador, una lectura fallida
con un aviso concurrente, los 13 tipos (14 casos, Yape y Plin separados),
ausencia de consultas adicionales durante entregas de DTO, silencio antes del
gesto y al silenciar, deduplicación y relevo de sonido entre dos pestañas con
Web Locks nativos. Captura PCM del AudioContext real y comprueba energía y
frecuencias de los sonidos general, doble alerta, Yape y Plin; guarda WAV y
resultados en `.cache/notice-runtime-audio/`. No captura micrófono ni sonido
del sistema y no certifica el volumen del altavoz físico del usuario.
Solo la visibilidad se simula para comprobar `liveWhileHidden`, porque
Playwright fuerza el foco de las páginas. `FUDIA_NOTICE_SECTION=behavior`
permite repetir únicamente errores, silencio y relevo, sin repetir la matriz.
`firestore-responses.test.mjs` cubre además las reversiones frente a otra
actualización optimista, una revisión nueva y un cambio de sesión.

## Geografía y centrales

`geographic-fields.test.mjs` conserva la selección dependiente de la dirección
del local, limpieza de descendientes, carga, error recuperable y vacío.
Las centrales se crean y editan sin cobertura; el modal de acceso no expone la
URL y conserva copiar, abrir y renovar con confirmación. La vista de prueba
`tests/helpers/delivery-partners-preview.mjs` monta los componentes reales y
una API ilustrativa en memoria para verificar escritorio y móvil desde 390 px.

### Reparto desde la fila de Pedidos (2026-11-15)

`delivery-fudia.test.mjs` cubre las pestañas sin duplicar Pedidos, la redirección
antigua y las acciones en la fila, sin mutaciones de reparto en el detalle. `node tests/helpers/order-dispatch-preview.mjs --verify`
usa componentes reales con API ficticia local: escritorio y 390 px, estados,
lectura sin permisos, carga/error/vacío, confirmación y cancelación, reintento,
acciones que no abren el detalle ni consultan el despacho por cada registro,
conflicto de pagos, ausencia de avances de reparto para Caja en Delivery Fudia
y actualización del importe al usar delivery propio. Requiere
Playwright instalado (`FOODS_PLAYWRIGHT_PATH` si no está en node_modules).

### Pedidos por atender del Dashboard (2026-12-06)

`dashboard-attention.test.mjs` comprueba la única lectura de seis prioridades,
el orden del servidor, el reloj del motivo, enlaces con `attention=true`, total
de toda la cola, tres disponibles y estados carga/error/vacío. `orders-list`
verifica que buscar, filtrar y paginar conservan la cola y que se puede limpiar.
El backend cubre la selección real con `TestOrderAttentionQueue`.

Tras un build, `node tests/helpers/dashboard-attention-preview.mjs` sirve el
componente y las suscripciones reales con HTTP/SSE de prueba en localhost:5199.
La revisión en Chromium verificó escritorio y 390 px, seis y tres filas, carga,
error y «Todo al día»; sin desborde de página y enlaces de al menos 44 × 44 px.
En la red: una lectura inicial sin duplicado al conectar, seis avisos agrupados
en una relectura, cero consultas oculta y una al volver. El respaldo de 60 s
también actualiza los atrasos por transcurso del tiempo aunque no haya escrituras.

## Reservas web (2026-12-06)

web-chat-reservation-card.test.mjs verifica recibos manual/automático, depósito independiente, formatos regionales, cruces de día, escape de contenido, vista previa sin estado/mesa y guardado true/false en una petición. Navegador con componentes reales y respuestas generadas por Concierge: confirmar por botón con referencia, ocultar/reabrir sin red, recibo persistido tras recarga, 390 px/escritorio, acciones de 44 px y ninguna consulta duplicada. La emulación no sustituye una prueba física en teléfono.

## Horarios del calendario de reservas (2026-12-07)

`reservation-calendar.test.mjs` cubre las 24 franjas sin depender de reservas,
el siguiente bloque futuro de cinco minutos dentro de una franja (incluido
23:10 cuando son las 23:06), franjas vencidas, zona del local y horas
inexistentes por cambio de horario.
`node tests/helpers/reservation-calendar-preview.mjs` monta el calendario, el
formulario, el cliente HTTP y el canal en vivo reales con respuestas ilustrativas.
Revisión en Chromium a 1440 y 390 px: fecha/hora precargadas y guardado correcto
en Lima desde un navegador en Tokio, una lectura inicial sin duplicado al
conectar SSE y una consulta de mesas al abrir el formulario. Cambiar el día
semanal móvil o elegir un día del mes reutiliza el lote cargado; Mes permite
elegir hora antes de abrir el formulario. Lectura sin permisos, error con
Reintentar y skeleton verificados, sin desborde horizontal. Usa
`FOODS_BROWSER_PATH` si el navegador está instalado fuera de la ruta de Playwright.

Refinado del mismo día: Día y Semana muestran franjas blancas vacías para crear
y grises deshabilitadas, sin botones visibles «Nueva reserva» en celdas o
cabecera. La revisión a 1440 y 390 px comprueba los fondos, nombres accesibles,
áreas táctiles de al menos 44 px, bloqueo de clics en horas pasadas y conservación
de fecha/hora y consultas únicas al guardar.

## Cobro por productos (2026-12-07)

`itemized-payments.test.mjs` cubre cantidades pendientes, rechazo de cantidades
inválidas, redondeo y aislamiento del contenido de ticket/nota de venta.
`node tests/helpers/itemized-payments-preview.mjs` verifica el formulario real
con HTTP ficticio: toda la cuenta o productos, total local sin peticiones,
comprobante individual, siguiente saldo, productos ya pagados y cierre final.
Guarda capturas de escritorio y 390 px en `.cache/itemized-payments`.

`itemized-payments.test.mjs` cubre también agrupación de rondas iguales,
separación por precio/personalización, reparto a los IDs originales, pagos
parciales y redondeo fraccionario. `pos-payment-flow.test.mjs` distingue la
lectura inicial de una relectura posterior para conservar el formulario.

`FUDIA_CHECKOUT_BROWSER=1 node --test tests/checkout-refresh-browser.test.mjs`
prueba la página POS real a 1440 y 390 px con HTTP y canal en vivo sintéticos:
dos rondas de papa a la huancaína en una fila con cantidad 2, selección y
referencia conservadas durante una relectura lenta, diez minutos sin polling
conectado/desconectado y validación de cantidades ante un pago externo por DTO.
Comprueba una sola petición por la relectura y ninguna por selección o DTO;
guarda capturas en `.cache/checkout-refresh`. No escribe en la API del negocio.

## Sincronización de detalles y borradores (2026-12-11)

`tests/confirmed-queries.test.mjs` usa QueryClient/QueryObserver reales para
comprobar confirmación completa sin GET, respuesta parcial con una relectura,
lectura HTTP tardía, pestaña oculta y reapertura de una suscripción en memoria.
`tests/modal-sync-browser.test.mjs` monta las páginas y diálogos reales con API
y transporte de DTO sintéticos: detalles de Clientes, Caja, Ventas, POS,
Yape/Plin y Compras a 1440 y 390 px, cero GET por cada DTO y borrador de cliente
conservado y guardado. Las pruebas de formularios cubren saldo de POS, conteo
de caja y cantidades de recepción/devolución frente a cambios externos.

Ejecutar con `FUDIA_MODAL_BROWSER=1` para detalles y `FUDIA_MODAL_FORMS=1` para
formularios; `FOODS_BROWSER_PATH` permite usar Chrome/Chromium instalado.
Los fixtures no escriben datos de negocio ni usan servicios desplegados.

## Dos usuarios y Firestore real (prueba optativa)

`foods-backend/cmd/api/order_modal_firestore_browser_test.go` contiene
`TestOrderModalTwoUsersWithRealFirestore`. Requiere PostgreSQL desechable en
127.0.0.1, una base cuyo nombre contiene `_test`, las migraciones completas y
`FUDIA_LIVE_INTEGRATION=1`/`FUDIA_CROSS_DEVICE_FIRESTORE=1`. La identidad GCP
existente debe poder escribir las proyecciones de prueba y ejecutar
`iam.serviceAccounts.signBlob` para el firmante Firebase configurado; la prueba
no modifica IAM. Proyecto, firmante, clave web pública y token OAuth se reciben
por `FUDIA_TEST_FIREBASE_PROJECT`, `FUDIA_TEST_FIREBASE_IDENTITY`,
`FUDIA_TEST_FIREBASE_KEY` y `FUDIA_TEST_GOOGLE_TOKEN`, sin versionar credenciales.

El helper `tests/helpers/order-two-users-firestore-browser.mjs` abre contextos
independientes de cajero (1440 px) y mozo (390 px), con sesiones y permisos reales
del API local. Usa los componentes de Pedidos, SessionProvider y el SDK Firebase
reales. El mozo agrega un producto de 8 a un pedido de 40; el cajero debe ver
48 en el mismo modal, sin otro GET del detalle ni inyección de snapshots.
El dispatcher/projector de producción procesa las señales localmente; esta
prueba no pasa por Cloud Tasks ni por el BFF desplegado. No modifica pedidos
del restaurante. Elimina sus identidades Firebase y proyecciones al terminar;
el operador debe retirar el PostgreSQL temporal. Capturas y red quedan en
`.cache/cross-device-firestore`.

Estado del ensayo del 2026-12-11: preparación del restaurante, sesiones, permisos
y carga del modal del cajero verificados. La identidad local recibió 403 al
firmar para Firebase, por lo que la prueba completa todavía está pendiente.
El preflight detecta esta dependencia antes de abrir los navegadores.

## Firestore sin consultas periódicas (2026-12-11)

Desde el 2026-12-12, `live-updates.test.mjs` verifica también ausencia de
polling con variable ausente o antigua (`sse`), elección exclusiva de Firestore
y fallo del canal sin fallback. `query-events.test.mjs` cubre conectar y volver
a una pestaña con datos antiguos sin relecturas si no hubo cambios. El fixture
de modales ya no define una variable de transporte, para que la prueba de red
detecte regresiones en el comportamiento predeterminado.

`live-updates.test.mjs` comprueba intervalos deshabilitados incluso sin conexión
y cero invalidaciones al conectar, desconectar o reconectar Firestore.
`no-polling-browser.test.mjs` (`FUDIA_NO_POLL_BROWSER=1`) abre detalles reales
de Clientes, Caja, Ventas, POS, Yape/Plin y Compras a 390 px con transporte
sintético, avanza cinco minutos conectado y cinco desconectado y exige cero
consultas adicionales. Al reconectar y entregar un DTO el modal debe cambiar
sin GET. Esta prueba mide tráfico de la UI; no sustituye el ensayo Firebase
real que requiere permiso de firma. No ejecutar a la vez que `next build`,
porque el fixture utiliza sus estilos compilados.

## Escenario exacto: mozo agrega y cajero observa (2026-12-11)

`order-cross-user-browser.test.mjs` (`FUDIA_CROSS_USER_BROWSER=1`) pasó con
contextos de navegador independientes: mozo en Salón a 390 px y cajero de
consulta en Pedidos a 1440 px. El pedido pasó de 30 a 55 con una sola escritura.
El cajero mantuvo el modal abierto y el total anterior durante cinco minutos
virtuales; únicamente el DTO recibido cambió productos y total, con cero GET
adicionales del pedido y cero errores JavaScript. El API, los roles y la
entrega del DTO son fixtures; los componentes, la caché y su actualización
son reales. No es una prueba de Firebase IAM ni de usuarios desplegados.
Capturas y resultado: `.cache/order-cross-user`.

La revisión IAM confirmó que la cuenta de servicio del backend desplegado
puede firmar para sí misma. La identidad local del ensayo no tiene ese permiso.
El 403 del ensayo aislado es de `iam.serviceAccounts.signBlob`, necesario para
emitir tokens Firebase personalizados; no pide que el mozo o el cajero tengan
cuenta Google Cloud, ni demuestra un fallo del firmante desplegado.

## Transiciones de Cocina sin esperar el evento (2026-12-11)

`kitchen-sync-browser.test.mjs` (`FUDIA_KITCHEN_SYNC_BROWSER=1`) ejecuta el
tablero real a 1440 y 390 px con API y transporte aislados. Sin entregar
snapshots, «Iniciar» debe mover la tarjeta después del PATCH confirmado y
una sola lectura del tablero; un PATCH rechazado mantiene el carril anterior.
También comprueba el marcado por plato, el DTO duplicado posterior y cinco
minutos sin consultas periódicas. Usa los estilos de `next build`; no ejecutar
simultáneamente con el build. No requiere credenciales ni escribe en restaurantes.


### Regresión Firestore exclusivo (2026-12-12)

La prueba event-stream.test.mjs ahora impide EventSource, meta.poll e intervalos
HTTP en todo src. live-updates/query-events prueban desconexión, pausa oculta,
alertas y aplicación de DTO. external-live-browser.test.mjs (variable
FUDIA_EXTERNAL_LIVE_BROWSER=1) monta central y vinculación WhatsApp reales con
HTTP/Firestore sintéticos a 390/1440 px: diez minutos simulados, cero lecturas
periódicas, POST inicial único y borrador conservado. No sustituye comprobar
credenciales ni despliegues reales en Google Cloud.

Las pruebas backend external_live_integration_test.go exigen
FUDIA_LIVE_INTEGRATION=1 y DATABASE_URL localhost con nombre que incluya _test.
Verifican aislamiento entre centrales, revocación, propiedad del QR, callbacks
fuera de orden y renovación técnica sin señales nuevas. Nunca usar datos reales.

### Aceptación de sincronización v2 (2026-12-12)

La evidencia de esta tarea y los criterios pendientes se registran en
`../docs/12_REALTIME_ACCEPTANCE.md` desde la raíz del frontend. Las pruebas
optativas usan Chrome mediante `FOODS_BROWSER_PATH` y transporte sintético;
no acreditan reglas Firebase ni despliegue real.

- `FUDIA_ORDER_BROWSER=1`: identidad del padre, cero GET del detalle, borrador
  preservado y reintento idempotente (`order-consumption-browser.test.mjs`).
- `FUDIA_WAITER_BROWSER=1`: entrega/cierre/cobro sin cerrar el modal, mismo archivo.
- `FUDIA_PARTNER_EMPTY_BROWSER=1`: llegada a central vacía sin GET ni listener
  por pedido (`external-live-browser.test.mjs`).
- `FUDIA_CONNECTION_BROWSER=1`: red nativa y fallo API independientes del canal
  (`connection-status-browser.test.mjs`).
- `FUDIA_LIVE_AUTH_BROWSER=1`: denegación definitiva sin bucle de credenciales
  (`live-auth-browser.test.mjs`).
- `FUDIA_LIVE_STRICT_BROWSER=1`: montaje doble real, veinte renders/cambios,
  un listener y cleanup completo (`live-strict-browser.test.mjs`). El emisor
  sintético no registra veinte pagos SQL.
- `chat-tracking-lifecycle.test.mjs`, `order-consumption-cache.test.mjs` y
  `delivery-sync.test.mjs`: Query real, revisión agregada, retiro de fuentes y
  una lectura por respuesta parcial. No necesitan navegador.

No ejecutar fixtures que leen `.next/static/css` simultáneamente con el build.
No confundir avances del reloj virtual con el soak local de 60 minutos.

### Ampliación local con SDK y PostgreSQL reales (2026-12-12)

`foods-backend/cmd/api/order_modal_firestore_browser_test.go` conserva su modo
cloud optativo y admite `FUDIA_FIREBASE_EMULATOR=1`: proyecto demo y puertos
loopback fijos, IAM sintético y Firebase SDK real contra los emuladores.
Requiere base PostgreSQL aislada y `FUDIA_LIVE_INTEGRATION=1` junto con
`FUDIA_CROSS_DEVICE_FIRESTORE=1`. Ejecutar desde backend:
`go test ./cmd/api -run '^TestOrderModalTwoUsersWithRealFirestore$' -count=1 -v`.
El helper Node consume únicamente el seed del proceso Go; no ejecutar con
credenciales o URL de un restaurante real. Los puertos son Auth 19099 y
Firestore 18080, con las reglas de `foods-infrastructure/firestore/firebase.json`.

La ampliación prueba veinte pagos SQL, tres pestañas/dos identidades,
actualización por DTO, filtros/contador, respuesta cortada después del COMMIT,
doble reintento y red oscilante. No sustituye Cloud Tasks desplegado ni IAM.
También aprobaron `FUDIA_SESSION_SCOPE_BROWSER=1` para el recorrido del shell
al cambiar empresa/local/logout con identidades sintéticas, y
`FUDIA_KITCHEN_CONNECTION_BROWSER=1` para la secuencia exacta de red de Cocina.
No se repitieron suites generales ya aprobadas. El ensayo local de 60 minutos
fue excluido expresamente por el usuario; el cloud de 150 s sigue pendiente.
## Stock inmediato de comanda (2026-12-16)

`FUDIA_STOCK_BROWSER=1 node --test tests/comanda-stock-browser.test.mjs` usa
Salón, Pedidos, Comanda, Query y la caché en vivo reales contra HTTP sintético.
Verifica a 1440 y 390 px que un DTO remoto cambia el stock 5 a 3 sin otra petición
HTTP y conserva la selección; al confirmar una unidad y reabrir, muestra 2 con
una sola lectura autoritativa por fuente. Comprueba una sola escritura y ausencia
de errores JavaScript o desborde. No crea movimientos del restaurante ni certifica
la entrega del entorno cloud. `confirmed-queries.test.mjs` cubre la invalidación
de ambas copias cuando una vista se cierra y difiere su lectura hasta reabrirse.
El test Go `TestComandaComboSourcesFollowStockWithoutThrottle` protege las
fuentes en vivo y la ausencia de throttle en menús y detalles de combos.
Verificación: recorridos de stock en Salón/Pedidos a 1440 y 390 px aprobados;
pruebas de cachés aprobadas; suite general ejecutada y sus dos expectativas de
temas actualizadas verificadas en los 33 casos de sus archivos. Typecheck y
build de producción aislado aprobados. Lint sin errores, con cinco advertencias
anteriores en archivos no modificados. Backend: pruebas de fuentes/arquitectura,
`go vet ./...` y `go build ./...` aprobados. No se desplegó durante esta validación.

## Recuperación del canal de Salón (2026-12-16)

`FUDIA_LIVE_BROWSER=1 node --test tests/firestore-recovery-browser.test.mjs`
comprueba con Chromium y el broker de producción:

- Renovación HTTP 503: conserva el cliente y recibe un DTO de mesas durante
  el fallo; el siguiente acceso técnico recupera la renovación sin cortar el canal.
- Error terminal del listener: primer reintento a 1 s de reloj controlado;
  el evento online adelanta el pendiente sin crear un reintento duplicado.
- Fallo sostenido: espera progresiva y cancelación de la renovación al desmontar.
- Renovación 401, 403 o 410: desconexión, motivo de acceso correcto y cero
  reintentos en diez minutos virtuales, también tras el evento online.

Las cuatro pruebas aprobaron. La primera reprodujo el corte con el código
anterior. El tráfico de la prueba solo contiene bootstrap técnico; cero GET
adicionales de pantalla. El SDK y HTTP son sintéticos: no certifica la red,
Firestore ni el despliegue del restaurante, y no sustituye una prueba de carga.
La suite compartida añade las pruebas existentes de cinco pestañas/liderazgo,
Strict Mode, autorización inicial rechazada y DTO pendiente al desconectarse.
Verificación general del cambio: 1.067 pruebas aprobadas, cero fallos y 20
optativas omitidas; incluye los recorridos del broker en navegador citados.
Typecheck aprobado. Lint sin errores y con cinco advertencias previas en
archivos ajenos al cambio. Evidencia local: `.cache-salon-live-tests.log`.
Build de producción aprobado en una copia temporal aislada, sin modificar el
servidor local ni desplegar servicios. La copia temporal fue eliminada.
