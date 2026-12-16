> Decisión vigente del 2026-12-11: con Firestore no hay polling de datos a la API, ni siquiera durante una desconexión. Los intervalos y el respaldo SSE descritos históricamente abajo solo aplican al modo de compatibilidad.

# Estado e integración

### Entrega inmediata de avisos (2026-12-14)

Los DTO de `notices` y `pay` se entregan a las consultas en la siguiente
microtarea, sin esperar la agrupación general de 200 ms. Esto evita también el
retraso que el navegador puede imponer a ese temporizador en pestañas ocultas.
Campana, toast y sonido conservan `liveWhileHidden`, sus permisos y la
deduplicación de avisos. Si se pierde la conexión antes de entregar un DTO,
se conserva pendiente y se aplica desde memoria cuando vuelve el canal, sin
releer por HTTP. Los demás temas mantienen su agrupación y `liveThrottle`.

`tests/notice-latency-browser.test.mjs` verifica los componentes reales de
campana/toast con pedido nuevo, pedido listo y llamado al mozo a 390 y 1440 px,
con un margen de render de 32 ms de reloj controlado (0,032 segundos) y sin
GET adicional del feed. Usa SDK/DTO sintéticos; no mide COMMIT a render cloud.

## Recuperación de respuestas interrumpidas (2026-12-12)

Los clientes administrativos y de Plataforma conservan el diario idempotente
hasta consumir y decodificar el resultado, no solo al recibir cabeceras 2xx.
Una respuesta cortada, JSON incompleto o cuerpo vacío conserva la clave para
recuperar el resultado confirmado tras recargar. Un 204 explícito se confirma
sin cuerpo. Las respuestas definitivas válidas siguen liberando el intento.

El motorizado usa `refreshQueriesAfterWrite` cuando la acción devuelve solo
`outcome`: invalida Query y el DTO en memoria, cancela lecturas anteriores y
realiza una lectura autoritativa por fuente activa. Sus lecturas HTTP capturan
`liveReadToken` para que una respuesta iniciada antes de la escritura no reponga
la copia vieja. Se conservan la pausa oculta y la reconexión sin relecturas.

## Reloj común de Reservas y Salón (2026-12-08)

La zona horaria del local convierte la cita; no sincroniza la hora actual del
navegador. Calendario, detalle, formulario (incluido su resolver) y contador de
Salón anclan su reloj a observedAt del mismo snapshot y dataUpdatedAt de TanStack
Query. serverClockTime usa el dispositivo solo para medir el tiempo transcurrido.
El listado de reservas entrega observedAt sin otra consulta: se obtiene junto a
los valores del local en la transacción de lectura existente. Salón reutiliza
el observedAt de su plano. Ninguna tarjeta consulta la hora por separado.
Así el calendario no adelanta una reserva ni acorta la tolerancia por un equipo
adelantado, y el formulario no rechaza un horario futuro por ese desfase.
El backend mantiene la autoridad del bloqueo y el vencimiento. La zona Lima
no cambia. Versiones anteriores sin metadata conservan compatibilidad; desplegar
backend antes que frontend. No requiere migración, Cloud Tasks ni Scheduler.

## Inicio automático de reservas en Salón (2026-12-07)

El plano entrega observedAt y nextChangeAt en su misma respuesta. El segundo
indica el próximo inicio o fin del bloqueo por tolerancia/duración, calculado
por PostgreSQL para el local. Salón programa un solo temporizador por vista y
relee una vez al llegar ese instante, aunque no exista una escritura/evento SSE.
El plazo se mide desde la recepción del snapshot usando la diferencia de las
horas del servidor. Reutiliza una consulta en curso (cancelRefetch:false), se
pausa con la pestaña oculta y actualiza una sola vez al volver si venció el plazo.
Los cambios por SSE reemplazan el plazo; no se crea polling adicional.
Cada contador reutiliza useReservationClock dentro de su tarjeta para no
redibujar todo el plano cada segundo; deja de consultar individualmente al vencer.
Sin próximos cambios no hay timer de red.
Backend primero y frontend después; no requiere migración ni servicio nuevo.

## Disponibilidad y reloj de reservas (2026-12-07)

Nueva reserva y Editar reserva usan hoy como fecha mínima en la zona del local.
La hora se elige con dos controles de horas/minutos, con opciones pasadas
deshabilitadas. Un reloj del formulario actualiza los límites cada minuto y al
volver a la pestaña, sin peticiones. Si la selección vence, se muestra un error,
se bloquea Guardar y se detiene su consulta de disponibilidad. El resolver y el
backend exigen un inicio estrictamente futuro, sin el margen anterior de cinco
minutos. Los minutos existentes se conservan al editar aunque no sean múltiplos
de cinco.

`GET reservations/availability` entrega todas las mesas activas y su disponibilidad
en una sola consulta por intervalo, sin paginación a 100 ni lecturas por mesa.
El formulario agrupa cambios 300 ms e incluye empresa/local, inicio, duración,
personas y reserva excluida en la clave. Usa `meta.live` con reservations/salon/orders,
throttle de 1 s y polling de respaldo de 30 s. No solicita además el catálogo
de mesas. Al cambiar los datos se bloquea guardar una mesa hasta verificar el
nuevo intervalo; los resultados anteriores no autorizan el guardado. El backend
revalida bajo bloqueo de mesa y conserva la exclusión de intervalos en PostgreSQL.

El calendario comparte un reloj local por vista: duerme hasta el siguiente inicio,
avanza cada segundo solo durante una tolerancia activa, se pausa al ocultar la
pestaña y se detiene para reservas vencidas, sentadas o terminales. El detalle
usa el mismo cálculo; no se consulta la red para avanzar el contador. Ambos
entienden los offsets abreviados de PostgreSQL (`+00`). Salón reutiliza el cálculo
también para la hora límite de llegada, sin pasar la fecha cruda a `Date.parse`.
Si el límite no es una fecha válida, muestra «—» y conserva la mesa reservada;
un dato de fecha inválido no interrumpe el resto del tablero.

Informes recibe sus tipos de atención desde `meta.channelOptions` del reporte:
Salón, Recojo en local y Delivery. Conserva el catálogo de la misma empresa y local
mientras cambia de periodo o filtro, sin conservar resultados financieros de
otro filtro. «Tipo de atención» sustituye «Canal» también en tablas y archivos.
El QR histórico se consulta dentro de Salón; no hay una opción WhatsApp aparte.

Informes incorpora `GET /reports/profitability`, con empresa/local de sesión
y periodo, sin selector duplicado de local. Requiere `reportes`, `recetas` e
`inventario`, `dashboard.read`, `orders.read` e `inventory.read`; el backend
revalida ese acceso.
Los tipos, márgenes nulos, cobertura de costos y exportaciones se documentan en
`../../foods-backend/docs/22_PROFITABILITY_REPORT.md`. Comparte la consulta a
demanda y la clave por empresa/local de los demás informes.

Recetas consulta `GET /recipes/pricing-settings`: el costo objetivo de insumos es
general para la empresa, con valor inicial 35 %. Se edita en Mi restaurante y
se guarda con sus acciones Guardar/Cancelar mediante `PUT` al mismo recurso,
protegido por `organizations.manage`. La consulta se comparte por empresa para
actualizar las sugerencias al guardar. Cada receta calcula el costo por porción
con sus cantidades, unidades, costos promedio del local y mermas, y divide por
el porcentaje objetivo. El precio sugerido se muestra sin impuestos, redondeado
hacia arriba a la precisión monetaria. No modifica el precio de Carta.
El listado incluye la columna Precio sugerido desde `GET /recipes`, calculada
en el backend en la misma consulta paginada y por local. Si falta algún costo,
devuelve `null` y muestra Costo incompleto. Guardar el porcentaje invalida el
listado para refrescar las sugerencias.

## Cambio de local

El selector consulta `locations/available`; el backend incluye todos los locales
activos de la empresa para el rol reservado Administrador de empresa y mantiene
los otros roles limitados a sus asignaciones. El plan no decide permisos del
usuario. La caché usa `available-locations` con empresa y usuario, se revalida
al recuperar el foco si tiene más de un minuto y se invalida al guardar/desactivar locales o modificar
usuarios/roles. Cambiar de local conserva el flujo de sesión y limpia los datos
remotos antes de cargar el contexto autorizado del destino.

## Fotografías de producto en GCP

Preview blob inmediato, validación JPEG/PNG/WebP, 5 MiB y 4000×4000 px antes de
autorizar. JSON por BFF; bytes directamente a Storage con política POST firmada.
Confirmar upload y guardar producto con imageId; no esperar conversión.
imageKey/imageStatus/imageExpiresAt/URLs son datos de lectura, nunca se reenvían
como referencia persistente. Guardado fallido reutiliza la subida confirmada.

PROCESSING usa preview local por empresa/local mientras exista, u original
temporal al reabrir. Detalle consulta cada 2 s mientras PROCESSING; READY usa
medium WebP hasta 600 px. Listados/comanda usan thumbnail hasta 200 px; no se
genera ni descarga versión 1200 px. FAILED conserva fallback y ofrece otra foto.
Estados/error y reintento usan componentes existentes; sin recolorear la paleta.
URLs se renuevan al recuperar foco y antes de expirar; el navegador no hace una
petición para firmar cada foto. No almacenar URLs firmadas ni previews en localStorage.
La sesión HttpOnly/token opaco y el control de permisos permanecen intactos.
Contrato y recursos en ../../foods-infrastructure/docs/10_PRODUCT_IMAGES.md.

## Fotografías en despliegues sin proxy externo

Las URLs persistidas `/uploads/products/{uuid}.{png|jpg|jpeg|webp}` se conservan.
Un Route Handler GET/HEAD usa `FOODS_API_URL` de runtime para transmitir bytes del
backend; no devuelve redirects, HTML ni cookies. Rechaza nombres fuera del patrón,
limita el timeout y no fija una foto mutable en caché. Cloud Run monta Cloud
Storage en el backend; el frontend no obtiene credenciales de bucket ni SQL.
La ruta es infraestructura BFF y no modifica el contrato de subida ni el catálogo.

## Ticket de pago de 80 mm

POS abre la vista previa únicamente en el callback `onClose` del aviso de éxito,
después de la respuesta de `POST payments`. Consulta nuevamente el detalle y
verifica que el pago confirmado esté presente; imprimir, descargar y reintentar
son de solo lectura y nunca repiten cobros. POS y Ventas reutilizan el mismo
diálogo para copias. La caché incluye empresa/local/pedido, sin catálogos locales.
`receiptContext` viene del backend y describe identidad actual y moneda del local,
no una instantánea fiscal histórica. No se recalculan impuestos desde preferencias.
El PDF tiene ancho 80 mm y altura adaptable; los documentos largos continúan sin
omitir líneas. El visor muestra el Blob real y libera su URL al cerrar. Imprimir
usa un documento aislado con la misma composición y abre el diálogo del navegador;
no requiere un puente ESC/POS ni configura la impresora automáticamente.

## Cierre de caja con informe

