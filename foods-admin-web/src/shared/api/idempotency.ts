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
 * Cada entrada se identifica por método + ruta con el id del recurso (el
 * `scope`) + huella del cuerpo, de modo que intentos independientes —el envío
 * a cocina de otro pedido, el cobro de otra cuenta— no se pisan entre sí.
 *
 * `beginPendingOperation` decide la clave efectiva de una escritura:
 * - mismo intento en memoria (su clave ya está en el diario) con datos
 *   editados → conserva su clave: si el intento anterior quedó confirmado, el
 *   backend responde 409 y protege;
 * - misma ruta y mismo cuerpo que un intento con resultado incierto → reutiliza
 *   la clave guardada, de modo que un reintento tras recarga recupera el
 *   resultado ya confirmado en lugar de repetir cobros, stock o comandas;
 * - caso distinto → clave del componente y entrada nueva.
 *
 * `settlePendingOperation` se llama con el estado HTTP recibido: una respuesta
 * definitiva (2xx o 4xx: 400/403/404/409/422…) libera la entrada y el siguiente
 * intento usa clave nueva; un resultado incierto (5xx, 408) la conserva. Un
 * error de red, timeout o abort no llega a llamarla y también la conserva. Las
 * entradas vencen a los `PENDING_TTL_MS` y se podan en cada lectura.
 *
 * Caso residual aceptado: un segundo cobro parcial legítimo idéntico (misma
 * cuenta, mismo monto y medio) dentro de los 15 minutos siguientes a un primer
 * intento incierto reutiliza la clave y recibe repetido el resultado del
 * primero. El usuario debe cambiar el monto, o esperar/recargar tras verificar
 * en la cuenta que el primero quedó confirmado.
 */
const PENDING_TTL_MS = 15 * 60 * 1000;
const PENDING_STORE_KEY = "foods.pendingOperations";
const PENDING_LIMIT = 50;

type PendingAttempt = {key: string; at: number};
type PendingJournal = Record<string, PendingAttempt>;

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

function entryId(scope: string, payload: string): string {
  return `${scope}#${fingerprint(payload)}`;
}

/** Lee el diario y descarta entradas vencidas o mal formadas. */
function readJournal(store: Storage, now: number): PendingJournal {
  let parsed: unknown;
  try {
    parsed = JSON.parse(store.getItem(PENDING_STORE_KEY) ?? "{}");
  } catch {
    return {};
  }
  const journal: PendingJournal = {};
  if (!parsed || typeof parsed !== "object") return journal;
  for (const [id, value] of Object.entries(parsed as Record<string, unknown>)) {
    const attempt = value as Partial<PendingAttempt> | null;
    if (!attempt || typeof attempt.key !== "string" || typeof attempt.at !== "number") continue;
    if (now - attempt.at > PENDING_TTL_MS) continue;
    journal[id] = {key: attempt.key, at: attempt.at};
  }
  return journal;
}

function writeJournal(store: Storage, journal: PendingJournal): void {
  const ids = Object.keys(journal).sort((left, right) => journal[right].at - journal[left].at);
  const kept: PendingJournal = {};
  for (const id of ids.slice(0, PENDING_LIMIT)) kept[id] = journal[id];
  try {
    if (ids.length === 0) store.removeItem(PENDING_STORE_KEY);
    else store.setItem(PENDING_STORE_KEY, JSON.stringify(kept));
  } catch {
    // Almacenamiento lleno o bloqueado: la garantía de reintento queda en memoria.
  }
}

/** Resultado incierto: el API pudo confirmar la escritura sin que llegara la respuesta. */
export function isUncertainOutcome(status: number): boolean {
  return status >= 500 || status === 408;
}

export function beginPendingOperation(scope: string, payload: string, operationKey: string): string {
  const store = pendingStore();
  if (!store) return operationKey;
  const now = Date.now();
  const journal = readJournal(store, now);
  const id = entryId(scope, payload);
  const ownIds = Object.keys(journal).filter(candidate => journal[candidate].key === operationKey);
  let key = operationKey;
  if (ownIds.length > 0) {
    // El intento en memoria ya se envió: su entrada pasa a la nueva huella.
    for (const candidate of ownIds) delete journal[candidate];
  } else if (journal[id]) {
    key = journal[id].key;
  }
  journal[id] = {key, at: now};
  writeJournal(store, journal);
  return key;
}

/** Libera las entradas del intento (por su clave) dentro de la ruta indicada. */
export function endPendingOperation(scope: string, operationKey: string): void {
  const store = pendingStore();
  if (!store) return;
  const journal = readJournal(store, Date.now());
  for (const id of Object.keys(journal)) {
    if (id.startsWith(`${scope}#`) && journal[id].key === operationKey) delete journal[id];
  }
  writeJournal(store, journal);
}

/** Cierra el intento ante una respuesta definitiva y lo conserva ante una incierta. */
export function settlePendingOperation(scope: string, operationKey: string, status: number): void {
  if (!isUncertainOutcome(status)) endPendingOperation(scope, operationKey);
}
