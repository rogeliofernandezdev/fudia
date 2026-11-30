# Seguridad

## Colaboradores de Caja

`cash.read` permite consultar únicamente los turnos que abrió la identidad
autenticada. El administrador reservado de empresa o plataforma puede consultar
todos los del local seleccionado. La búsqueda, el total y la paginación aplican
ese alcance en SQL; detalle, equipo e informe lo validan también por UUID antes
de leer movimientos o snapshots persistidos. `cash.manage`, administrar cajas,
conocer el esperado y ser colaborador no sustituyen la propiedad del turno.
El catálogo conserva solo ocupación y responsable de cajas ajenas, marcadas
con `detailsVisible=false`; no expone sus importes, notas, movimientos ni equipo.

Crear, editar, activar o desactivar cajas requiere `cash.registers.manage`
(«Administrar cajas»). `cash.manage` («Operar turnos y cobros») conserva apertura,
operación, equipo y cierre personal del turno, sin configurar el catálogo de
cajas. El rol reservado Administrador de empresa recibe el nuevo permiso por
defecto y por la migración 94 para roles existentes. Cajero, Supervisor y Gerente
no lo reciben por tener `cash.manage`, por su nombre ni por otros permisos.
Un administrador puede delegar explícitamente el permiso mediante roles.

La asignación activa en `cash_shift_users` concede una capacidad temporal de
cobro, nunca `cash.manage` ni un rol. POS permite cobros individuales y divididos
con permiso administrativo o asignación vigente al turno abierto.

Para un colaborador sin `cash.manage`, el cobro exige además una atención de
Salón cuyo `orders.waiter_id` sea el actor autenticado. Este vínculo procede del
flujo de la comanda, sin asignación manual adicional. La comprobación ocurre bajo
el bloqueo del pedido y en la transacción de cada cobro simple o dividido.
El listado y detalle temporal de POS aplican la misma propiedad; el cajero
mantiene sus permisos de cobro generales.

La capacidad temporal solo habilita su lectura operativa, medios de venta y pagos
del turno; no habilita devoluciones,
movimientos manuales, transferencias, cajas, cierres ni gestión del equipo.
Los permisos de lectura permanentes anteriores continúan independientes.
`cashCollection` del contexto permite mostrar POS temporalmente sin alterar
`permissions` ni `menuAccess`; se refresca en cliente cada 30 s y al recuperar foco.
La API valida cada solicitud y el cobro vuelve a comprobar el turno bajo bloqueo.
El endpoint `pos/access` expone solo identidad y responsable, sin saldos financieros.

Asignar exige `cash.manage`. Selector y escritura excluyen administradores
reservados/de plataforma, al actor, inactivos y usuarios sin rol activo en el
local. Los índices existentes impiden duplicados y otro turno activo en el local.
El responsable que abre un turno se incorpora por el flujo de apertura, separado
de la asignación de colaboradores; conserva sus facultades administrativas.
Ese vínculo interno permanece activo, pero el responsable se excluye del listado
y del resumen de colaboradores. Retirarlo devuelve `409 cash_shift_owner_not_removable`
bajo bloqueo del turno; también se impide en SQL. El cierre libera el vínculo
mediante su flujo habitual. No cambia cómo se autoriza la operación del cajero.
Cerrar exige además que el usuario autenticado coincida con `opened_by`.
No existe excepción para otro cajero o administrador. Se verifica bajo bloqueo
antes de guardar conteos y se repite la condición en el UPDATE de cierre.

Cobrar bloquea primero el turno y después la asignación en modo compartido;
retirar y cerrar bloquean el turno de forma exclusiva. Así pueden cobrar varios
usuarios mientras el bloqueo del pedido protege el saldo, y ningún cobro nuevo
se confirma con una asignación ya retirada o un turno cerrado. Un cobro que ya
tenía los bloqueos termina antes del retiro/cierre. El historial permanece intacto.
No cambia autenticación, cookies, tablas ni migraciones.

El catálogo de permisos y las respuestas de roles para usuarios de empresa
proyectan únicamente accesos/acciones de módulos incluidos, activos y
disponibles en su suscripción. Crear o editar un rol no permite asignar valores
fuera de ese alcance. Editar conserva asignaciones almacenadas pero ocultas de
planes anteriores. El administrador de plataforma mantiene el catálogo total.

El backend deriva usuario, organización, local y permisos de la sesión. Nunca
confía en identificadores de alcance enviados por el cliente. Se auditan
anulaciones, descuentos, ajustes, cierres y comprobantes.

La autenticación resuelve en una sola consulta (`SessionAccess`) la sesión, si
el usuario es administrador de plataforma y los permisos de sus roles activos en
el local de la sesión, con las mismas reglas que antes aplicaban por separado
`IsPlatformAdmin` y `HasPermission`. El middleware guarda ese acceso en el
contexto de la petición (`application.WithAccess`) y `Authorize` lo reutiliza
solo para el mismo usuario, empresa y local; para cualquier otro alcance, o si
no hay acceso en el contexto, vuelve a consultar. El acceso no se cachea entre
peticiones: un permiso retirado deja de valer en la siguiente.

