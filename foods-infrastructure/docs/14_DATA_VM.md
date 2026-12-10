# PostgreSQL y Redis en una VM de desarrollo

Decisión del usuario, 2026-12-10: sustituir Cloud SQL y Memorystore en `gcp-dev`
por PostgreSQL y Redis en una misma VM. Se eligieron explícitamente **2 GiB**
porque los datos son de prueba. Esta decisión no cambia AWS, producción, SSE,
Firestore, Cloud Tasks ni el worker continuo de Concierge.

## Recursos y límites

Configuración reproducible: [`gcp/data-vm/config.json`](../gcp/data-vm/config.json).

| Recurso | Valor |
| --- | --- |
| Proyecto | `project-fb804674-13ae-4b1f-b63` |
| VM | `fudia-data-dev`, `e2-small`, 2 GiB, CPU compartida |
| Zona | `us-central1-a` |
| Disco de arranque/datos | 20 GB Balanced PD, sin borrado automático con la VM |
| VPC/subred VM | `fudia-dev` / `fudia-data-dev`, `10.60.1.0/28` |
| IP interna reservada | `10.60.1.2` |
| Clientes Cloud Run | Direct VPC por `fudia-run-dev`, `10.60.2.0/24` |
| PostgreSQL | 18, TLS verificado; límite 1100 MiB, buffers 128 MiB, 60 conexiones |
| Redis | 7.2, TLS verificado y AUTH; límite 384 MiB, `maxmemory 256mb`, `noeviction` |
| Copias | `gs://fudia-data-backups-dev-64178523363`, privado, separado de fotografías |

No publicar 5432 ni 6379 a Internet. Las únicas reglas ingress de esta VM permiten
esos puertos desde la subred de Cloud Run y SSH desde IAP `35.235.240.0/20`.
El SSH del traslado usa una clave temporal y bloquea las claves del proyecto.
La IP externa temporal de instalación ya fue retirada. Private Google Access en
la subred permite Secret Manager/GCS sin IP pública.
Para actualizar paquetes del host, preparar salida temporal controlada; no crear
un NAT permanente solo para las bases de prueba.

No es una configuración HA ni una certificación de capacidad productiva. Antes
de aumentar carga, medir memoria, latencia, CPU compartida, conexiones y disco.
Cloud Run API debe usar `DATABASE_MAX_CONNS=4`; processor y migrador, 2.

## Instalación y secretos

`bootstrap.sh` instala Docker desde Ubuntu y resuelve las imágenes oficiales
`postgres:18-bookworm` y `redis:7.2-bookworm` por digest. Construye el contenedor
PostgreSQL con Python estándar para archivar WAL. Los IDs/digests quedan en la
VM; no se actualizan imágenes automáticamente al reiniciar.

`cloud.py initialize` genera TLS y credencial Redis en la VM; conserva la
contraseña PostgreSQL del origen. Publica el bundle privado y las conexiones en
Secret Manager. El valor de ninguna credencial pasa por logs, argumentos de CLI,
GitHub Variables ni el repositorio. `materialize` recupera el bundle de versión
numérica y escribe configuración/llaves únicamente en `/run/fudia-data` (tmpfs).
Los datos y las copias locales se guardan en el disco cifrado administrado de GCE.

| Secreto | Consumidor |
| --- | --- |
| `data-vm-runtime-fudia-dev:1` | Solo identidad de la VM |
| `database-url-vm-fudia-dev:1` | API, migrador y processor |
| `postgres-ca-vm-fudia-dev:1` | Los mismos tres, montado en `/var/run/secrets/postgres/ca.pem` |
| `redis-url-vm-fudia-dev:1` | HTTP, worker y preflight de Concierge |
| `redis-ca-vm-fudia-dev:1` | Los mismos consumidores Redis |

SQL exige `sslmode=verify-full` y la CA montada; Redis conserva validación de CA
y de identidad del servidor. No desactivar TLS para hacer funcionar el cambio.
La excepción anterior de usuario SQL compartido se conserva en este entorno de
prueba; la separación de roles de producción sigue pendiente.

## Variables de despliegue

En GitHub Environment `gcp-dev`, conservar las otras referencias y actualizar:

```text
GCP_DATABASE_NETWORK=fudia-dev
GCP_DATABASE_SUBNET=fudia-run-dev
GCP_DATABASE_CA_SECRET=postgres-ca-vm-fudia-dev:1
GCP_MIGRATION_DATABASE_SECRET=database-url-vm-fudia-dev:1
GCP_IMAGE_PROCESSOR_DATABASE_SECRET=database-url-vm-fudia-dev:1
DATABASE_MAX_CONNS=4
```

Retirar `GCP_CLOUD_SQL_INSTANCE`; dejar `GCP_VPC_CONNECTOR` vacío. En
`GCP_BACKEND_SECRETS`, reemplazar únicamente la referencia de `DATABASE_URL` por
`database-url-vm-fudia-dev:1`. En `GCP_CONCIERGE_SECRETS`, cambiar solo `REDIS_URL`
a `redis-url-vm-fudia-dev:1`; `GCP_CONCIERGE_REDIS_CA_SECRET` pasa a
`redis-ca-vm-fudia-dev:1`. No modificar credenciales Meta ni la clave de integración.
`GCP_CONCIERGE_SUBNET` pasa a `fudia-run-dev`, en la misma VPC. La subred nueva
tiene margen para las reservas de IP de revisiones simultáneas de Direct VPC;
no se amplía irreversiblemente la subred anterior de Concierge.

El desplegador valida los tres modos excluyentes: socket Cloud SQL, conector
histórico o Direct VPC. En Direct VPC retira el socket y monta la CA en API,
migrador y processor. Al cambiar desde un conector antiguo en un Job, retirarlo
antes de activar Direct VPC; el origen de esta migración no tiene conector.
`gcloud run jobs deploy` retira el socket con `--set-cloudsql-instances=`;
`--clear-cloudsql-instances` se usa solo en servicios.

## Copia y corte

1. Revisar recursos, identidades y versiones activas; conservar revisiones y
   variables anteriores. Confirmar que no haya un pipeline concurrente.
2. Crear la VM y el bucket privado. Preparar TLS y accesos mínimos por secreto.
3. Para la copia de ensayo, usar Cloud SQL Auth Proxy **solo en loopback**,
   con la identidad de VM y sin claves JSON. `source-dump rehearsal` mantiene un
   snapshot MVCC exportado mientras obtiene el dump y los recuentos: las
   escrituras concurrentes del origen no invalidan la comparación.
4. `restore <directorio> fudia_rehearsal` restaura en una base aislada y compara
   todas las tablas. No importar sobre una base destino poblada.
5. Exportar Redis mediante Memorystore a un objeto RDB único del bucket. Su
   identidad administrada necesita lectura de metadatos de bucket y escritura
   de objetos. Restaurar el RDB en Redis 7.2; verificar formato, AUTH/TLS y claves.
6. Antes del corte, comunicar la interrupción de prueba, poner a cero el API,
   processor, HTTP/worker de Concierge y esperar el drenaje. Conservar imágenes
   y referencias originales. No reinicializar usuarios ni ejecutar bootstrap.
7. Obtener copias finales con las escrituras detenidas. Restaurar PostgreSQL en
   `postgres`, verificar recuentos y restaurar el RDB final de Redis. Los mensajes,
   sesiones, carritos, secuencias y registros de idempotencia deben conservarse.
8. Crear backup externo y restaurarlo en otro contenedor aislado. Solo entonces
   desplegar las candidatas con Direct VPC, nuevas referencias y límites de pool.
9. Promover primero la revisión exacta de Concierge mientras sigue a cero y
   recién después reactivar su escalado; así no vuelve a escribir en Redis de
   origen. Activar el worker nuevo, verificar `/health/ready`, `/ready`, lectura
   autenticada y sesiones existentes, y actualizar variables de CI.
10. Retirar el proxy y los permisos temporales de copia. Cloud SQL y Memorystore
    no se borran automáticamente. Su retiro exige la decisión explícita del
    operador después de validar el destino y conservar las copias.

Volver al origen después de recibir escrituras nuevas en la VM exige
reconciliarlas/copiar los datos actualizados. Restaurar tráfico a una revisión
vieja no realiza esa reconciliación. Nunca mantener escritores en dos bases.

