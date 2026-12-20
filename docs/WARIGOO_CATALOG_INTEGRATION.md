# Conexión de Fudia con WariGoo en desarrollo

La primera etapa permite vincular un local de Fudia con un negocio aprobado en WariGoo y publicar un plato desde la carta. Cada local empieza sin conexión. Una empresa externa con la clasificación **Delivery** puede servir como conexión a WariGoo en el local seleccionado.

## Configuración

Usa un par de servicios y bases de desarrollo. Ejecuta las migraciones de cada repositorio antes de iniciar sus APIs. En una base WariGoo vacía, ejecuta también `pnpm prisma:seed` para cargar la configuración base que usa la carta pública. Las variables de integración quedan vacías en los entornos donde se desea deshabilitarla.

| Valor | Backend Fudia | API WariGoo |
| --- | --- | --- |
| Origen HTTP de la otra API | `WARIGOO_API_URL` | `FUDIA_API_URL` |
| Credencial de Fudia hacia WariGoo | `WARIGOO_INTEGRATION_TOKEN` | `FUDIA_INTEGRATION_TOKEN` |
| Credencial de WariGoo hacia Fudia | `WARIGOO_CALLBACK_TOKEN` | `FUDIA_CALLBACK_TOKEN` |

Configura dos credenciales independientes, cada una de al menos 32 caracteres, y orígenes HTTPS. Para pruebas locales se admite HTTP en `127.0.0.1` o `localhost`. Los orígenes llevan únicamente el host y el puerto.

Si configuras Cloud Tasks en Fudia, usa `WARIGOO_CATALOG_TASKS_QUEUE`, `LIVE_TASKS_TARGET` y `CONCIERGE_CLOUD_TASKS_IDENTITY`. El envío parte de un evento en la base de Fudia. WariGoo confirma con una llamada de servidor a servidor, y Fudia proyecta el estado en la carta por su canal en vivo. En local sin cola, Fudia intenta el envío al guardar la publicación y permite reintentar si queda pendiente.

## Prueba de la primera etapa

1. Genera un código como administrador de WariGoo con `POST /api/v1/integrations/fudia/businesses/{businessId}/pairing-code` para un negocio aprobado. El código nuevo dura 15 minutos y solo vincula un local.
2. En Fudia selecciona el local. En **Empresas externas**, crea o selecciona una empresa activa clasificada como **Delivery** y abre **Conectar con WariGoo**. Introduce el código y verifica el nombre del negocio vinculado.
3. En **Carta y productos**, selecciona un plato activo sin combos ni modificadores y abre **Publicación en WariGoo**. Indica el precio de venta en WariGoo en soles y confirma. Por ejemplo, el precio local puede ser S/ 20.00 y el precio publicado S/ 23.00.
4. La carta muestra **Publicado** cuando WariGoo confirma el alta. Si la respuesta se interrumpe, reintenta desde el mismo plato. Fudia reutiliza la publicación y WariGoo devuelve el resultado del mismo producto.
5. Cambia a un local sin vincular y comprueba que el catálogo local se puede gestionar y que la columna de WariGoo solo aparece en el local conectado.

La publicación transfiere el nombre, la descripción, el precio de venta y la disponibilidad inicial. WariGoo aplica sus propias reglas comerciales al operar sobre su catálogo. La sincronización continua de cantidades, las fotos, las opciones de platos, los pedidos y la liquidación corresponden a etapas posteriores.