`useCashReport` consulta el informe por empresa/local/turno y presenta skeleton,
error con reintento y vacíos explícitos. El cierre carga un resumen fresco antes
del arqueo, sin reconsultar al recuperar foco ni borrar el conteo. `Cerrar turno`
exige clic, bloquea doble envío y espera el API; no tiene reintento
automático de escritura. El aviso exitoso se muestra tras confirmar y su callback
global `onClose` abre la vista previa después de retirar el aviso, sin apilarla
con el formulario anterior. Se invalidan Caja, informe y Dashboard.

La generación PDF se carga bajo demanda y utiliza moneda/zona/nombres del
snapshot, no la configuración actual. Un fallo de lectura/logo/PDF permite
reintentar solo el informe: nunca repite el cierre. El Blob se libera al cerrar
la vista. Turnos conserva un acceso de lectura al detalle y PDF; los cierres
anteriores sin snapshot se identifican como reconstruidos.

TanStack Query administra estado remoto por organización/local. Presentación no
contiene rutas HTTP ni DTO crudos. Toda dependencia muestra skeleton, error y vacío.

Los modales de respuesta se muestran desde `onSuccess`/`onError` o después de
una petición esperada con `await`, nunca al enviar ni durante validación local.
`FeedbackProvider` cierra primero los diálogos de origen registrados en `Dialog`.
El éxito y el error remoto sustituyen al formulario; las validaciones de cliente
se muestran en línea sin cerrar ni enviar. No se convierte un rechazo remoto en
éxito aunque una vista anterior muestre un cambio.

Revisión de Compras comparte un bloqueo síncrono entre cambio de estado,
aprobación y cancelación. Evita otra escritura antes del siguiente render y
durante el refresco de órdenes, detalle y dashboard. No reintenta automáticamente
la transición; refresca el estado incluso tras un rechazo para no repetir una
acción desde datos obsoletos. El aviso depende del resultado de la escritura,
no del éxito de la consulta posterior.

El registro por lote de mesas bloquea campos y acciones durante el envío y no
reintenta automáticamente el POST. El éxito se muestra únicamente tras recibir
la confirmación del API. Si se pierde la respuesta o falla el servicio, conserva
el borrador y avisa «No pudimos confirmar el registro», refrescando las mesas para
comprobar si se guardaron antes de repetir. No presenta como rechazado un resultado
incierto. El BFF conserva el identificador de correlación y usa un límite de 40 s,
posterior a los límites de procesamiento y respuesta del backend. Si el backend
responde `tables_not_saved` (PostgreSQL rechazó el lote y no guardó nada), se
muestra ese error específico como «No se pudieron registrar», sin tratarlo como
incierto. Todo error 5xx del lote agrega «Código de seguimiento» con el
`correlationId`, que coincide con el evento `api_error` del log del backend.

Las transiciones de Cocina invalidan comandas, pedidos y el detalle afectado.
La respuesta confirmada se refleja en el panel correspondiente sin modal de
éxito; durante el envío se bloquea la acción y un fallo conserva el aviso de error.

La hoja de Menús y combos valida todo al guardar (`validateComboDraft`, que reutiliza
las reglas por sección de `validateComboStep`). Muestra el primer error junto a su
campo (bajo la línea si es de Reservar o Costo extra), desplaza la hoja hasta el campo
y lo enfoca; cualquier cambio posterior limpia el aviso. No guarda
registros parciales. X/Cancelar solicitan confirmación cuando hay cambios sin
guardar; la recarga utiliza el aviso nativo del navegador.

## Autocompletes remotos

Unidad de inventario se carga desde `purchase-units`, sin opciones locales ni fallback
inventado. La caché de `inventory-units` incluye empresa. Presenta skeleton,
error con Reintentar y vacío explícito. Con `purchases.manage`, el botón «Nueva
unidad» abre un diálogo compartido que pide solo el Nombre (React Hook Form +
`inventoryUnitSchema`); el código es interno, lo genera el backend y no se pide
ni se muestra. Nombre vacío o repetido (`inventory_unit_name_taken`) se marca en
el propio campo, sin mensaje general. Guardar selecciona la respuesta confirmada
y refresca el catálogo sin perder el borrador del artículo.
El diálogo se monta fuera del formulario padre y no guarda con Enter. Paquete o
Bolsa como unidad base no reemplazan las presentaciones de ingreso y sus factores.

Los autocompletes de catálogos grandes no cargan el catálogo completo. La apertura inicial usa una página pequeña de hasta 10 opciones. Las búsquedas no consultan con menos de 3 caracteres; desde 3 caracteres delegan el filtro al backend y recorren la paginación necesaria para reunir todas las coincidencias. Las opciones ya seleccionadas en formularios multirregistro se excluyen en cliente sin alterar el resultado remoto.

## Performance de consultas en cliente

Equipo del turno reutiliza el selector buscable `react-select` y los estilos de
lookup compartidos. Filtra por nombre, sin distinguir tildes ni mayúsculas,
sobre los colaboradores del local ya cargados desde `cash-users/options`:
escribir no dispara peticiones. Esta lista de equipo no es un catálogo masivo.
La caché incluye empresa, local y usuario; asignar/quitar invalida las opciones.
El API mantiene la autorización y las exclusiones definitivas al asignar.
Errores de opciones o equipo bloquean la asignación y ofrecen Reintentar.

Locales y Mi perfil comparten la lectura de suscripción, con caché por empresa
y usuario y refresco al recuperar foco. «Nuevo local» consulta `maxLocations`
y el uso activo devueltos por el API; no deduce capacidad por nombre de plan,
filas de una página o total de locales inactivos. La carga, el error y la recarga
que sigue a un cambio (alta, edición o desactivación invalidan la suscripción)
bloquean el alta; el refresco periódico (cada 60 s) ya no deshabilita los botones un
instante (`isInvalidated` de la consulta). El error ofrece reintento. Crear, editar y desactivar invalidan el uso.
El backend conserva la validación transaccional definitiva del límite.

Personal y roles reutiliza `useSubscriptionCapacity`, igual que Locales: máximo y uso
activo proceden de la suscripción, no de la tabla filtrada. Sin el módulo `personal`,
el cupo bloquea «Nuevo integrante» y reactivar accesos inactivos; con `personal`
activo, «Nuevo integrante» sigue habilitado para registrar colaboradores sin acceso a
FudIA (sin consumir `maxUsers`) y el cupo bloquea únicamente activar el acceso a FudIA.
Editar, desactivar y crear roles permanecen independientes. Alta, edición y cambios de
estado refrescan el cupo. La confirmación compartida admite `confirmDisabled` separado
de `pending`: si cambia la capacidad mientras está abierta, deshabilita Activar y
explica el motivo sin impedir Cancelar.

Las búsquedas de listados no disparan una petición por pulsación. Deben reutilizar
`useDebouncedValue` con una ventana aproximada de 300 ms y mantener el texto
visible separado del valor consultado.

TanStack Query conserva la caché por clave; las mutaciones invalidan únicamente
las familias afectadas. Los diálogos pesados que no forman parte del primer render
se cargan con `next/dynamic` cuando la acción realmente se abre.

El prefetch de datos se incorpora solo en rutas frecuentes y cuando la medición
demuestre que reduce latencia sin duplicar tráfico.

Refrescos y cargas revisados (2026-11-04):

- Comanda: los menús elegidos se piden juntos con `GET order-combo-details?ids=`
  (hasta 20 por petición; si uno falla, falla el lote como antes `Promise.all`).
  Antes era una petición por menú cada 10 s.
- Catálogo de la comanda: con una sola página cargada se refresca cada 10 s como
  antes; con varias, TanStack las volvería a pedir todas, así que solo se refresca la
  disponibilidad de lo cargado (`order-catalog-availability`, lotes de 100) y la carta
  completa al recuperar foco.
- Cocina refresca cada 10 s mientras la pantalla está visible; una pestaña oculta o
  minimizada deja de consultar y se actualiza al volver.
- Al recuperar foco, la sesión y Mi perfil se revalidan siempre (decisión de
  seguridad); avisos y locales disponibles solo si están vencidos.
- `LocationMap` (adaptador Google o Mapbox y su CSS), `TimezoneSelect` y el reparto de propinas de Caja
  (`react-select`) se cargan con `next/dynamic` al mostrarse, no con la página. En el
  build de producción, la carga inicial (sin comprimir) bajó: Caja 471 → 381 KB de
  JS; Clientes 221 → 169 KB de CSS; Organización 454 → 370 KB de JS y 224 → 171 KB
  de CSS. Ninguna de esas rutas trae ya `react-select` ni el CSS de Mapbox al abrir.
- Se mantienen a propósito: el perfil del restaurante consulta cada 60 s para
  renovar URLs firmadas antes de que expiren, y Productos cada 10 s con el listado visible.

Revisión de rendimiento (2026-11-20):

- Pantallas en vivo por SSE: ver «Actualizaciones en vivo». Con el canal
  conectado, Cocina, Salón, comanda, Pedidos, POS, Caja, Ventas, Reservas,
  Dashboard, Productos, Menús, campana, avisos y pagos de Fudia Pay se refrescan al
  confirmarse un cambio del local y su consulta periódica baja a 60 s; los
  intervalos de 10, 15 y 30 s de este documento son los de respaldo sin canal.
- `regional-format` reutiliza un `Intl.NumberFormat`/`DateTimeFormat` por locale y
  opciones: crearlos costaba más que usarlos en cada celda de dinero y fecha.
- El proxy `/api/admin/[...path]` transmite el cuerpo del API tal como llega (también
  binarios) en vez de esperarlo completo, y cancela la llamada al API si el navegador
  abandona la petición.
- Los listados con búsqueda o paginación (Pedidos, Ventas, POS, Clientes,
  Productos y la carta de la comanda) pasan el `signal` de TanStack: cambiar de
  filtro cancela la petición anterior en vez de dejarla correr.
- El selector de opciones del editor de menús descarga las páginas restantes de la
  carta a la vez (conocido el total) y no la vuelve a pedir al recuperar foco; las
  opciones elegidas siguen refrescándose solas.
- El contexto de sesión memoiza su valor: los consumidores de `useSession()` no se
  vuelven a renderizar cuando el proveedor se renderiza sin cambios.
- El PDF de cierre de caja y los QR de mesas usan `logo-mark.png` (16 KB) en lugar
  del original de 1254 px (889 KB) que se decodificaba y comprimía en cada PDF.
- La suscripción (plan y cupos) se revisa cada 60 s y al recuperar foco si el dato
  tiene más de un minuto, en lugar de cada 30 s y en cada foco.

### Auditoría de efectos (FE-10, 2026-11-29)

Revisión estática de los 55 archivos con `useEffect` y del lint con las reglas
del compilador de React: cada escucha de ventana o documento, intervalo,
observador, `BroadcastChannel` y `EventSource` se cierra al desmontar; ningún
efecto vuelve a pedir datos por su cuenta (TanStack Query decide cuándo); los
relojes de un segundo viven en la tarjeta que los muestra (`OfferCountdown`,
`ReservationWait`), no en la lista; los proveedores globales entregan valores
estables (`useMemo` o datos de caché). No hubo problema reproducido, así que no
se añadieron `useMemo` ni `useCallback`. `tests/effect-cleanup.test.mjs` impide
introducir escuchas, intervalos u observadores sin limpieza y efectos que pidan
datos; las únicas escuchas permanentes son el audio compartido de la página y
las del propio `EventSource`. Pendiente: medir con React Profiler sobre datos
reales si aparece una pantalla lenta concreta.