## Respaldos y recuperación

`fudia-data-backup.timer` está habilitado y ejecuta desde las 06:00 de Lima, con
un desfase aleatorio de hasta cinco minutos, una copia lógica de PostgreSQL,
una base física con WAL y un RDB de Redis.
PostgreSQL archiva WAL a GCS con timeout de cinco minutos; el RPO depende de que
el archivado termine correctamente. Redis usa AOF cada segundo y snapshots;
su copia externa es diaria. RPO/RTO productivos no están certificados.

`cloud.py verify-backup <timestamp>` descarga de GCS la base física, verifica
hashes y `pg_verifybackup`, y arranca una instancia aislada para comprobar que
recupera. La restauración usa filtros de extracción de tar y nunca toca el
directorio del PostgreSQL activo. Las copias lógicas/RDB permiten recuperación
adicional. Para PITR, recuperar una base física y aplicar los WAL del prefijo
`postgres/wal/` hasta el objetivo elegido, con PostgreSQL de versión compatible.

El bucket tiene protección de acceso público, versionado y retención mínima de
siete días. **No tiene una regla de borrado automático**: el intento de configurar
14 días fue rechazado por revisión automática por falta de autorización explícita.
Conservar las copias hasta acordar su limpieza; vigilar el crecimiento y su costo.
Los directorios físicos locales que solo son temporales de subida se eliminan
tras verificar que todos sus objetos fueron almacenados fuera de la VM.

## Verificación

- Infraestructura JS: 77 pruebas aprobadas y comprobación sintáctica de los
  desplegadores afectados, 2026-12-10.
- Helper VM: Ruff, mypy con plataforma Linux, compilación Python y seis pruebas
  de protección de destinos, idempotencia, WAL y redacción de errores aprobadas.
- Imagen PostgreSQL construida y runtime PostgreSQL 18.7/Redis TLS comprobado.
- Ensayo PostgreSQL: 153 tablas verificadas contra un snapshot consistente.
- Corte final: 153 tablas PostgreSQL comparadas con el origen; 211 claves Redis
  restauradas desde el último RDB con los escritores detenidos.
- Copia física `20261210T142421Z` descargada de GCS, verificada con
  `pg_verifybackup` y arrancada en un contenedor aislado con 153 tablas.
- API y processor conectan a PostgreSQL por TLS; Concierge HTTP y worker
  conectan al Redis nuevo. `/health/ready` y `/ready` responden correctamente,
  con `queue`, `sessionStore` y `foodsBackend` listos. La sesión web existente
  conserva acceso y carga los siete clientes del entorno.
- VM con carga de prueba: 620 MiB usados, 1339 MiB disponibles, disco con 15 GiB
  libres. Esta observación no sustituye una prueba de capacidad.
- GitHub Environment actualizado al destino; proxy de copia detenido, permisos
  temporales retirados e IP pública eliminada. Backup completo
  `20261210T144322Z` subido y restaurado desde GCS sin IP pública, con hashes,
  `pg_verifybackup` y arranque de 153 tablas aprobados; temporizador habilitado.
- Cloud SQL `postgres-fudia-dev` y Memorystore `fudia-redis-dev` eliminados con
  autorización del usuario el 2026-12-10, después de validar el destino y las
  copias externas. Ambas operaciones finalizaron sin error. API y Concierge
  siguieron respondiendo correctamente después del retiro.
  Las referencias antiguas de `config.json` documentan el origen de la copia;
  no deben reutilizarse para despliegues ni volver a ejecutar su importación.
- Despliegue completo de GitHub Actions aprobado con commit `eb8ce747`:
  [ejecución verificada](https://github.com/rogeliofernandezdev/fudia/actions/runs/48574086225).
  Processor, API, frontend y Concierge completaron sus pruebas y publicación.
  Las revisiones activas de API/processor usan `database-url-vm-fudia-dev`;
  HTTP y worker usan `redis-url-vm-fudia-dev`, en `fudia-run-dev`. API respondió
  `version=eb8ce747` y Concierge confirmó sus tres comprobaciones listas tras
  el despliegue. Los próximos pushes no requieren reajustar estas variables.
