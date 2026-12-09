# Asistencias

Implementación del documento funcional FUDIA del 29 de noviembre de 2026.
Migración `000182_attendance`; módulo comercial existente `personal`, en piloto
(`development`). No se añade a planes ni se activa en empresas automáticamente.
Se despliegan migración, API y web en ese orden. Plataforma puede habilitar el
piloto; los roles requieren acciones explícitas.

## Responsabilidades

`attendance` es dueño del colaborador (único por identificación y empresa, con
usuario opcional), condiciones históricas, políticas por vigencia, programación,
evidencia de asistencia, revisión y obligaciones validadas. Reutiliza `users`,
locales, perfiles fiscales, sesión y permisos existentes. El alta y edición de
personas se unifica en **Personal y roles** (`/v1/admin/staff`) mediante el
puerto `attendance/contracts.Directory`, compartiendo una sola transacción
PostgreSQL con `identity` para crear/vincular usuario y ficha laboral de forma
atómica sin duplicar formularios. El cargo laboral se sugiere desde el rol
asignado pero sigue sin conceder permisos de seguridad. Una persona puede cubrir
otros locales sin cambiar su local principal.

`billing` mantiene el desembolso: usa los repositorios existentes de gastos,
movimientos de caja y medios de pago. Obtiene las obligaciones por
`attendance/contracts.Ledger`; Asistencias consulta pagos mediante
`contracts.Finances`. No hay importaciones de implementaciones entre módulos.
La composición de producción y de integración conecta los mismos adaptadores.

OpenAPI raíz referencia `api/attendance.yaml`, con todos los DTO y operaciones.
Los importes nuevos son enteros en unidades menores; UUID persistidos siempre
se generan en PostgreSQL. Ningún identificador generado se presenta como nombre.

## Programación y tiempo trabajado

Un horario tiene vigencia explícita de hasta 366 días y tramos semanales; la
programación materializa las jornadas en un batch. Su edición crea otra versión
y cancela únicamente jornadas futuras sin marcas del horario sustituido, sin
eliminar evidencia ni reescribir el pasado. Los cruces se comprueban para todos
los locales con el colaborador bloqueado. Inactivar conserva la programación
existente y muestra que debe resolverse; no permite nuevas asignaciones.

Cada jornada contiene todos los tramos de su fecha de origen. Una hora final
menor que la inicial termina al día siguiente. El intervalo sin programación
entre tramos no es tiempo trabajado. Los descansos fijos y marcados son
excluyentes. La salida final cierra la jornada, incluso anticipada; una salida
entre tramos permite otra entrada cuando comienza el siguiente tramo.

La marcación ordinaria recibe solo acción y posición puntual. PostgreSQL fija
la hora bajo bloqueo del colaborador/jornada. Se verifica usuario vinculado,
empresa/local, secuencia, inicio del tramo, coordenadas del local efectivo y
precisión. Se exige `distancia + precisión <= radio` y la precisión máxima
configurada. No se aceptan posiciones no finitas, seguimiento continuo ni hora
manual. Radio y precisión no tienen un valor universal supuesto.

Se conservan retraso real y exceso de tolerancia por separado. Una prolongación
sigue perteneciendo a la jornada habitual; nunca crea un jornal. El jornal se
programa previamente con actividad e importe, se marca y se valida antes de
habilitar su pago inmediato.

## Políticas y feriados

Las políticas se versionan por fecha. Un campo nulo/vacío del local hereda el
valor de empresa. Crear una versión sustituye la configuración completa de ese
ámbito desde su vigencia; debe incluir los valores locales que se conservan.
La política de empresa requiere el rol reservado Administrador de empresa.

El calendario se carga por país del perfil fiscal y año, con fechas/nombres y
enlace HTTPS a la fuente oficial proporcionada por el administrador. El sistema
conserva esa fuente y no autentica automáticamente su carácter oficial. La
consulta anual es una lectura; no realiza E/S remota durante transacciones.
No hay una lista legal de feriados ni recargos codificada en el cliente.

El calendario es independiente de la decisión de apertura y del descanso
semanal. Se puede programar trabajo en un feriado. Sin programación, el
colaborador puede registrar evidencia GPS de trabajo en feriado para revisión;
se rechaza si ya hay jornada aplicable, incluido un turno nocturno en curso.

## Correcciones y remuneración

