# Ensayo cloud de sincronización: resultado y retirada

Fecha: 2026-12-12. Complementa `12_REALTIME_ACCEPTANCE.md`.
El usuario autorizó expresamente esta prueba y su entorno temporal después de
revisar alcance y límites («apruebo la prueba que solicitaste»). La autorización
incluye los despliegues de prueba propuestos, datos/colas separados y publicación
de imágenes; no permite cambiar tráfico operativo ni ampliar IAM local. No se
debe volver a solicitar esta misma autorización durante la ejecución.
El usuario excluyó el ensayo local de 60 minutos. La autorización no certifica
que el ensayo cloud de 150 segundos ya haya ocurrido; se registrará su resultado.

## Preflight inicial (histórico)

- Backend de desarrollo consultado con proyecto y región explícitos:
  `project-fb804674-13ae-4b1f-b63`, `us-central1`, servicio `fudia-api-dev`,
  revisión observada `fudia-api-dev-00286-won`.
- La identidad local disponible no pudo realizar `iam.serviceAccounts.signBlob`
  para el firmante configurado: preflight HTTP **403**. No se modificó IAM.
- Antes de la autorización no se había acreditado un entorno cloud aislado que contenga este árbol de trabajo,
  sus migraciones 190/191 y datos exclusivamente sintéticos. Consultar un
  servicio ya desplegado no equivale a probar estos cambios.
- Sí aprobaron reglas reales y SDK con los emuladores oficiales, API Go real,
  PostgreSQL aislado, veinte pagos y corte de respuesta después del COMMIT.

## Preparación necesaria

### Entorno temporal autorizado

Se autorizaron recursos de prueba con prefijo `fudia-acceptance-1212`, en
el proyecto y región ya verificados. No se modifica el tráfico de los servicios
actuales ni se concede `Service Account Token Creator` al usuario local.

| Recurso | Aislamiento autorizado |
| --- | --- |
| API y Concierge temporales | Servicios `fudia-acceptance-api-1212` y `fudia-acceptance-chat-1212`, mínimo 0, máximo 1 instancia cada uno |
| Datos | Base PostgreSQL nueva `foods_acceptance_1212`; Redis DB 15 solo si se verifica vacío y disponible, de lo contrario abortar |
| Colas | `fudia-acceptance-live-1212` y `fudia-acceptance-events-1212`, independientes de las operativas |
| Identidad | Cuentas runtime existentes con firma sobre sí mismas; no ampliar IAM local. Acceso a los recursos nuevos exclusivamente; no ampliar permisos operativos |
| Credenciales | Referencias privadas exclusivas del ensayo, sin valores en argumentos, logs, navegador ni Git |
| Ejecución | Runner `fudia-acceptance-runner-1212`, máximo un intento y una instancia; navegadores con datos sintéticos |
| Retirada | Detener el runner, comprobar que no quedan tareas propias, retirar solo recursos del inventario del ensayo; conservar evidencias sin secretos |

Esta propuesta usa aislamiento lógico de datos en la VM de desarrollo: comparte
CPU/memoria con `gcp-dev`. Si se exige aislamiento físico, hace falta otro
entorno y un presupuesto diferente. Crear estos recursos y publicar imágenes
de este árbol son despliegues de prueba expresamente autorizados. Se crearon
solo recursos con el prefijo inventariado; las evidencias se registran abajo.

1. Identificar y autorizar un entorno de prueba separado, con API/frontend de
   este cambio, base desechable, colas propias y credenciales de prueba.
   No reutilizar conversaciones, pedidos o colas operativas de restaurantes.
2. Aplicar migraciones antes del API y frontend. Registrar revisión exacta,
   ubicación/edición de Firestore, índices, TTL y configuración de escalado.
3. Ejecutar con una identidad de pruebas que pueda publicar DTO y firmar sus
   sesiones. Preferir un runner dedicado; este plan no propone ampliar IAM
   del usuario local ni extraer claves de servicio.
4. Usar Gemini simulado, pagos contables sintéticos y transportes externos
   desactivados. No enviar WhatsApp, correos ni ejecutar cobros bancarios.

## Límites autorizados

| Concepto | Límite |
| --- | --- |
| Ventana de carga | 150 s; después solo cleanup acotado |
| Restaurantes sintéticos | 1 |
| Sesiones simultáneas | Máximo 20, dos locales separados |
| Fuentes activas | Máximo 8 por sesión, 160 en total |
| Peticiones HTTP del runner | Máximo 1.200, incluidas cargas iniciales y comandos |
| Comandos que escriben negocio | Máximo 200; las reentregas conservan clave |
| Proyecciones Firestore estimadas | Hasta 3.000 escrituras |
| Lecturas Firestore estimadas | Hasta 5.000, incluidas iniciales y reconexiones |
| Presupuesto incremental propuesto | USD 2 estimados, autorizado; no es un tope automático de facturación |

