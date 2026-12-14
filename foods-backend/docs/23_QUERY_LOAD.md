# Carga de consultas y avisos en vivo

## Prioridad de la campana (2026-12-14)

El despacho inicia los canales independientes en paralelo: una petición lenta
a Concierge no consume el plazo antes de encolar Firestore. El publicador
administrativo separa las señales `notices` en una tarea propia, encolada antes
que las demás. Pedido nuevo, pedido listo y llamado al mozo no esperan las
lecturas ni la paginación de informes u otras pantallas. Las demás señales
siguen agrupadas y cada tarea conserva su identidad por revisión y el ACK
condicionado; un fallo mantiene la señal durable para recuperación.

No cambia la autorización por usuario/empresa/local ni el transporte Firestore.
No requiere migración ni otra cola. La mejora necesita desplegar API y web;
las pruebas locales no certifican la latencia del entorno cloud.

Mejoras del 2026-12-05. No requieren aumentar conexiones ni recursos.

## Combos

`OrderComboDetails` y el detalle individual comparten una transacción de lectura
`REPEATABLE READ`: fecha operativa, menús/grupos/opciones/cupos, componentes
deduplicados, capacidades de receta y metadatos de fotos. El SQL del detalle
agrupa el consumo diario de todas las opciones. La cantidad de sentencias no
crece con cada combo y tampoco se truncan componentes al superar cien.
La autorización de módulos se lee una vez por fuente, sin caché entre peticiones.
Las fotos se firman después del commit, con concurrencia acotada y la caché GCS
existente. Se conservan errores, orden, cuotas, stock y alcance de empresa/local.

## Chat y repartidor

La carta se consulta al abrirla; cerrar conserva sus datos. Un mensaje o cambio
de carrito no la relee. Tras la primera carga hay un canal de avisos del catálogo
del QR: no lleva datos, agrupa cambios durante cinco segundos y marca lo
desactualizado cuando la carta está cerrada o la pestaña oculta. Reabrir relee
una vez; el respaldo es de sesenta segundos con canal y treinta sin él.

El repartidor tiene un canal por asignación autorizado con el mismo enlace que
sus lecturas HTTP. Solo recibe sus cambios y se revalida antes de notificarlos.
Una reasignación o fin del reparto cierra el canal con `expired`; una lectura
404/410/401/403 detiene el polling. No relee con la pestaña oculta. El respaldo
es de sesenta segundos con canal y cinco sin él; errores temporales, treinta.
El envío voluntario del GPS no cambia: no provoca una lectura del propio panel.
La consulta del panel agrupa sus dos proyecciones en un batch SQL.
Las alertas sonoras de centrales y caja conservan su funcionamiento.

Aplicar `000179_courier_live_notifications` antes de desplegar backend y frontend.
La migración publica el ID interno del despacho en NOTIFY, nunca el enlace
privado, y ningún identificador se reenvía en los eventos públicos. Es aditiva y
su reversión solo retira los triggers nuevos. Los eventos perdidos siguen
cubiertos por el respaldo HTTP; no se cambia la confirmación autoritativa del pedido.

## Medición

Los logs HTTP agregan `db_queries` y `db_duration_ms`, sin texto SQL, argumentos
ni credenciales. Se cuentan también sentencias de batches. El tiempo DB es la
suma de duraciones del cliente SQL (un batch se mide una vez); no equivale a CPU
del servidor y no incluye la espera previa para obtener conexión.
El endpoint operativo protegido publica además:

- `fudia_http_db_queries_total{method,route}`.
- `fudia_http_db_duration_seconds_total{method,route}`.

Se combinan con `fudia_http_requests_total`, el histograma HTTP y las métricas
existentes de ocupación/espera del pool. Usar plantillas de ruta, nunca tokens,
URLs completas ni etiquetas por restaurante. Excluir rutas SSE al comparar
latencia de peticiones: permanecen abiertas por diseño.

