# Beneficios y gasto de cortesías

Configuración administra **Grupos**, empresas externas, historial de cambios y
reporte de operaciones. El porcentaje pertenece al grupo; el cajero selecciona
al beneficiario y el backend valida grupo, empresa, local, cantidades, versión,
credencial y autorización. La creación y edición no cambian el estado desde el
formulario: activar y desactivar son acciones confirmadas del listado.

## Costo y gasto

Una unidad con precio comercial 30 y costo histórico 18, entregada como cortesía,
registra valor concedido 30, gasto de preparación 18 y cobro 0. El costo procede
de `order_item_cost_snapshots` y queda conservado en `order_benefit_items`.
No se vuelve a consumir inventario ni se usa el costo actual de la receta.

En Cobros, elegir el beneficio solo previsualiza el saldo y los importes por
producto. El borrador vive en el modal de cobro y se descarta al cerrarlo. Al
pulsar Cobrar, `payments/with-benefit` valida el pedido, el importe y el turno y
registra el beneficio y el pago en la misma transacción. Si el saldo queda en
cero, el mismo botón cierra la cuenta sin generar un pago ficticio.

Los beneficios de registros anteriores siguen vinculados a su turno original.
Las aplicaciones de la API independiente pendientes de atribución se vinculan
al primer cobro confirmado. Los registros históricos sin atribución conservan
su dato original.

El costo de preparación se registra como gasto automático en `expenses`:

- Un registro por beneficio, con categoría Cortesías, pedido, autor y costo
  histórico conocido. UUID generado por PostgreSQL e índice único de origen.
- Sin medio de pago ni `cash_shift_id` del gasto: el turno se obtiene del
  beneficio. No se inserta pago, egreso de caja ni movimiento de stock.
- Sin costo histórico no se inventa un gasto de cero. Con costo parcial, se
  registra solo el costo conocido y se indica que está incompleto.
- La anulación del beneficio anula su gasto en la misma transacción. La API y
  la interfaz impiden anularlo como un gasto manual, evitando un ingreso falso.
- Los costos históricos ya existentes se incorporan al listado de gastos al
  migrar, conservando fecha y anulación. No se inventa su turno de origen.

El reporte general de Caja incluye estos gastos por categoría. Rentabilidad
muestra **Gasto por cortesías** como parte del costo registrado, no como otra
deducción: una cortesía de 30 con costo 18 tiene margen conocido -18, no -36.
Conserva la política de reconocimiento al liquidar el pedido, incluida su
finalización por cortesía completa.

## Cierre de caja

El informe y su PDF separan descuentos, valor comercial de cortesías y gasto
histórico conocido. Incluyen cortesías completas sin cobros y conservan los
anulados en el detalle, excluyéndolos de los totales. El arqueo continúa usando
únicamente movimientos reales de efectivo.

El desglose se lee en una consulta agregada dentro de la transacción del informe
y se persiste con el cierre. Los snapshots de cierres anteriores no se reescriben:
la ausencia del nuevo campo se identifica como desglose histórico no disponible.
Los cambios notifican el tema `cash`; Firestore continúa como único canal en vivo.

## Validación

`benefits_cash_integration_test.go` cubre costo 18, reintento sin duplicación,
ausencia de pagos y egresos ficticios, anulación vinculada, costo desconocido y
snapshot de cierre. `TestProfitabilityCourtesyExpenseUsesHistoricalCostOnlyOnce`
comprueba venta 0, costo 18, gasto de cortesía 18 y margen -18.
Las pruebas requieren una base PostgreSQL desechable con la migración aplicada.

## Selección conjunta de beneficiarios (2026-12-14)

El modal edita un borrador con radiocheck y lo confirma con Guardar. No escribe al
marcar ni desmarcar. PUT /v1/admin/benefits/groups/{id}/members recibe hasta 500
cambios canónicos de personal o empresa externa, con el grupo y estado previos
esperados. Requiere benefits.associate; valida pertenencia, elegibilidad y grupo
activo para nuevas asignaciones. Una sola sentencia en lote bloquea propietarios
y asociaciones, comprueba todo y hace los upserts y auditoría. Un error revierte
la transacción completa. El estado previo también se comprueba al resolver un
conflicto de inserción concurrente, para evitar sobreescribir una asociación que
apareció mientras esperaba el bloqueo. La operación es idempotente. La respuesta
parcial indica updated y la web realiza una sola relectura autoritativa del
workspace con los helpers de sincronización; no hay polling ni una escritura por
fila. El endpoint anterior de asociación individual conserva compatibilidad.

TestBenefitMemberBatchIsAtomicScopedAndIdempotent cubre selección mixta, retiro,
reintentos sin auditoría duplicada, empresas ajenas, beneficiarios inactivos,
grupo inactivo, conflictos de estado previo y concurrencia sobre la misma identidad.