Los límites HTTP/comandos/sesiones se deben imponer en el runner. Las lecturas
y escrituras Firestore son estimaciones hasta medir la entrega real y sus
reintentos; no equivalen a un tope duro de facturación. Las alertas GCP tampoco
lo son. Si se requiere un límite monetario duro, no ejecutar hasta acordar un
mecanismo verificable para el entorno aislado. No se ha calculado una cotización.

## Cronograma orientativo y parada

- 0–20 s: abrir sesiones y tableros vacíos; registrar listeners y lecturas base.
- 20–55 s: crear pedidos y competir por una mesa.
- 55–85 s: Cocina y adiciones desde Comanda, con padre y borrador conservados.
- 85–110 s: pagos concurrentes, central y motorizado con el flujo aprobado:
  «Recogí» también inicia el trayecto.
- 110–135 s: desconectar una sesión durante cambios de otros usuarios y volver.
- 135–150 s: comparar estados oficiales, historial, duplicados y filtros.

Al cumplirse 150 s, alcanzar un límite o fallar una aserción: detener nuevos
comandos y cerrar los navegadores. No purgar colas compartidas, cambiar tráfico,
modificar escalado operativo ni continuar carga para «ver si se recupera».
Limpiar solo recursos y registros propios identificados en el inventario del
ensayo. Si una espera comercial no cabe en 150 s, registrar el caso pendiente.

El informe deberá separar latencia fría, confirmación HTTP, COMMIT → Firestore
y Firestore → render. Reportar p50/p95 solo con muestras suficientes; registrar
peticiones, intentos, errores, listeners y consumo observado. El arranque desde
cero solo se acredita si el servicio aislado estaba efectivamente en cero;
`min instances = 0` por sí solo no demuestra ese estado.


## Ejecución autorizada (2026-12-12)

Inventario privado sin valores de secretos: `.tmp/realtime-acceptance/cloud-inventory.json`.
Proyecto `project-fb804674-13ae-4b1f-b63`, región `us-central1`.

- Base `foods_acceptance_1212` creada por un Job privado; migraciones hasta 192
  aprobadas en `fudia-acceptance-migrate-1212-2lh86`. La imagen temporal comprueba
  por URI y `SELECT current_database()` que el destino sea esa base antes de
  ejecutar API, migrador o runner. TLS conserva verify-full y CA privada.
- Redis DB 15 vacío verificado por `fudia-acceptance-redis-1212-9pgd6`, con TLS
  y comprobación de DB efectiva. Se rechaza un host/DB distinto y cualquier
  parámetro `db` en la URL deja de poder sobrescribir la selección aislada.
- API `fudia-acceptance-api-1212-00001-xm9`, imagen
  `us-central1-docker.pkg.dev/project-fb804674-13ae-4b1f-b63/artifact-fudia-dev/foods-acceptance-api@sha256:53034f4bcb2ef00806f0297401bcdd21557bab3617d8a8514c881a3411b343b8`:
  digest obtenido del JSON de despliegue, sin depender de una etiqueta mutable.
- API y chat temporales tienen min 0 / max 1; pool operacional 2 y pool de
  reportes máximo 1. Runner máximo una tarea, 2 CPU / 2 GiB, sin reintentos.
- Se reutiliza la firma ya permitida sobre sí mismas de `fudia-api-dev` y
  `fudia-concierge-http-dev`. No se concede firma al usuario local ni al worker.
  Los bindings añadidos dan acceso a secretos y colas nuevos del ensayo.
- Colas exclusivas `fudia-acceptance-live-1212` y `fudia-acceptance-events-1212`:
  20 despachos/s, concurrencia 8, cinco intentos, espera 1–60 s.
- El primer runner `fudia-acceptance-runner-1212-crgzp` comprobó la firma runtime,
  pero abortó a los 0,39 s: su preparador enviaba cuerpo `null` en un GET y Google
  lo rechazó con 400 antes de llegar a la API. Se corrigió únicamente la fixture;
  este intento no abrió navegadores ni ejecutó pagos. No cuenta como aceptación.

El primer preflight Redis también encontró un atributo inexistente del script
auxiliar antes de escribir. La repetición correcta indicada arriba aprobó.


