"""Avisos de foods-backend para el cliente («en preparación», «pedido listo»,
«va en camino» y «el repartidor no te ubica»).

foods-backend deja el aviso en su bandeja de salida cuando el personal envía a
cocina lo que el cliente pidió por WhatsApp (los pedidos del bot esperan
«Enviar comanda») y cuando Cocina/Barra termina un pedido de mostrador, recojo o
delivery. `NoticeRelay` lo reclama y
lo encola en la conversación del cliente como un mensaje más (`InboundMessage`
con `notice`): hereda el orden, el lock, los reintentos y la dead-letter de la
cola. `ConciergeService` lo redacta y el `ReplyDispatcher` lo envía.
"""

from __future__ import annotations

import logging
import re
from typing import Protocol

from src.domain.models import CustomerNotice, InboundMessage
from src.metrics import CUSTOMER_NOTICES
from src.observability import fingerprint, log_event

logger = logging.getLogger(__name__)

# El id del aviso es la clave de deduplicación en la cola: reclamarlo de nuevo
# (reclamo vencido o confirmación perdida) no lo encola dos veces.
NOTICE_MESSAGE_PREFIX = "notice:"

# WhatsApp solo admite texto libre dentro de las 24 h posteriores al último
# mensaje del cliente; se deja un margen para el envío y los reintentos.
CUSTOMER_WINDOW_SECONDS = 23 * 3600


class NoticeSource(Protocol):
    async def pending_customer_notices(self, limit: int = 20) -> list[CustomerNotice]: ...

    async def mark_customer_notice_dispatched(self, notice_id: str) -> None: ...


class NoticeQueue(Protocol):
    async def enqueue(self, message: InboundMessage) -> bool: ...


def order_ready_text(notice: CustomerNotice) -> str:
    """Mensaje sobrio y en texto plano, con el código del pedido y el local."""
    order = f"Tu pedido {notice.orderCode}" if notice.orderCode.strip() else "Tu pedido"
    venue = " · ".join(
        part.strip() for part in (notice.organizationName, notice.locationName) if part.strip()
    )
    if notice.fulfillment == "delivery":
        first = f"✅ {order} está listo."
        second = "Estamos coordinando su salida. Te avisaremos cuando vaya en camino."
    elif notice.fulfillment == "pickup":
        first = f"✅ {order} está listo para recoger."
        second = "Acércate a recoger tu pedido."
    else:
        first = f"✅ {order} está listo."
        second = f"Recógelo en el mostrador de {venue}." if venue else "Recógelo en el mostrador."
    return f"{first}\n{second}"


def order_sent_text(notice: CustomerNotice) -> str:
    """El personal envió el pedido a cocina (Por preparar); en mesa lo lleva el mozo."""
    if notice.fulfillment == "table":
        return (
            "⏳ Tu pedido fue recibido en cocina y pronto entrará en preparación.\n"
            "En breve te lo llevamos a la mesa."
        )
    order = f"Tu pedido {notice.orderCode}" if notice.orderCode.strip() else "Tu pedido"
    first = f"⏳ {order} fue recibido en cocina y pronto entrará en preparación."
    if notice.fulfillment == "delivery":
        return f"{first}\nTe lo enviaremos apenas esté listo."
    if notice.fulfillment == "pickup":
        return f"{first}\nTe avisaremos cuando esté listo para recoger."
    return f"{first}\nTe avisaremos cuando esté listo en el mostrador."


def order_on_the_way_text(notice: CustomerNotice) -> str:
    """El delivery salió del local (lo despachó el personal o lo recogió la central)."""
    order = f"Tu pedido {notice.orderCode}" if notice.orderCode.strip() else "Tu pedido"
    return f"🛵 {order} va en camino.\nPaga al recibirlo."


