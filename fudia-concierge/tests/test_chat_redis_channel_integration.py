"""Real Redis + HTTP chat + Firestore/Auth emulators + real React/SDK browser."""

from __future__ import annotations

import asyncio
import base64
import json
import os
import secrets
import socket
import time
from pathlib import Path
from typing import Any
from urllib.parse import urlsplit

import httpx
import pytest
import uvicorn
from fastapi import FastAPI, HTTPException, Request

from config.settings import Settings
from src.api.web_chat import router
from src.domain.models import CustomerNotice, TableContext
from src.infrastructure.concurrency import RedisConversationLock
from src.infrastructure.queue import RedisInboundQueue
from src.infrastructure.state_store import RedisConversationStore
from src.infrastructure.web_chat import WebChatAdapter
from src.infrastructure.web_live import PENDING, WebLive
from src.infrastructure.whatsapp_providers import WhatsAppProviders
from src.services.concierge_service import ConciergeService
from src.services.customer_notices import NoticeRelay, notice_text
from src.services.outbox import DeliveryOutcome, ReplyDispatcher
from src.services.ports import message_ref
from tests.test_customer_notices import Source
from tests.test_web_chat import QR, Registry


class ScopedRegistry(Registry):
    async def resolve_table(self, token: str) -> TableContext:
        table = await super().resolve_table(token)
        return table.model_copy(
            update={"organizationId": "synthetic-company", "locationId": "synthetic-local"}
        )


class ForbiddenModel:
    async def respond(self, *args: Any, **kwargs: Any) -> str:
        raise AssertionError("Los hitos y el historial no deben llamar al modelo")

    async def reply(self, *args: Any, **kwargs: Any) -> str:
        raise AssertionError("Los hitos y el historial no deben llamar al modelo")


class EmulatorHTTP(httpx.AsyncBaseTransport):
    def __init__(self) -> None:
        self.transport = httpx.AsyncHTTPTransport()

    async def handle_async_request(self, request: httpx.Request) -> httpx.Response:
        if request.url.host == "iamcredentials.googleapis.com":
            return httpx.Response(200, json={"signedBlob": base64.b64encode(b"emulator-only").decode()})
        if request.url.host != "firestore.googleapis.com":
            raise AssertionError("Dependencia externa inesperada en la prueba local")
        request.url = request.url.copy_with(scheme="http", host="127.0.0.1", port=18080)
        request.headers["Authorization"] = "Bearer owner"
        return await self.transport.handle_async_request(request)

    async def aclose(self) -> None:
        await self.transport.aclose()


class LocalTasks:
    """Only Tasks scheduling/IAM are simulated; Redis, HTTP and Firebase are real."""

    def __init__(self) -> None:
        self.http = httpx.AsyncClient(transport=EmulatorHTTP())
        self.paused = False
        self.live: WebLive
        self.failures = 0

    async def headers(self) -> dict[str, str]:
        return {"Authorization": "Bearer owner"}

    async def publish_http(self, key: str, path: str, payload: dict[str, Any]) -> None:
        if self.paused:
            self.failures += 1
            raise ConnectionError("Simulated task creation outage")
        assert path == "/internal/tasks/web-live"
        await self.live.reconcile(
            payload.get("signals"), payload.get("uids"), payload.get("operations"), payload.get("cursor", "")
        )