El rol reservado `system_key='administrator'` («Administrador de empresa»)
se aplica a todos los locales activos de la misma empresa, incluidos los creados
después de su asignación. No requiere duplicar filas en `user_roles`. La regla
se usa en login, listado/cambio de local, permisos de sesión, autorización,
perfil y opciones/permisos de Caja. Los demás roles siguen limitados al local
asignado. El nombre del rol, `users.manage` o el plan contratado no convierten
un rol personalizado en administrador. Un rol inactivo o retirado no concede
acceso; tampoco se permite saltar a otra empresa ni seleccionar locales inactivos.
El administrador de empresa no obtiene privilegios de plataforma y sus módulos
siguen sujetos a la suscripción. El cambio no modifica cookies ni autenticación.

Los roles mantienen dos dimensiones independientes:

- `menu_access`: opciones y rutas administrativas que el usuario puede abrir. Una clave por
  opción del menú lateral, con su nombre, sección y orden en `MenuAccessCatalog`
  (p. ej. Control: `dashboard`, `ventas`, `comprobantes`). La migración 000111
  separó las claves que abrían varias pantallas (`dashboard` → Dashboard y Ventas,
  `facturacion` → Comprobantes, `pedidos` → Salón, `locales` → Mi restaurante,
  `fiscal` → Medios de pago) y cada rol conservó lo que ya veía.
- `ScreenActions` (`identity/domain/screen_actions.go`) declara, por clave del
  Menú, las acciones que esa pantalla valida y su etiqueta; `permission-catalog`
  las devuelve filtradas por plan en `screenActions`. Todo permiso del catálogo
  debe aparecer en alguna pantalla (`TestScreenActionsCoverTheCatalog`). Cada acción
  se muestra en la pantalla de su módulo; sus efectos secundarios en otra pantalla
  no se repiten (el saldo esperado solo aparece en Caja y turnos, aunque el
  dashboard también lo oculte). La
  migración 000112 retiró siete acciones que ninguna ruta validaba
  (`reports.read`, `audit.read`, `receipts.read`, `receipts.manage`, `fiscal.read`,
  `delivery.read`, `delivery.manage`) y completó dos requisitos que faltaban:
  Mesas y zonas → `menu.read` (zonas) y Reservas → `tables.read`.
- `permissions`: acciones de lectura o modificación autorizadas dentro de esas rutas.

Las dos dimensiones son independientes, pero una pantalla o acción no sirve sin
las acciones que su API exige. `identity/domain/role_requirements.go` define esos
requisitos (`MenuRequirements`: p. ej. Recetas → `menu.read` e `inventory.read`;
Usuarios → `users.read` y `organizations.read`; `PermissionRequirements`: p. ej.
`X.manage` → `X.read`, `orders.manage` → `menu.read`, `cash.manage` →
`orders.read`). `SaveRole` los agrega de forma transitiva al guardar, solo si el
plan los incluye; `permission-catalog` los publica filtrados por plan para que el
editor los muestre bloqueados con su motivo, y la migración 000108 completó los
roles personalizados existentes. Los roles predefinidos ya los cumplen (prueba
`TestDefaultRolesSatisfyRequirements`). Solo se agregan lecturas o acciones que la
pantalla ya necesitaba: no amplían lo que el rol puede modificar.

Los roles predeterminados se nombran por la persona que los usa (2026-11-23,
migración 000144): `accounting` es «Contador» (antes «Contabilidad») y `buyer`
es «Comprador» (antes «Compras»). La migración solo renombra los roles que
conservan el nombre original y si la empresa no tiene otro rol con el nombre
nuevo. El Contador consulta Ventas y Comprobantes en solo lectura (`orders.read`
sin `orders.manage`), además de Dashboard, Caja y turnos con Gastos, Fiscal y
moneda y Medios de pago; no toma pedidos, no cobra ni opera turnos.

Reservas las atiende el Cajero, no el Mesero (2026-11-26, migración 000147). El
Cajero (`cashier`) recibe la pantalla Reservas con `reservations.read` y
`reservations.manage`; el Mesero (`waiter`) los pierde y conserva Pedidos, Salón
y Mesas y zonas. La migración actualiza los roles predeterminados de cada
empresa, incluso si alguien los editó; los roles personalizados no cambian.

`GET /v1/admin/settings` (moneda, decimales e impuesto) solo exige sesión: todo
usuario del panel los necesita para mostrar montos. Antes exigía
`organizations.read` y los roles operativos recibían 403 con valores por defecto.

