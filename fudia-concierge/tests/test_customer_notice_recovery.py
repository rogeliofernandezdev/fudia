"""Recuperación de tres avisos pendientes; transporte y store en memoria."""

import pytest

from src.infrastructure.queue import MemoryInboundQueue
from src.infrastructure.state_store import MemoryConversationStore
from src.services.concierge_service import ConciergeService
from src.services.customer_notices import NoticeRelay, notice_text
from tests.test_concierge_service import FakeFudia
from tests.test_customer_notices import NOW, PHONE, BrokenQueue, Source, active_session, notice


@pytest.mark.asyncio
async def test_three_missed_milestones_recover_in_history_without_model_or_duplicates() -> None:
    class ForbiddenAgent:
        async def respond(self, *args: object, **kwargs: object) -> str:
            raise AssertionError("Los hitos automáticos no deben llamar al modelo")

    store = MemoryConversationStore()
    await active_session(store, NOW - 600)
    milestones = [
        notice(id="missed-sent", kind="order_sent", fulfillment="delivery"),
        notice(id="missed-ready", kind="order_ready", fulfillment="delivery"),
        notice(id="missed-way", kind="order_on_the_way", fulfillment="delivery"),
    ]
    source = Source(milestones)
    # La caída no confirma avisos que aún no entraron en la cola.
    assert await NoticeRelay(source, BrokenQueue()).poll_once() == 0
    assert source.dispatched == []
    queue = MemoryInboundQueue()
    relay = NoticeRelay(source, queue)
    assert await relay.poll_once() == 3
    deliveries = await queue.read()
    assert len(deliveries) == 3
    service = ConciergeService(store, FakeFudia(), ForbiddenAgent(), clock=lambda: NOW)  # type: ignore[arg-type]
    for delivery in deliveries:
        result = await service.process_inbound(delivery.message)
        assert result.stage == "reply_ready"
    # Nuevo consumidor, mismo diario confirmado: reentrega tras una caída no
    # vuelve a añadir mensajes. No se simula persistencia Redis en este caso.
    restarted = ConciergeService(store, FakeFudia(), ForbiddenAgent(), clock=lambda: NOW)  # type: ignore[arg-type]
    for delivery in deliveries:
        await restarted.process_inbound(delivery.message)
    assert await relay.poll_once() == 3
    assert await queue.read() == []
    history = await store.get(PHONE)
    assert history is not None
    assert [message.content for message in history.messages[1:]] == [
        notice_text(milestone) for milestone in milestones
    ]
    assert len(history.messages) == 4