### Peticiones y carga diferida (FE-11, 2026-11-29)

Medido sobre el build de producción (manifiesto de cliente por ruta): ninguna
ruta carga al inicio Mapbox (1,7 MB sin comprimir), TipTap (394 KB) ni jsPDF
(352 KB); llegan con `import()` o `next/dynamic` al abrir el mapa, el diálogo
del producto o el PDF. La base común pesa unos 211 KB y las rutas más pesadas
(Configuración › Organización e Impuestos, 468 KB) suman zod y React Hook Form,
que sus formularios usan; no se justificaba más carga diferida.
`tests/requests-and-lazy-loading.test.mjs` impide importar esas librerías de
forma estática fuera de su módulo diferido.

Recetas pedía `pageSize=100` y paginaba en el navegador, pero el API corta cada
página en 100: desde la receta 101 no aparecían y el total quedaba en 100. Ahora
pagina en el servidor (`['recipes', q, page, size]`, `keepPreviousData`) y la
búsqueda espera 300 ms (`useDebouncedValue`) en vez de pedir por cada tecla. La
paginación en el navegador queda solo para listas acotadas: entregas fallidas de
90 días y los historiales de Plataforma. El catálogo de grupos de Beneficios
reutiliza la colección completa que el workspace ya entrega para resolver las
asociaciones, sin otra petición. El directorio de empresas beneficiarias conserva
su búsqueda y paginación en el servidor.

### Estados y accesibilidad de lo modificado (FE-12, 2026-11-29)

Revisadas las pantallas que cambiaron con FE-01 a FE-11 (carga, vacío, error,
teclado, foco y mensajes recuperables), sin reabrir las historias excluidas:

- Recetas: el buscador usa `SearchField` con nombre accesible («Buscar recetas
  por plato») en lugar de un campo solo con placeholder, y una búsqueda sin
  resultados muestra «Sin coincidencias» en vez de «Aún no hay recetas» con el
  botón de crear. El error se puede reintentar salvo si falta un permiso.
- Cambio de local en otra pestaña: antes de recargar se guarda el motivo en
  `sessionStorage` y, ya con el contexto nuevo, aparece una sola vez «Cambio de
  local aplicado · Otra pestaña cambió el local. Ahora operas en …». Sin
  almacenamiento solo se omite el aviso.
- Tarifas de envío: el aviso de cambio ajeno usa `InlineNotice` (`role=status`,
  se anuncia al aparecer) con una acción de teclado; el borrador no se pierde.
- Cocina, campana, POS y chat no cambiaron su interfaz: sus estados de carga,
  error y vacío siguen los de siempre, y una mutación fallida no aparenta éxito
  (cocina revierte el plato; avanzar la comanda espera al servidor).

## Actualizaciones en vivo

Ventas filtra por «Canal» con el combo junto al buscador, en la misma fila también
en móvil, usando `channel` en `pos/orders`; sus opciones
llegan en `channelOptions` dentro de la misma respuesta. Conserva el catálogo al
cambiar fechas o buscar, y la caché incluye empresa, local, texto y canal.
El buscador compara pedido, cliente y mesa, sin inferir un canal por
fragmentos como «sa». Salón y WhatsApp se consultan separados; Recojo incluye
mostrador, igual que el desglose del Dashboard. Total y cantidad usan el mismo
filtro que las filas, antes de paginar.

`LiveUpdates` (montado en el layout de administración) abre
`EventSource("/api/admin/events")` para el local de la sesión; la ruta BFF
`app/api/admin/events` reenvía el flujo del API sin plazo ni almacenamiento y lo
corta al cerrar la pestaña o cambiar de local. Cada evento `change` trae los temas
confirmados (`orders`, `kitchen`, `payments`, `cash`, `notices`, `pay`,
`availability`, `catalog`, `delivery`, `salon`, `reservations`, y desde 000159
`inventory`, `purchases` y `access`) y solo invalida las consultas que los
declararon.

`GET orders?attention=true` alimenta «Pedidos por atender»: el Dashboard pide
`page=1&pageSize=6` en una sola consulta y conserva el orden del servidor.
El backend prioriza atrasos según `preparing_started_at + prep_minutes`, listos,
nuevos y preparación; cada prioridad se ordena por su espera más antigua.
No filtra por el periodo comercial ni incluye entregados, cancelados, finalizados
o en camino. `attention.{reason,label,since}` explica cada fila sin un catálogo
duplicado en frontend. `total` y los conteos abarcan la cola antes de paginar.
«Ver todos» y «Ver» conservan `?attention=true`; Pedidos permite activarlo o
limpiarlo y mantiene el alcance al paginar, buscar y filtrar canal/estado.
Ambas consultas escuchan también `catalog`, con agrupación de 5 s en esta cola.

Peticiones mínimas (regla 16 de `AGENTS.md`, 2026-12-05):

- Al conectar o reconectar el canal se releen solo las consultas con más de 15 s
  (`LIVE_RESYNC_GRACE_MS`): lo recién cargado al abrir la pantalla no se pide dos
  veces. Tras un corte más largo sí se relee todo lo suscrito.
- Las consultas pesadas declaran `meta.liveThrottle` (ms): los avisos que llegan
  dentro de esa ventana desde la última lectura se agrupan en una sola relectura
  diferida (un temporizador por consulta), en vez de una por evento. El resumen
  del Dashboard usa 15 s y Pedidos por atender 5 s; Cocina, Salón y Cobros siguen
  inmediatos porque el personal actúa sobre ellos.
- `poll` es solo respaldo: con el canal conectado baja a `LIVE_FALLBACK_MS`
  (60 s) por si se pierde un aviso, y vuelve a su intervalo si el canal cae.
- Con la pestaña oculta (otra pestaña, ventana minimizada o pantalla bloqueada)
  los avisos no releen las pantallas: solo las marcan como desactualizadas
  (`refetchType:"none"`) y el respaldo no corre en segundo plano. Excepción: las
  alertas con sonido declaran `meta.liveWhileHidden` y se releen siempre: la
  campana (`notices`) y los pagos detectados de Fudia Pay (`pay`), para que un
  pedido o un pago nuevo suene aunque nadie mire el panel. Al volver a la
  pestaña se relee una sola vez lo marcado. Cambiar de pantalla dentro del panel
  ya no releía: las consultas de pantallas cerradas solo quedan marcadas.

- Inventario y Kardex escuchan `inventory`: releen el stock y los movimientos
  persistidos; el cliente nunca suma, resta ni inventa un movimiento. Una compra
  creada sin recepción solo avisa `purchases`; al recibirla avisan también
  `inventory` y `availability` porque cambian saldos y Kardex.
- Compras escucha `purchases` en sus listados, resúmenes y detalle; los filtros y
  la página se conservan porque forman parte de la clave.
- Entregas fallidas y Tarifas de envío escuchan `delivery`. Si otra persona cambia
  las tarifas mientras hay un borrador, el borrador se conserva y aparece el aviso
  «Otra persona cambió las tarifas» con la opción de ver las nuevas.
- Mesas y pedidos (revisión FE-06, 2026-11-29): el plano de Salón escucha
  `orders`, `kitchen`, `payments`, `salon` y `reservations`; Pedidos (listado y
  detalle), Reservas y el listado del POS ya escuchaban sus temas. El detalle de
  pedido del POS ahora escucha `orders`, `payments` y `kitchen` para reflejar un
  cobro o platos agregados por otra persona; el diálogo de cobro comparte la
  clave pero conserva sus propias opciones. La administración de mesas y la lista
  de mesas del formulario de reservas no se suscriben: son configuración que
  cambia poco y una relectura podría interrumpir una edición en línea.
- Cocina y comandas (revisión FE-07, 2026-11-29): el tablero escucha `kitchen`
  y `orders` (10 s de respaldo). Avanzar una comanda espera al servidor; marcar un
  plato es optimista y se revierte si el API lo rechaza. Mientras haya platos
  guardándose, el tablero no relee por aviso ni por respaldo (sus temas pasan a
  `[]` y `poll` a `false`): una lectura previa a la confirmación devolvería el
  estado anterior y el plato parpadearía. El último plato confirmado relee.
- Campana y avisos (revisión FE-08, 2026-11-29): el feed escucha `notices`
  (15 s de respaldo) con clave por empresa, local y usuario, y el contador sale
  siempre de la respuesta del servidor, también tras reconectar. El aviso no trae
  datos: la identidad lógica es el `id` del aviso. Como el feed trae como máximo 30
  pendientes y quita los resueltos, la campana recuerda los `id` vistos en la
  sesión y la fecha del más antiguo de la última respuesta (`rememberNotices`): un
  aviso viejo que vuelve a la ventana no suena ni emerge otra vez. El sonido suena
  en una sola pestaña por usuario y local y respeta el silencio guardado; los pagos
  conservan su aviso propio y la campana no los repite. El panel no usa Web Push
  (solo la app Fudia Pay recibe push).
- El contexto de sesión escucha `access` (`poll` 30 s como respaldo): conceder o
  revocar un rol actualiza menú y botones sin esperar la consulta periódica.

Una consulta en vivo no fija `refetchInterval`: declara
`meta:{live:[temas],poll:intervalo}` (`poll` puede ser una función del estado, p. ej.
`false` al completar el pedido; `live` también, como la carta de la comanda, que con
varias páginas solo se recarga por cambios de productos). El `refetchInterval` por
defecto del `QueryClient` (`liveRefetchInterval`) usa `poll` sin canal y
`max(poll, 60 s)` con canal, como respaldo por si se pierde un aviso. Al conectar o
perder el canal se refrescan todas las consultas en vivo, con `cancelRefetch:false`
para reutilizar una lectura en curso. Si el API responde 503 (no está escuchando a
la base) o la conexión cae, las pantallas siguen con su consulta normal y el canal
se reintenta con espera creciente (5 → 60 s). La sesión, el perfil, el panel de
reparto y el chat web conservan su propia consulta: no dependen del local de la
sesión de administración.

Ciclo de vida del canal (revisión FE-09, 2026-11-29): el panel y el chat público
usan `openEventStream` (`shared/live/event-stream.ts`). Una sola conexión por
local o por QR, que se cierra al cerrar sesión, cambiar de local o desmontar sin
disparar relecturas. Los reintentos esperan 5 → 60 s con variación de ±25 % para
que las pestañas no reconecten a la vez tras reiniciar la API. El API y Concierge
envían `event: ping` (antes un comentario que el navegador no ve): recibido el
primero, 70 s sin ningún evento dan la conexión por muerta (equipo suspendido,
cambio de red) y se abre otra. Recuperar la red (`online`) o volver a la pestaña
tras más de 60 s oculta también abre una conexión nueva. El canal no repite
eventos ni garantiza una sola entrega: cada conexión o pérdida vuelve a leer por
HTTP.

## Chat público en vivo

