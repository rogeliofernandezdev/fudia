"use client";
import {expireBrowserSession} from "@/shared/session/expire-session";
import {beginPendingOperation,settlePendingOperation} from "@/shared/api/idempotency";
import {liveReadToken,readLiveResponse,rememberLiveResponse,shouldProjectRead} from "@/shared/live/live-responses";

export class ApiClientError extends Error {
  constructor(
    message: string,
    readonly code: string,
    readonly status: number,
    readonly correlationId?: string,
  ) {
    super(message);
    this.name = "ApiClientError";
  }
}

/**
 * El rol no tiene la acción que exige el endpoint (403). Reintentar no lo resuelve:
 * la pantalla muestra el mensaje del backend, que nombra el permiso que falta y dónde
 * se agrega, sin botón de reintento.
 */
export function isPermissionError(error:unknown):error is ApiClientError{
  return error instanceof ApiClientError&&(error.status===403||error.code==="forbidden");
}

/** Sesión vencida o revocada (401): redirige al login en vez de quedarse en error. */
export function isUnauthorizedApiError(error:unknown):error is ApiClientError{
  return error instanceof ApiClientError&&error.status===401;
}

/** Etiqueta del permiso que falta, tal como la nombra el mensaje del backend («Ver inventario»); "" si no la trae. */
export function missingPermissionLabel(error:unknown){
  if(!isPermissionError(error))return "";
  return /«([^»]+)»/.exec(error.message)?.[1]??"";
}

export async function apiFetch<T>(path: string, init?: RequestInit, journalBody?: string): Promise<T> {
  return authenticatedFetch<T>(`/api/admin/${path}`, init, journalBody);
}

export async function authenticatedFetch<T>(path: string, init?: RequestInit, journalBody?: string): Promise<T> {
  const method = init?.method ?? "GET";
  const readToken=method==="GET"?liveReadToken(path):undefined;
  if(method==="GET"&&!init?.cache){
    const cached=readLiveResponse(path);
    if(cached){if(cached.status>=400){if(cached.status===401)expireBrowserSession();const error=cached.payload as {message?:string;code?:string};throw new ApiClientError(error.message??"No pudimos completar la consulta.",error.code??"live_error",cached.status)}return cached.payload as T}
  }
  const headers: Record<string, string> = {"Content-Type": "application/json", ...(init?.headers as Record<string, string> | undefined)};
  if(method==="GET"&&shouldProjectRead(path))headers["X-Fudia-Live"]="1";
  // Diario de intento pendiente: si la clave de escritura ya se envió y el
  // resultado fue incierto, un reintento del mismo intento (incluso tras
  // recargar el navegador) reutiliza la clave guardada en vez de crear una
  // operación duplicada. Las escrituras sin cuerpo (enviar a cocina, aprobar,
  // reintentar) se identifican solo por método y ruta con el id del recurso.
  const journaled = Boolean(headers["Idempotency-Key"]) && method !== "GET" && method !== "HEAD" && (init?.body === undefined || init?.body === null || typeof init.body === "string");
  const attemptScope = `${method} ${path}`;
  if (journaled) {
    headers["Idempotency-Key"] = beginPendingOperation(attemptScope, journalBody ?? (typeof init?.body === "string" ? init.body : ""), headers["Idempotency-Key"]);
  }
  // Un error de red, timeout o abort lanza aquí y conserva la entrada del diario.
  const response = await fetch(path, {
    ...init,
    headers,
  });
  if(response.status===401)expireBrowserSession();
  if (response.status === 204) {
    if (journaled) settlePendingOperation(attemptScope, headers["Idempotency-Key"], response.status);
    return undefined as T;
  }
  const raw = await response.text();
  let body: {message?: string; code?: string} & Record<string, unknown>;
  try {
    body = JSON.parse(raw);
  } catch {
    throw new ApiClientError(
      response.ok
        ? "El servidor devolvió una respuesta inválida. Intenta nuevamente."
        : response.status === 404
          ? "El servicio solicitado aún no está disponible. Reinicia el backend e intenta nuevamente."
          : "No pudimos interpretar la respuesta del servidor.",
      "invalid_server_response",
      response.status,
    );
  }
  // Receiving headers does not confirm receipt of the result. A truncated
  // success body must keep the same attempt key, including after a reload.
  if (journaled) settlePendingOperation(attemptScope, headers["Idempotency-Key"], response.status);
  if (!response.ok) {
    throw new ApiClientError(
      body.message ?? "No pudimos completar la operación.",
      body.code ?? "unknown_error",
      response.status,
      typeof body.correlationId === "string" ? body.correlationId : undefined,
    );
  }
  if(method==="GET"){
    const newer=rememberLiveResponse(path,response.headers,body,response.status,readToken);
    if(newer){if(newer.status>=400){if(newer.status===401)expireBrowserSession();const failure=newer.payload as {message?:string;code?:string};throw new ApiClientError(failure.message??"No pudimos completar la consulta.",failure.code??"live_error",newer.status)}return newer.payload as T}
  }
  return body as T;
}