Las correcciones, justificaciones, validaciones y cancelaciones conservan actor,
fecha y motivo; corregir incluye valores originales y corregidos. No se
fabrican marcas ausentes. Se prohíbe corregir o validar la propia asistencia.
Justificar y remunerar una ausencia son atributos independientes, sujetos al
régimen aplicable; la opción administrativa no sustituye derechos obligatorios.

Una corrección posterior no queda bloqueada por un cierre mensual ni por pagos:
la obligación pasa a `needsReview`, conserva desembolsos y suspende pagos nuevos
hasta recalcular y revalidar. Si el resultado es inferior a lo ya desembolsado,
se conserva la corrección y se exige revisar el ajuste antes de habilitar más
pagos. No se genera automáticamente un descuento o recuperación al trabajador.

El reporte separa habitual, ajustes, adicionales, jornales, estimado, validado,
pagado y pendiente. Las tarifas diarias por día y las condiciones vigentes se
resuelven por fecha; por horas se usan minutos efectivos. La regla mensual
`calendar_days` debe seleccionarse expresamente: pondera condiciones por días
calendario y distribuye el sueldo entre locales según sus minutos programados.
Requiere consultar un mes completo; permite validar adelantos sin cierre mensual.

El descuento de ausencia solo se aplica con una regla configurada. No hay
descuentos de tardanza supuestos. Horas extra y feriados requieren importes
adicionales por hora configurados y revisión de la jornada; cuando faltan,
se informa pendiente de valorización. No es una planilla legal integral.

## Caja

Gastos ofrece «Pago de personal»: lista buscable de obligaciones habituales.
Egresos ofrece «Pago de jornal»: lista buscable de jornales validados. Se
reutilizan selector de medios, controles monetarios y confirmación de Caja.
`personnel.pay` y una asignación a turno abierto son obligatorios, también para
solicitar aprobación. Se bloquean obligación y turno; abonos concurrentes no
pueden superar el saldo. La clave idempotente guarda resultado y efectos juntos.

La política elige pago directo o aprobación. La solicitud guarda importe y medio
propuesto y usa la campana existente con audiencia `personnel_approver`.
`personnel.approve` permite decidir una sola vez, con motivo y sin aprobar una
solicitud propia. Aprobar no desembolsa: Caja confirma el importe/medio aprobados.
Rechazar no registra dinero. No se exige cierre mensual ni otra aprobación.

La remuneración habitual crea un gasto, también si es un adelanto; en efectivo
usa el gasto/movimiento atómico existente. El jornal se registra como egreso.
Cada desembolso conserva medio, autor, caja, obligación y vínculos financieros.
Los electrónicos se registran sin descontar efectivo. El reporte y PDF del
turno incluyen pagos de personal por medio; el cierre conserva su instantánea.

## Permisos, consultas y verificación

`attendance.self`, `attendance.read`, `attendance.manage`, `attendance.correct`,
`attendance.validate`, `personnel.pay`, `personnel.approve` se integran al editor
de roles existente. Solo el administrador reservado recibe permisos nuevos por
migración; los otros roles se configuran expresamente. El piloto no concede
acciones de seguridad. Todas las escrituras revalidan empresa y local.

El workspace usa batch y transacción de lectura repetible; recibe todas las
jornadas del período para el reparto interno y publica exclusivamente las del
local activo. La web usa una consulta por período, sin consultas por persona,
día o imagen. SSE `attendance` agrupa cambios y se aplica `liveThrottle`; la
marcación tiene polling solo mientras hay jornadas no finalizadas, como respaldo.
Los avisos ocultos y la recuperación de foco siguen el mecanismo global.

`domain/attendance_test.go` cubre tolerancia, GPS/precisión, secuencia, descanso
fijo/marcado, jornada dividida/nocturna, salida anticipada, horas adicionales,
modalidades, tarifas por día, ausencia remunerada, feriados y reparto por local.
`attendance_integration_test.go` recorre API y cookies reales: cuenta opcional,
duplicados, permisos propios/ajenos, GPS rechazado sin escritura, corrección e
historial, obligación mensual, revisión posterior, abonos con dos medios,
concurrencia, cobertura, jornal inmediato con aprobación, campana, calendario
anual, feriado no programado y justificación no remunerada.
La prueba web `tests-e2e/attendance.spec.ts` comprueba alta unificada en Personal y
roles, navegación de tres pestañas operativas en Asistencias (Marcaciones, Horarios,
Reportes), formularios, pendientes de Caja y peticiones, en escritorio y 390 px.
