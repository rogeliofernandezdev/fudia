"""Conversation copy and recognition exclusive to the web local-order flow."""

from src.domain.models import ConversationSession

LOCAL_ORDER_NAME_PROMPT = (
    "Para continuar con tu pedido, por favor bríndame tus nombres y apellidos completos."
)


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