`useChatEvents` abre una sola conexión `EventSource` por QR mientras la sesión del
chat es válida: `GET /api/public/chat/{qr}/events`. La ruta BFF exige
`Sec-Fetch-Site: same-origin` (EventSource no envía `Origin` en el mismo origen),
toma visitante y capacidad de las cookies HttpOnly firmadas, reenvía el flujo de
Concierge sin plazo y lo corta al cerrar la pestaña o cambiar de QR; la URL no
lleva credenciales. Cada aviso `change` relee `['web-chat', qr]` y al conectar o
perder el canal también se relee. Con canal, la consulta queda de respaldo (5 s
mientras el local responde, 30 s en reposo); sin canal conserva el sondeo de
siempre (1,2 s / 4 s / 12 s). El canal reintenta con espera creciente y variación
aleatoria (5 → 60 s) y no se reabre si la sesión venció (`expired`). Enviar sigue
siendo `POST …/messages`.

«Seguir pedido» (`['web-chat-tracking', qr]`, 2026-12-05): solo consulta con su
panel abierto. El mismo aviso `change` lo relee, porque enviado a cocina, listo y
en camino escriben en el chat. `trackingPollMs` decide el resto: nada con el
pedido entregado o cancelado; 5 s solo con un repartidor en ruta (aceptado,
recogido o en camino), porque su posición no llega por aviso; si no, 30 s de
respaldo con canal (cubre «Entregado», que no escribe en el chat) y 5 s sin canal.

## Fechas de venta en Menús y combos

`availableFrom`/`availableUntil` viajan al API como instantes ISO, pero el formulario
las escribe y muestra en la **hora del local activo**: `zonedInputToIso` e
`isoToZonedInput` (`domain/sale-window.ts`) usan `location.timezone` con `Intl`, no
el reloj del navegador. Así un menú vence a las 23:59 del local aunque se administre
desde otro país. Los calendarios piden únicamente el día: `changeSaleDate` completa
el otro límite si falta y ajusta un rango anterior que ya no contiene el día
elegido. `fullDaySchedule` prepara 00:00 y 23:59:59.999 locales; la conversión a
ISO conserva segundos y milisegundos, incluido el último minuto del día. Los
límites se convierten por separado para respetar días de 23 o 25 horas por cambios
de horario. La edición normaliza solo el borrador; no escribe al abrir. Guardar
invalida también `combo-detail` para retirar fechas y estados anteriores.
El listado (`GET /combos`) devuelve `outsideDates`, calculado en el
servidor, para mostrar «Fuera de fecha» en un menú activo que no se vende por fecha.

## Cantidades en Menús y combos

El selector usa `availableQuantity` del listado de Productos: `availableUnits` = 0
excluye la opción y, si el producto controla cantidad, es el máximo del tope.
«Lo disponible» depende del control del producto: porciones del día menos las
vendidas (platos por porciones), stock físico del local en Inventario (bebidas y
mercadería por inventario, p. ej. gaseosa con 24 unidades → «de 24») o sin número
(sin control: tope vacío, sin máximo ni sufijo).
Cada opción tiene un **«Tope»** opcional con sufijo «de N» (lo disponible hoy;
sin sufijo si el producto no controla cantidad, contrato `quota`): el máximo que ese
menú vende de esa opción por día operativo del local. El tope **no separa
porciones**: carta, comanda y menú consumen el mismo stock, y la opción se agota
cuando se acaba el stock aunque le quede tope. El contador se reinicia cada día,
también en menús que se venden «Siempre».

Selección manual y plantilla Menú del día comparten `createComboOption`, que
llena el tope con lo disponible hoy (parte entera); el usuario puede reducirlo o
vaciarlo («Sin tope»: vende hasta agotar). Sin control de cantidad queda vacío. La ayuda del encabezado lo explica.
La validación compartida acepta vacío (consume todo lo disponible) o un entero
de 1 a lo disponible: con 10 registrados, 20 se rechaza junto al campo
(«Escribe un entero de 1 a 10 o déjalo vacío.») y el backend lo vuelve a
validar al guardar (2026-11-03, pedido del usuario). La caché incluye
empresa/local; la carta completa se consulta al abrir la hoja y, mientras permanece
abierta, cada diez segundos se refrescan solo las opciones elegidas
(`GET products?productIds=`, lotes de 100, clave `combo-picker-chosen`), con la misma
cantidad que el listado. Antes se descargaba toda la carta cada diez segundos. Editar un menú conserva los topes persistidos.
Guardar no realiza un movimiento de stock.

## Estado de productos

Disponibilidad solicita un motivo nuevo antes de guardar un cupo, Agotar o
Reactivar. No usa la nota anterior como motivo ni envía al abrir el diálogo.
Reutiliza RHF/Zod, formulario CRUD, validación en línea, guardado explícito por
botón y bloqueo síncrono de duplicados. Éxito/error solo aparecen tras la
respuesta y cierran el diálogo mediante `onResponseClose` compartido.
La acción Historial con reloj abre historial remoto por producto, empresa y local, con
paginación compartida, fecha/hora regional, valores anteriores/nuevos, motivo
y autor. Conserva los eventos antiguos sin detalle con un texto explícito.
El historial separa «Cambio» de «Cantidad»: cupo anterior → nuevo y unidades
vendidas al cambiar, exclusivamente desde el evento. Los valores nulos son «Sin
registrar», nunca cero ni el saldo actual del producto. Un registro moderno sin
control de cantidad puede indicar «No aplica». Los registros de inventario no
inventan existencias históricas: el contrato no incluye snapshots de stock físico.
Lectura no exige `menu.manage`. Guardar invalida historial, disponibilidad,
productos, catálogo operativo, combos y dashboard.

El listado de Productos recibe `availableQuantity` e `inventoryUnit` del backend,
sin calcular existencias en el cliente ni cargar Disponibilidad por cada fila.
Su caché incluye el local; actualiza al recuperar foco y cada 10 segundos mientras
el listado está visible. Pedidos, Salón y ajustes de Disponibilidad invalidan
también Productos. La descripción sigue disponible para editar, pero no se muestra
en la tabla.

El alta con `quantityControl=portions` envía `initialPortionQuantity` positiva
en el mismo POST de producto. La API crea catálogo, disponibilidad del día/local
y auditoría en una transacción; no se encadenan dos peticiones ni se muestra éxito
parcial. El campo no se envía para Sin control ni en PATCH comercial. Un fallo
cierra el formulario al mostrar el error y no reintenta automáticamente. El éxito refresca productos,
disponibilidad, catálogo de comandas y dashboard. Los ajustes y el override Agotado
se mantienen exclusivamente en Disponibilidad, sin cantidades predeterminadas.

La tabla de Carta y productos permite activar un producto inactivo mediante
`PATCH /v1/admin/products/{id}/status`, enviando únicamente `active`. La operación
conserva la ficha comercial y el historial, exige `menu.manage` y refresca los
listados del catálogo, disponibilidad, comandas y selectores de abastecimiento.

## Agregar artículo en Compras

«Agregar artículo» abre en la búsqueda (`purchase-item-picker`, sobre
`purchase-inventory-items?q=&page=&pageSize=`): sin texto muestra la
primera página y crece con el scroll —un centinela `IntersectionObserver`
trae la página siguiente, con skeleton mientras llega y el respaldo
«Cargar más artículos»—, y con texto devuelve las primeras 20
coincidencias. El editor de órdenes resuelve nombre, unidad y
presentaciones de cada línea desde el catálogo completo (`purchase-inventory`,
paginado hasta `total`); ninguna línea queda como «Artículo no disponible»
por quedar fuera de la primera página, y los artículos elegidos o creados
durante la sesión se recuerdan mientras el refresco llega. Con dos o más caracteres consulta también
`purchase-linkable-products?q=` (`purchase-linkable-products`, hasta 20): productos
activos de la carta que aún usan cupo del día o ningún control, sin combo ni receta
activa. Elegir uno abre «Controlar con inventario» y envía
`POST purchase-inventory-items` con `productId`, unidad, presentaciones y stock
mínimo: el backend reutiliza el mismo producto (nombre, precio, categoría, imagen e
historial), lo pasa a Inventario físico y deja el stock en 0. «Crear artículo
nuevo» envía `newProduct` si «Se vende a clientes» está activo (categoría y precio)
o `newIngredient` si no; el interruptor nace activo sin el módulo `recetas` y
apagado con él. Al guardar se refrescan `purchase-inventory`,
`purchase-linkable-products`, `inventory`, `products` y `product-availability`.
Cada vista remota mantiene skeleton, error con Reintentar y vacío propio.

Los totales de la orden replican al backend: cada subtotal es
`round(cantidad × costo, 2)` (cantidad con hasta 3 decimales y costo con 4) y el
total suma los subtotales redondeados (`purchase-totals.ts`). Las presentaciones
distintas de la unidad de inventario exigen cantidades enteras al pedir, recibir
y devolver, con el mismo mensaje en las tres pantallas.

## Estado de categorías

En Compras, «Nuevo producto vendible» exige una categoría activa compatible con
`retail` o `both`, obtenida de `purchase-item-categories`. Si no existen, el campo
explica cómo resolverlo y ofrece «Nueva categoría» solo con `menu.manage`.
Reutiliza `CategoryDialog` del catálogo y `POST /categories`, sin ampliar permisos
ni inventar categorías. Tras guardar, selecciona el UUID confirmado y actualiza
las cachés de categorías; el borrador del artículo y la orden se conservan.

Las categorías inactivas ofrecen la acción Activar mediante
`PATCH /v1/admin/categories/{id}/status`. Solo cambia `active`, conserva nombre,
orden, uso y asociaciones, y exige `menu.manage`. La activación refresca
`categories`, `purchase-item-categories`, `order-categories` y `order-catalog`.
La desactivación sigue bloqueada cuando hay productos activos asociados.

## Alta manual desde Pedidos

«Nuevo pedido» abre un formulario breve de datos, con Mostrador inicialmente
seleccionado. Los tipos seleccionables (Mostrador, Recojo en local y Delivery)
toman valores y etiquetas de `manualChannelOptions` del API. Salón conserva su toma de comanda por mesa; WhatsApp
conserva el ingreso por Concierge y no se ofrece como origen manual.
Delivery exige cliente, teléfono válido y dirección; referencia, notas y costo
de envío completan la entrega. «Continuar» valida estos datos y abre `ComandaView`,
la misma toma de pedidos utilizada por Salón: carta, cantidades, elecciones,
notas y resumen. Delivery muestra cliente/dirección en lugar de mesa e incluye
el envío en el total. Recojo en local no solicita mesa, dirección ni envío. «Editar datos»
vuelve al formulario conservando productos, elecciones y notas. Avanzar o volver
no realiza peticiones de creación ni genera pedidos parciales. El catálogo
operativo es paginado y presenta la disponibilidad real del local.

`recojo` unifica pedidos presenciales y encargos para retirar. La **venta por
mostrador** (2026-11-02) se registra con `channel=mostrador`: un pedido sin mesa
ni mozo, sin pedir un mostrador físico, con nombre, teléfono y notas opcionales,
que va a preparación y se cobra en Caja en cualquier momento (preparación y pago
son independientes: `canChargeAccount` lo permite si `origin==="counter"`). El
API lo lee como `channel=recojo` (misma pestaña de Pedidos y Cocina, mismos
filtros y conteos) y expone `origin=counter`; la presentación lo identifica con
`originLabel` de `order-meta.ts` («Mostrador», icono `store`). Los pedidos
históricos guardados como `mostrador` también se muestran con ese origen. El
origen WhatsApp y los vínculos de Concierge se conservan sin inferirlos del
retiro. Los pedidos de mostrador creados por Concierge desde el QR de mostrador
siguen el mismo contrato.

