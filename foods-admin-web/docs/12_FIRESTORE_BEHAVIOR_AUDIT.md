# Auditoría de regresiones de interacción por Firestore

Fecha: 2026-12-13, America/Lima.

Resultado: tres diferencias de interacción corregidas en Comanda. Los
recorridos de la matriz siguiente se verificaron localmente; no aparecieron
otros defectos de aplicación en esas pruebas.

La petición es conservar los recorridos existentes al incorporar Firestore y
las reglas de sincronización. Esta revisión contrasta código, solicitudes
anteriores y pruebas de navegador; no interpreta cada archivo del commit como
un cambio de comportamiento ni da por probado todo el sistema por pasar tests.

## Alcance y referencia

Se comparó `6de5626b` con `b47961b6`: el cambio posterior `ffac8a6b` introdujo
la superposición. También se revisaron las diferencias anteriores desde
`f3530071^` para distinguir correcciones que ya habían sido solicitadas.
En los chats «Corregir actualización del modal» y «Agrupa productos y evita
recargas» constan la actualización del detalle al agregar consumo, el agrupado
en Cobro y la conservación del formulario. Esos comportamientos se conservan.

El commit `ffac8a6b` contiene 93 archivos, incluyendo pruebas, documentación,
infraestructura y backend. Ese número no representa 93 recorridos de interfaz
modificados. No se revirtieron cambios comerciales aprobados ni se modificaron
Firestore, sus reglas, contratos, permisos o persistencia para esta corrección.

## Regresiones confirmadas y corregidas

| Recorrido | Antes de `ffac8a6b` | Regresión | Corrección actual |
| --- | --- | --- | --- |
| Agregar productos o editar desde Salón; agregar desde Pedidos | La carta ocupa la pantalla sin el detalle encima | El detalle quedó montado con `inert` y `aria-hidden`, pero visible; su capa tapa Comanda | `hidden` con la regla compartida `.modal-backdrop[hidden]` oculta panel y fondo; la consulta sigue activa |
| Cerrar Comanda sin guardar | Vuelve al listado de Pedidos o al plano de Salón | El detalle vuelve a aparecer al cerrar la comanda | El cierre limpia también `detailId`; se conserva la confirmación de descarte de Comanda |
| Guardar una edición en Salón | Vuelve al plano con su confirmación habitual | Se dejó `detailId` abierto también para editar, aunque antes solo se abría al agregar consumo | `setDetailId(added ? o.id : null)` conserva ambas salidas diferenciadas |

No hace falta mostrar un modal para mantener actualizada su consulta. La
corrección conserva la suscripción durante la edición, sin exponer el detalle
oculto ni cambiar el destino de salida. Agregar consumo continúa volviendo al
detalle actualizado, como se había solicitado antes de esta regresión.

## Comprobación reproducible

Los componentes son los de producción, con HTTP y entrega de DTO sintéticos.
Se usan Chromium y viewports de 1440 y 390 px. No se escriben pedidos, cobros,
mensajes ni vinculaciones en servicios de restaurantes.

| Evidencia | Qué comprueba |
| --- | --- |
| `tests/order-consumption-browser.test.mjs` | Carta sin superposición; cierre al listado/plano; consumo confirmado y total actualizado; una escritura y un GET inicial del detalle; entrega y cierre de cuenta; borrador ante cambio externo/error; reintento con la misma clave |
| Prueba «editar una comanda» del mismo archivo | Cancelar y guardar una edición vuelven al plano; una escritura PATCH; confirmación habitual |
| `tests/checkout-refresh-browser.test.mjs` | Agrupado solicitado, cantidades vigentes, formulario sin reinicio, conservación de referencia y selección; una relectura puntual y cero sondeos |
| `tests/modal-sync-browser.test.mjs` | Detalles de Clientes, Caja, Ventas, POS, pagos Yape/Plin y Compras; edición de cliente; formularios de cobro, recepción, devolución y cierre conservados ante cambios externos |
| `tests/kitchen-sync-browser.test.mjs` | Iniciar y avanzar preparación; marcado por plato; llegada a tablero vacío; reconexión sin releer pantallas |
| `tests/courier-sync-browser.test.mjs` | Pasos actuales del motorizado; una lectura tras respuesta parcial; desconexión del seguimiento al terminar |
| `tests/external-live-browser.test.mjs` | Central vacía recibe oferta; cambios de central y vinculación WhatsApp; borrador conservado y ausencia de sondeos |

Las ejecuciones de esta revisión se conservan localmente en
`.cache/modal-overlay-fix/behavior-audit-{orders,edit,modals,operations,cash-close}.log`.
Las capturas `salon-1440.png` y `salon-390.png` muestran la carta sin el detalle
encima; `.cache/checkout-refresh` conserva las capturas y métricas de Cobro.

## Límites de la evidencia

La prueba de formulario de Caja agotó inicialmente su espera de 5 s justo
cuando vencía `liveThrottle:5000` del reporte. El registro posterior mostraba
el importe actualizado y el aviso con el conteo conservado. Se dio un margen
de render de 10 s en esa aserción y se repitió únicamente el escenario de
cierre: aprobado, sin consultas adicionales y conservando el conteo. No se
modificó el comportamiento de Caja para resolver ese límite de la prueba.

Las pruebas de navegador comprueban interacción, cachés, DOM y tráfico HTTP del
entorno sintético. No certifican el despliegue que se está usando, IAM ni la
publicación real de Firestore/Cloud Tasks. Esta revisión no ejecuta nuevas
pruebas cloud ni modifica infraestructura. Las evidencias cloud anteriores
conservan su alcance en `../../docs/13_REALTIME_CLOUD_TEST_PLAN.md`.

Se reutilizan lint, suite general (1043 aprobadas, 22 omitidas) y build ya
ejecutados en esta tarea, sin relanzarlos completos por los ajustes pequeños
de salida. Los archivos modificados reciben lint dirigido y typecheck, y los
recorridos que cambiaron se comprueban específicamente en navegador.