Diagnóstico posterior: los intentos `6r9q5` y `k48kj` autenticaron el SDK, pero
las fuentes no estaban publicadas. La base aislada conservó diez señales con
`enqueue_failed` y tres fuentes sucias, ninguna publicada. Los GET de pantalla
respondieron 200; el SDK recibió `permission-denied` al solicitar documentos
ausentes, que las reglas no autorizan. Se completaron los bindings
`roles/cloudtasks.enqueuer` para API y HTTP Concierge exclusivamente en las dos
colas nuevas. No se amplió IAM local ni el de recursos operativos. El mecanismo
por cola está documentado por Google en
[configuración segura de colas](https://docs.cloud.google.com/tasks/docs/secure-queue-configuration?hl=en).
La lectura opcional de reglas desplegadas recibió 403; no se alteraron reglas
compartidas ni se concedieron permisos para inspeccionarlas.


### Arranque real desde cero (B16)

`cloud-instance-before.json` contiene para las 22:55:00 UTC una muestra con
`active=0` e `idle=0` de la revisión `fudia-acceptance-api-1212-00001-xm9`.
`cloud-cold-start-v2.json` registra la primera petición válida a
`/v1/platform/plans` a las 22:57:23.096934 UTC: HTTP 200, **0,629422322 s**,
y arranque `AUTOSCALING` a las 22:57:23.112563 UTC. Las siguientes muestras del
mismo endpoint fueron 12 y 9 ms con instancia caliente. Esto prueba un arranque
frío de la API; una sola muestra no permite estimar su p95 ni latencia fría de
cada pantalla. No se añadió heartbeat HTTP para mantener instancias encendidas.


`tvf5j` completó Comanda y veinte pagos SQL (veinte pedidos, total 800,00),
incluida la respuesta perdida después del COMMIT. Falló una suposición de la
fixture: en cloud ganó la segunda pestaña la coordinación. La prueba exige
ahora un único cliente SDK por identidad, independientemente de qué pestaña
gane. `4lv2g` pasó esa comprobación y se detuvo en el caso chat: el seed heredado
no tenía una ruta activa `FUDIA_WEB` y `/session` respondió 409. Se prepara esa
ruta exclusivamente en la base sintética y una mesa vacía. Ninguno de estos
intentos incompletos se declara como ensayo aprobado de 150 s.


## Resultado del ensayo aprobado

Ejecución **`fudia-acceptance-runner-1212-h7mws`**, exit 0. Ventana de navegador
**150.001 ms**; caso Go completo **157,47 s**, incluida preparación/verificación
final y cleanup. Cloud Run informa **3 min 19,2 s** para el Job con su arranque.
No se confunden estos tiempos con una carga superior a la ventana autorizada.
Evidencia: `cloud-runner-h7mws.json` y `cloud-runner-history.log`.

| Comprobación | Resultado observado |
| --- | --- |
| Sesiones/páginas | Tres identidades administrativas, cuatro páginas; además un visitante/página de chat. Máximo simultáneo: cuatro sesiones y cinco páginas, dentro del límite de veinte. |
| API del navegador administrativo | 55 solicitudes, 23 comandos; incluyen dos reintentos del mismo pago. Preparación y BFF de chat separados, sin llegar al límite de 1.200 solicitudes/200 comandos. |
| Comanda entre dispositivos | 40→48, mismo modal; detalle HTTP 1→1; comando→render del cajero: 1.412 ms, una muestra. |
| Pagos | Veinte filas, veinte pedidos, total 800,00; dos reintentos de una respuesta perdida recuperan el mismo pago. |
| Filtro, contador y detalle | Pendientes 20→19→0; sale la fila pagada y permanece el detalle oficial con saldo cero. |
| Observador | Cero GET adicionales por pagos o tres ciclos de red; el pago realizado con el cajero offline converge al reconectar. |
| Listeners | [4,3,0] en cajero/pagador/segunda pestaña del pagador; se mantiene un solo cliente remoto por identidad, cualquiera que gane la coordinación. Sin crecimiento por cada pago. |
| Latencia de pagos | Comando→convergencia de tres páginas, 19 muestras: p50 1.013 ms, p95 1.272 ms. No es una separación COMMIT→Firestore→render ni un SLA productivo. |
| Chat | Bienvenida por Redis + Cloud Tasks + Firestore real; reconexión sin HTTP de estado, recarga conserva IDs/roles/texto del historial completo sin duplicados y cierre deja cero apps Firebase. |
| Estado SQL al terminar | 63/66 fuentes históricas con publicación confirmada; tres corresponden a intentos iniciales fallidos/expirados. Cero fuentes activas pendientes. |

Los cuatro intentos que alcanzaron pagos acumularon **80 pagos sintéticos**,
80 pedidos y total 3.200,00 en la base desechable. El resultado del ensayo
aprobado es veinte; no se mezclan los acumulados con sus muestras de latencia.
No se usaron bancos, mensajes de WhatsApp ni correos. El chat solo ejecutó su
bienvenida determinista: no se enviaron consultas de carga a Gemini.

### Alcance y límites observables

Esta ventana cloud acredita Comanda, pagos, filtros/detalle, coordinación de
pestañas, red y conversación/historial. Cocina, competencia por mesa,
centrales/motorizado y aislamiento entre empresas/locales conservan su evidencia
local registrada en la matriz; no se declara que se repitieron todos esos flujos
en cloud. El atraso posterior al ACK de Tasks se inyectó y reparó localmente con
SDK/emuladores reales; no se atribuye a esta ventana una falla cloud de tres
minutos que no se provocó. El ensayo local de 60 minutos fue excluido por el usuario.

Firestore efectivo: **STANDARD, FIRESTORE_NATIVE, us-central1**, comprobado por
`cloud-firestore-location.json`. No se asumió su región. `cloud-resource-usage.json`
contiene métricas de los dos servicios/colas temporales, acumuladas entre todos
los intentos y con el retraso de ingestión propio de Monitoring:

- 896 peticiones a los servicios; incluyen tareas internas y preparación,
  además de las peticiones de navegadores. No son 896 GET de pantalla.
- 499 intentos de tareas en las colas propias.
- 111,58 s de instancia facturable, 185,90 CPU·s y 114,41 GiB·s en los servicios.
  Unidades verificadas con los descriptores oficiales de Monitoring. Estas
  cifras excluyen runner/jobs, VM y almacenamiento de imágenes; no son una factura.

Las métricas documentales del Firestore compartido no permiten atribuir con
rigor todas las lecturas/escrituras facturadas a estas sesiones. No se activó
logging global ni se alteraron reglas/IAM para forzar esa atribución. La factura
final y una comparación monetaria antes/después quedan **sin medir**; no se
inventa ahorro ni se convierte el presupuesto estimado de USD 2 en un tope duro.

### Retirada

Las colas propias se pausaron y ambos servicios se retiraron antes de limpiar
sus datos. El Job de Redis confirmó **25 claves retiradas y DB 15 vacía**, retiró
las **16 identidades Auth de prueba** y ejecutó **130 deletes idempotentes** de
rutas Firestore propias, incluidas rutas ya ausentes. La base
`foods_acceptance_1212` se eliminó correctamente en
`fudia-acceptance-data-1212-9789h`. Evidencia en `cloud-cleanup-evidence.json`.
La retirada de colas, jobs, secretos e imágenes quedó verificada al cerrar el informe.


El intento `5k6v4` recibió la bienvenida y el historial correcto; falló una
comparación de la fixture entre Markdown sin procesar y texto visual formateado.
`h7mws` verifica por separado la primera línea visible y los IDs/roles/textos
persistidos completos tras recargar. No se modificó el render del producto.
La eliminación inicial de un manifiesto hijo fue rechazada porque todavía lo
referenciaba su índice padre. Se retiran los tres paquetes de imágenes nuevos
completos, después de comprobar que todas sus versiones pertenecen al ensayo;
no se elimina el repositorio compartido ni imágenes operativas.


Cierre comprobado: `cloud-final-inventory-check.json` devuelve listas vacías para
servicios, jobs, colas, secretos y paquetes de imágenes del inventario. Se
retiraron **tres paquetes y diecisiete versiones** propias; el repositorio
compartido se conserva. El contenedor Redis local se eliminó tras verificar su
etiqueta de propiedad. La revisión operativa continúa en
`fudia-api-dev-00286-won`, la misma observada al inicio. No se publicó este cambio
sobre el tráfico operativo ni se amplió IAM del usuario local.

Imágenes exactas usadas (retiradas al terminar; fuentes y evidencia conservadas):

- API: `foods-acceptance-api@sha256:53034f4bcb2ef00806f0297401bcdd21557bab3617d8a8514c881a3411b343b8`.
- Chat: `foods-acceptance-chat@sha256:007d56bfb8a80760fce161c8a8a1b3122c6afd092c69f5a2e8a57255376509cf`.
- Runner aprobado: `foods-acceptance-runner@sha256:6ff0bcdc08f30843151c703acbc4266dd16704e06b4f61eb9303b96935625785`.

Validaciones de auxiliares: compilación Go de los tests cloud, tests/vet del
runtime que protege la base, sintaxis Node y ESLint de ambos helpers aprobados.
Se reutilizaron los gates completos anteriores y las comprobaciones del delta;
no se relanzaron suites generales por cambios de fixtures o documentación.
