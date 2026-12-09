# Estado de módulos y prioridad de implementación

> Documento vivo para retomar el desarrollo de FUDIA sin perder el punto de
> continuidad. Debe actualizarse cuando un módulo cambia de estado, se cierra
> una vertical o cambia la prioridad del roadmap.

## Última revisión

Reservas desde chat web (2026-12-06): tarjeta de revisión como Tu pedido con
botón **Confirmar reserva**, disponibilidad previa y al guardar, mesa asignada y
recibo persistido. Locales → Reservas permite confirmación automática; apagada
por defecto mantiene aprobación manual. Migración 000180. Requiere Concierge y
Reservas efectivos; no cobra garantías. Solo web; gestión posterior por el local.
No cambia el estado comercial ni declara despliegue ejecutado. Detalle en
[`11_WEB_CHAT.md`](11_WEB_CHAT.md).

Avisos al personal (2026-11-02, migración 000103): campana en la barra superior
del panel, como componente independiente (`modules/notifications`), con
contador rojo de avisos sin leer. Los mozos reciben los pedidos y rondas por QR
de mesa, los llamados al personal y las comandas listas de sus mesas; caja recibe
las ventas por mostrador y los pedidos de delivery o recojo por WhatsApp; ambos
reciben la cuenta pedida y las comandas listas sin mesa. La audiencia sale de los
permisos del usuario en el local (`tables.read`, `cash.manage`) y la lectura es
por usuario. El panel consulta cada 15 s.

Aviso «pedido listo» por WhatsApp (2026-11-02, migración 000104): cuando Cocina/
Barra termina todo un pedido de mostrador o recojo hecho por Concierge,
foods-backend deja un aviso en su bandeja de salida (`customer_notices`) y el
worker de Concierge lo reclama, lo encola en la conversación del cliente y lo
envía («✅ Tu pedido PED-… está listo.»), solo dentro de la ventana de 24 h de
WhatsApp. Mesa, delivery y pedidos del personal no avisan al cliente. Pendiente:
probarlo con WhatsApp real; aviso de delivery «en camino»; plantillas aprobadas
por Meta para avisar fuera de la ventana; notificaciones push (PWA) y aviso al
mozo asignado en lugar de a todos.

Venta por mostrador (2026-11-02, migración 000102): una mesa marcada «Venta por
mostrador» (`tables.service_type=counter`) usa el mismo QR y el mismo Concierge,
pero cada pedido es independiente: no ocupa la mesa, no exige mozo ni cuenta
abierta, va a Cocina como siempre y a la bandeja del POS con origen «Mostrador»,
y se cobra en cualquier momento. El cajero registra la misma venta desde Pedidos
(tipo «Mostrador», sin elegir un mostrador físico). Concierge reconoce al
cliente por su número, pide su nombre si es nuevo y, tras el primer pedido,
pregunta una sola vez por el consentimiento promocional (guardado por empresa
con fecha y evidencia, revocable). La mesa tradicional no cambia. Pendiente:
probar el flujo en WhatsApp real y la impresión del QR en sitio.

Homologación de planes (2026-10-23): planes acumulativos con módulos Disponibles.
Emprende vende y atiende en un local e incluye Concierge; Impulso suma Inventario,
Compras, Kardex, Recetas, Reservas y Gastos; Escala tiene los módulos de
Impulso con más locales y usuarios. Matriz oficial en `docs/01_PRODUCT_SCOPE.md`.
Migración 000090; las empresas Emprende existentes conservan abastecimiento en el
plan no vendible «Emprende con abastecimiento».

Límite mensual de Concierge (2026-10-23, migración 000091): foods-backend cuenta
conversaciones (QR y delivery/recojo tras la mesa) y tokens Lite/Flash por
empresa y mes. Topes por plan 500/1,500/4,000, modo global `measure` (inicial),
`warn` o `enforce`, aviso al 80 % y excepción por empresa, todo editable en
Plataforma sin desplegar y visible solo para el administrador de plataforma.
Arranca solo midiendo: con un mes de costo real se confirman o ajustan los topes.

