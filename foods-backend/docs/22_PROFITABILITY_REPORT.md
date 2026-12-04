# Informe de rentabilidad

Disponible en `GET /v1/admin/reports/profitability`. Usa exclusivamente empresa
y local de la sesión, el periodo en la zona horaria del local y el pool de
lectura aislado de Informes. No admite `locationId`, consolidado de empresa ni
filtro de canal. La UI hereda el local de la barra superior.

## Acceso

Además de `dashboard.read`, exige `orders.read`, `inventory.read` y los módulos
efectivos `reportes`, `recetas` e `inventario`. Plataforma conserva su acceso
global. El backend vuelve a consultar permisos, módulos y plan dentro del
snapshot del informe. No se agrega un módulo comercial ni se amplía Gastos.

## Costo histórico

Aplicar `000178_profitability_cost_snapshots` antes de desplegar el backend.
Inventario captura `order_item_cost_snapshots` después del consumo, dentro de
la misma transacción del pedido: alta manual, QR, delivery, rondas y edición.
La creación de líneas se reconoce por `created_at=transaction_timestamp()`;
una ronda no completa retrospectivamente líneas antiguas sin costo.

- Producto con inventario: costo promedio del local retenido por el bloqueo
  de consumo.
- Receta al vender: cantidades base, rendimiento y merma por ingrediente,
  valorizados con los promedios bloqueados durante el consumo.
- Preparación por lotes: costo histórico ponderado de las asignaciones del
  producto en esa transacción. No se usa el costo de la receta actual.
- Combo: suma de los costos de sus selecciones, por la cantidad del combo.
- Sin receta ni control de inventario, ingrediente sin costo positivo, lote
  sin asignación valorizada o línea con modificadores sin costeo propio: costo
  desconocido (`NULL`). No se supone que sean productos gratuitos.

La captura también conserva el nombre de categoría. Las líneas ya capturadas
no se actualizan por compras, cambios de costo, receta o categoría. Reemplazar
las líneas de un pedido editable elimina sus capturas por FK y registra las
nuevas dentro de esa edición. La migración no inventa costos de ventas previas.
Su reversión elimina solo las capturas, no pedidos, pagos ni Kárdex.

## Lectura de los resultados

La venta de productos se reconoce en el primer instante válido en que el saldo
neto acumulado en orden cronológico —cobros menos devoluciones— alcanza el
total del pedido. Pagos divididos y pagos posteriores no la duplican. El
reconocimiento no puede preceder la fecha de creación de la primera línea que
conserva el pedido: un pedido totalmente devuelto y luego editado no reutiliza
sus cobros brutos anteriores como una venta nueva. Si al crear las líneas
vigentes ya había saldo neto suficiente, se reconoce en ese momento.

Los abonos incompletos y los pedidos cancelados se excluyen. Solo las
devoluciones posteriores al primer reconocimiento válido reducen los ingresos
reconocidos; se registran en su fecha, aunque la venta fuera anterior al
periodo. Una devolución de dinero no demuestra reposición del alimento:
reduce ingresos sin revertir el costo de venta.

El análisis usa las líneas vigentes de pedidos no cancelados. No reconstruye
las versiones eliminadas de un pedido editado después de una devolución ni
funciona como libro contable.

El ingreso de productos es el total comercial sin delivery, distribuido por
el valor relativo de las líneas; cualquier diferencia comercial del pedido
queda repartida con el mismo factor. Las devoluciones se distribuyen entre
productos y delivery de forma proporcional. No se incluyen propinas ni pagos
de reservas aún sin aplicar a un pedido de productos.

Los importes conservan los impuestos incluidos en el precio de venta; el
resultado es margen comercial de los productos, no utilidad neta contable ni
base imponible. No descuenta gastos operativos, comisiones ni impuestos.

El margen suma exclusivamente `costedSales - recordedCost`. Si ninguna línea
tiene costo completo, margen y porcentaje son `null`; el porcentaje también
es `null` cuando las ventas con costo no tienen base positiva. Las ventas sin
costo y su cantidad de líneas se muestran aparte, incluso cuando una mezcla
de líneas completas e incompletas corresponde al mismo producto.

Se muestran por separado merma y consumo del personal de lotes cerrados en el
periodo, con el costo del lote. No se vuelven a descontar del margen ni se
consideran un registro completo de todas las pérdidas del local.

Productos y categorías se ordenan por aporte de margen. El ranking devuelve
como máximo 200 productos; `summary.productCount` informa el total antes de
ese límite. El resumen y las categorías incluyen todos los productos del
periodo. Los totales se suman en PostgreSQL con `numeric` y se redondean al
final usando la precisión de la moneda del local. Los mismos datos se exportan
a Excel y PDF; un margen desconocido queda vacío en Excel y como «—» en
pantalla/PDF.

## Verificación

Con PostgreSQL desechable migrado:

```powershell
go test ./internal/modules/reporting/... ./internal/modules/inventory/infrastructure/postgres -count=1
go test -p 2 ./...
go vet ./...
go build ./cmd/api
```

`profitability_report_test.go` verifica pagos divididos, reconocimiento inicial,
devoluciones de ventas anteriores, exclusión de delivery, costos desconocidos,
mermas de lotes, vacío, alcance por local y consulta única de datos.
`order_costs_test.go` cubre receta con merma, combo, lote, costo incompleto,
captura inmutable y ausencia de backfill sobre líneas antiguas.

### Registro local del 2026-12-03

Verificación completada contra PostgreSQL 18 efímero migrado: suite Go
completa, pruebas dirigidas de Pedidos/Inventario e informes, `go vet` y builds
del API y migrador. Incluye exclusión de pedidos cancelados y preservación de
los totales y categorías con 205 productos frente al ranking de 200. La
migración 000178 pasó aplicación, reversión y nueva aplicación en una segunda
base de QA vacía. OpenAPI se parseó con 928 referencias resueltas.

La revisión de interfaz y exportaciones se documenta en
[`../../foods-admin-web/docs/07_TESTING.md`](../../foods-admin-web/docs/07_TESTING.md).
Estas comprobaciones locales no declaran cerrado el módulo Reportes ni el
alcance completo de costeo.
