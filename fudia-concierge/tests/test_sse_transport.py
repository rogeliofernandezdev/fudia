"""Real Redis tests, confined to an explicitly selected local disposable DB."""

from __future__ import annotations

import asyncio
import json
import os
import secrets
import time
from types import SimpleNamespace
from typing import Any
from urllib.parse import urlsplit

import pytest
import pytest_asyncio
from fastapi import FastAPI, HTTPException

from config.settings import Settings
from src.infrastructure.sse_hub import Frame, SSEHub
from src.infrastructure.sse_live import SSELive
from src.infrastructure.sse_store import GLOBAL_CONNECTIONS, SSEStore, digest, source_id
from src.infrastructure.web_chat import WebChatStore

ORIGIN = "https://web.example.test"


def configuration(**overrides: Any) -> Settings:
    return Settings(
        _env_file=None,
        live_transport="sse",
        sse_enabled=True,
        sse_public_url="https://203.0.113.8",
        web_chat_url=ORIGIN,
        queue_transport="cloud_tasks",
        worker_enabled=False,
        cloud_tasks_queue="projects/demo-project/locations/us-central1/queues/chat",
        cloud_tasks_target="https://203.0.113.8",
        cloud_tasks_identity="tasks@demo-project.iam.gserviceaccount.com",
        **overrides,
    )


@pytest_asyncio.fixture
async def transport():
    url = os.environ.get("FUDIA_SSE_TEST_REDIS", "")
    if not url:
        pytest.skip("requires explicitly configured disposable local Redis DB 15")
    parsed = urlsplit(url)
    if parsed.hostname not in ("localhost", "127.0.0.1") or parsed.path != "/15":
        raise AssertionError("SSE tests refuse non-local Redis or a DB other than 15")
    web = WebChatStore(url, 3600)
    await web.client.flushdb()
    yield SSEStore(web.client, configuration(), web)
    await web.client.flushdb()
    await web.close()


async def ticket(store: SSEStore, visitor: str | None = None):
    visitor = visitor or secrets.token_urlsafe(32)
    capability = await store.web.open("a" * 32, visitor, "web-route", "PE")
    data = SimpleNamespace(qr="a" * 32, visitor=visitor, capability=capability)
    result = await store.issue(
        data, {"organization": "company-a", "location": "location-a"}, [source_id("state")]
    )
    return data, result


def model(version: int, value: int = 0, payload: str | None = None) -> dict[str, Any]:
    return {
        "id": source_id("state"),
        "source": "/api/public/chat/" + "a" * 32 + "/state",
        "version": str(version),
        "status": 200,
        "payload": payload or json.dumps({"value": value, "pending": False}),
        "topics": ["chat"],
    }


@pytest.mark.asyncio
async def test_ticket_is_one_use_under_concurrent_requests_and_only_hashes_are_keys(transport):
    _, issued = await ticket(transport)
    outcomes = await asyncio.gather(
        *(transport.consume(issued["ticket"], ORIGIN) for _ in range(12)), return_exceptions=True
    )
    grants = [value for value in outcomes if isinstance(value, dict)]
    assert len(grants) == 1
    assert all(
        isinstance(value, HTTPException) and value.status_code == 401
        for value in outcomes
        if not isinstance(value, dict)
    )
    assert await transport.redis.zcard(GLOBAL_CONNECTIONS) == 1
    keys = await transport.redis.keys("fudia:web:sse:*")
    assert all(issued["ticket"] not in key and issued["controlToken"] not in key for key in keys)


@pytest.mark.asyncio
async def test_wrong_origin_does_not_consume_ticket_and_expired_capability_fails_closed(transport):
    data, issued = await ticket(transport)
    with pytest.raises(HTTPException) as denied:
        await transport.consume(issued["ticket"], "https://attacker.example.test")
    assert denied.value.status_code == 403
    await transport.consume(issued["ticket"], ORIGIN)
    _, second = await ticket(transport, data.visitor)
    await transport.redis.delete(transport.web.key(data.capability))
    with pytest.raises(HTTPException) as expired:
        await transport.consume(second["ticket"], ORIGIN)
    assert expired.value.status_code == 401