Ticket operativo de pago (2026-10-08): PDF de 80 mm con preview y acción explícita
de impresión después del cobro, copias desde POS/Ventas y contexto real del local.
No es facturación electrónica; la emisión fiscal permanece en P0. Cierre A4 intacto.

Concierge: delivery y recojo tras la mesa (2026-10-16). Al terminar la atención en
mesa (o tras 3 h sin pedidos, o con la sesión expirada) el bot toma pedidos del
mismo local para recojo o delivery propio; la tarifa se calcula por distancia en
línea recta con rangos por local configurados en Admin › Delivery › Tarifas de envío.
Migración 000083. Pendiente: correr la integración en PostgreSQL efímero (CI) y
los evals reales del router con Vertex.

- Fecha: **2026-09-24**
- Rama revisada: `feat/redesign-nueva-comanda`
- Commit de implementación/hardening verificado: `27db62e5d770b9fb7ebf35a95475bb0117a5b112`
- Puerta final de rama:
  - `foods-backend` run **1382**: **success** — migrate, tests, vet y build.
  - `foods-admin-web` run **2016**: **success** — lint, typecheck, tests y build.
  - `fudia-concierge` run **324**: **success** — ruff, mypy, pytest, build Python y build Docker.
  - inspección de logs de los tres jobs: **0 warnings**.
- Trabajo activo: **P0 — Facturación electrónica**
- Fudia Concierge: **✅ 100% cerrado en repositorio/CI para el alcance definido**
- Gate externo de Concierge: validación de go-live con credenciales reales; no es código pendiente.

## Cómo interpretar los estados

| Estado | Significado |
| --- | --- |
| ✅ **100% cerrado** | Alcance actual definido, UI y backend reales, persistencia, permisos, multiempresa/local cuando aplica, contrato actualizado y CI verde. |
| 🟢 **Ready / activable** | El catálogo permite activarlo y existe implementación funcional, pero aún no se ha hecho una auditoría de cierre completa para declararlo 100%. |
| 🟡 **Parcial** | Una parte importante funciona, pero faltan capacidades incluidas en el alcance del módulo. |
| 🔵 **En desarrollo** | Existe base o pantalla, pero no está habilitado como módulo terminado para empresas. Plataforma puede activarlo como piloto en una empresa concreta (Módulos › Activar piloto); ningún plan lo incluye. |
| ⚪ **Planificado** | Está contemplado en el catálogo/roadmap, pero no debe considerarse implementado. |

**Regla:** no marcar un módulo como **100% cerrado** únicamente porque
`moduleAvailability` sea `ready`. El cierre exige verificar el flujo completo.

---

## Capacidades cerradas y verificadas en esta revisión

Estas capacidades quedaron implementadas y cubiertas por CI/pruebas, aunque
algunas forman parte de un módulo mayor.

### ✅ Onboarding operativo de empresa

Una empresa nueva queda creada en una sola transacción con:

- empresa y perfil fiscal inicial;
- local principal;
- administrador inicial;
- roles y permisos predeterminados;
- suscripción y módulos permitidos por el plan;
- medios de pago copiados desde plantillas de base de datos;
- `Caja principal`;
- zona `Principal`;
- categorías iniciales de gastos;
- posibilidad de abrir un turno de caja inmediatamente.

No se crean datos comerciales ficticios como productos, proveedores, clientes,
recetas, mesas o movimientos.

El panel administrativo no muestra un asistente de puesta en marcha: al
ingresar, el Administrador de empresa entra al Dashboard y los demás roles a su
primera opción activa. Los endpoints `restaurant-setup` del API se conservan,
pero ningún cliente los consume.

### ✅ Medios de pago