@pytest.mark.asyncio
async def test_three_missed_milestones_survive_worker_restart_and_reach_browser() -> None:
    if os.getenv("FUDIA_CHAT_REDIS_BROWSER") != "1":
        pytest.skip("explicit isolated Redis and Firebase emulator browser test required")
    url = os.getenv("REDIS_URL", "")
    parsed = urlsplit(url)
    assert (parsed.hostname, parsed.port, parsed.path) == ("127.0.0.1", 16388, "/15")
    cfg = Settings(  # type: ignore[call-arg]
        _env_file=None,
        redis_url=url,
        web_chat_url="http://localhost:5175",
        fudia_concierge_api_key=secrets.token_urlsafe(32),
        firebase_project_id="demo-fudia-live",
        firebase_service_account="emulator@example.invalid",
        firebase_web_api_key="emulator-only",
    )
    app = FastAPI()
    app.include_router(router)
    app.state.settings = cfg
    app.state.fudia = ScopedRegistry()
    providers = WhatsAppProviders(cfg, app.state.fudia)
    app.state.whatsapp = providers
    tasks = LocalTasks()
    live = WebLive(app, cfg, tasks)  # type: ignore[arg-type]
    tasks.live = live
    app.state.web_live = live
    providers.web.live_changed = live.changed
    nonce = secrets.token_hex(8)
    stream = "fudia:concierge:test:chat-channel:" + nonce
    stores: list[RedisConversationStore] = []
    queues: list[RedisInboundQueue] = []
    locks: list[RedisConversationLock] = []

    def worker(consumer: str) -> tuple[RedisInboundQueue, RedisConversationStore, ConciergeService]:
        queue = RedisInboundQueue(
            url, stream=stream, group="acceptance", consumer=consumer, visibility_timeout_ms=0
        )
        store = RedisConversationStore(url, ttl_seconds=600)
        lock = RedisConversationLock(url, ttl_seconds=30, wait_seconds=1)
        stores.append(store)
        queues.append(queue)
        locks.append(lock)
        service = ConciergeService(store, app.state.fudia, ForbiddenModel(), conversation_lock=lock)
        app.state.inbound_queue, app.state.conversation_store = queue, store
        return queue, store, service

    queue, store, service = worker("before-crash")
    headers = {"X-Fudia-Concierge-Key": cfg.fudia_concierge_api_key}
    visitor = secrets.token_urlsafe(32)
    private = httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url="http://test")
    opened = await private.post(
        "/internal/web-chat/session", headers=headers, json={"qr": QR, "visitor": visitor}
    )
    assert opened.status_code == 200, opened.text
    capability = opened.json()["capability"]
    bound = {"qr": QR, "visitor": visitor, "capability": capability}
    sender = WebChatAdapter(providers.web, "web-route")
    welcome = (await queue.read())[0]
    prepared = await service.process_inbound(welcome.message)
    assert await ReplyDispatcher(store, sender).deliver(welcome.message, prepared) == DeliveryOutcome.SENT
    await queue.ack(welcome)
    milestones = [
        CustomerNotice(
            id=nonce + "-sent",
            kind="order_sent",
            recipient=capability,
            channelKey="web-route",
            orderCode="PED-PRUEBA",
            fulfillment="delivery",
        ),
        CustomerNotice(
            id=nonce + "-ready",
            kind="order_ready",
            recipient=capability,
            channelKey="web-route",
            orderCode="PED-PRUEBA",
            fulfillment="delivery",
        ),
        CustomerNotice(
            id=nonce + "-way",
            kind="order_on_the_way",
            recipient=capability,
            channelKey="web-route",
            orderCode="PED-PRUEBA",
            fulfillment="delivery",
        ),
    ]
    expected = [notice_text(item) for item in milestones]
    proof: dict[str, Any] = {}

    @app.post("/test/miss")
    async def miss(request: Request) -> dict[str, Any]:
        if request.headers.get("X-Fudia-Concierge-Key") != cfg.fudia_concierge_api_key:
            raise HTTPException(403)
        tasks.paused = True
        assert await NoticeRelay(Source(milestones), queue).poll_once() == 3
        deliveries = await queue.read()
        assert len(deliveries) == 3
        first = deliveries[0]
        record = await service.process_inbound(first.message)
        record.stage, record.send_attempts, record.last_send_at = "sending", 1, time.time() - 10
        await store.put_record(record)
        await sender.send_text(capability, record.reply, message_ref(record.message_id))
        # The old worker loses its Redis connections without ACKing any entry.
        await queue.close()
        await store.close()
        await locks[0].close()
        recovered_queue, recovered_store, recovered_service = worker("after-crash")
        recovered = await recovered_queue.read()
        assert len(recovered) == 3
        dispatcher = ReplyDispatcher(recovered_store, sender, reconcile_seconds=0)
        for delivery in recovered:
            assert await recovered_queue.wait_turn(delivery, 1)
            record = await recovered_service.process_inbound(delivery.message)
            assert await dispatcher.deliver(delivery.message, record) == DeliveryOutcome.SENT
            await recovered_queue.ack(delivery)
        # A repeated backend claim must not create a fourth delivery/bubble.
        assert await NoticeRelay(Source(milestones), recovered_queue).poll_once() == 3
        assert await recovered_queue.read() == []
        transcript = await providers.web.messages(capability)
        assert [entry["text"] for entry in transcript[-3:]] == expected
        session = await recovered_store.get(capability, "web-route")
        assert session is not None and [entry.content for entry in session.messages[-3:]] == expected
        pending = int(await providers.web.client.zscore(PENDING, live.uid(capability)) is not None)
        assert pending == 1 and tasks.failures >= 3
        proof.update(redisPending=pending, recovered=3, duplicateBubbles=0, lostOutboundAck=True)
        return proof

    @app.post("/test/publish")
    async def publish(request: Request) -> dict[str, Any]:
        if request.headers.get("X-Fudia-Concierge-Key") != cfg.fudia_concierge_api_key:
            raise HTTPException(403)
        tasks.paused = False
        await live.reconcile(uids=[live.uid(capability)])
        pending = int(await providers.web.client.zscore(PENDING, live.uid(capability)) is not None)
        assert pending == 0
        return {"pending": pending}

    listener = socket.socket()
    listener.bind(("127.0.0.1", 0))
    port = listener.getsockname()[1]
    server = uvicorn.Server(uvicorn.Config(app, log_level="error", access_log=False))
    running = asyncio.create_task(server.serve(sockets=[listener]))
    process: asyncio.subprocess.Process | None = None
    try:
        for _ in range(300):
            if server.started:
                break
            await asyncio.sleep(0.01)
        assert server.started
        env = {
            **os.environ,
            "FUDIA_CHAT_CHANNEL_SEED": json.dumps(
                {
                    "apiUrl": f"http://127.0.0.1:{port}",
                    "key": cfg.fudia_concierge_api_key,
                    "bound": bound,
                    "expected": expected,
                }
            ),
        }
        web_root = Path(__file__).resolve().parents[2] / "foods-admin-web"
        process = await asyncio.create_subprocess_exec(
            "node",
            "tests/helpers/chat-redis-channel-browser.mjs",
            cwd=web_root,
            env=env,
            stdout=asyncio.subprocess.PIPE,
            stderr=asyncio.subprocess.STDOUT,
        )
        output, _ = await asyncio.wait_for(process.communicate(), timeout=150)
        assert process.returncode == 0, output.decode(errors="replace")
        print(output.decode())
        assert proof["recovered"] == 3
    finally:
        if process is not None and process.returncode is None:
            process.kill()
            await process.wait()
        server.should_exit = True
        await asyncio.wait_for(running, 5)
        await private.aclose()
        for queue_to_close in queues:
            await queue_to_close.close()
        for store_to_close in stores:
            await store_to_close.close()
        for lock_to_close in locks:
            await lock_to_close.close()
        await providers.close()
        await tasks.http.aclose()
