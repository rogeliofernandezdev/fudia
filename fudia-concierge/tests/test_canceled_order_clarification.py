from __future__ import annotations

from decimal import Decimal
from typing import Any

import pytest

from src.domain.models import (
    ConversationSession,
    DeliveryDetails,
    InboundMessage,
    OrderStatus,
    VenueContext,
)
from src.infrastructure.state_store import MemoryConversationStore
from src.services.concierge_service import ConciergeService
from src.services.local_order import wants_to_cancel_local_order
from tests.test_concierge_service import FakeFudia


class _CancelledOrderFudia(FakeFudia):
    def __init__(self) -> None:
        super().__init__()
        self.status_checks = 0

    async def get_order_status(
        self,
        token: str,
        order_id: str,
        conversation_id: str,
    ) -> OrderStatus:
        self.status_checks += 1
        return OrderStatus(
            orderId=order_id,
            code="PED-1",
            channel="recojo",
            status="cancelado",
            total=Decimal("20.00"),
            active=False,
        )


class _HallucinatingOrderAgent:
    def __init__(self, reply_text: str) -> None:
        self.reply_text = reply_text
        self.seen_last_order_ids: list[str | None] = []

    async def reply(
        self,
        session: ConversationSession,
        user_message: str,
        execute: Any,
    ) -> str:
        self.seen_last_order_ids.append(session.last_order_id)
        return self.reply_text


def _local_session(last_order_id: str | None) -> ConversationSession:
    return ConversationSession(
        phone="web-cap-1",
        provider="FUDIA_WEB",
        qr_token="a" * 32,
        mode="delivery",
        venue=VenueContext(
            organizationId="org-1",
            locationId="loc-1",
            organizationName="Restaurante Demo",
            locationName="Local 1",
        ),
        delivery=DeliveryDetails(fulfillment="pickup"),
        last_order_id=last_order_id,
    )


def _inbound(msg_id: str, text: str) -> InboundMessage:
    return InboundMessage(
        message_id=msg_id,
        phone="web-cap-1",
        text=text,
        provider="FUDIA_WEB",
        bound_qr="a" * 32,
    )


def test_cancel_phrase_followed_by_new_dish_request_is_not_treated_as_pure_cancel() -> None:
    assert not wants_to_cancel_local_order(
        "Ya cancele mi pedido ahora quisiera una papa a la huancaina"
    )
    assert not wants_to_cancel_local_order(
        "Cancela mi pedido ahora quiero una papa a la huancaina"
    )


@pytest.mark.asyncio
async def test_canceled_previous_order_is_cleared_before_routing_and_blocks_false_confirmation() -> None:
    store = MemoryConversationStore()
    session = _local_session(last_order_id="old-canceled-order")
    await store.save(session)
    backend = _CancelledOrderFudia()
    agent = _HallucinatingOrderAgent(
        "Tu pedido ya fue confirmado y enviado a preparación. ¿Hay algo más en lo que pueda ayudarte?"
    )
    service = ConciergeService(store, backend, agent)

    record = await service.process_inbound(_inbound("m-1", "Eso es todo"))

    assert backend.status_checks == 1
    assert agent.seen_last_order_ids == [None]
    assert "confirmado" not in record.reply.casefold()
    assert "preparación" not in record.reply.casefold()
    assert "no entendí bien" in record.reply.casefold()
    assert "ningún plato" in record.reply.casefold()

    saved = await store.get("web-cap-1")
    assert saved is not None and saved.last_order_id is None