- Catálogo único por empresa en `payment_methods`.
- Administración desde `/settings/payment-methods`.
- Crear, editar, ordenar, activar y desactivar.
- Uso independiente para Ventas y Gastos.
- Propiedad `affects_cash` para determinar impacto físico en Caja.
- Código interno inmutable una vez creado.
- Protección para no dejar Ventas o Gastos sin medios operativos.
- POS y Gastos consumen el catálogo desde backend; no mantienen listas propias.
- Pagos y gastos referencian el catálogo en base de datos.

### ✅ Gastos operativos

La vertical de **Gastos** está cerrada para su alcance actual:

- categorías de gasto;
- alta de gasto por empresa/local;
- fecha, descripción, importe, referencia y notas;
- medio de pago dinámico;
- filtros, búsqueda y paginación;
- detalle;
- anulación auditable sin borrado destructivo;
- permisos `expenses.read`, `expenses.manage` y `expenses.void`;
- integración con el onboarding y el catálogo de medios de pago.

**Importante:** desde el 2026-11-22 el módulo `costos` se llama **Gastos**
(categoría Operación, pestaña «Gastos» de Caja) y cubre solo los gastos. El
costeo completo sigue pendiente; Informes incorpora rentabilidad comercial
por local con costos históricos (ver P1).

---

## Estado actual del catálogo de módulos

### Control

| Módulo | Clave | Estado | Observación |
| --- | --- | --- | --- |
| Reportes | `reportes` | 🟢 Ready / activable | Incluye rentabilidad comercial por local con costos históricos (P1). Auditoría de cierre pendiente. |

### Operación

| Módulo | Clave | Estado | Observación |
| --- | --- | --- | --- |
| Cobros | `pos` | 🟢 Ready / activable | Cola de pedidos con saldo (lo pagado se consulta y devuelve en Ventas); flujo real de cobro; medios de pago dinámicos y pago dividido integrados. Auditoría final de cierre pendiente. |
| Pedidos | `pedidos` | 🟢 Ready / activable | Módulo habilitado en MVP. Auditoría de cierre pendiente. |
| Cocina | `cocina` | 🟢 Ready / activable | KDS habilitado en MVP. Auditoría de cierre pendiente. |
| Mesas y zonas | `mesas` | 🟢 Ready / activable | Gestión por local implementada; zona inicial creada por onboarding. Auditoría de cierre pendiente. |
| Caja y turnos | `caja` | 🟢 Ready / activable | Apertura/cierre, movimientos, pagos y devoluciones integrados. Auditoría final de cierre pendiente. |
| Gastos | `costos` | 🟢 Ready / activable | Pestaña «Gastos» de Caja; el egreso del turno es un gasto con categoría. Antes «Costos y gastos» en Inteligencia. |
| Reservas | `reservas` | 🟢 Ready / activable | Disponible en MVP. Fecha y hora separadas; tolerancia de llegada por local (ajustable por reserva) que vence la reserva a «No asistió» y avisa a caja; garantía opcional por local y por reserva, sin costo por defecto, que se cobra en Caja, se descuenta de la cuenta en Cobros y se devuelve o se retiene con su boleta si el cliente no llega (2026-11-26). Estados (2026-11-28): Pendiente → Confirmada → En mesa (exige mesa al ubicar al cliente) → Asistió (al finalizar su cuenta con entregas y pago completos; migración 000151, 2026-11-28). También admite No asistió / Cancelada. La reserva vigente bloquea la apertura de otra cuenta y muestra el nombre del cliente en Salón. Al guardar, la reserva prerregistra en Clientes a quien reserva por su teléfono (reutiliza el cliente si el número ya existe; sin teléfono no crea cliente) (2026-11-27). Pendiente: aviso al cliente por WhatsApp. Auditoría de cierre pendiente. |
| Carta digital QR | `carta_qr` | 🔵 En desarrollo | No declararla terminada. |
| Call center | `call_center` | ⚪ Planificado | Pendiente. |
| Kiosco de autoservicio | `kiosco` | ⚪ Planificado | Pendiente. |

