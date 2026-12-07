# Cobro completo o por productos (2026-12-07)

Caja permite cobrar toda la cuenta, todo el saldo pendiente o productos y
cantidades elegidos por el cajero para una persona. No cambia pedidos, comandas,
stock ni el requisito de entrega y cierre previo de una cuenta de Salón.

`POST /payments` conserva el contrato anterior y añade `items`, con `orderItemId`
y `qty` decimal de hasta dos cifras. No acepta precios del navegador. Billing
bloquea el pedido, vuelve a leer cantidades y pagos vigentes, calcula el importe
exacto y registra pago, productos, movimiento de caja y comprobante en la misma
transacción idempotente. Una selección duplicada, ajena, ya pagada, excesiva o
con un importe diferente se rechaza sin efectos. El redondeo acumulado por línea
conserva los céntimos al repartir cantidades fraccionarias.

La migración `000181_itemized_payments` guarda snapshots en `payment_items`,
con claves compuestas que impiden cruzar pedido, empresa o local. No genera UUID
en clientes. Los pagos y comprobantes conservan sus UUID de PostgreSQL. El down
funciona sin datos asignados y rechaza descartar una división ya registrada.

Tras el primer pago por productos, omitir `items` cobra y asigna todos los
productos pendientes, con su propio comprobante. Un pago por monto que no cubra
ese resto se rechaza: debe elegir cantidades. El endpoint de varios medios no
mezcla pagos sin asignación con una cuenta ya dividida. Las cuentas antiguas
con pagos por monto siguen usando su saldo; no se inventa qué productos pagaron.

Cada cobro por productos puede pedir boleta o factura con su propio cliente,
importe y correlativo. Billing entrega a EInvoicing un snapshot interno que no
se decodifica del JSON público; los impuestos y datos fiscales siguen siendo
validados por la jurisdicción. `fiscal_documents.payment_id` identifica el pago;
el índice anterior se conserva para documentos de cuenta sin esa referencia.
El envío al proveedor sigue después del commit. La propina de toda la cuenta
se ofrece solo en el último cobro y se registra una vez, con las reglas previas.

`GET /pos/orders/{id}` devuelve en un snapshot de lectura repetible
`payableItems`, `hasItemPayments`, `itemPaymentIssue` y los productos, documento
y desglose de cada pago. Las cantidades se calculan con todos los pagos antes
del filtro de visibilidad de turnos. Los productos y documentos de los pagos se
leen juntos; no hay consulta por fila. Los resúmenes individuales se calculan
con el impuesto ya resuelto, sin nuevas consultas.

El ticket y la nota de venta con `paymentId` imprimen solo ese snapshot, su
importe, impuesto y medio de pago. Una cuenta sin `paymentId` conserva su resumen.
POS y Ventas permiten reimprimir desde cada pago. El resumen del pedido no toma
el comprobante de una persona como si representara toda la mesa.

Límites explícitos: la selección no se mezcla con garantías de reserva ni con
un costo de delivery; esos casos conservan el cobro por saldo. Una devolución
no fiscal de un pago por productos debe ser completa para liberar sus cantidades.
Un comprobante fiscal vigente requiere el flujo de nota de crédito, aún pendiente.
Al completar todo el saldo se finaliza la atención y se libera la mesa, como antes.

Pruebas: `billing/domain/payment_items_test.go`,
`httpapi/itemized_payments_integration_test.go` (PostgreSQL desechable),
`foods-admin-web/tests/itemized-payments.test.mjs` y la muestra de navegador
`foods-admin-web/tests/helpers/itemized-payments-preview.mjs`.
