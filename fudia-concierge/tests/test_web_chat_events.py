from __future__ import annotations

import asyncio
import os
import secrets
import threading

import pytest
from fastapi import FastAPI
from fastapi.testclient import TestClient

from config.settings import Settings
from src.api import web_chat
from src.api.web_chat import router
from src.domain.models import InboundMessage, ProcessingRecord
from src.infrastructure.queue import MemoryInboundQueue
from src.infrastructure.state_store import MemoryConversationStore
from src.infrastructure.web_chat import WebChatAdapter, WebChatEvents, WebChatStore
from src.infrastructure.whatsapp_providers import WhatsAppProviders
from src.services.outbox import DeliveryOutcome, ReplyDispatcher
from tests.test_web_chat import KEY, QR, Registry


def redis_url() -> str:
    url = os.environ.get("WEB_CHAT_TEST_REDIS_URL")
    if not url:
        pytest.skip("WEB_CHAT_TEST_REDIS_URL not configured")
    return url


async def next_event(queue: asyncio.Queue[bool | None]) -> bool | None:
    return await asyncio.wait_for(queue.get(), timeout=3)


@pytest.mark.asyncio
async def test_each_chat_only_hears_its_own_changes_and_settled_turns() -> None:
    store = WebChatStore(redis_url(), 600)
    events = WebChatEvents(store.client)
    try:
        mine = await store.open(QR, secrets.token_urlsafe(32), "web-route", "PE")
        other = await store.open("b" * 32, secrets.token_urlsafe(32), "web-route", "PE")
        heard = await events.subscribe(store.events_channel(mine))
        foreign = await events.subscribe(store.events_channel(other))
        await store.append(mine, "web:1", "user", "Hola")
        assert await next_event(heard) is True
        # A repeated message id is deduplicated and announces nothing.
        await store.append(mine, "web:1", "user", "Hola")
        await WebChatAdapter(store, "web-route").settled(mine)
        assert await next_event(heard) is True
        await asyncio.sleep(0.2)
        assert heard.empty(), "one append and one settled turn: two notices, not three"
        assert foreign.empty(), "another chat never hears this one"
        events.unsubscribe(store.events_channel(mine), heard)
        events.unsubscribe(store.events_channel(other), foreign)
        assert events.count() == 0
    finally:
        await events.close()
        await store.close()


@pytest.mark.asyncio
async def test_listener_loss_closes_every_open_stream() -> None:
    store = WebChatStore(redis_url(), 600)
    events = WebChatEvents(store.client)
    try:
        queue = await events.subscribe("fudia:web:x:events")
        assert events.task is not None
        events.task.cancel()
        with pytest.raises(asyncio.CancelledError):
            await events.task
        assert queue.get_nowait() is None, "the browser reconnects or keeps polling"
        assert events.count() == 0
    finally:
        await events.close()
        await store.close()


@pytest.mark.asyncio
async def test_only_web_turns_announce_the_end_of_a_reply() -> None:
    calls: list[str] = []

    class Sender:
        async def send_text(self, phone: str, message: str, callback_ref: str = "") -> None:
            return None

        async def settled(self, recipient: str) -> None:
            calls.append(recipient)

    class Records(MemoryConversationStore):
        async def outbound_status(self, ref: str) -> str | None:
            return None

    dispatcher = ReplyDispatcher(Records(), Sender())
    for provider in ("FUDIA_WEB", "META_CLOUD_API"):
        message = InboundMessage(
            provider=provider, country_code="PE", subject="s", phone="capability",
            sender_phone_id="web-route", message_id=f"{provider}:1", text="Hola",
        )
        record = ProcessingRecord(message_id=message.message_id, stage="reply_ready", reply="Listo")
        assert await dispatcher.deliver(message, record) == DeliveryOutcome.SENT
    assert calls == ["capability"]


def test_events_stream_requires_the_capability_and_relays_changes(monkeypatch: pytest.MonkeyPatch) -> None:
    url = redis_url()
    monkeypatch.setattr(web_chat, "EVENTS_COALESCE_SECONDS", 0.01)
    # TestClient buffers the whole body: the stream ends by its own limit and the
    # change is written from another thread while it is still open.
    monkeypatch.setattr(web_chat, "EVENTS_HEARTBEAT_SECONDS", 0.2)
    monkeypatch.setattr(web_chat, "EVENTS_MAX_SECONDS", 1.5)
    app = FastAPI()
    app.include_router(router)
    cfg = Settings(
        _env_file=None, web_chat_url="http://localhost:5175", redis_url=url, fudia_concierge_api_key=KEY
    )
    app.state.settings = cfg
    app.state.whatsapp = WhatsAppProviders(cfg, Registry())
    app.state.fudia = Registry()
    app.state.inbound_queue = MemoryInboundQueue()
    app.state.conversation_store = MemoryConversationStore()
    headers = {"X-Fudia-Concierge-Key": KEY}
    payload = {"qr": QR, "visitor": secrets.token_urlsafe(32)}
    with TestClient(app) as client:
        opened = client.post("/internal/web-chat/session", json=payload, headers=headers)
        capability = opened.json()["capability"]
        bound = {**payload, "capability": capability}
        assert client.post("/internal/web-chat/events", json=bound).status_code == 401
        stolen = {**bound, "visitor": secrets.token_urlsafe(32)}
        assert client.post("/internal/web-chat/events", json=stolen, headers=headers).status_code == 410
        portal = client.portal
        assert portal is not None
        writer = threading.Timer(
            0.4, lambda: portal.call(app.state.whatsapp.web.append, capability, "web:x", "assistant", "Hola")
        )
        writer.start()
        response = client.post("/internal/web-chat/events", json=bound, headers=headers)
        writer.join()
        assert response.status_code == 200
        assert response.headers["content-type"].startswith("text/event-stream")
        # The heartbeat is a named event the browser watches; drop it with its data line.
        lines = response.text.splitlines()
        assert "event: ping" in lines, "the browser needs a visible heartbeat"
        events = [
            line
            for index, line in enumerate(lines)
            if line and line != "event: ping" and not (index and lines[index - 1] == "event: ping")
        ]
        assert events[:3] == ["retry: 5000", "event: ready", "data: {}"]
        assert events[3:] == ["event: change", "data: {}"], "one change, then the stream closes by its limit"
        assert capability not in response.text
        assert app.state.whatsapp.web_events.count() == 0, "a closed stream leaves no listener"