### Carta y producción

| Módulo | Clave | Estado | Observación |
| --- | --- | --- | --- |
| Carta y productos | `productos` | 🟢 Ready / activable | Disponible en MVP. Auditoría de cierre pendiente. |
| Menús y combos | `combos` | 🟢 Ready / activable | Disponible en MVP. Auditoría de cierre pendiente. |
| Recetas | `recetas` | 🟢 Ready / activable | Disponible en MVP; será dependencia del costeo real. Auditoría de cierre pendiente. |

### Abastecimiento

| Módulo | Clave | Estado | Observación |
| --- | --- | --- | --- |
| Inventario | `inventario` | 🟢 Ready / activable | Stock por local disponible. Auditoría de cierre pendiente. |
| Kardex | `kardex` | 🟢 Ready / activable | Disponible en MVP. Auditoría de cierre pendiente. |
| Compras | `compras` | 🟢 Ready / activable | Órdenes, proveedores y recepción disponibles. Auditoría de cierre pendiente. |
| Logística | `logistica` | ⚪ Planificado | Pendiente. |

### Delivery

**Desde el 2026-11-23 Delivery no es un módulo de la empresa:** lo administra
Fudia. `delivery`, `delivery_apps` y `repartidores` salieron del catálogo de
Módulos; Delivery Fudia se activa por empresa en Plataforma › Empresa y la
opción «Delivery» (centrales, tarifas por local y entregas fallidas) es solo de
Plataforma. Las centrales reciben reintentos automáticos (cada 2 min, hasta 3
vueltas) y el restaurante solo puede usar su delivery propio antes de que una
central acepte. La tabla queda como historial del alcance.

| Módulo | Clave | Estado | Observación |
| --- | --- | --- | --- |
| Delivery propio | `delivery` | 🟡 Parcial | Alta manual desde Pedidos (Delivery, Recojo y Mostrador): datos de atención → comanda compartida con Salón, sin mesa ficticia ni creación al avanzar; conserva ítems y notas al volver. Catálogo real y envío a Cocina implementados el 2026-10-07; reutiliza seguimiento y cobro existentes. Tarifas por distancia en línea recta (rangos por local) ya existen para pedidos de Concierge (2026-10-16). Delivery Fudia, fase 1 backend (2026-11-06, migración 000113): centrales registradas por Plataforma, modo y hasta 3 centrales por local, oferta por WhatsApp al confirmar con cascada (Rechazar o 3 min sin respuesta pasa a la siguiente; sin ninguna, aviso a caja con Reintentar o Usar delivery propio), «listo para recoger» y «Recoger» que pasa el pedido a En camino. Fase 2 Concierge (2026-11-06, migración 000114): envío a las centrales con plantillas de Meta (o botones interactivos en pruebas), botones Aceptar/Rechazar/Recoger aplicados en foods-backend y aviso «va en camino» al cliente de WhatsApp; las plantillas deben aprobarse en Meta (`fudia-concierge/docs/09_DELIVERY_PARTNERS.md`). Fase 3 (2026-11-06, migración 000115): enlace/QR de delivery por local que abre el WhatsApp de Fudia ya ligado al local para pedir delivery o recojo sin escanear antes una mesa. Fase 4 (2026-11-06, migraciones 000116 y 000117): Delivery Fudia global, con centrales y su orden en Plataforma › Centrales de delivery y activación por empresa en Plataforma › Empresa; Locales › Delivery solo con el enlace/QR; despacho en el detalle del pedido con Reintentar centrales y Usar delivery propio; aviso «Ninguna central aceptó» en la campana; al aceptar, el envío pasa a la central y caja le cobra solo el pedido. Fase 5 (2026-11-07, migración 000118): centrales registradas una sola vez con cobertura por distritos marcados mediante casillas, filtrados por departamento y provincia y administrados solo por Fudia; catálogo INEI y distrito estructurado en Locales/Primer local, selección por cobertura del local, invalidación de botones antiguos, retiro de ofertas de centrales inactivas y aceptación/recogida/costo de envío atómicos, con rechazo ante pagos previos. Pendientes: plantillas aprobadas en Meta y prueba con WhatsApp real, zonas por polígono y seguimiento logístico. No se cambia la disponibilidad comercial del módulo avanzado. |
| Apps de delivery | `delivery_apps` | ⚪ Planificado | Pendiente. |
| App repartidores | `repartidores` | ⚪ Planificado | Pendiente para el delivery propio. Delivery Fudia ya tiene su panel web del proveedor (`/delivery-panel`, con inicio de sesión de sus operadores desde 2026-11-15; enlace público del motorizado `/delivery-courier/{token}`, 2026-11-14): avisos de pedido, aceptar, recoger, entregar y ubicación en vivo, con «Seguir pedido» en el chat web. |