`Table.serviceType` (`table`|`counter`) llega en `GET /tables` y se envía en el
alta por lote y en la edición. La bandeja del POS (`POSOrderSummary`) agrega
`origin` e `itemsText` (productos resumidos por el backend); el detalle
(`Order`, `KitchenTicket`) agrega `origin`. `Customer` expone
`marketingConsentStatus` y `marketingConsentUpdatedAt` de solo lectura.

La acción explícita «Registrar y enviar a cocina» hace POST al endpoint existente
`/v1/admin/orders` con `sendToKitchen=true`; no guarda al pulsar Enter desde un
campo. El servidor deriva empresa/local, recalcula precios y valida disponibilidad.
La petición bloquea campos, cierre y repetición; el aviso de fallo cierra el modal
mediante el cierre directo de respuesta, sin abrir una confirmación de descarte.
X/Cancelar confirma el descarte si hubo cambios. El éxito cierra el formulario,
selecciona el canal creado, limpia filtros e invalida Pedidos, Cocina, POS,
Dashboard y disponibilidad. No se registran pagos desde este formulario: el cobro
sigue en POS. Delivery continúa con Por entregar → En camino → Entregado.
Cuenta de mesa (2026-12-02): `tableAccount` (service-flow) trata como Salón a
los pedidos QR (`whatsapp`) con mesa: «Confirmar entrega» con saldo, «Cerrar
cuenta» y cobro solo con la cuenta cerrada.
Fuera de una cuenta de mesa primero se cobra y luego se entrega (2026-11-14): con saldo
pendiente, el detalle muestra solo «Cobrar saldo» y no «Entregar»
(`nextOrderAction` + `awaitingPayment`); al quedar pagado, «Entregar» pasa a ser
la acción principal. El backend lo valida con `payment_required_before_delivery`.
Delivery propio tampoco sale sin pagar (2026-11-25): con saldo, «En camino» no
aparece y el detalle avisa «Falta cobrar en caja: sale cuando su saldo esté en
cero» (`awaitingDispatchPayment`); el backend responde `payment_required_before_dispatch`.
Cobros (`listPOSOrders`) envía `ready=true`: solo lo listo para cobrar (mesa con la
cuenta cerrada, recojo o delivery con la comida lista o despachada, mostrador
siempre). Pedidos no lista lo entregado y pagado: ya terminó y está en Ventas.
En Delivery Fudia (`partnerHandlesDelivery`: central buscando o asignada) el
detalle no muestra «En camino» ni «Entregar»: los marca el repartidor y caja
solo cobra (backend `delivery_handled_by_partner`). El delivery propio conserva
ambas acciones.
El administrador de plataforma no ve «Cobrar» (`canCollectOrder`); el backend
responde `platform_admin_cannot_collect`.

## Responsable de mesa y autoría del cobro

Al guardar la comanda de una mesa, la API asigna al usuario autenticado como mozo.
Salón y Pedidos muestran «Mozo» y, cuando existen pagos, «Cobrado por», con los
nombres reales del servidor. Sus detalles reutilizan una franja de datos de lectura;
`modal-inline-metadata` presenta etiqueta y nombre a 14 px, con fecha al extremo
derecho y wrap sin truncar cuando falta espacio. No modifica la autoría ni el dato remoto.
Ventas y POS identifican además al autor de cada pago. Nunca se toma al cajero
del turno como autor de un cobro que realizó otro integrante.

Las acciones de atención combinan `orders.manage` con `waiterId`: otra persona
consulta el detalle sin editar, cancelar, enviar a cocina o confirmar la entrega.
No se requiere un paso adicional de asignación. Cobrar sigue reservado a
`cash.manage` y al turno vigente, independientemente de la responsabilidad del mozo.
La API vuelve a validar la propiedad en cada mutación. No se transfiere la mesa
por abrir su detalle ni al cobrarla. Cada nueva ocupación obtiene su propio responsable.

## Cuenta y entrega en Salón

La mesa permanece Ocupada desde el primer pedido hasta finalizar la atención.
El estado de cuenta (Abierta / Por cobrar / Pagada) se muestra separado del
estado de preparación, sin fusionar etiquetas.

Productos obtiene del backend Cocina, Barra y Sin preparación. Salón y Pedidos
muestran destino y estado por producto solo como lectura, sin botones por fila.
El pie presenta un único «Confirmar entrega» para todo el pedido cuando todos
los productos pendientes están por entregar. Usa `PATCH orders/{id}/status` con
`status=entregado`: el backend confirma todas las líneas listas en una transacción,
sin modificar las ya entregadas. No incorpora una alternativa de entrega individual.
Cocina/Barra preparan de forma independiente; Sin preparación nunca ingresa a KDS.

«Agregar productos» abre `ComandaView` en modo append sobre la misma mesa,
vacío de líneas anteriores; utiliza `requestKey` estable durante el reintento.
Solo la cuenta Abierta admite consumo adicional. «Cerrar cuenta» se habilita
después de entregar todos los productos, incluidos los de cada ronda adicional;
marca Por cobrar sin liberar la mesa. Una cuenta cerrada no admite más consumo
ni reapertura, aunque tenga saldo pendiente o pagos parciales.

Solo el mozo asignado con `orders.manage` puede agregar, cerrar o entregar;
otros mozos consultan el detalle. Cajero o mozo con `cash.manage` y turno asignado
registran pagos únicamente de cuentas cerradas con todos los productos entregados.
El backend valida cada producto bajo bloqueo del pedido, incluso si el estado
agregado o el cierre histórico dicen otra cosa. La liberación automática requiere
cuenta cerrada, pago completo y todos los productos entregados.

La confirmación global de entrega y el cierre actualizan directamente la vista,
bloquean sus botones durante la petición y conservan el modal de error.
La entrega global mantiene el bloqueo hasta finalizar el refresco de los datos,
para no permitir una segunda confirmación sobre el estado anterior.
Invalidan detalle, Pedidos, Salón, POS, Cocina/Barra, Ventas y Dashboard.
Los detalles abiertos se refrescan cada 10 segundos hasta `completedAt`.

Salón y Pedidos reutilizan `canCancelOrder`: un producto Sin preparación listo aún sin
servir puede cancelarse si no hay pagos ni preparación iniciada o entrega de
otros productos. El estado agregado Por entregar no significa que se haya preparado.
Pedidos históricos sin detalle de servicio conservan cancelación solo desde
Nuevo/Confirmado. Backend valida de nuevo bajo bloqueo y revierte cantidades
una sola vez; la autorización del mozo y `orders.manage` no cambia.


## Combinaciones de unidad y presentación de compra

Compras consulta `purchase-combinations?unit=...`, aislado por empresa y unidad.
No contiene una lista fija de envases ni infiere cuántas unidades contiene cada
uno. «Unidad de inventario» expresa el saldo; «Presentación de compra» expresa cómo
se compra. Recibir cinco paquetes de diez botellas suma 50 botellas; vender una
descuenta una, no un paquete.

Seleccionar unidad sugiere la combinación predeterminada del catálogo remoto.
El contenido se exige por artículo (hasta tres decimales positivos). El formulario
comparte `PurchasePresentationsField` para altas y artículos existentes: muestra
una presentación y su contenido, sin «Otra presentación» ni controles de
«Predeterminada». Las combinaciones comunes se inicializan en backend al crear
la empresa. El botón + junto al selector abre «Nueva presentación» y solicita
únicamente Nombre; reutiliza tipos existentes por nombre o genera su código
técnico internamente. No cambia la preferencia global de la unidad. Selecciona
la respuesta confirmada, dejando el contenido pendiente de completar.
Requiere permisos de Compras y conserva conversiones históricas, stock y
documentos anteriores. El guardado es explícito, bloquea duplicados y conserva
el borrador si falla; el catálogo presenta skeleton, error y reintento.
La opción individual conserva el código `unit` y factor 1, pero muestra
`unitName` del catálogo remoto, no la etiqueta técnica «Unidad base».
Cuando otro tipo tiene el mismo nombre que la unidad de inventario, el selector
de registro conserva únicamente la opción individual y elige la preferencia
entre opciones visibles. La comparación ignora espacios, mayúsculas y tildes,
sin un catálogo fijo de envases. El + reutiliza esa opción si se ingresa su
nombre, sin crear otra combinación. Una conversión previa seleccionada con
contenido distinto de 1 permanece identificada por su contenido; no se alteran
documentos, existencias ni conversiones persistidas.

## Acceso directo al cobro

`/pos?orderId=...` representa una intención de cobrar desde Salón o Pedidos.
La pantalla se llama «Cobros» (la ruta y el módulo `pos` conservan su nombre
técnico). Su listado consulta `pos/orders?paymentStatus=unpaid` por defecto
(Sin pagos y Pago parcial); Ventas consulta `paymentStatus=paid` y es quien
devuelve pagos de pedidos saldados mediante la API pública
`@/modules/operations/pos` (`getPOSCollectionAccess`, `refundPayment`,
`RefundDialog`).
El POS inicia la misma consulta de saldo usada por la acción Cobrar de su tabla
y abre el formulario de pago, no el detalle de lectura. No depende de encontrar
el pedido en la página visible ni del filtro activo. Cambiar el `orderId` remonta
la composición para no conservar el pedido anterior.
Mientras consulta pedido y turno muestra skeleton; un fallo conserva reintento
explícito. El formulario requiere `cash.manage`, turno y pedido aún cobrable.
El saldo se consulta nuevamente al abrir, incluso si estaba en caché; recuperar
el foco no remonta el formulario ni borra el monto que el usuario está escribiendo.
Registrar utiliza `POST /v1/admin/payments`; backend vuelve a validar permisos,
empresa/local, estado, turno y saldo en transacción. El éxito cierra el formulario
e invalida POS, Caja, Salón, Pedidos, Ventas y Dashboard. No registra pagos al
abrir el enlace y no incorpora una acción de cobro al modal de consulta.

## Punto de entrega en el detalle de pedido

`Order` incluye `deliveryLatitude`, `deliveryLongitude` y `deliveryDistanceKm`
(números o `null`). Concierge los guarda con el pin de WhatsApp y el alta
manual de delivery con el punto marcado en el mapa (`deliveryLatitude` y
`deliveryLongitude` en `POST /v1/admin/orders`; la distancia la calcula el
servidor). Recojo y Salón los devuelven en `null`. Las ediciones no los cambian. `deliveryPoint` (dominio de
`operations/orders`) es el único que interpreta esos campos y construye la URL
`https://www.google.com/maps/search/?api=1&query=lat,lng`: devuelve `null` si el
canal no es `delivery` o falta alguna coordenada válida, y descarta distancias
no numéricas. La presentación solo formatea la distancia con
`formatRegionalNumber`. Usa la misma consulta del detalle (`getOrder`), sin
peticiones adicionales ni geocodificación en el cliente.

