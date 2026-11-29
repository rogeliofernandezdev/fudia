/**
 * Clave de intento de operación para la cabecera `Idempotency-Key`.
 *
 * Nace cuando el usuario inicia la operación y sobrevive a los reintentos de
 * ese mismo intento (timeout, error de red, doble clic). El backend confirma
 * el resultado junto con sus efectos: un reintento con la misma clave recupera
 * lo ya confirmado en lugar de repetir cobros, stock, comandas o turnos. Una
 * operación distinta —otro cobro parcial, otra ronda, otro gasto— usa otra
 * clave. Nunca se reutiliza entre intentos independientes.
 */

/** Clave UUID v4 por intento; ASCII, dentro del rango que valida el backend. */
export function newOperationKey(): string {
  return crypto.randomUUID();
}

/**
 * Cabecera que el BFF reenvía al API junto con la cookie de sesión. El backend
 * valida el formato (1–160 caracteres ASCII sin espacios) y responde 409 si la
 * misma clave llega con otros datos.
 */
export function idempotencyHeader(key: string): Record<string, string> {
  return {"Idempotency-Key": key};
}

/**
 * Diario de intentos pendientes en `sessionStorage`: sobrevive a una recarga
 * del navegador (donde la clave en memoria se pierde) y muere con la pestaña.
 *
 * `beginPendingOperation` decide la clave efectiva de una escritura:
 * - mismo payload que un intento sin confirmar → reutiliza la clave guardada,
 *   de modo que un reintento tras recarga recupera el resultado ya confirmado
 *   en lugar de repetir cobros, stock o comandas;
 * - mismo intento en memoria con datos editados → conserva su clave: si el
 *   intento anterior quedó confirmado, el backend responde 409 y protege;
 * - caso distinto → clave nueva y la entrada se reemplaza.
 *
 * `endPendingOperation` se llama al recibir una respuesta de éxito: el intento
 * quedó confirmado (o repetido) y la siguiente operación legítima con los
 * mismos datos usa clave nueva. Ante fallo o resultado incierto la entrada se
 * conserva por `PENDING_TTL_MS`, el único mecanismo que distingue «reintento
 * de algo que no se pudo confirmar» de «operación nueva igual a otra».
 */
const PENDING_TTL_MS = 15 * 60 * 1000;
const PENDING_PREFIX = "foods.pending.";

type PendingAttempt = {key: string; fp: string; at: number};

function pendingStore(): Storage | null {
  try {
    if (typeof sessionStorage === "undefined") return null;
    return sessionStorage;
  } catch {
    return null;
  }
}

/** Huella de 64 bits del cuerpo serializado; sin datos de negocio en claro. */
function fingerprint(payload: string): string {
  let djb2 = 5381;
  let fnv = 0x811c9dc5;
  for (let index = 0; index < payload.length; index++) {
    const code = payload.charCodeAt(index);
    djb2 = (djb2 * 33 + code) >>> 0;
    fnv = (fnv ^ code) >>> 0;
    fnv = Math.imul(fnv, 0x01000193) >>> 0;
  }
  return djb2.toString(16).padStart(8, "0") + fnv.toString(16).padStart(8, "0");
}

function readAttempt(store: Storage, slot: string): PendingAttempt | null {
  const raw = store.getItem(PENDING_PREFIX + slot);
  if (!raw) return null;
  try {
    return JSON.parse(raw) as PendingAttempt;
  } catch {
    return null;
  }
}

function writeAttempt(store: Storage, slot: string, attempt: PendingAttempt): void {
  try {
    store.setItem(PENDING_PREFIX + slot, JSON.stringify(attempt));
  } catch {
    // Almacenamiento lleno o bloqueado: la garantía de reintento queda en memoria.
  }
}

export function beginPendingOperation(slot: string, payload: string, operationKey: string): string {
  const store = pendingStore();
  if (!store) return operationKey;
  const fp = fingerprint(payload);
  const entry = readAttempt(store, slot);
  if (entry && Date.now() - entry.at <= PENDING_TTL_MS) {
    if (entry.fp === fp) return entry.key;
    if (entry.key === operationKey) {
      writeAttempt(store, slot, {key: operationKey, fp, at: Date.now()});
      return operationKey;
    }
  }
  writeAttempt(store, slot, {key: operationKey, fp, at: Date.now()});
  return operationKey;
}

export function endPendingOperation(slot: string): void {
  const store = pendingStore();
  if (!store) return;
  try {
    store.removeItem(PENDING_PREFIX + slot);
  } catch {
    // Sin almacenamiento no hay diario que limpiar.
  }
}
