# PostgreSQL

Actualización de `gcp-dev` autorizada el 2026-12-10: migrar PostgreSQL y Redis a
una VM de 2 GiB, con TLS verificado, backups y restauración ensayada. La guía
[14_DATA_VM.md](14_DATA_VM.md) prevalece para ese entorno; lo siguiente describe
Cloud SQL y los entornos que lo conservan.

Servicio administrado con cifrado, backups, restauración probada, pool y métricas.
Credenciales solo mediante gestor de secretos. En el MVP GCP se permite el endpoint
público de Cloud SQL: Cloud Run conecta por socket del Auth Proxy administrado,
con IAM y transporte cifrado, sin VPC ni autorizar rangos públicos de runners.
Para DBeaver directo solo se autoriza la IP individual del operador con TLS.

El backup automático diario y la recuperación a un punto en el tiempo (PITR)
están declarados como código por entorno en
`foods-infrastructure/gcp/cloudsql-backup.policy.json`: ventana de backup en
hora local de Perú, retención de backups (7 días en dev/staging, 30 en
producción) y retención de registros de transacción de 7 días. La validación y
el comando `gcloud sql instances patch` que la aplica viven en
`gcp/cloudsql-backup.mjs` con pruebas en `tests/cloudsql-backup.test.mjs`.
Aplicarla en Cloud SQL, verificar el backup real y ensayar la restauración son
pasos del operador con acceso; el pipeline no los ejecuta. El runbook operativo
de restauración y los RPO/RTO declarados están en
`foods-backend/docs/20_BACKUP_AND_RECOVERY.md`.

El backend recibe una única `DATABASE_URL`: `sslmode=require` para TCP directo;
`sslmode=disable` exclusivamente para el salto local por socket `/cloudsql/`,
ya que el proxy cifra la conexión remota. Los frontends
no conocen host, usuario ni contraseña. Las migraciones viven en
`foods-backend/migrations` y se ejecutan como paso controlado de despliegue.

Decisión temporal del MVP: API, migrador y processor pueden compartir usuario SQL
y secreto. No es aislamiento SQL de mínimo privilegio; antes de producción separar
DDL, DML y grants de imágenes. Las cuentas IAM de runtime siguen separadas.