### Negocio

| Módulo | Clave | Estado | Observación |
| --- | --- | --- | --- |
| Clientes | `clientes` | 🟢 Ready / activable | Disponible en MVP. Auditoría de cierre pendiente. |
| Locales | `locales` | 🟢 Ready / activable | Multi-local y configuración por local disponibles. Auditoría de cierre pendiente. |
| CRM y fidelización | `crm` | ⚪ Planificado | Pendiente. |
| Plaza puntos | `puntos` | ⚪ Planificado | Pendiente. |
| Ofertas y descuentos | `ofertas` | ⚪ Planificado | Pendiente. |
| Asistencias | `personal` | 🟡 En desarrollo / piloto | Colaboradores, horarios por vigencia, marcaciones GPS, revisiones, remuneraciones estimadas y pago desde Caja. Migración 000182; no incorporado automáticamente a planes. Ver `foods-backend/docs/25_ATTENDANCE.md`. |

### Inteligencia

| Módulo | Clave | Estado | Observación |
| --- | --- | --- | --- |
| Restaurant BI | `bi` | ⚪ Planificado | Debe apoyarse en ventas, costos e inventario consolidados. |
| App manager | `app_manager` | ⚪ Planificado | Pendiente. |

### Configuración

| Módulo | Clave | Estado | Observación |
| --- | --- | --- | --- |
| Impuestos | `fiscal` | 🟢 Ready / activable | Perfil fiscal por país; la moneda la fija el país. Auditoría de cierre pendiente. |
| Usuarios y roles | `usuarios` | 🟢 Ready / activable | Roles/permisos forman parte del onboarding. Auditoría de cierre pendiente. |
| Facturación | `facturacion` | 🟢 Ready / activable | Boleta y factura de Perú desde el cobro con motor SUNAT propio (XML UBL 2.1, firma, SOAP y CDR; aceptadas en SUNAT beta), credenciales cifradas por empresa, Comprobantes con descarga de XML y CDR, y Configuración › Facturación (2026-11-01). Falta nota de crédito, resumen diario y bajas, emisión desde Ventas, impresión con QR y Cloud Tasks. Disponible desde el 2026-11-01 en Impulso y Escala (migración 000099); la empresa decide si emite. |
| Integraciones | `integraciones` | 🔵 En desarrollo | Pendiente completar adaptadores operativos. |
| Fudia Concierge | `whatsapp_bot` | ✅ **100% cerrado** | QR/WhatsApp, menú real, pedidos/KDS, combos, modificadores, rondas, cuenta, handoff, multiagente, cola durable, aislamiento multicanal, resiliencia, observabilidad, evals y CI/Docker están cerrados. La activación comercial sigue dependiendo del plan/entitlement; el go-live requiere credenciales externas. Ampliación 2026-10-16: delivery/recojo tras la mesa con tarifas por distancia (pendiente CI con PostgreSQL y evals reales). Ampliación 2026-10-23: medición y tope mensual de conversaciones por plan con modo medir/avisar/bloquear, solo para Plataforma (migración 000091). |

