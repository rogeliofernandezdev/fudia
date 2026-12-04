# Consultas de informes

Optimización del 2026-12-03, en el adaptador PostgreSQL de `reporting`.
Los modelos de respuesta permanecen iguales; OpenAPI documenta también el
error temporal de capacidad `503 reports_busy`.
Los informes siguen siendo consultas bajo demanda, sin actualización en vivo.

Los informes agrupan por tipo de atención (Salón, Recojo en local, Delivery),
con el catálogo central `orders/contracts.ServiceChannels` en
`meta.channelOptions`. La proyección SQL compartida normaliza `whatsapp` a
`salon` y `mostrador` a `recojo`, tanto en los filtros como en sus desgloses;
no reescribe pedidos ni altera el total global. El parámetro heredado
`channel=whatsapp` se acepta como alias de `salon`. Esta agrupación no añade
consultas a la base ni modifica el alcance del local de la sesión.

## Lecturas y alcance

| Proyección | Antes | Después |
| --- | --- | --- |
| Capacidades de usuario no global | 3 consultas | 1 consulta |
| Datos de Ventas | 4 consultas | 1 consulta |
| Datos de Productos | 2 consultas | 1 consulta |

Estas cifras excluyen el inicio/fin de la transacción, la metadata del local
y `SET LOCAL statement_timeout`. Los permisos se vuelven a leer en cada
petición, dentro del mismo snapshot de solo lectura y `REPEATABLE READ`;
no se introduce caché de autorización ni de resultados financieros.

## Aislamiento y consultas a demanda

Los informes históricos tienen un pool de lectura propio, independiente del
que usan caja, pagos, pedidos y el dashboard. Se crea sin `Ping`, sin conexiones
mínimas ni precalentamiento: abre conexiones cuando se solicita un informe,
no ejecuta consultas periódicas y cierra conexiones que llevan 30 segundos
sin uso (en la siguiente revisión de mantenimiento del pool).

El pool usa hasta dos conexiones adicionales por instancia (una si el pool
operativo tiene menos de cuatro). Mantiene `default_transaction_read_only=on`
y la unidad de trabajo del informe utiliza ese mismo pool para conservar el
snapshot de solo lectura `REPEATABLE READ`. No se separan ni duplican los datos.

La admisión ocurre antes de abrir una transacción: hasta 250 ms de espera por
capacidad; si sigue ocupada responde `503 reports_busy`. La ejecución completa
tiene un límite de 10 segundos, además del límite SQL de 8 segundos por
sentencia y un máximo de espera de bloqueos de un segundo. Cancelar la petición
interrumpe la consulta y conserva un contexto breve independiente para liberar
la transacción. No se encolan consultas pesadas en las conexiones operativas.

El servidor PostgreSQL sigue siendo compartido; este aislamiento protege las
conexiones, mientras que los índices, límites y agregaciones reducen el trabajo
del servidor. El presupuesto global de conexiones debe incluir estas dos
conexiones por instancia al dimensionar el despliegue.

Ventas comparte la agregación de pagos, devoluciones y propinas entre sus
proyecciones con `GROUPING SETS`. El redondeo ocurre después de sumar en PostgreSQL.
Se conservan devoluciones de cobros anteriores al periodo, días solo con
propinas, montos netos negativos y pagos parciales sin duplicar pedidos.

Productos comparte las líneas de pedidos pagados entre sus dos rankings.
El límite de 200 productos se conserva; las categorías siguen incluyendo
todas las líneas del periodo, no solo los productos que entran en ese límite.

La proyección compartida de pedidos pagados comienza con los pagos del rango
indexado por empresa, local y fecha, en vez de buscar el último pago de todos
los pedidos históricos. Excluye pedidos con pagos posteriores al fin del
rango, conservando la definición anterior de último pago. También beneficia
a Mozos y Clientes. Las fechas se interpretan con la zona horaria del local.

## Índices y despliegue

Aplicar la migración `000177_report_query_indexes` con el migrador habitual:

- `payment_tips_location_created_idx`: empresa, local y fecha de propina.
- `orders_cancelled_updated_idx`: empresa, local y fecha de actualización,
  parcial para pedidos cancelados; se utiliza en Anulaciones y Mozos.

Pagos y devoluciones reutilizan los índices temporales y por pedido ya
existentes. La migración incluye su reversión y no modifica datos de negocio.

## Verificación reproducible

`reports_integration_test.go` usa tablas temporales de sesión en PostgreSQL
para comprobar totales, pagos divididos, depósitos sin pedido, límites de
fecha local, pagos posteriores al rango, aislamiento de local/empresa,
redondeo decimal, revocación de permisos y el número de consultas emitidas.

Con `DATABASE_URL` apuntando a una base desechable:

```powershell
go test ./internal/modules/reporting/... -count=1
go test ./internal/modules/reporting/infrastructure/postgres -run '^$' -bench BenchmarkReportPaidOrdersWindow -benchtime=5x -count=1
go test ./internal/modules/reporting/infrastructure/postgres -run '^$' -bench BenchmarkReportsWithVolume -benchtime=3x -count=1
```

El benchmark compara el plan anterior y el nuevo con 10 000 pedidos
históricos y un pedido en el periodo seleccionado. Son mediciones locales;
no representan la latencia del servicio desplegado ni sustituyen la
observación con datos y distribución de carga de cada entorno.

Medición final local del 2026-12-03, PostgreSQL 16.16, cinco iteraciones por caso:
31.55 ms/consulta antes y 1.25 ms/consulta después (aproximadamente 25 veces
menos tiempo para esta búsqueda). Incluye la llamada del cliente local.
`EXPLAIN (ANALYZE, BUFFERS)` confirma que los accesos a buffers locales bajan
de 30 148 a 11 y que las búsquedas del último pago bajan de 10 001 a una en
este escenario. El lookup del pedido también usa su clave primaria, sin
recorrer todos los pedidos del local.

Verificación completada con PostgreSQL temporal migrado hasta 177: suite
completa `go test -p 2 ./...`, `go vet ./...` y builds del API y migrador.
La base de pruebas se configuró en UTC, igual que CI; las pruebas de informes
siguen comprobando los límites del día de un local en `America/Lima`.

Comprobaciones de aislamiento: una consulta completa conserva permisos y
metadatos y termina aunque todas las conexiones operativas estén ocupadas;
saturar el pool de informes tampoco bloquea una consulta operativa. Las
pruebas de admisión verifican que espera, cancelación y fallos no consuman ni
retengan conexiones adicionales.

Benchmark local adicional con 30 000 pedidos (20 000 históricos y 10 000 en
el mes), tres iteraciones por caso: Ventas de un día 17.3 ms, Productos de un
día 24.5 ms, Ventas de 30 días 236.5 ms y Productos de 30 días 304.5 ms. Estos
tiempos miden las consultas completas del repositorio, no solo la búsqueda
del último pago; siguen siendo resultados locales, no un SLO productivo.