## Panel de reparto y enlace del motorizado

El panel de la central (`/delivery-panel`) exige la sesión de un operador: el
proxy `/api/delivery-partner/[...path]` reenvía solo la cookie HttpOnly
`fudia_partner_session` a `/v1/delivery-partner/*`, devuelve la que fije el
backend y la borra ante un 401 o al cerrar sesión, aunque el backend no responda. La página redirige a `/delivery-panel/login` sin
cookie; en el cliente, un 401 o `password_change_required` (`needsLogin`,
`needsPasswordChange`) también vuelven al acceso. `/delivery-panel/{token}`
(enlaces antiguos) redirige al acceso. El enlace del motorizado
`delivery-courier/{courierToken}` sigue público por `/api/public/[...path]`.
TanStack Query consulta cada 5 s (30 s tras un error), también en segundo plano:
`["delivery-partner-panel"]`, `["delivery-partner-session"]` (nombre del
operador, 60 s; el acceso la deja en caché con la respuesta del login o del
cambio de contraseña, sin pedirla otra vez, y tras un error se reintenta cada
30 s) y `["delivery-courier",token]`. Los contadores (oferta, espera de recogida y
entrega fallida) avanzan cada segundo con `useTickingClock` dentro de la tarjeta o
fila que los muestra, solo mientras tienen un contador activo: el panel completo
ya no se vuelve a renderizar cada segundo.
Cada acción invalida su consulta y muestra el resultado (`outcome`) con
`outcomeFeedback`; el navegador no calcula estados ni montos.

La central filtra y prioriza esa misma respuesta con `domain/dispatch.ts`, sin
peticiones ni contratos nuevos. «Por asignar» incluye solo pedidos aceptados sin
nombre. La carga agrupa nombres normalizados de repartos activos; no representa
disponibilidad ni un padrón de trabajadores. Asignar desde esa vista conserva
el detalle abierto para copiar el nuevo enlace aunque salga del filtro. Ante
un error de actualización se conservan los datos y se bloquean las escrituras.

Las vistas revelan los pedidos en cliente de 10 en 10 después de aplicar búsqueda
y filtros. Un `IntersectionObserver` agrega el siguiente lote al alcanzar el
final visible, respetando el scroll interno de escritorio y el de página en
móvil. El botón «Cargar más pedidos» ofrece continuidad manual y por teclado.
Los contadores y la carga del responsable usan la respuesta completa. Los sondeos
conservan cantidad revelada y selección; cambiar filtros reinicia en 10. No se
simula una petición al revelar datos ya recibidos. El API actual no ofrece cursor:
conserva activos y entregados de las últimas 12 horas (`PanelHistoryHours`). Para
escalar la consulta e historial amplio se requiere ampliar OpenAPI y backend con
cursor, filtros y agregados independientes de la ventana visible.

- Central: `POST …/actions` con `accept`, `reject`, `release` (solo por recoger),
  `keep` (mantener ante la alerta de recogida) y `fail` (entrega fallida tras el
  reporte del motorizado). `POST …/courier` `{token,courierName}` registra o
  cambia al motorizado y devuelve `courierToken`; el enlace se arma con
  `courierLink(origin,courierToken)` como `/delivery-courier/{token}`. El mismo nombre
  conserva el enlace; otro nombre lo reemplaza y el backend invalida el anterior.
- Alertas: `pickupAlert` (`warning` 3 min, `urgent` 5 min, `critical` 8 min),
  `pickupWaitSeconds` y `pickupAlertAcknowledged` vienen del backend;
  `needsPickupDecision` muestra Mantener / Cambiar motorizado / Liberar. Los
  relojes (oferta, espera y `failAvailableInSeconds`) solo descuentan el tiempo
  transcurrido desde la última consulta. Nada se libera ni se registra por tiempo.
- `failedDeliveries` lista las entregas fallidas registradas con sus montos y
  notas de validación tal como las devuelve el backend.
- Motorizado: `GET` devuelve `{partnerName,courierName,order}`; `POST …/actions`
  con `pickup`, `deliver` y `not_delivered`; `POST …/location` con la ubicación
  (cuerpo, nunca la URL) solo con el reparto en curso. Un 404 muestra el mensaje
  del backend (enlace reasignado, liberado, entregado o cancelado).
- «Recogí el pedido» requiere `paymentConfirmed` y cocina terminada. Sin
  confirmación, incluso si falta el campo, permanece deshabilitado con el motivo
  visible; `payment_pending` explica que debe esperar a caja. El backend valida
  nuevamente bajo bloqueo.
- Pedidos: `canCancelOrder` oculta «Cancelar» en un delivery con central asignada
  (`deliveryDispatchStatus` `accepted`, `picked_up` o `delivered`) que está listo
  o en camino; el backend responde `delivery_in_progress_not_cancellable`. Sin
  despacho o con delivery propio la regla no cambia.
- Campana: `delivery_pickup_delayed` ya no se genera (2026-11-23): la recogida
  demorada la siguen la central y Fudia. El mapeo (Pedidos, `peach`, `clock`)
  queda para avisos antiguos.

## Tarifas de envío

`DeliveryFeesPanel` (solo Plataforma, pestaña Delivery › Tarifas de envío) usa la
clave `["delivery-fees"]` con `GET concierge-settings/delivery-fees` y guarda
con `PUT concierge-settings/delivery-fees` (el proxy `/api/admin` reenvía `PUT`).
El borrador de filas es estado local; `deliveryFeeErrors` valida límites
(0.01–50 km, costo 0–999, dos decimales, sin límites repetidos) y
`deliveryFeesPayload` envía `{tiers:[{maxDistanceKm,fee}]}` numérico y ordenado.
El backend vuelve a validar y es la autoridad. Al guardar se reemplaza la caché
con la respuesta, sin otra consulta. Las tarifas aplican al local activo.

## Delivery Fudia

El catálogo remoto `["geographic-areas",parentCode]` pertenece a Locales y
Primer local. El distrito conserva su función de dirección. Centrales solo
registra nombre, teléfono y estado: no envía `coverageCodes`. Los antiguos
campos de cobertura del API son históricos y no restringen el reparto.
Todas las centrales activas reciben ofertas simultáneas; la primera aceptación
gana bajo bloqueo del backend. El orden solo organiza el listado. Las empresas
no crean, seleccionan ni modifican centrales. Desplegar el backend sin filtro
de distritos antes de este frontend.

`src/modules/delivery` publica tipos, API y componentes. Todo pasa por el proxy
`/api/admin` o `/api/platform`:

- **Delivery (`/delivery?tab=`):** `deliveryTabFrom` valida la pestaña contra
  las visibles y cae en `providers`. No tiene una lista duplicada de pedidos.
  `?tab=orders` redirige en servidor a Pedidos; cambiar entre las demás pestañas
  actualiza la URL con `history.replaceState`.
  - Proveedores: clave `["delivery-providers"]` con `GET delivery/partners`
    (`{enabled,districtName,items:[{name,whatsappPhone}]}`), solo lectura. Si la
    sesión es de Plataforma se muestra `DeliveryPartnersAdmin`.
  - Entregas fallidas: clave `["delivery-failed"]` con `GET delivery/failed-deliveries`.
- **Centrales (Plataforma, en Delivery › Proveedores):**
  - Clave `["platform-delivery-partners"]`, con `GET|POST /platform/delivery-partners`
    y `PATCH /platform/delivery-partners/{id}`.
  - Desactivar reenvía nombre y WhatsApp con `active:false`.
  - Subir o bajar envía el orden completo a `PUT /platform/delivery-partners/order`
    y reemplaza la caché con la respuesta. Ante un error, recarga la lista.
- **Empresa (Plataforma):** clave `["platform-organization-delivery",organizationId]`
  (`GET|PUT /platform/organizations/{id}/delivery`). El proxy de plataforma
  reenvía `PUT`.
- **Local:** solo usa `["delivery-link",locationId]`
  (`GET|POST locations/{id}/delivery-link`). Generar o regenerar el enlace
  reemplaza la caché con la respuesta.
- **Pedido › Reparto:** `["delivery-dispatch",order.id,order.status]` consulta
  `GET orders/{id}/delivery-dispatch`, cada 10 s mientras el pedido no esté
  cerrado. Incluye central, teléfono, motorizado, fechas, alerta e incidencia
  sin descargar la lista del local. Solo `404 delivery_dispatch_not_found`
  representa ausencia de despacho; el resto conserva el error explícito.
  - Usar delivery propio está en `OrderDispatchActions`, dentro de la fila de
    Pedidos, solo con despacho `searching` o `unassigned`, y llama `POST own`.
    Los reintentos son automáticos (2026-11-23); `POST retry` es solo de
    Plataforma y el frontend no lo usa. El detalle
    solo presenta seguimiento. La fila usa `deliveryDispatchStatus` del listado
    sin pedir el despacho por cada registro; el listado se refresca cada 10 s.
    Tras la operación se invalidan despacho, detalle, lista,
    POS, ventas, dashboard y avisos. Esto actualiza también el total y saldo al
    devolver el costo de envío al restaurante.
  - Se bloquean dobles acciones durante la mutación y acciones en pedidos
    cerrados, con entrega fallida o sin `orders.manage`. El backend conserva
    la autorización y todas las transiciones, incluidos conflictos por pagos.

El avance de Delivery Fudia pertenece al motorizado: Caja no ofrece «En camino»
ni «Entregar», tampoco en «Sin central». Mientras ninguna central acepta,
puede confirmar el cambio a delivery propio; el backend rechaza el avance manual
mientras el despacho siga en Delivery Fudia.

## Tope mensual de Fudia Concierge (solo Plataforma)

`platform-api` es el único consumidor de `/v1/platform/concierge-usage*` y del
campo `maxConciergeConversations` (`PlatformSubscriptionPlan`); el plan de empresa
y `getCurrentOrganizationSubscription` no lo reciben. Claves de caché:
`["platform-concierge-settings"]` (modo y porcentaje global),
`["platform-concierge-usage",ids]` (uso del mes de la página visible de Empresas,
consultado después de cargarla, máximo 100 ids; `summary` cuenta toda la cartera) y
`["platform-concierge-usage-detail",id]` (detalle, tokens, historial). Guardar la
configuración reemplaza su caché e invalida uso y detalles; guardar la excepción
de tope (`PATCH {limitSource,maxConversations}`, número solo con tope propio)
reemplaza el detalle e invalida el listado; guardar un plan invalida ambos. Los
topes vienen siempre del API y los números/meses usan `regional-format`.


## Caja de cobro del administrador

POS usa las capacidades del API `pos/access`, no infiere la elección a partir de
`cash.manage`. Para administrador, una caja abierta se selecciona automáticamente;
varias muestran un selector en el formulario de cobro y ninguna impide registrar.
La elección se limita a empresa/local/usuario de la consulta, se descarta al cerrar
el formulario y se revalida si cambian las opciones. Solo el cobro administrativo
envía `shiftId`. Cajeros y colaboradores conservan el turno asignado. El cobro
identifica al actor y no cambia al abridor. Devoluciones usan `assignedShift`,
sin heredar la elección administrativa de caja.