---

## Cierre auditado — Fudia Concierge

Concierge completa el alcance funcional y técnico definido para esta etapa.

### Capacidades funcionales cerradas

- QR resuelto por foods-backend y configuración por empresa/local;
- número de WhatsApp administrable y activación/desactivación;
- carta real por nombre, descripción y categoría;
- disponibilidad, precio y stock revalidados en backend;
- carrito temporal, combos y modificadores;
- confirmación explícita protegida por código;
- `conversationId` estable y `requestId` idempotente por ronda;
- múltiples rondas sobre una misma comanda aunque rondas anteriores avancen en KDS;
- tickets de cocina independientes por ronda;
- cuenta acumulada, pagos y saldo leídos desde backend;
- handoff humano persistente y resoluble;
- bandeja operativa real;
- aislamiento por número receptor/tenancy.

### Hardening cerrado

- LangGraph con router real a especialistas `menu`, `order` y `service`;
- schemas de tools separados por especialista y autorización duplicada en `ToolRegistry`;
- Redis Streams durable en lugar de `BackgroundTasks`;
- deduplicación atómica, ACK, retries, recuperación de pendientes y dead-letter;
- lock Redis renovable por conversación;
- sesión identificada por `phone_number_id + cliente`, hasheada en Redis;
- rate limiting y límite de entrada;
- timeouts y retries seguros/idempotentes;
- fail-fast de secretos/configuración en producción;
- endpoints `/live`, `/ready` y `/metrics`;
- correlation tracing y métricas Prometheus de baja cardinalidad;
- eval corpus de scope, intención y prompt injection;
- tests de mínimo privilegio;
- dependencias fijadas/constraints;
- contenedor no-root con healthcheck;
- CI valida lint, tipos, tests, build de paquete y build Docker.

### Evidencia de interfaz y contrato

- Admin Web de Concierge incluye loading, error, reintento, validación E.164, permisos y layout adaptable;
- el QR público abre Concierge/WhatsApp directamente; la ruta histórica solo
  redirige para conservar los códigos ya impresos y no renderiza una interfaz;
- backend tiene migraciones reversibles e integration tests para settings, handoff, rondas, KDS y cuenta;
- el contrato server-to-server usa credencial propia y no confía en datos comerciales proporcionados por el modelo.

### Gate externo de activación

Antes de un go-live real se debe validar el webhook y envío con credenciales reales de Meta/OpenAI/Redis/Fudia y ejecutar una prueba de humo QR -> WhatsApp -> múltiples rondas -> KDS -> cuenta.

Ese gate depende del entorno y secretos autorizados. **No es una deuda de implementación del repositorio y no se declara ejecutado sin evidencia externa.**

---

## Orden de prioridad acordado

### P0 — Facturación electrónica

**Siguiente implementación.**

Objetivo: cerrar el circuito principal:

`pedido → preparación → cobro → caja → comprobante fiscal`

Debe incluir como mínimo:

1. configuración administrativa de facturación;
2. series/correlativos por local y tipo de comprobante;
3. boleta y factura vinculadas al pedido/pago real;
4. datos tributarios del cliente;
5. adaptador de proveedor homologado;
6. estados de emisión, errores y reintentos idempotentes;
7. historial real en `/sales` y `/receipts`;
8. impresión/representación del comprobante;
9. notas de crédito/anulación según soporte del proveedor;
10. permisos, auditoría, OpenAPI y pruebas;
11. onboarding/configuración inicial necesaria para una empresa nueva.