Para investigar SQL costoso en Cloud SQL, el operador puede evaluar
`pg_stat_statements`/Query Insights en el entorno y su versión. Revisar primero
si la extensión está disponible y precargada, si habilitarla exige reinicio y
quién puede ver sus textos. No instalar extensiones, reiniciar ni modificar la
configuración de la base del negocio desde las migraciones de esta mejora.

## Verificación

`TestOrderComboDetailsMatchSingleCombos` compara resultados y cuenta SQL real
para uno y dos menús; `TestComboDetailsShareAllReadsAndReleaseTransactionBeforeSigning`
comprueba 120 componentes compartidos y firma fuera de la transacción.
Las regresiones de cupos, recetas y stock se ejecutan con PostgreSQL desechable.
Los tests del canal verifican alcance por enlace y revocación; los del hook
verifican conexión sin recarga duplicada, pestaña oculta y agrupación de avisos.

Resultado local: ocho sentencias SQL, incluyendo BEGIN/COMMIT, tanto para uno
como para dos combos. Suite Go completa con PostgreSQL 16 desechable, arquitectura,
vet y builds de API/migrador correctos. Frontend: 953 pruebas, typecheck y build
correctos; lint sin errores, con cinco advertencias preexistentes. El fixture de
usuarios de capacidad genera ahora su correo único en PostgreSQL para evitar
colisiones de la resolución del reloj de Windows.

`node tests/helpers/query-load-browser.mjs` desde `foods-admin-web` comprueba
tráfico HTTP de componentes reales en Chromium a 390 px con APIs ilustrativas
locales. Verifica cero lecturas iniciales de carta, una al abrir, ninguna por
agregar al carrito, pausa oculta, una lectura al volver, respaldo moderado del
repartidor y cierre de su canal/consultas al invalidar el enlace. Guarda red y
capturas en `.cache/query-load-browser`. No sustituye una prueba de carga ni
mide la latencia del entorno desplegado. No se desplegó ni se modificó la base
del negocio; `pg_stat_statements` permanece como decisión del operador.

## Transporte de eventos (2026-12-10)

La migración a Cloud Tasks y Firestore sustituye el worker continuo de Concierge
y distribuye DTO completos por fuente autorizada. Las escrituras siguen en el
backend; PostgreSQL y Redis permanecen en la VM. Las descripciones anteriores de
Las referencias Redis/SSE son históricas; no hay respaldo SSE. Configuración, corte,
recuperación y evidencia real de activación: [runtime de eventos](../../foods-infrastructure/docs/15_EVENT_RUNTIME.md).

## Modales sincronizados (2026-12-11)

`customers` depende de los temas `customers`, `orders` y `payments`, por sus
datos y métricas comerciales; la migración 000186 publica cambios de clientes,
direcciones y consentimientos a nivel de empresa, después del commit. Se
conserva el aislamiento por empresa y la reconstrucción por API autorizada.
`cash-users` y `cash-expense-categories` declaran los temas `cash`/`access`.
El productor agrupa Clientes a 1 s y reportes/propinas de caja a 5 s, igual que
el consumidor, evitando una reconstrucción por cada fila modificada.
Las escrituras propias actualizan el DTO completo o fuerzan una única lectura
si la respuesta es parcial; no dependen del siguiente aviso para ver el cambio.

Agregar consumo, editar la comanda, enviar lo guardado a cocina y cambiar el
estado (incluida la cancelación) devuelven el pedido completo leído dentro de
la transacción mediante el mismo batch de `Detail` y guardado para el reintento
idempotente. Incluye productos, selecciones, modificadores, preparación,
versión, cantidades, importes cobrados/pendientes y referencias de pago.
Después del commit no vuelve a consultar
el detalle: la primera respuesta y sus reintentos conservan la misma instantánea.
El frontend actualiza el detalle desde esa respuesta, sin otro GET ni esperar
la publicación Firestore.

En la ruta de agregar consumo, inventario consulta los módulos activos una sola
vez dentro de la transacción, compartiendo esa decisión entre consumo por
cantidad, recetas y captura de costos. No se comparte entre transacciones,
empresas, locales o usuarios, y los errores no se guardan. La nueva comanda
inserta secuencia e identificador de reintento en una sola sentencia, bajo el
bloqueo del pedido.