@pytest.mark.asyncio
async def test_expired_and_forged_tickets_are_not_authorized(transport):
    _, issued = await ticket(transport)
    await transport.redis.pexpire("fudia:web:sse:ticket:" + digest(issued["ticket"]), 1)
    await asyncio.sleep(0.01)
    for value in (issued["ticket"], secrets.token_urlsafe(32)):
        with pytest.raises(HTTPException) as denied:
            await transport.consume(value, ORIGIN)
        assert denied.value.status_code == 401


@pytest.mark.asyncio
async def test_session_and_global_admission_limits_are_atomic_and_release_is_idempotent(transport):
    transport.cfg = configuration(sse_max_connections=2)
    data, first = await ticket(transport)
    _, second = await ticket(transport, data.visitor)
    _, third = await ticket(transport, data.visitor)
    grants = [await transport.consume(item["ticket"], ORIGIN) for item in (first, second)]
    with pytest.raises(HTTPException) as full:
        await transport.consume(third["ticket"], ORIGIN)
    assert full.value.status_code == 429 and full.value.headers["Retry-After"] == "5"
    await transport.release(grants[0])
    await transport.release(grants[0])
    await transport.consume(third["ticket"], ORIGIN)
    _, other = await ticket(transport)
    with pytest.raises(HTTPException) as global_full:
        await transport.consume(other["ticket"], ORIGIN)
    assert global_full.value.status_code == 429


@pytest.mark.asyncio
async def test_revision_cas_prevents_old_or_duplicate_events_and_cursor_is_session_bound(transport):
    _, issued = await ticket(transport)
    uid = issued["uid"]
    first = await transport.write(uid, "state", model(10, 1))
    second = await transport.write(uid, "state", model(12, 2))
    assert first and second
    assert await transport.write(uid, "state", model(11, 0)) == ""
    assert await transport.write(uid, "state", model(12, 2)) == ""
    assert await transport.write(uid, "state", model(13, 2)) == ""
    history = await transport.history(uid, first)
    assert history["kind"] == "replay"
    assert [entry[0] for entry in history["entries"]] == [second]
    assert SSELive.cursor(uid, uid + ":" + first) == first
    with pytest.raises(HTTPException) as denied:
        SSELive.cursor("b" * 64, uid + ":" + first)
    assert denied.value.status_code == 400


@pytest.mark.asyncio
async def test_trimmed_or_future_cursor_recovers_latest_snapshot_with_bounded_stream(transport):
    transport.cfg = configuration(sse_stream_max_events=8, sse_stream_max_bytes=65_536)
    _, issued = await ticket(transport)
    uid = issued["uid"]
    first = ""
    for revision in range(1, 24):
        identifier = await transport.write(
            uid, "state", model(revision, revision, json.dumps({"revision": revision, "body": "x" * 18_000}))
        )
        first = first or identifier
    assert await transport.redis.xlen(transport.stream(uid)) <= 8
    assert int(await transport.redis.get(transport.stream(uid) + ":bytes")) <= 65_536
    for cursor in (first, "99999999999999999999-0", ""):
        history = await transport.history(uid, cursor)
        assert history["kind"] == "snapshot"
        assert json.loads(history["models"][0])["version"] == "23"


@pytest.mark.asyncio
async def test_slow_client_cannot_block_fast_client_and_buffers_are_released(transport):
    hub = SSEHub(transport)
    data, one = await ticket(transport)
    _, two = await ticket(transport, data.visitor)
    first = await hub.attach(await transport.consume(one["ticket"], ORIGIN))
    second = await hub.attach(await transport.consume(two["ticket"], ORIGIN))
    try:
        for _ in range(40):
            hub.push(first, Frame("model", "{}"))
            hub.push(second, Frame("model", "{}"))
            frame = second.queue.get_nowait()
            hub.popped(second, frame)
        assert first.closed and not second.closed
        assert hub.buffered <= transport.cfg.sse_total_buffer_bytes
        await hub.detach(first)
        await hub.detach(second)
        assert hub.buffered == 0
        assert await transport.redis.zcard(GLOBAL_CONNECTIONS) == 0
    finally:
        await hub.close()


@pytest.mark.asyncio
async def test_many_connections_use_one_subscription_and_bounded_shared_pool(transport):
    hub = SSEHub(transport)
    clients = []
    try:
        for _ in range(30):
            _, issued = await ticket(transport)
            clients.append(await hub.attach(await transport.consume(issued["ticket"], ORIGIN)))
        assert len(hub.tasks) == 2
        info = await transport.redis.info("clients")
        assert int(info["connected_clients"]) < 10
        assert len(hub.connections) == 30
    finally:
        for client in clients:
            await hub.detach(client)
        await hub.close()


