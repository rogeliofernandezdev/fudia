"""Conversation copy and recognition exclusive to the web local-order flow."""

from __future__ import annotations

import re
import unicodedata

from src.domain.models import ConversationSession

LOCAL_ORDER_NAME_PROMPT = (
    "Para continuar con tu pedido, por favor bríndame tus nombres y apellidos completos."
)
LOCAL_ORDER_CANCELLED_REPLY = "Se ha cancelado tu pedido."
LOCAL_PENDING_CLEARED_REPLY = "Se quitaron los productos pendientes de tu lista."

_EXACT_CANCEL_PHRASES = frozenset({
    "cancelar",
    "cancela",
    "cancelar pedido",
    "cancelar mi pedido",
    "cancela mi pedido",
    "cancela el pedido",
    "cancelar el pedido",
    "cancela todo",
    "cancelar todo",
    "anular pedido",
    "anular mi pedido",
    "anula mi pedido",
    "anula el pedido",
    "descartar pedido",
    "descartar mi pedido",
    "descarta mi pedido",
    "descartar carrito",
    "ya no quiero pedir nada",
    "ya no voy a pedir nada",
    "no quiero pedir nada",
    "no voy a pedir nada",
})
_CANCEL_SUBSTRINGS = (
    "cancelar mi pedido",
    "cancela mi pedido",
    "cancelar el pedido",
    "cancela el pedido",
    "cancelar pedido",
    "cancelar todo",
    "cancela todo",
    "anular mi pedido",
    "anula mi pedido",
    "anular el pedido",
    "anula el pedido",
    "descartar mi pedido",
    "descarta mi pedido",
    "ya no quiero pedir nada",
    "ya no voy a pedir nada",
    "no quiero pedir nada",
    "no voy a pedir nada",
)
_CANCEL_BLOCKERS = (
    "reserva",
    "no cancel",
    "no anul",
    "no descart",
    "y pedir",
    "y quiero",
    "y dame",
    "y agrega",
    "y pon",
    "pero quiero",
    "ahora quiero",
    "ahora quisiera",
    "ahora dame",
    "mejor dame",
    "cambia por",
    "en lugar de",
    "en vez de",
)


def _normalized(text: str) -> str:
    value = unicodedata.normalize("NFKD", text.casefold())
    value = "".join(ch for ch in value if not unicodedata.combining(ch))
    value = re.sub(r"[^a-z0-9 ]+", " ", value)
    return " ".join(value.split())


def is_local_order(session: ConversationSession) -> bool:
    return (
        session.provider == "FUDIA_WEB"
        and session.mode == "delivery"
        and session.delivery.fulfillment == "pickup"
    )


def asks_next_step(text: str) -> bool:
    value = " ".join(text.casefold().split()).strip("¿?¡!. ")
    return value in {
        "que sigue", "qué sigue", "asi que sigue", "así que sigue", "y ahora", "como sigo", "cómo sigo",
    }


def wants_to_cancel_local_order(text: str) -> bool:
    value = _normalized(text)
    if not value or any(blocker in value for blocker in _CANCEL_BLOCKERS):
        return False
    return value in _EXACT_CANCEL_PHRASES or any(phrase in value for phrase in _CANCEL_SUBSTRINGS)


def local_removed_reply(labels: list[str]) -> str:
    names = [label.strip() for label in labels if label and label.strip()]
    if not names:
        return "Se quitó de la lista."
    if len(names) == 1:
        return f"Se quitó {names[0]} de la lista."
    return f"Se quitaron {', '.join(names)} de la lista."