`TestAppendConsumptionQueryBudget` usa PostgreSQL desechable y el adaptador real
de suscripciones de producción. Para un producto preparado sin control de
cantidad, con módulos de inventario/recetas activos, el envío baja de 35 a 27
sentencias y de 29 a 15 viajes al servidor; las lecturas de módulos bajan de
seis a una y las de recetas de dos a una. El bloqueo y las validaciones viajan
en un batch ordenado; la reapertura y las líneas en otro; totales, estado y
detalle canónico en otro. Se conserva el orden de bloqueos y lecturas posterior
a cada escritura. `FUDIA_LATENCY_PROFILE=1` simula 150 ms por viaje (un batch
cuenta una vez): 4,46 s antes y 2,37 s después. Es una comparación aislada, no la
latencia del restaurante. La traza real local previa registró 5,69 s, de los
cuales 5,54 s correspondían a llamadas SQL a través del túnel remoto; esa
medida incluye espera de red y no representa solo CPU de PostgreSQL.

`TestOrderWritesReturnCompleteDetail` contrasta las respuestas HTTP reales de
edición, envío, entrega y cancelación con el GET canónico sobre PostgreSQL
desechable. La entrega incluye un pago real y su referencia. Cada reintento
debe devolver exactamente la respuesta original, aunque el pedido haya cambiado
después, sin volver a ejecutar la escritura.

## Eliminación del polling en Firestore (2026-12-11)

El navegador no relee datos por intervalos ni al perder el canal Firestore.
La migración 000187 publica cambios de dispositivos, códigos de vinculación,
documentos fiscales, imágenes, perfil y suscripciones. Cada DTO sigue usando
el endpoint autorizado del observador. Los dispositivos pueden verse desde
otro local autorizado de la empresa: sus señales son de empresa y la ruta
conserva la autorización por local. Las fuentes de dispositivos agrupan 1 s.
`TestPushOnlySourcesPublishOnceAfterCommit` verifica señales durables de QR,
imágenes y perfil después del commit y la agrupación por tema.


## Cierre de SSE y principales externos (2026-12-12)

Firestore es el único transporte de pantallas. Las referencias anteriores a SSE,
polling y modo de compatibilidad son históricas. Ni la ausencia de configuración
ni una desconexión activan un transporte alternativo. Los endpoints de eventos
administrativos, chat y motorizado devuelven bootstrap JSON; el antiguo endpoint
de avisos de carta responde 410.

000188 admite operadores de centrales sin empresa/local prestados y usuarios
globales de plataforma. Las señales de reparto se agrupan por partner; cada
publicación revalida sesión, pertenencia y estado. Revocar la sesión o desactivar
la central corta el acceso antes de publicar otros DTO. Cambios del propio usuario
actualizan también contexto/perfil globales.

000189 guarda el estado efímero de vinculación WhatsApp por administrador. El
POST inicial registra la fuente GET autorizada sin lectura adicional; callbacks
privados del gateway actualizan QR/conexión con revisión monótona. La renovación
solo extiende TTL, sin avisar ni releer el estado. El bootstrap del motorizado
renueva las fuentes registradas, sin ejecutar de nuevo su vista. Concierge usa
el ámbito ya autorizado del chat y valida la capacidad en Redis al renovar.

Aplicar migraciones y desplegar API, Concierge y gateway compatibles antes del
frontend que elimina el polling externo. No habilitar SSE para recuperación.


La revisión final retiró también las relecturas por horario de Salón y
Asistencias. Salón recibe las tareas de reservas existentes. El proyector de
Asistencias programa una continuación en el próximo inicio de segmento del
DTO marks (hora del servidor), usando la misma cola durable; al llegar el
plazo revalida el acceso y publica el DTO. No programa reportes, jornadas
terminadas ni fuentes cuyo TTL ya venció.
