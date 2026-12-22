# Conexión de Fudia con WariGoo en desarrollo

La primera etapa permite vincular un local de Fudia con un negocio aprobado en WariGoo y publicar un plato desde la carta. Cada local empieza sin conexión. Una empresa externa con la clasificación **Delivery** puede servir como conexión a WariGoo en el local seleccionado.

## Configuración

Aplica las migraciones de Fudia y WariGoo en sus respectivas bases de desarrollo. Fudia usa la migración `000205` para registrar proveedores. En una base WariGoo vacía, ejecuta también `pnpm prisma:seed` para cargar la configuración base de la carta pública.

Fudia usa una sola clave de cifrado `FUDIA_DELIVERY_CATALOG_MASTER_KEY` (32 bytes en base64) en el gestor de secretos del entorno. Permite almacenar las credenciales de todos los proveedores. Un administrador de plataforma registra y activa cada proveedor en **Delivery → Integraciones de catálogo**, con el origen HTTPS de su API, el incremento de precio y dos credenciales distintas de al menos 32 caracteres.

Para WariGoo, registra el identificador `warigoo` y un incremento de 10 céntimos. La credencial para enviar corresponde a `FUDIA_INTEGRATION_TOKEN` en WariGoo. La credencial para recibir corresponde a `FUDIA_CALLBACK_TOKEN`. WariGoo usa `FUDIA_API_URL` para llegar a Fudia. Fudia se conecta a un origen HTTPS público, también en desarrollo.

Los proveedores compatibles implementan `POST /api/v1/integrations/fudia/connections/confirm` y `POST /api/v1/integrations/fudia/catalog/publications`. Confirman con `POST /v1/integrations/delivery-catalog/{provider}/publication-results`. La ruta de confirmación existente de WariGoo sigue disponible con el identificador `warigoo`.

Si configuras Cloud Tasks en Fudia, usa `DELIVERY_CATALOG_TASKS_QUEUE`, `LIVE_TASKS_TARGET` y `CONCIERGE_CLOUD_TASKS_IDENTITY`. El envío parte de un evento en la base de Fudia. Sin cola, se intenta al guardar la publicación y se puede reintentar si queda pendiente. El proveedor confirma mediante HTTP y Fudia muestra el estado por su canal en vivo.

## Prueba de la primera etapa

1. Genera un código como administrador de WariGoo con `POST /api/v1/integrations/fudia/businesses/{businessId}/pairing-code` para un negocio aprobado. El código nuevo dura 15 minutos y solo vincula un local.
2. En Fudia selecciona el local. En **Empresas externas**, crea o selecciona una empresa activa clasificada como **Delivery** y abre **Conectar delivery**. Selecciona WariGoo e introduce el código y verifica el nombre del negocio vinculado.
3. En **Carta y productos**, abre **Publicar en delivery**, selecciona WariGoo y elige los platos activos sin combos ni modificadores. Cada plato aparece prellenado con su precio de Fudia y permite ingresar un **precio propio para WariGoo** (múltiplo del incremento configurado, p. ej. S/ 0.10).
4. La carta muestra **Publicado** cuando WariGoo confirma el alta. Si la respuesta se interrumpe, reintenta desde el mismo modal. Fudia reutiliza la publicación y WariGoo devuelve el resultado del mismo producto.
5. Cambia a un local sin vincular y comprueba que el catálogo local se puede gestionar y que la columna de Delivery solo aparece en el local conectado.

La publicación transfiere el nombre, la descripción, el precio de canal definido para WariGoo y la disponibilidad inicial (en envío individual o masivo). El precio en WariGoo es independiente del precio de salón en Fudia: editar `products.price` en Carta nunca sobrescribe el precio publicado en WariGoo. Para actualizar el precio en WariGoo de un plato ya publicado (si la conexión declara `catalog.price`), se edita directamente desde **Publicar en delivery** o desde la sección **Precios en delivery** al editar el producto en **Carta y productos**. La disponibilidad sigue sincronizándose automáticamente (`inventory.availability`), mientras que las fotos, las opciones de platos y combos corresponden a etapas posteriores.
