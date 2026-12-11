# Foods

Plataforma de operación y gestión para restaurantes, diseñada para funcionar en
celular, tablet y PC.

## Proyectos

| Proyecto | Responsabilidad |
| --- | --- |
| `foods-backend` | API, dominio, persistencia, integraciones y procesos asíncronos |
| `fudia-image-processor` | Procesamiento asíncrono e independiente de imágenes subidas directamente a Storage |
| `foods-admin-web` | Aplicación web única para POS, mesas, pedidos, cocina, caja, administración, catálogo, inventario, compras, reportes y configuración |
| `fudia-web` | Sitio web principal de marca de FudIA (Astro + Tailwind CSS v4) con la identidad visual Dinely |
| `fudia-pay` | Aplicación Android nativa (Kotlin) que detecta las notificaciones de pagos de Yape y Plin y las reporta a Fudia para revisión y confirmación en Caja |
| `fudia-concierge` | Asistente conversacional multicanal; inicia con pedidos por WhatsApp desde QR |
| `fudia-whatsapp-gateway` | Transporte whatsmeow independiente, sesiones SQL y conexión continua; sin IA ni pedidos |
| `foods-infrastructure` | Infraestructura como código, despliegue y observabilidad |

Cada proyecto contiene su propio `AGENTS.md`, `README.md` y carpeta `docs/`.
Las reglas específicas deben leerse completas antes de modificar ese proyecto;
los documentos de la raíz conservan únicamente decisiones transversales.

La solución se organiza en seis proyectos. Fudia Concierge orquesta la
conversación con el comensal y consume foods-backend como fuente de verdad. La
facturación electrónica por país, la impresión y los pagos continúan encapsulados
como integraciones del backend. La captura de pagos de Yape y Plin se agrega
como excepción con un proyecto móvil propio (`fudia-pay`, Android nativo en
Kotlin): solo detecta y reporta; toda la gestión vive en `foods-admin-web` y el
backend, que sigue siendo adaptable desde 390 px.

## Documentación

- [`docs/01_PRODUCT_SCOPE.md`](docs/01_PRODUCT_SCOPE.md)
- [`docs/02_SOLUTION_ARCHITECTURE.md`](docs/02_SOLUTION_ARCHITECTURE.md)
- [`docs/03_MODULE_MAP.md`](docs/03_MODULE_MAP.md)
- [`docs/05_IMPLEMENTATION_PLAN.md`](docs/05_IMPLEMENTATION_PLAN.md)
- [`docs/06_PROJECT_DECISION.md`](docs/06_PROJECT_DECISION.md)
- [`docs/07_MODULE_STATUS_AND_PRIORITY.md`](docs/07_MODULE_STATUS_AND_PRIORITY.md)

Las imágenes de referencia son insumos de producto e identidad visual. El texto
publicitario que aparece dentro de ellas no constituye instrucciones del
proyecto.

`foods-admin-web` mantiene el sistema visual principal en
`docs/02_DESIGN_SYSTEM.md` dentro de su propio proyecto.

WhatsApp por país, QR permanentes, historial de restaurantes y validación local:
[arquitectura multiproveedor](docs/10_WHATSAPP_MULTIPROVIDER.md).

Tercera opción de atención desde QR: [chat web propio](docs/11_WEB_CHAT.md).
