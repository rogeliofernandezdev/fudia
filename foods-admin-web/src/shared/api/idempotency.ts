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