def delivery_contact_request_text(notice: CustomerNotice) -> str:
    """El repartidor llegó a la dirección, llamó y no ubica al cliente. Solo pide
    que se comunique: no promete reembolsos ni ofrece cancelar."""
    order = f"tu pedido {notice.orderCode}" if notice.orderCode.strip() else "tu pedido"
    return (
        f"🛵 El repartidor llegó con {order} y no logra ubicarte.\n"
        "Devuelve su llamada o contesta la próxima para recibir tu pedido."
    )


def order_completed_text(notice: CustomerNotice) -> str:
    """Pago registrado y atención cerrada: despedida clara y sobria."""
    venue = notice.organizationName.strip()
    if notice.fulfillment == "table":
        thanks = (
            f"Gracias por tu visita a {venue}. ¡Te esperamos pronto!"
            if venue
            else "Gracias por tu visita. ¡Te esperamos pronto!"
        )
        return f"✅ ¡Pago registrado con éxito!\n{thanks}"
    order = f"tu pedido {notice.orderCode}" if notice.orderCode.strip() else "tu pedido"
    thanks = (
        f"Gracias por pedir en {venue}. ¡Te esperamos pronto!"
        if venue
        else "Gracias por tu pedido. ¡Te esperamos pronto!"
    )
    return f"✅ ¡Pago registrado con éxito para {order}!\n{thanks}"


def order_cancelled_text(notice: CustomerNotice) -> str:
    """Pedido cancelado por el personal del local: avisa e invita a hacer uno nuevo."""
    if notice.fulfillment == "table":
        return "❌ Tu pedido fue cancelado.\n¿Deseas hacer un nuevo pedido?"
    order = f"Tu pedido {notice.orderCode}" if notice.orderCode.strip() else "Tu pedido"
    return f"❌ {order} fue cancelado.\n¿Deseas hacer un nuevo pedido?"


def notice_text(notice: CustomerNotice) -> str:
    if notice.kind == "order_sent":
        return order_sent_text(notice)
    if notice.kind == "order_on_the_way":
        return order_on_the_way_text(notice)
    if notice.kind == "delivery_contact_request":
        return delivery_contact_request_text(notice)
    if notice.kind == "order_completed":
        return order_completed_text(notice)
    if notice.kind == "order_cancelled":
        return order_cancelled_text(notice)
    return order_ready_text(notice)


class NoticeRelay:
    """Lleva los avisos de la bandeja de foods-backend a la cola de mensajes."""

    def __init__(
        self,
        source: NoticeSource,
        queue: NoticeQueue,
        channel_id: str = "",
        batch_size: int = 20,
        require_origin: bool = False,
    ) -> None:
        self.require_origin = require_origin
        self.source = source
        self.queue = queue
        self.channel_id = channel_id
        self.batch_size = batch_size

    async def poll_once(self) -> int:
        """Encola los avisos pendientes y confirma cada uno ya encolado.

        Un aviso que no se pudo encolar no se confirma: su reclamo vence en
        foods-backend y vuelve en una consulta posterior.
        """
        relayed = 0
        for notice in await self.source.pending_customer_notices(self.batch_size):
            phone = notice.recipient or re.sub(r"\D", "", notice.customerPhone)
            channel_id = notice.channelKey or self.channel_id
            if self.require_origin and not channel_id:
                CUSTOMER_NOTICES.labels(result="route_missing").inc()
                continue
            try:
                if phone:
                    await self.queue.enqueue(
                        InboundMessage(
                            message_id=NOTICE_MESSAGE_PREFIX + notice.id,
                            phone=phone,
                            text="",
                            sender_phone_id=channel_id,
                            notice=notice,
                        )
                    )
                # Sin número no hay a quién avisar: se confirma para no reintentar.
                await self.source.mark_customer_notice_dispatched(notice.id)
            except Exception as exc:
                CUSTOMER_NOTICES.labels(result="relay_failed").inc()
                log_event(
                    logger,
                    "concierge.customer_notice.relay_failed",
                    notice=fingerprint(notice.id),
                    errorType=type(exc).__name__,
                )
                continue
            CUSTOMER_NOTICES.labels(result="relayed" if phone else "no_phone").inc()
            relayed += 1
        return relayed