**Motor SUNAT propio** (decisión del 2026-11-01, reemplaza «no construir un
motor SUNAT propio»): Fudia genera, firma y envía el XML con el certificado de
cada empresa. El motor es un adaptador del puerto de proveedor, así que un
OSE/PSE o un servicio como llama.pe puede sumarse después sin rehacer el módulo.

Diseño aprobado (2026-11-01): módulo `einvoicing` con núcleo neutro,
jurisdicción por país (Perú primero) y proveedor como puerto,
resueltos por el `country_code` del perfil fiscal del local. Es opcional e
independiente: se incluye desde Impulso, la empresa puede desactivarla y en
cada cobro se elige Sin comprobante, Boleta o Factura. Detalle en
[`foods-backend/docs/14_EINVOICING.md`](../foods-backend/docs/14_EINVOICING.md).

### P1 — Costeo real y rentabilidad

Implementación 2026-12-03: **Informes → Rentabilidad**, por el local activo de
la barra superior, sin otro selector de local ni consolidado de empresa.
Incluye ventas de productos, costos históricos por línea, margen con costo
conocido, ventas sin costo, productos/categorías y pérdidas de lotes aparte;
exporta Excel y PDF. La migración 000178 registra costos al crear las líneas,
sin reconstruir ventas antiguas con costos actuales. Acceso por permisos de
ventas/inventario y módulos efectivos de Reportes, Recetas e Inventario.
Definiciones y límites en
[`foods-backend/docs/22_PROFITABILITY_REPORT.md`](../foods-backend/docs/22_PROFITABILITY_REPORT.md).
Esta entrega no cierra el costeo teórico vs. real ni la utilidad neta contable.

Costeo y rentabilidad (hoy `costos` cubre solo Gastos):

- costo de insumos;
- costo por receta;
- costo por producto/plato;
- costo teórico vs. real;
- costo por porción;
- food cost;
- margen bruto;
- impacto de mermas;
- gastos operativos ya implementados;
- rentabilidad por producto, categoría, local y periodo.

El análisis de rentabilidad vive en Informes. `costos` conserva el alcance de
Gastos; no se crea otro módulo comercial para este reporte.

### P2 — Reportes consolidados

Cerrar y auditar `reportes` utilizando datos reales de:

- ventas;
- caja;
- comprobantes;
- costos;
- gastos;
- compras;
- inventario;
- margen/rentabilidad.

### P3 — Integraciones adicionales

Fudia Concierge ya quedó cerrado para su alcance actual. En esta prioridad futura quedan únicamente integraciones distintas de Concierge o ampliaciones de producto que todavía no formen parte del alcance cerrado.

### P4 — Carta digital QR

Completar la vertical que ya figura `development` y conectarla con catálogo,
disponibilidad, mesas y pedidos.

### P5 — Delivery propio y omnicanal

- despacho;
- repartidores;
- zonas/tarifas;
- seguimiento;
- recojo;
- canales externos.

---

## CONTINUAR DESDE AQUÍ

Cuando se retome este proyecto, continuar por:

> **P0 — Facturación electrónica**

Fudia Concierge está **✅ 100% cerrado en repositorio/CI** para el alcance definido.
Su prueba con credenciales reales pertenece al gate de activación del entorno y
no bloquea el inicio de **P0 — Facturación electrónica**.

Punto de continuación de Facturación:

1. ✅ IGV reducido MYPE de restaurantes (Perú): Plataforma › Impuestos
   registra la tasa de cada periodo con base legal y recibe aviso 30 días antes de que
   terminen; el perfil fiscal solo marca si la empresa está en el padrón
   (migración 000100, reemplaza los regímenes por perfil de la 000097);
2. ✅ modelo de series y comprobantes, puertos de jurisdicción y proveedor,
   `jurisdictions/pe` y `providers/fake` (migración 000098);
3. ✅ Configuración › Facturación: activación por país y series por local;
4. ✅ boleta/factura desde el cobro del POS, solo si el cajero la elige y en el
   pago que salda la cuenta; cobro intacto sin módulo;
