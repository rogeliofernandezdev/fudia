# Integraciones externas de Fudia

## Auditoría de la rama

La rama de Fudia es `fudia-warigoo` y su directorio de trabajo es `C:\rep\foods`. El cambio inicial de esta rama es `130122bb`. Se conservan las modificaciones locales de proveedores reutilizables y el arreglo del diálogo de conexión.

| Área | Implementación encontrada | Brecha |
| --- | --- | --- |
| Empresas externas y locales | Terceros clasificados como Delivery, permisos y alcance de organización y local. Migraciones 000204 y 000205 para conexiones, publicaciones y proveedores. | Control y validación de la conexión por local, evidencias y diagnóstico. |
| WariGoo | El branch de WariGoo contiene emisión de código, `POST /connections/confirm`, `POST /catalog/publications` y confirmación a Fudia. El código vincula un negocio aprobado y el identificador Fudia es estable. | Descubrimiento de capacidades, stock versionado, pedidos y estados. La rama inspeccionada carece de esas rutas. |
| Carta y precios | El catálogo de Fudia calcula disponibilidad, porciones, inventario, horarios, combos y modificadores. Una publicación envía el precio actual del producto en Fudia y cada cambio de `products.price` encola la sincronización de precio para las publicaciones confirmadas. | La publicación v1 admite platos simples y una instantánea inicial. Los modificadores y combos requieren una operación contractual propia. |
| Inventario y Kardex | `product_availability`, `stock_balances` y movimientos existentes preservan cantidad, porciones y fecha operativa. | Generar una intención transaccional para sincronizar los platos vinculados y proteger la entrega fuera de orden. |
| Pedidos y caja | El módulo Orders aplica validación, cambios de estado, inventario y preparación. La entrada de Concierge toma precios del catálogo local y confirma al crear. | Una entrada externa necesita conservar la economía pactada y pasar por aprobación. Reusar el registro de Concierge con precios recalculados perdería esa información. |
| Asíncrono | `async_signals` y Cloud Tasks ya dan salida a publicaciones y otras proyecciones. Firestore informa al panel de cambios autorizados. | Aislar trabajo por destino, persistir los intentos y distinguir una entrega de una confirmación. |
| Seguridad | Permisos administrativos y por local, clave de cifrado versionada para credenciales, HTTP saliente con resolución restringida y redirecciones bloqueadas. | Separar credenciales y permisos de las operaciones nuevas, limitar tamaños y conservar evidencia sin guardar respuestas externas crudas. |
| Frontend | Delivery de plataforma administra proveedores. Empresas externas permite conectar con código y el catálogo muestra el estado por proveedor. | Probar la conexión, ver salud y activar o pausar desde el local sin configurar rutas. |

## Fases y decisiones

1. Conservar las rutas, datos y contratos de catálogo de WariGoo. Extender el módulo existente de Delivery Catalog como frontera. Los módulos de caja, inventario y ventas usan sus modelos actuales.
2. Definir un contrato público OpenAPI 3.1 versionado, con direcciones, autenticación, ejemplos y garantías por operación. Identificar explícitamente la diferencia entre capacidad declarada, flujo probado con datos controlados y homologación con el proveedor.
3. Probar y administrar cada conexión desde Fudia. Guardar resultados resumidos asociados a la revisión de la configuración que se usó para comprobarla.
4. Usar el outbox actual para publicar cambios versionados de stock. Calcular disponibilidad con las reglas de carta y enviar las tareas por conexión y plato.
5. Normalizar pedidos externos en registros propios con importes exactos e idempotencia por comercio y pedido. La aceptación debe pasar por las invariantes de Orders y caja. Una confirmación HTTP del proveedor y una liquidación son hechos distintos.
6. Implementar adaptadores acotados a lo documentado y comprobarlos con fixtures. Cada API comercial requiere acceso y pruebas de homologación para habilitarse en un restaurante.

## Fuentes para los adaptadores