## Calendario de reservas (2026-12-07)

Reservas usa una única vista de calendario, sin consultar ni montar una lista.
Llama `GET /api/admin/reservations?view=calendar&from=YYYY-MM-DD&to=YYYY-MM-DD`
con `q` y `status` opcionales. `to` es exclusivo y el rango máximo es de 42 días
del local. La respuesta conserva `ReservationList` y sus valores por defecto,
pero trae el período completo sin paginación. Las reservas que cruzan medianoche
aparecen en cada día correspondiente; el intervalo es semiabierto.

La clave incluye empresa, local, vista, búsqueda, estado y rango. La búsqueda
se agrupa 300 ms. `meta.live` escucha `reservations`, con `liveThrottle: 1000`
y `poll: 30000`; la política compartida evita consultar con la pestaña oculta.
Cambiar el día seleccionado en Mes usa el lote ya cargado. El detalle y las
mutaciones reutilizan los componentes existentes; no hay consultas por reserva
o celda. El catálogo de mesas solo se activa en los diálogos que lo requieren.

Día y Semana dibujan las 24 horas en memoria, sin consultas por horario. En móvil,
el selector de día semanal también reutiliza el período cargado. Pulsar una franja
futura precarga `date` y `time`; si la hora vence antes del clic, no se abre un
formulario con la hora vacía. En Mes primero se elige el día y después una hora.

`Reservation.canEdit` refleja la regla de estado/horario del backend. La UI exige
además gestión y revalida su reloj al ofrecer Editar; si falta el campo, consulta
solamente. PATCH vuelve a validar bajo bloqueo y la escritura impide modificar
una reserva cuyo inicio original ya llegó. Hora y fecha elegidas se convierten
con la zona IANA del local tanto en Zod como en el envío y la edición.

## Campana de avisos del personal

`modules/notifications` es un slice independiente: `NotificationBell` hace su
propia consulta (`useNotices`) y el shell solo lo monta en la barra superior,
antes del selector de local, y le pasa `canOpen` para saber qué pantallas puede
abrir el usuario. La consulta `GET /api/admin/notices` (BFF → `/v1/admin/notices`)
usa la clave `["staff-notices", empresa, local, usuario]`, se refresca cada 15 s,
al recuperar foco si la respuesta tiene más de 10 s y siempre al abrir la campana, y solo se activa con `tables.read` o
`cash.manage`; sin esos permisos la campana no se muestra. El backend decide qué
avisos ve cada rol y devuelve los textos redactados: el panel no arma mensajes
ni filtra por rol.

El backend solo devuelve avisos pendientes: cuando el pedido se atiende (comanda
lista entregada, cuenta pagada, pedido nuevo cuya comanda ya está lista o ya fue
entregado, o pedido cancelado) el aviso desaparece de la lista y del contador en
la siguiente consulta (las mutaciones de Salón, Pedidos, Cocina y POS invalidan
`["staff-notices"]` para actualizarla al instante). Abrir un aviso no lo quita:
si no se atendió, sigue visible como leído.

El aviso `pay_detected` trae `payNotificationId`. Con Caja permitida, la campana
no navega: monta `PayNotificationOpener` (de `modules/payment-devices`), que lee
el pago con `GET /api/admin/pay-notifications/{id}` (clave
`["pay-notification", id]`, sin caché) y abre «Asociar pago a pedido»; al asociar
invalida `["staff-notices"]`. Sin id, el aviso lleva a `/cash?tab=payments`.

«Cuenta anterior sin cerrar» (`stale_account`, icono `clock`, tono `peach`) llega
cuando alguien escanea el QR de una mesa cuya cuenta lleva más de 3 h sin pedidos;
abre la mesa en Salón (o el cobro en POS) y sale de la lista al cobrarla,
cancelarla o agregar productos.

Abrir un aviso lo marca como leído al instante (actualización optimista con
reversión si falla) y navega a la primera pantalla permitida para su tipo:
pedidos y llamados de mesa → Salón; ventas por mostrador, delivery y recojo →
Pedidos (su detalle tiene «Enviar comanda», porque el pedido del bot espera a caja)
o Cobros; cuenta pedida → Cobros o Salón; comanda lista → Salón si
tiene mesa y Pedidos si no. Si el aviso trae `orderId`, Salón y Pedidos abren
directamente el detalle de ese pedido (`?orderId=`), listo para actuar (por
ejemplo, el mozo pulsa «Confirmar entrega»); en Cobros solo la cuenta
pedida abre el cobro del pedido. `useOrderDeepLink` consume el parámetro al
abrir el detalle y devuelve la URL a la pantalla, así el mismo aviso puede
reabrirlo. Las acciones del detalle siguen sujetas a los permisos de siempre.
Los avisos que aparecen entre dos lecturas del feed (`freshNotices`) se
anuncian por `aria-live` y, con la campana cerrada, se muestran como aviso
emergente (portal a `body`, porque la topbar atraparía el `position:fixed`).
Tocarlo hace lo mismo que elegirlo en la lista: lo marca como leído y abre su detalle.
«Marcar como leídos» aplica a todos los visibles del
usuario. La lista tiene skeleton, error con Reintentar y estado vacío; un aviso
nuevo se anuncia por `aria-live` sin robar el foco.

Con Firestore, marcar uno o todos como leídos actualiza conjuntamente Query y
el DTO en memoria de `/api/admin/notices`. La invalidación posterior puede
reutilizar ese DTO sin restaurar el contador anterior ni hacer otra petición.
La actualización local conserva la versión y la fecha de recepción remotas.
Si falla la escritura, la reversión solo restaura su propia copia; nunca pisa
otro leído, un aviso recién llegado o una sesión nueva. Se invalida entonces
el DTO para reconciliar una vez por HTTP con el estado del servidor.

## Claves de intento y diario de escrituras pendientes

Cada escritura crítica envía `Idempotency-Key` (`src/shared/api/idempotency.ts`).
Los diálogos crean la clave al abrirse; las acciones de un clic sobre un
registro (enviar a cocina, cambiar o cancelar estado, cerrar cuenta, cobrar y
devolver garantía, anular gasto, aprobar orden de compra, reintentar
comprobante) la piden a `useIntentKeys` con la acción y el id del registro: nace
con el primer clic, sobrevive a los reintentos de ese intento y rota al
confirmarse. La entrega de propinas repite en la cabecera su `requestKey`.

`authenticatedFetch` y `platformFetch` mantienen un diario en `sessionStorage`
con una entrada por método + ruta (con el id del recurso) + huella del cuerpo:
intentos independientes, como el envío de otro pedido o el cobro de otra
cuenta, no se reemplazan. Solo un resultado incierto conserva la entrada (error
de red, timeout o abort, 5xx o 408); una respuesta definitiva, 2xx o 4xx, la
libera y el siguiente intento usa clave nueva. Las entradas vencen a los 15
minutos y se podan al leer. Caso residual aceptado: un segundo cobro parcial
legítimo idéntico (misma cuenta, monto y medio) dentro de esos 15 minutos tras
un primer intento incierto reutiliza la clave y recibe repetido el resultado
del primero; para registrarlo se cambia el monto, o se recarga tras confirmar en
la cuenta que el primero quedó registrado. Pruebas:
`tests/idempotency-pending.test.mjs`.

## Carta y repartidor: consultas mínimas (2026-12-05)

La carta pública se habilita al abrir «Carta». Conserva caché y fotos al cerrar;
enviar mensajes no la invalida. Después de la primera carga, un canal por QR
marca cambios reales de catálogo/disponibilidad, agrupados con `liveThrottle`
de cinco segundos. Con la carta cerrada o pestaña oculta no hay relecturas.
`useQueryEvents` comparte el comportamiento con el repartidor: conectar omite
datos recientes, volver relee una vez y los eventos no cancelan lecturas en curso.
El repartidor usa un canal autorizado por su enlace y un respaldo de sesenta
segundos (cinco sin canal); los errores definitivos paran las consultas y el GPS.
Las alertas sonoras de la central y caja se mantienen.
Requiere backend actualizado y migración 000179; detalle operativo en
`foods-backend/docs/23_QUERY_LOAD.md`.

## Reservas del chat y preferencia del local (2026-12-06)

El estado existente contiene reservationPreview, derivado del borrador de Concierge sin otra consulta. La acción confirm_reservation lleva confirmation_ref; cada mensaje puede traer reservation con el recibo real, que sobrevive a recargas. No se parsea texto ni se añade polling. Location y LocationDraft incorporan reservationAutoConfirm; saveLocation lo envía en el mismo PUT/POST y los clientes anteriores pueden omitirlo sin borrar la política.

## Cobro completo y por productos (2026-12-07)

El detalle de POS trae `payableItems`, `itemPaymentIssue`, `hasItemPayments` y
snapshots de los productos de cada pago. Selección y cantidades cambian solo
estado local; no consultan el API. `createPayment` envía únicamente identificador
de línea y cantidad. El backend recalcula importes y valida disponibilidad bajo
bloqueo. Ante un rechazo se relee el detalle para actualizar cantidades.
Cada pago entrega su documento fiscal; los tickets/notas usan su `paymentId`.
Después de un pago por productos, cobrar todo el saldo asigna automáticamente
el resto. No se reconstruyen asignaciones para pagos antiguos por monto.

Un cambio remoto del saldo conserva el formulario de cobro y sus valores,
avisa del cambio y recalcula los límites con el saldo vigente. La clave del
formulario es el ID del pedido; no incluye el importe pagado ni pendiente.

Corrección del 2026-12-12: la apertura espera la lectura actual del pedido,
incluso con caché; una relectura posterior en segundo plano no sustituye el
formulario por el skeleton ni reinicia su borrador. Firestore continúa sin
polling HTTP, conectado o desconectado.

El selector agrupa líneas de distintas rondas cuando coinciden producto,
tipo, nombre, precio, nota, componentes del combo y modificadores. La cantidad
inicial es todo lo pendiente del grupo; se puede reducir para otro comensal.
La selección se distribuye entre los IDs originales con cantidades pendientes,
respetando el redondeo incremental de cada línea. Sin detalle suficiente no se
agrupa solo por nombre. Un cambio externo que deja una selección por encima de
lo disponible conserva el borrador, muestra el error y bloquea el envío hasta
corregirla.

## Transporte de eventos (2026-12-10)

La migración a Cloud Tasks y Firestore sustituye el worker continuo de Concierge
y distribuye DTO completos por fuente autorizada. Las escrituras siguen en el
backend; PostgreSQL y Redis permanecen en la VM. Las descripciones anteriores de
Las referencias Redis/SSE son históricas; no hay respaldo SSE. Configuración, corte,
recuperación y evidencia real de activación: [runtime de eventos](../../foods-infrastructure/docs/15_EVENT_RUNTIME.md).

### Agregar consumo y volver al detalle (2026-12-11)

En Pedidos y Salón, «Agregar productos» abre Comanda. Al confirmar «Agregar y
enviar a cocina», `cacheConfirmedOrder` usa el pedido completo devuelto por el
backend para actualizar tanto TanStack Query (`["order", id]`) como el DTO en
memoria de esa fuente. Cancela primero cualquier lectura anterior del mismo
detalle para que su resultado no reponga los productos viejos. Después cierra
Comanda y abre el detalle actualizado, con productos, preparaciones y total.

