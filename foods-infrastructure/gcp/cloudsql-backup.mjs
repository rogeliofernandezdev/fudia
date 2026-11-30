// Verificación de la política declarativa de backups y PITR de Cloud SQL.
//
// La política vive en cloudsql-backup.policy.json y describe, por entorno, el
// backup automático diario y la recuperación a un punto en el tiempo. Este
// módulo la valida y traduce a los argumentos de `gcloud sql instances patch`
// que un operador con acceso debe aplicar y verificar; el pipeline no ejecuta
// ningún cambio en Cloud SQL. No maneja credenciales ni valores de secretos.
import {readFileSync} from "node:fs";
import {fileURLToPath} from "node:url";
import {resolve} from "node:path";

const provider = "google-cloud-sql-postgres";
const instanceName = /^[a-z][a-z0-9-]{0,96}[a-z0-9]$/;
const startTime = /^([01]\d|2[0-3]):[0-5]\d$/;

export function loadPolicy(path) {
  const file = path ?? fileURLToPath(new URL("./cloudsql-backup.policy.json", import.meta.url));
  const policy = JSON.parse(readFileSync(file, "utf8"));
  return validatePolicy(policy);
}

export function validatePolicy(policy) {
  if (policy?.provider !== provider) throw new Error(`El proveedor declarado debe ser ${provider}.`);
  if (typeof policy.timezone !== "string" || !/^[A-Za-z_]+\/[A-Za-z_+-]+$/.test(policy.timezone)) {
    throw new Error("Declara una zona horaria IANA explícita (p. ej. America/Lima) para la ventana de backup.");
  }
  const environments = policy.environments;
  if (!environments || typeof environments !== "object" || Array.isArray(environments) || Object.keys(environments).length === 0) {
    throw new Error("Declara al menos un entorno con su política de backups.");
  }
  if (!environments.production) throw new Error("La política debe declarar el entorno production.");
  for (const [name, entry] of Object.entries(environments)) {
    if (!/^[a-z][a-z0-9-]*$/.test(name)) throw new Error(`Nombre de entorno inválido: ${name}.`);
    const backups = entry?.automatedBackups;
    if (!backups?.enabled) throw new Error(`${name}: los backups automáticos diarios deben estar habilitados.`);
    if (!startTime.test(backups.startTime ?? "")) throw new Error(`${name}: startTime debe tener formato HH:MM (ventana de 4 horas de Cloud SQL).`);
    if (!Number.isInteger(backups.retentionDays) || backups.retentionDays < 1 || backups.retentionDays > 365) {
      throw new Error(`${name}: retentionDays debe estar entre 1 y 365.`);
    }
    if (backups.location !== "same-region") {
      throw new Error(`${name}: los backups se declaran en la misma región que la instancia; otra ubicación es una decisión separada.`);
    }
    const pitr = entry?.pointInTimeRecovery;
    if (!pitr?.enabled) throw new Error(`${name}: la recuperación a un punto en el tiempo (PITR) debe estar habilitada.`);
    if (!Number.isInteger(pitr.transactionLogRetentionDays) || pitr.transactionLogRetentionDays < 1 || pitr.transactionLogRetentionDays > 7) {
      throw new Error(`${name}: transactionLogRetentionDays debe estar entre 1 y 7 (límite de Cloud SQL para PostgreSQL).`);
    }
    if (pitr.transactionLogRetentionDays > backups.retentionDays) {
      throw new Error(`${name}: la retención de backups (${backups.retentionDays} días) debe cubrir los registros de transacción (${pitr.transactionLogRetentionDays} días).`);
    }
  }
  if (policy.restore?.verificationCommand !== "go run ./cmd/verify-restore") {
    throw new Error("La restauración declarada debe verificarse con cmd/verify-restore.");
  }
  if (policy.restore?.isolatedNamePrefix !== "foods_restore_") {
    throw new Error("Las restauraciones de prueba deben usar el prefijo aislado foods_restore_.");
  }
  return policy;
}

// instancePatchArgs traduce la política del entorno a los argumentos del comando
// que la aplica. `gcloud sql instances patch` es el único paso operativo: lo
// ejecuta un operador con roles/cloudsql.admin y verifica el resultado.
export function instancePatchArgs(policy, environment, instance) {
  const entry = validatePolicy(policy).environments[environment];
  if (!entry) throw new Error(`El entorno ${environment} no está declarado en la política.`);
  if (!instanceName.test(instance)) throw new Error("Nombre de instancia Cloud SQL inválido.");
  const {startTime: start, retentionDays} = entry.automatedBackups;
  const {transactionLogRetentionDays} = entry.pointInTimeRecovery;
  return ["sql", "instances", "patch", instance,
    "--backup-start-time", start,
    "--retained-backups-count", String(retentionDays),
    "--enable-point-in-time-recovery",
    "--retained-transaction-log-days", String(transactionLogRetentionDays)];
}

export function patchCommand(policy, environment, instance) {
  const args = instancePatchArgs(policy, environment, instance);
  return `gcloud ${args.join(" ")}`;
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const [action, environment, instance] = process.argv.slice(2);
    const policy = loadPolicy();
    if (action === "validate") {
      console.log(`Política de backups/PITR válida para: ${Object.keys(policy.environments).join(", ")}. No se modificó Cloud SQL.`);
    } else if (action === "patch-command") {
      if (!environment || !instance) throw new Error("Usa: cloudsql-backup.mjs patch-command <entorno> <instancia>.");
      console.log(patchCommand(policy, environment, instance));
      console.log("Ejecútalo con acceso de operador y verifica después con `gcloud sql instances describe`.");
    } else {
      throw new Error("Usa validate o patch-command <entorno> <instancia>.");
    }
  } catch (error) {
    console.error(error instanceof Error ? error.message : "Política de backups inválida.");
    process.exitCode = 1;
  }
}
