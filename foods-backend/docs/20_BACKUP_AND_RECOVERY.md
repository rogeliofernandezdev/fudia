# Backups y recuperación

Runbook operativo del paquete «Plataforma y despliegue» (2026-11-29). Describe
los RPO/RTO declarados, qué cubre el código de este repositorio y qué queda
como paso humano o de infraestructura. Nada de esto certifica un entorno
productivo real: la medición y la aprobación siguen pendientes
(`docs/17_PRODUCTION_HARDENING.md`, filas 6.1–6.3).

## Objetivos declarados: RPO y RTO

| Objetivo | Valor declarado | Fundamento |
| --- | --- | --- |
| RPO (pérdida máxima aceptada) | ≤ 5 minutos con PITR activo; ≤ 24 h si solo cuenta el backup diario | `cloudsql-backup.policy.json` exige PITR con 7 días de registros de transacción en los tres entornos; el registro de transacciones permite restaurar a un instante |
| RTO (tiempo máximo de recuperación) | ≤ 4 horas para restaurar a una instancia/base aislada y validarla con `cmd/verify-restore` | Medición local previa: dump+restore de una base representativa tardó 33,6 s (docs/17); el tiempo restante es coordinación humana y arranque de servicios |

Estos son **objetivos de diseño**, no una medición certificada: el RPO/RTO real
exige medir la restauración del entorno real (tamaño de datos, ventana de
backup, velocidad de red y aprobaciones). Fijarlos formalmente es una decisión
de negocio pendiente (fila 6.3 de docs/17).

## Qué cubre el código

1. **Política de backups/PITR declarada y verificada** (no ejecutada):
   `foods-infrastructure/gcp/cloudsql-backup.policy.json` declara por entorno
   (dev, staging, production) el backup automático diario — ventana `04:00`
   dev/staging y `03:00` producción, hora `America/Lima` — con retención de
   7 días (dev/staging) y 30 días (producción), y PITR habilitado con 7 días de
   registros de transacción. `foods-infrastructure/gcp/cloudsql-backup.mjs`
   la valida (PITR exige backups; la retención de backups debe cubrir los
   registros; límites de Cloud SQL 1–365 y 1–7) y traduce el comando
   `gcloud sql instances patch` que aplica un operador:
   `node foods-infrastructure/gcp/cloudsql-backup.mjs patch-command production foods-postgres-prod`.
   Pruebas: `foods-infrastructure/tests/cloudsql-backup.test.mjs`.
2. **Verificador de restauración**: `foods-backend/cmd/verify-restore` solo
   acepta bases aisladas `foods_restore_*`; localhost por defecto y, con
   `-allow-remote-host`, un clon de Cloud SQL por TLS o socket `/cloudsql`.
   Toda conexión arranca en solo-lectura, corre en una transacción de solo
   lectura con `statement_timeout` acotado y reporta conteos de migraciones,
   organizaciones, pedidos, pagos, devoluciones, movimientos de stock,
   comprobantes, archivos fiscales y solicitudes idempotentes. Falla si hay
   claves foráneas sin validar, stock negativo o importes pagados inconsistentes.
   Uso: `RESTORE_DATABASE_URL=postgres://…/foods_restore_x go run ./cmd/verify-restore`.
3. **Migraciones como paso controlado y bloqueado**: `cmd/migrate` mantiene un
   `pg_advisory_lock` durante toda su ejecución (un solo migrador a la vez) y
   los despliegues GCP ejecutan el Job de migración antes del API, con
   `GCP_DATABASE_READY=true` exigido por `deploy.mjs`. AWS ejecuta
   `foods-migrate` antes de reemplazar el contenedor del API.
4. **Despliegue que exige readiness real**: GCP promueve tráfico solo tras
   `/health` (versión esperada) y `/health/ready` (ping a PostgreSQL) de la
   candidata (`foods-infrastructure/gcp/deploy.mjs`); AWS hace lo propio con
   `/health/ready` en el host EC2 y vuelve al contenedor anterior si no pasa.
   Un servicio restaurado que no alcanza la base no recibe tráfico.
5. **Restauración local probada** (evidencia previa, docs/17): `pg_dump -Fc` +
   `pg_restore --exit-on-error` hacia `foods_restore_*`, conteos idénticos,
   API arrancado sobre la copia con liveness/readiness 200.

## Pasos de restauración (runbook)

1. **Detener escritores**: escalar a cero o pausar el API, el worker de
   Concierge, el processor de imágenes y cualquier Job de migración. Nunca
   restaurar con escrituras en vuelo; no mezclar migraciones AWS/GCP contra la
   misma base sin coordinación.
2. **Restaurar a una copia aislada**:
   - Cloud SQL: usar la restauración a un punto en el tiempo (PITR) o el
     backup, que **crea una instancia nueva**; nombrarla con prefijo
     `foods_restore_` para que `verify-restore` la acepte. No restaurar sobre
     la instancia productiva.
   - Local/Docker: `pg_dump -Fc` del origen y `pg_restore --exit-on-error`
     hacia `foods_restore_<fecha>`.
3. **Verificar la copia**: `RESTORE_DATABASE_URL=… go run ./cmd/verify-restore`
   (con `-allow-remote-host` solo si es un clon remoto por TLS/socket).
   Comparar los conteos del reporte con el origen; investigar cualquier
   diferencia antes de continuar.
4. **Arrancar el API sobre la copia** con `DATABASE_URL` apuntando a la copia y
   conexiones de solo lectura; comprobar `/health/live`, `/health/ready` y un
   flujo autorizado de lectura (login, consulta autenticada). El diagnóstico
   operativo (`FUDIA_OPERATIONS_KEY`) sirve para revisar el pool sin exponer
   datos.
5. **Cutover coordinado**: acordar una ventana sin escrituras, aplicar las
   migraciones pendientes (`cmd/migrate`), apuntar el secreto `DATABASE_URL`
   (nueva versión numérica en Secret Manager y actualización de las tres
   referencias), desplegar la revisión y validar login, foto, guardar y KDS.
   Conservar el origen intacto hasta validar el corte; volver DNS o el secreto
   atrás no reconcilia datos escritos en ambas bases.
6. **Medir**: registrar tiempos reales de cada paso (dump/restore o PITR,
   verificación, cutover) y contrastarlos con el RTO declarado; ajustar la
   política si el objetivo no se cumple.

## Qué queda fuera del código

- **Activar la política en Cloud SQL**: `gcloud sql instances patch` con acceso
  de operador (`roles/cloudsql.admin`) y verificación posterior; el pipeline
  no toca la instancia.
- **Restauración del entorno real**: requiere identificadores de instancia,
  backups existentes y una ventana aprobada; este repositorio no la ejecuta.
- **Aprobaciones, guardia y comunicación**: responsables, escalamiento y
  aviso a restaurantes son decisiones de operación pendientes (fila 6.4).
- **Medición certificada de RPO/RTO** y fijación formal por el negocio.
- **Backups de otros activos**: fotos del bucket de Storage (versionado/lifecycle
  propios), secretos (rotación en Secret Manager) y configuración de Concierge;
  este runbook cubre PostgreSQL.
- **Cifrado con claves propias (CMEK)** y ubicación de backups fuera de la
  región: decisiones de infraestructura no tomadas en el MVP.