La invalidación de las vistas relacionadas se mantiene; las relecturas desde
memoria ya reciben el pedido confirmado, sin esperar su publicación por Firestore
ni hacer otro GET del detalle. Firestore sigue incorporando cambios posteriores.
Salón no abre un aviso de éxito al agregar consumo, porque reemplazaría el detalle
al que se debe volver. Se eliminan sus invalidaciones duplicadas del plano y pedido.

### Regla de sincronización de modales (2026-12-11)

Las escrituras se confirman en la API. `cacheConfirmedQuery` cancela lecturas
anteriores y actualiza conjuntamente Query y el DTO en memoria cuando el API
devuelve el recurso completo. `refreshQueriesAfterWrite` marca las otras fuentes
como pendientes de lectura y refresca una sola vez cada consulta activa, aunque
sus prefijos se solapen. Si el API devuelve un resultado parcial, también se
relee el detalle. Las fuentes confirmadas se excluyen de esa relectura. Los
resultados HTTP iniciados antes de la escritura no pueden reponer la copia vieja.
Con pestaña oculta solo se marca; al volver se realiza la lectura pendiente.

Los detalles abiertos observan la consulta canónica por ID, con `meta.live`, en
vez de conservar la fila seleccionada como fuente definitiva. Firestore sigue
distribuyendo DTO completos autorizados para cambios posteriores, incluidos
los de otros usuarios. Reabrir un detalle con datos en memoria reactiva su
suscripción inmediatamente, sin esperar el sondeo.

Aplicado a Pedidos/Salón (consumo, cierre, traslado y transiciones), POS
(cobros/devoluciones), Ventas, Caja (detalle, equipo, operaciones y cierre),
Clientes, pagos detectados Yape/Plin y Compras (orden, recepción y devolución).
Los formularios conservan el borrador, muestran un aviso si cambia su referencia
y validan saldo/cantidades actuales. Las recepciones y clientes en edición
mantienen su consulta abierta, sin repetir el GET al cargar el formulario.
Los cierres/reportes de caja agrupan avisos a 5 s y Clientes a 1 s.

Cocina y Barra aplican también esta regla al iniciar/marcar lista una comanda
y al confirmar platos. Sus PATCH responden `204`, por lo que se descarta el
DTO anterior y se realiza una lectura autoritativa por consulta activa mediante
`refreshQueriesAfterWrite`. La tarjeta no espera la publicación Firestore para
cambiar de carril. Con varios platos guardándose, solo el último refresca el
tablero para no pisar los demás cambios optimistas. Una transición de comanda
fallida conserva el estado anterior y muestra el error.

Clientes requiere la migración backend `000186_customer_live_changes`: publica
los cambios de cliente, dirección y consentimiento a nivel de empresa. Cada
fuente se reconstruye por la ruta API autorizada del suscriptor. Desplegar el
backend con esta migración antes de habilitar la actualización en vivo de Clientes.

### Firestore sin polling de datos (2026-12-11)

**Actualización 2026-12-12:** el frontend utiliza exclusivamente Firestore.
`live-channel` ya no importa ni abre SSE, y `liveRefetchInterval` devuelve
siempre `false`, también sin variable de transporte o con un valor heredado
`sse`. Las lecturas registran sus fuentes autorizadas sin depender de esa
variable. Se retiraron todas las propiedades `meta.poll` y su tipo del
contrato compartido. Chat, carta, seguimiento y motorizado
tampoco conservan intervalos alternativos. La conexión, desconexión, renovación
y reconexión no releen datos de negocio; al volver a una pestaña solo se
recupera lo invalidado. Las descripciones anteriores de respaldo SSE/30/60 s
son históricas y no corresponden al comportamiento vigente del frontend.

La carga inicial y las relecturas puntuales autorizadas tras una escritura
parcial, un rechazo que requiere saldo actual o una acción explícita siguen
por HTTP. No hay cambio automático a SSE ni polling si Firestore falla.

La política `liveRefetchInterval` devuelve `false` siempre,
conectado o desconectado. La pérdida/reconexión del canal no invalida las
pantallas ni habilita intervalos HTTP; el SDK y el canal recuperan sus
suscripciones. Los DTO recibidos siguen actualizando las consultas observadas.
Se conservan cargas iniciales, escrituras, relecturas puntuales tras respuestas
parciales y la recuperación al volver a una vista que quedó invalidada.

Se retiraron además intervalos propios de imágenes de producto, perfil del
restaurante, suscripción, documentos fiscales, dispositivos y vinculación de
pagos. Ahora declaran `meta.live`. La migración backend 000187 publica sus
cambios desde PostgreSQL para que el reemplazo no congele esas vistas. El
vencimiento del QR de pagos usa un temporizador local, sin consultar al servidor.
Chat público, carta, seguimiento y motorizado tampoco activan sus intervalos
heredados cuando usan Firestore.

La renovación técnica del token y del alcance de las suscripciones conserva
su llamada de bootstrap; no consulta los datos de negocio de las pantallas.
Los relojes visuales, reconexiones del canal y envíos GPS no son polling de
lecturas. La central de delivery y la vinculación WhatsApp también usan el
canal; las migraciones 000188–000189 autorizan sus principales privados.
Desplegar 000187–000189 en backend, Concierge y gateway compatibles, antes
de publicar el frontend. No hay respaldo SSE ni polling.


### Auditoría completa del canal (2026-12-12)

| Pantallas | Actualización vigente |
| --- | --- |
| POS/cobro, Caja, ventas, Salón, Pedidos, Cocina, reservas | DTO Firestore con meta.live y helpers de escritura; sin intervalos |
| Catálogo, disponibilidad, imágenes, combos, inventario y compras | Una consulta por fuente; DTO por tema; throttle de consultas pesadas |
| Clientes, asistencia, perfil, suscripción y contexto de sesión | DTO por ámbito autorizado; sin refetch al foco/reconectar |
| Campana y pagos detectados | Firestore con liveWhileHidden para alertas con sonido |
| Chat, carta, seguimiento y enlace del motorizado | Bootstrap JSON y Firestore; renovación sin relectura de datos |
| Central de reparto | Principal propio, fuentes panel/sesión, revocación de acceso y cambios por partner |
| Vincular WhatsApp | POST inicial registra su DTO; callbacks ordenados actualizan QR/conexión privados por Firestore |

No quedan EventSource, adaptadores SSE ni meta.poll en el código ejecutable del
frontend. Las rutas BFF de eventos rechazan respuestas que no sean JSON.
Los temporizadores restantes son relojes visuales, vencimiento local del QR,
heartbeat entre pestañas, renovación de credenciales y envío GPS autorizado;
ninguno consulta periódicamente datos de la pantalla.

Los callbacks WhatsApp usan el outbox durable del gateway y una revisión SQL
monótona. Concierge verifica la clave privada y el backend valida el payload;
el estado de mayor revisión prevalece aunque llegue antes que el POST inicial.
El formulario conserva su nombre sin guardar. Un QR vencido se oculta localmente
y permite solicitar otro mediante acción explícita.

Los cambios por horario de Salón y Asistencias tampoco consultan desde un
temporizador: backend programa su publicación por Firestore. Las escrituras
de asistencia usan el helper de respuesta parcial para una única lectura
autoritativa de cada fuente activa.

### Revisión agregada y ciclo de vida (2026-12-12)

`Order.version` ordena resultados del mismo pedido entre HTTP y Firestore;
la versión del sobre sigue ordenando la fuente. Los helpers compartidos conservan
la revisión mayor y cercan lecturas anteriores. Una comanda completa actualiza
el detalle y las filas presentes cuya pertenencia/orden/contador no cambió.
Páginas filtradas inestables y el snapshot de Salón mantienen su lectura puntual;
no se fabrican contadores ni reservas. La edición envía `expectedVersion` y
conserva su borrador ante un cambio remoto, que se avisa sin resetear el formulario.
El modal padre permanece montado, oculto e inerte mientras está abierta Comanda.
Su fondo usa `hidden` y la regla compartida `.modal-backdrop[hidden]` para que
no tape la tarea completa, cuya capa está por debajo de los modales. Al agregar
consumo se vuelve al detalle actualizado sin otro GET. Cerrar o descartar la
comanda vuelve al listado de Pedidos o al plano de Salón, como antes del cambio;
guardar una edición de Salón también vuelve al plano con su confirmación habitual.

El seguimiento del chat se deshabilita al terminar o no existir pedido disponible;
la conversación usa una fuente independiente. Reabrir explícitamente permite
consultar otro pedido del QR. Conectar o renovar credenciales no consulta pantallas.
Caja, Cocina, Salón y central muestran el estado del canal con el componente
compartido, distinguiendo offline, reconexión, fallo de consulta y acceso denegado.
Un bootstrap 401/403/410 detiene reintentos; no se añade una sonda HTTP de salud.
## Existencias de la comanda (2026-12-16)

Los movimientos confirmados invalidan Query y el DTO en memoria de la carta,
la disponibilidad de páginas cargadas, los productos seleccionados y los menús
y combos seleccionados. Salón, Pedidos, ajustes/transferencias, recepciones,
devoluciones y lotes usan `refreshQueriesAfterWrite`, con una lectura por fuente
activa cuando la respuesta no contiene su disponibilidad completa.

Las consultas de la carta y sus selecciones escuchan `inventory` además de
`availability` y `catalog`; los menús también escuchan `orders` por su cupo.
El backend admite como fuentes en vivo `order-combos` y `order-combo-details`.
No hay sondeos HTTP ni demoras de agrupación para estas existencias.

Al confirmar una comanda que se va a cerrar, sus consultas se marcan con el
argumento `defer` de `refreshQueriesAfterWrite`: quedan obsoletas ambas copias,
pero no empieza una lectura que se cancelaría al desmontar la carta. La siguiente
apertura obtiene una sola respuesta autoritativa. Las demás vistas activas se
actualizan al confirmar. Los eventos remotos siguen aplicando DTO desde memoria;
los valores del borrador permanecen y se validan contra los límites vigentes.

## Continuidad del canal en vivo (2026-12-16)

Un fallo transitorio al renovar el acceso técnico no cierra el cliente Firestore
existente ni cambia por sí solo el indicador a Reconectando. La renovación se
reintenta con espera progresiva de aproximadamente 1, 2, 4, 8, 16 y hasta 30 s;
los snapshots siguen determinando si el canal está conectado. Un rechazo HTTP
401/403/410 conserva el cierre definitivo y la distinción sesión/acceso.
Un cambio de principal también obliga a reemplazar el cliente.

Ante un error que termina el listener, la recuperación técnica empieza cerca de
1 s (con variación aleatoria), crece hasta 30 s si sigue fallando y vuelve a su
espera inicial tras una conexión confirmada. El evento online adelanta un
reintento pendiente; no abre otro cliente si el canal ya está sano. Desmontar
cancela temporizadores y retira ese listener. No hay polling de datos, consultas
de salud ni GET de pantalla por renovar o reconectar. La pérdida real del canal
sigue mostrando Reconectando.