Un 403 por permiso conserva el código `forbidden` y nombra la acción que falta con
la etiqueta del editor de roles: «Tu rol no incluye el permiso «Ver inventario».
Pide a un administrador que lo agregue en Usuarios y roles.» (`forbidden` en
`identity/application/session.go`, `PermissionLabel` en el catálogo). Una acción que
no está en el catálogo conserva el texto general. El mensaje no revela datos: solo
la etiqueta pública de la acción que el usuario intentó usar.

El catálogo presenta `menu.read` como «Ver carta y productos» y `menu.manage`
como «Administrar carta y productos», coherentes con el módulo. El cambio de
etiquetas no modifica códigos, asignaciones ni validaciones de autorización.

Ocultar una opción no sustituye la autorización de sus APIs. Toda operación
continúa validando `permissions` en backend; los roles inactivos no conceden
accesos ni permisos. El Administrador de empresa conserva el catálogo explícito
de permisos y accesos definido para ese rol; `*` identifica el acceso de plataforma.

## Propiedad de la atención en mesa

`orders.manage` no permite operar una mesa asignada a otra persona. Edición y
transiciones de atención validan `orders.waiter_id` bajo bloqueo de fila, junto
al alcance de empresa/local. No existe una excepción silenciosa por permiso
amplio. La lectura autorizada se conserva; Cocina y Caja tienen flujos separados
con sus permisos y no transfieren la asignación al preparar o cobrar.

## Centrales de Delivery Fudia

El panel de la central exige la sesión de un operador (migración 000128): no
existe acceso por enlace. La sesión vive en la cookie HttpOnly
`fudia_partner_session` (12 horas, solo el SHA-256 del token en
`delivery_partner_sessions`), independiente de `foods_session`: un operador no
es usuario de ninguna empresa ni obtiene permisos del restaurante. La central se
deriva siempre de la sesión y cada oferta se vuelve a comprobar contra ella.

Plataforma crea operadores con una contraseña temporal que se devuelve una sola
vez y que el operador debe cambiar antes de operar el panel. Cinco intentos
fallidos seguidos bloquean el acceso 15 minutos; restablecer la contraseña quita
el bloqueo y cierra sus sesiones, igual que desactivarlo. El enlace del
motorizado sigue siendo público porque vale para un solo reparto y deja de
funcionar al entregar, liberar, registrar la entrega fallida o cambiar de
motorizado. Las sesiones vencidas o revocadas hace más de 30 días se borran
desde el barrido de la API. Detalle en `15_DELIVERY_GEOGRAPHY.md`.

## Autenticación de servicio Concierge → backend

Las llamadas de Fudia Concierge a `/v1/integrations/concierge/*` ya no envían
la clave compartida como credencial portadora: firman cada intento con
HMAC-SHA256 (`platform/servicesign`) sobre el método, el request-target tal
como se envía (path y query), un timestamp unix, un nonce y el SHA-256 del
cuerpo. El backend acepta una ventana de ±5 minutos y cada firma una sola vez:
`service_request_signatures` (migración 000173) guarda solo el hash de la firma
compartido por todas las réplicas, así que una repetición contra otra réplica
responde 401 `concierge_request_replayed`. Los reintentos del cliente generan
nonce y timestamp nuevos. La clave (`FUDIA_CONCIERGE_API_KEY`) sigue siendo el
secreto compartido, vive en Secret Manager y nunca viaja; la cabecera estática
`X-Fudia-Concierge-Key` solo se acepta durante el rollout con
`FUDIA_CONCIERGE_LEGACY_AUTH=true` y comparación en tiempo constante. El
preflight de Concierge firma su comprobación con un QR inexistente, sin efectos
de negocio. Prueba de rutas reales y réplicas:
`concierge_signature_integration_test.go`.

## Límites de borde, cuerpo y archivos servidos

Antes de enrutar, `hardenRequests` aplica a las rutas públicas, de integración
y de emparejamiento móvil un presupuesto por minuto por IP de cliente y por
token de capacidad (SHA-256 del token, nunca el token en claro), con 429,
`Retry-After` y limpieza acotada; la IP de cliente se toma del salto de proxy
de confianza configurado con `FUDIA_TRUSTED_PROXY_HOPS`, no de cabeceras que el
cliente controla. Las rutas con sesión se limitan por identidad después de
autenticar, con pre-agregación por lotes (`platform/ratelimit`) que conserva la
garantía entre réplicas. Todo cuerpo JSON se limita a 1 MiB (configurable con
`FUDIA_MAX_BODY_BYTES`) respondiendo 413 antes de decodificar; las rutas de
subida de foto conservan su propio tope (6 MiB por defecto) en streaming.
`/uploads` sirve archivos individuales con `X-Content-Type-Options: nosniff`
y responde 404 a directorios: no existe listado. El scrape operativo acepta
`X-Fudia-Operations-Key` o `Authorization: Bearer` en tiempo constante.