5. ✅ Comprobantes: historial, estados, detalle, reintento y auditoría;
6. ✅ outbox en la fila del comprobante, envío en proceso y endpoints internos
   para Cloud Tasks y Cloud Scheduler. Falta crear la cola, el job y la cuenta
   de servicio en `foods-infrastructure` y el adaptador de Cloud Tasks;
7. ✅ motor SUNAT propio (`providers/sunat`): XML UBL 2.1, firma, `sendBill`
   y CDR; credenciales cifradas por perfil fiscal con llave maestra externa;
   XML y CDR descargables; validación del emisor. Aceptado en SUNAT beta;
8. emisión posterior desde Ventas y representación impresa (80 mm/A4 con QR);
9. nota de crédito, resumen diario y comunicación de baja (`sendSummary` y
   `getStatus` con ticket);
10. prueba en producción con el certificado y el usuario SOL de una empresa
    piloto;
11. ✅ `facturacion` disponible e incluido en Impulso y Escala (migración
    000099); los suscriptores actuales de esos planes lo reciben activo y un
    piloto en otro plan termina.

---

## Criterio para declarar un módulo 100% cerrado

Antes de mover cualquier módulo a **✅ 100% cerrado**, verificar:

- [ ] alcance funcional actual documentado y sin huecos conocidos;
- [ ] backend y persistencia reales, sin mocks;
- [ ] UI conectada a datos reales;
- [ ] sin catálogos de negocio hardcodeados en frontend;
- [ ] autorización por empresa y local donde corresponda;
- [ ] permisos definidos;
- [ ] estados loading, error y vacío;
- [ ] responsive desde 390 px;
- [ ] contrato OpenAPI actualizado;
- [ ] migraciones reversibles;
- [ ] pruebas unitarias/integración relevantes;
- [ ] lint, typecheck, tests y build verdes;
- [ ] auditoría funcional del flujo completo;
- [ ] documentación de este archivo actualizada.

## Regla de mantenimiento

Cada vez que se cierre una prioridad:

1. actualizar este documento en el mismo PR/commit;
2. mover el módulo al estado correcto;
3. registrar la nueva prioridad en **CONTINUAR DESDE AQUÍ**;
4. actualizar fecha, rama y commit base auditado;
5. no borrar el historial conceptual: resumir qué quedó cerrado y qué dependencia
   habilitó la siguiente fase.

## Atención de mesa: cuenta y destinos

Secuencia obligatoria: Mesa Libre → primer pedido / Cuenta Abierta / Mesa Ocupada → preparación por Cocina o Barra (o Sin preparación) → mozo confirma entrega de todos los productos → puede agregar otra ronda solo mientras Abierta → Cerrar cuenta → Por cobrar / Mesa Ocupada → pago parcial mantiene Por cobrar → pago completo + todos entregados finaliza atención y libera mesa. Cierre y cobro anticipados se bloquean tanto en interfaz como en API. No se agregan productos ni se reabre después del cierre.

La confirmación del mozo es un único botón «Confirmar entrega» en el pie del
detalle de Salón/Pedidos. Requiere todos los productos pendientes por entregar y confirma
el conjunto en una transacción; las entregas anteriores no se repiten. No hay
acciones individuales por producto en la interfaz. El destino y el estado por
producto se conservan únicamente como información de seguimiento.

Implementación: una cuenta por atención, mozo asignado, consumos adicionales idempotentes sin reenviar productos previos, destinos Cocina/Barra/Sin preparación, seguimiento por producto con confirmación global de entrega, cierre para cobro y liberación automática con cuenta cerrada + pago completo + consumo entregado. Rol Encargado de barra y permiso independiente `bar.manage`, añadido automáticamente solo al Administrador de empresa. La migración 73 se verifica en PostgreSQL temporal; debe aplicarse al entorno junto con el backend y frontend actualizados.