- WariGoo. Código de `src/modules/fudia-integration` en su rama `fudia-warigoo`. La compatibilidad de catálogo se valida contra los DTO de vinculación, publicación y confirmación. El acceso al ambiente real se valida aparte.
- PedidosYa. La integración POS de restaurantes y el API de picking de tiendas corresponden a productos distintos. La guía de POS documenta alta, ambientes, plugin, autenticación y rutas del middleware. [Guía POS de PedidosYa](https://integrar.pedidosya.com/es/documentation/) · [Middleware oficial de Delivery Hero](https://integration-middleware.stg.restaurant-partners.com/apidocs/pos-middleware-api) · [Plugin POS oficial](https://integration-middleware.stg.restaurant-partners.com/apidocs/pos-plugin-api).
- Rappi. La documentación de restaurantes describe credenciales de aliado, API por país y sandbox. La disponibilidad binaria, el stock, los pedidos y finanzas tienen operaciones distintas. [Inicio de integraciones](https://dev-portal.rappi.com/es/api-reference/) · [Autenticación oficial](https://dev-portal.rappi.com/en/authentication-process/) · [Referencia de API](https://dev-portal.rappi.com/api/).

## Configuración y operación

1. En el entorno autorizado de Fudia, aplica las migraciones `000204–000215`. El secreto general de cifrado se administra con `FUDIA_DELIVERY_CATALOG_MASTER_KEY`. Las credenciales de plataforma se guardan cifradas. Los tokens de cada local se pueden sustituir sin despliegue.
2. En **Delivery → Integraciones de catálogo**, registra y activa el proveedor. La prueba de conexión consulta su URL vigente en HTTPS. Una respuesta sin contrato válido demuestra conectividad. Una respuesta válida declara compatibilidad. La homologación funcional es una prueba separada.
3. En WariGoo, abre **Negocios → Integración con Fudia**, genera el código de vinculación y el token de WariGoo, y copia el path principal de WariGoo. En el local de Fudia crea o selecciona una empresa externa con clasificación Delivery. En **Conectar delivery** elige el proveedor e ingresa el código, su path principal y su token. Fudia utiliza estas credenciales desde la vinculación y guarda el token cifrado junto a la conexión.
4. En **Administrar integración → Credenciales** genera el token exclusivo de Fudia y entrégalo al proveedor. En WariGoo actualiza la integración del negocio, configura el path principal de Fudia y ese token, activa el envío de pedidos y prueba la conexión. El token generado por cada sistema autentica las llamadas que recibe para esa conexión. Cada sistema cifra el token que recibió y guarda mediante huella el que emitió. Los paths pertenecen a los orígenes HTTPS registrados para cada plataforma.
5. Publica platos simples desde **Carta y productos**. En **Publicar en delivery**, selecciona una o varias conexiones activas del local. La API consulta diez platos por página, con los estados y precios de canal de todos los destinos en la misma lectura. La búsqueda, la categoría y el estado de publicación filtran en PostgreSQL; al desplazarse se carga la siguiente página. La selección múltiple actúa sobre los platos cargados y conserva las selecciones individuales y precios editados al cambiar los filtros. Cada plato se prellena con el precio de Fudia y admite un precio propio por empresa de delivery (validado contra el incremento del proveedor). Fudia envía un lote por conexión (hasta 200 platos por petición) para publicaciones nuevas y un lote independiente (`PUT .../publications/prices`) para actualizar precios de platos ya publicados cuando el proveedor declara `catalog.price`. Los precios de delivery son independientes del precio de salón en Fudia y también pueden editarse directamente dentro de **Editar producto** cuando el plato ya está publicado. La disponibilidad continúa sincronizándose automáticamente (`inventory.availability`), mientras que nombre y descripción comercial permanecen independientes en cada base de datos tras la publicación inicial. El estado cambia mediante la confirmación autenticada del proveedor.
6. La sincronización de stock se activa por conexión cuando el proveedor declara `inventory.availability`, confirma la identidad del local y Fudia dispone de `DELIVERY_CATALOG_TASKS_QUEUE`. La activación genera una primera instantánea de los platos publicados. La cola usa una tarea por publicación y versión. Las ventas, cambios de porciones, saldos, existencias de ingredientes y lotes generan eventos posteriores.
7. Los pedidos compatibles llegan directo a **Pedidos → Delivery** (identificados con su plataforma, p. ej. `vía WariGoo`) y generan un aviso con sonido en la campana de Caja. El pedido y Caja muestran solo el importe de los platos al precio publicado en la plataforma, sin costo de delivery ni desglose de comisiones (que quedan internos en Liquidaciones). Al aceptar un pedido desde el detalle, Fudia crea una orden de canal `delivery` (sin activar el despacho de centrales de Delivery Fudia), consume stock y envía a cocina con el flujo existente de Orders; el local solo prepara y marca la entrega al repartidor externo. El pedido puede rechazarse con un motivo. El proveedor también puede aprobarlo y solicitar cancelación. Después de aceptar, la cancelación está sujeta a las reglas de caja, cocina y liquidación.
8. Un administrador de plataforma puede abrir **Probar sandbox**. Rappi consulta acceso luego de autenticar. PedidosYa verifica el login POS Middleware. Ambas operaciones usan dominios documentados de prueba. El resultado evalúa solo la operación realizada.

## Datos y garantías de la versión 1

- `delivery_catalog_providers` contiene configuración cifrada y revisión. Cada rotación invalida las verificaciones de la revisión anterior.
- `delivery_catalog_connections` vincula empresa externa, organización, local y comercio, con controles de activación, sincronización y credencial exclusiva de pedidos.
- `delivery_catalog_publications` conserva el precio de canal y la referencia Fudia junto con su confirmación. El proveedor puede devolver su propia referencia estable.
- `delivery_catalog_stock_state` conserva la revisión deseada, los intentos y la última confirmación. Las revisiones se generan en PostgreSQL y se transmiten como cadenas decimales para preservar precisión. Las tareas viejas se descartan y el proveedor debe comparar la revisión de forma atómica al recibirla. Un HTTP 202 conserva el estado pendiente. Cada tarea se ejecuta fuera de la transacción de venta. Cuando una respuesta no es definitiva, Cloud Tasks aplica su política de backoff.
- `delivery_external_orders` conserva el pedido normalizado y la decisión en el local. Los intentos con igual conexión, clave y contenido recuperan la recepción. La aprobación vincula el pedido nativo en la misma transacción que su creación, por lo que una carrera de aprobaciones revierte la segunda creación.
- Los importes externos son enteros de moneda menor. Para PEN, `2300` equivale a S/ 23.00. Una propiedad ausente significa importe desconocido y cero significa un importe informado de cero. Solo los campos que integran el total del consumidor intervienen en su validación. El neto informado del restaurante se conserva de forma independiente.
- Para S/ 23.00 de plato, S/ 5.00 de delivery, S/ 2.30 de comisión y S/ 0.41 de impuesto de comisión, el ejemplo del contrato informa S/ 28.00 al consumidor, S/ 23.00 por cobrar al restaurante y S/ 20.29 de neto. Fudia conserva los valores del proveedor. La aprobación operativa v1 acepta platos simples en PEN con cobro de platos en Fudia. Pedidos prepago y descuentos que cambian el cobro necesitan su propio flujo de caja.
- Las fechas externas usan RFC 3339. Fudia normaliza la recepción a UTC y usa la fecha operativa del local para stock y porciones.

## Referencias, compatibilidad y alcance de homologación

El [contrato público OpenAPI 3.1](../foods-backend/api/fudia-external-integrations.v1.yaml) incluye los ejemplos de las dos direcciones. El [contrato del panel](../foods-backend/api/delivery-catalog.yaml) cubre configuración, validación y control operativo. Las rutas previas de catálogo y confirmación de WariGoo mantienen compatibilidad.

| Proveedor | Operaciones disponibles en este cambio | Evidencia requerida para ampliar |
| --- | --- | --- |
| Estándar Fudia | Descubrimiento, vinculación, publicación y confirmaciones, actualización versionada de disponibilidad, precio y estado, recepción, consulta, aprobación y cancelación condicionada. Aprobación y rechazo desde Pedidos, liquidación por empresa. | Contrato probado en el sandbox de la plataforma. El proveedor implementa la comparación de versiones de stock. |
| WariGoo | Vinculación y publicación, descubrimiento, stock y precio versionados, envío de pedidos compatibles y recepción de estados. | Desplegar ambas APIs de desarrollo y configurar credenciales por local para homologación real. |
| Rappi | Autenticación y verificación de acceso a una tienda en su sandbox. | Credenciales de aliado y tienda de prueba para homologar. El flujo comercial de sus órdenes, catálogo y economía queda pendiente. |
| PedidosYa | Autenticación con login POS Middleware del sandbox. | Acceso autorizado al integrador, cadena y local de prueba. El plugin de pedidos, callbacks, catálogo y estados requiere homologación. |

El estándar incorpora actualizaciones de precio explícitas, estados de preparación versionados y registro de liquidaciones por pedido. La referencia de precio local se captura al recibir el pedido; los registros previos pueden carecer de esa referencia. La liquidación registra una confirmación y su referencia, sin ordenar transferencias de fondos. Quedan pendientes modificadores y combos, conciliación automatizada de pagos externos, pedidos prepago y subsidios que requieren tratamiento fiscal específico. Rappi y PedidosYa requieren acceso y homologación comercial para ampliar sus adaptadores.

## Operaciones y migraciones adicionales

- Fudia 000209 cifra credenciales salientes específicas de un local; 000210 registra liquidaciones; 000211 habilita cancelación aceptada conforme a caja y cocina; 000212 genera estados de pedidos; 000213 sincroniza precios explícitos; 000214 congela los datos locales de cada producto al recibir el pedido.
- Fudia 000215 permite configurar el path principal del proveedor junto con su token. Guardar ambos invalida la verificación anterior y conserva la credencial independiente de Fudia.
- Fudia 000216 enlazaba los cambios de `products.price` con el outbox `delivery_price`; Fudia 000217 retira ese disparador automático para que cada publicación en delivery conserve su precio propio independiente del precio de salón en Fudia, actualizándose únicamente de forma explícita desde **Publicar en delivery** o **Editar producto**.
- WariGoo incorpora las migraciones `20261220103000_fudia_operational_catalog` y `20261220110000_fudia_order_dispatch` para revisiones, existencias, credenciales y recepción de estados. El secreto general de cifrado de credenciales es `INTEGRATIONS_MASTER_KEY`. Activa los pedidos en WariGoo por conexión con la credencial exclusiva que el local configura en Fudia.
- En **Empresas externas → Administrar integración → Liquidaciones** se consulta cada pedido y se confirma un importe y una referencia. Los estados y el catálogo usan el outbox existente; los cambios de inventario se publican por evento.

## Verificación local ejecutada

- Fudia: migraciones completas hasta 000214 en PostgreSQL 17 temporal. Pruebas de aislamiento y de pedidos externos: credencial incorrecta, duplicado, contenido incompatible, precio histórico, aprobación desde el local y proveedor, stock versionado, rollback, confirmación de precio, liquidación de S/ 2.71 y cancelación nativa repetida. Resultado satisfactorio.
- Fudia: suites Go de Delivery Catalog, Orders, transporte HTTP y composición de API. TypeScript del panel y 32 pruebas de interfaz y contrato, incluidas las muestras OpenAPI. Resultado satisfactorio.
- WariGoo: migraciones completas en PostgreSQL 17 temporal, incluidos los dos disparadores del outbox de pedidos. Compilación TypeScript satisfactoria. 31 suites de regresión con 1460 pruebas aprobadas, y nueva suite de integración Fudia con 7 pruebas aprobadas (incluye las dos pruebas de catálogo existentes).
- Las pruebas locales utilizan datos sintéticos. La operación entre APIs desplegadas y las pruebas comerciales de Rappi y PedidosYa aún requieren sus ambientes autorizados.

### Activación del flujo de pedidos en WariGoo

El administrador configura una credencial exclusiva para el comercio con `PUT /api/v1/integrations/fudia/connections/{connectionId}/orders-credential` (`enabled`, `token`). Debe coincidir con el token de Fudia generado en Credenciales del local. Las actualizaciones se guardan cifradas en WariGoo y mediante huella en Fudia. El token se puede sustituir sin redesplegar las APIs.

El administrador puede reprogramar una entrega pendiente con `POST /api/v1/integrations/fudia/orders/{orderId}/retry`. Un pedido no homologado por opciones, productos sin asociación o subsidio de delivery queda identificado en el outbox. Las notificaciones de cocina se aplican a los estados propios del restaurante; el seguimiento del repartidor continúa en WariGoo.
