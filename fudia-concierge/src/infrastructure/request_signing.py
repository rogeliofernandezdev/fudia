"""Firma HMAC-SHA256 de las llamadas de Concierge a foods-backend.

Cadena canónica (separada por "\\n"), idéntica a
``foods-backend/internal/platform/servicesign``::

    v1
    <MÉTODO en mayúsculas>
    <request-target tal como se envía: path y query>
    <timestamp unix en segundos>
    <nonce>
    <sha256 hex del cuerpo>

``X-Fudia-Signature`` lleva ``v1=`` + HMAC hex. El backend acepta ±5 minutos y
cada firma una sola vez; cada intento (incluidos los reintentos) usa un nonce
nuevo. La clave compartida es ``FUDIA_CONCIERGE_API_KEY`` y nunca viaja.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import time

HEADER_TIMESTAMP = "X-Fudia-Timestamp"
HEADER_NONCE = "X-Fudia-Nonce"
HEADER_SIGNATURE = "X-Fudia-Signature"


def canonical(method: str, target: str, timestamp: str, nonce: str, body: bytes) -> str:
    return "\n".join(
        ["v1", method.upper(), target, timestamp, nonce, hashlib.sha256(body).hexdigest()]
    )


def sign(secret: str, method: str, target: str, timestamp: str, nonce: str, body: bytes) -> str:
    digest = hmac.new(
        secret.encode(), canonical(method, target, timestamp, nonce, body).encode(), hashlib.sha256
    ).hexdigest()
    return f"v1={digest}"


def signature_headers(
    secret: str,
    method: str,
    target: str,
    body: bytes,
    *,
    now: float | None = None,
    nonce: str | None = None,
) -> dict[str, str]:
    timestamp = str(int(time.time() if now is None else now))
    nonce = nonce or secrets.token_hex(16)
    return {
        HEADER_TIMESTAMP: timestamp,
        HEADER_NONCE: nonce,
        HEADER_SIGNATURE: sign(secret, method, target, timestamp, nonce, body),
    }