@pytest.mark.asyncio
async def test_bootstrap_authorizes_from_saved_scope_without_reading_business_data(transport):
    data, issued = await ticket(transport)
    app = FastAPI()
    app.state.whatsapp = SimpleNamespace(web=transport.web)
    app.state.fudia = SimpleNamespace()
    live = SSELive(app, transport.cfg, SimpleNamespace())
    await transport.redis.set(
        live.key(issued["uid"]),
        json.dumps({"request": vars(data), "organization": "company-a", "location": "location-a"}),
        ex=3600,
    )
    result = await live.bootstrap(data, [source_id("state")])
    assert result["transport"] == "sse" and result["uid"] == issued["uid"]
    assert "token" not in result and "capability" not in result


@pytest.mark.asyncio
async def test_subscription_control_works_across_processes_without_renewing_session(transport):
    data, issued = await ticket(transport)
    app = FastAPI()
    app.state.whatsapp = SimpleNamespace(web=transport.web)
    owner = SSELive(app, transport.cfg, SimpleNamespace())
    peer = SSELive(app, transport.cfg, SimpleNamespace())
    connection = await owner.hub.attach(await transport.consume(issued["ticket"], ORIGIN))
    try:
        before = await transport.redis.pttl(transport.web.key(data.capability))
        await peer.update(
            issued["controlToken"],
            ORIGIN,
            [source_id("state"), source_id("menu")],
            activity=True,
            hidden=False,
        )
        await asyncio.sleep(0.03)
        assert connection.sources == {"state", "menu"}
        assert await transport.redis.pttl(transport.web.key(data.capability)) <= before
        assert not peer.hub.connections
        with pytest.raises(HTTPException) as denied:
            await peer.update(
                issued["controlToken"], "https://attacker.example.test", [], activity=True, hidden=False
            )
        assert denied.value.status_code == 403
    finally:
        await owner.hub.detach(connection)
        await owner.close()


@pytest.mark.asyncio
@pytest.mark.parametrize("reason", ["idle", "suspended"])
async def test_stream_lifecycle_closes_without_business_reads_and_releases_connection(transport, reason):
    transport.cfg = configuration(
        sse_heartbeat_seconds=0.1, sse_idle_timeout_seconds=1, sse_background_timeout_seconds=1
    )
    _, issued = await ticket(transport)
    app = FastAPI()
    app.state.whatsapp = SimpleNamespace(web=transport.web)
    live = SSELive(app, transport.cfg, SimpleNamespace())
    connection = await live.hub.attach(await transport.consume(issued["ticket"], ORIGIN))

    class Request:
        async def is_disconnected(self):
            return False

    if reason == "idle":
        connection.activity = time.monotonic() - 2
    else:
        connection.hidden_since = time.monotonic() - 2
        live.hub.flags[issued["uid"]] = (True, True)
    stream = live.events(Request(), connection, "")
    try:
        assert "event: ready" in await anext(stream)
        assert "event: cursor" in await anext(stream)
        assert "event: " + reason in await asyncio.wait_for(anext(stream), timeout=1)
    finally:
        await stream.aclose()
        await live.close()
    assert await transport.redis.zcard(GLOBAL_CONNECTIONS) == 0
    assert await transport.redis.xlen(transport.stream(issued["uid"])) == 0


@pytest.mark.asyncio
async def test_events_are_never_fanned_out_to_another_capability(transport):
    hub = SSEHub(transport)
    _, first = await ticket(transport)
    _, other = await ticket(transport)
    one = await hub.attach(await transport.consume(first["ticket"], ORIGIN))
    two = await hub.attach(await transport.consume(other["ticket"], ORIGIN))
    try:
        await transport.write(first["uid"], "state", model(100, 3))
        frame = await asyncio.wait_for(one.queue.get(), timeout=1)
        hub.popped(one, frame)
        assert frame.cursor.startswith(first["uid"] + ":")
        assert two.queue.empty()
    finally:
        await hub.detach(one)
        await hub.detach(two)
        await hub.close()
