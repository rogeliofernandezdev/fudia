from __future__ import annotations

import json
import os
import time
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import pytest
from fastapi import FastAPI, Request
from redis.asyncio import Redis

from src.infrastructure.web_live import WebLive

pytestmark = pytest.mark.skipif(os.getenv("FUDIA_REDIS_INTEGRATION") != "1", reason="isolated Redis required")


@pytest.fixture
async def live(monkeypatch):
    import src.infrastructure.web_live as module

    prefix = "fudia:test:web-live:" + uuid4().hex
    for name in ("INDEX", "ACTIVE", "PENDING"):
        monkeypatch.setattr(module, name, prefix + ":" + name)
    redis = Redis.from_url(os.environ["REDIS_URL"], decode_responses=True)
    app = FastAPI()
    app.state.whatsapp = SimpleNamespace(web=SimpleNamespace(client=redis))

    @app.post("/internal/web-chat/state")
    async def state(request: Request):
        assert request.headers["X-Fudia-Concierge-Key"] == "private-bff-key"
        return {"messages": [{"role": "assistant", "text": "Tu pedido está listo"}], "pending": False}

    instance = WebLive(
        app,
        SimpleNamespace(firebase_project_id="demo-fudia-live", fudia_concierge_api_key="private-bff-key",
                        session_ttl_seconds=43_200, firebase_service_account="signer@example.invalid",
                        firebase_web_api_key="synthetic"),
        SimpleNamespace(publish_http=AsyncMock()),
    )
    monkeypatch.setattr(instance, "key", lambda uid: prefix + ":" + uid)
    yield instance
    keys = [key async for key in redis.scan_iter(match=prefix + "*")]
    if keys:
        await redis.delete(*keys)
    await redis.aclose()


async def register(live, uid, location="local-a"):
    from src.infrastructure.web_live import ACTIVE

    await live.redis.set(
        live.key(uid),
        json.dumps(
            {
                "request": {"qr": "qr", "visitor": "visitor", "capability": "cap"},
                "organization": "company-a",
                "location": location,
                "expires": time.time() + 300,
            }
        ),
        ex=360,
    )
    await live.redis.hset(live.key(uid) + ":models", "state", "{}")
    await live.redis.hset(live.key(uid) + ":active", "state", str(time.time() + 300))
    await live.redis.zadd(ACTIVE, {uid: 0})


@pytest.mark.asyncio
async def test_signal_pagination_reaches_every_chat_without_leaking_another_location(live, monkeypatch):
    expected = []
    for number in range(125):
        uid = f"{number:064x}"
        await register(live, uid, "local-b" if number % 3 == 0 else "local-a")
        if number % 3:
            expected.append(uid)
    published = AsyncMock()
    monkeypatch.setattr(live, "publish", published)
    signals = [{"payload": {"organization": "company-a", "location": "local-a", "topic": "orders"}}]
    await live.reconcile(signals)
    cursor = 0
    while cursor < len(live.publisher.publish_http.await_args_list):
        body = live.publisher.publish_http.await_args_list[cursor].args[2]
        await live.reconcile(body["signals"], operations=body["operations"], cursor=body["cursor"])
        cursor += 1
    assert [call.args[0] for call in published.await_args_list] == expected
    assert all(call.args[1] == ["state", "tracking"] for call in published.await_args_list)


@pytest.mark.asyncio
async def test_complete_message_uses_firestore_cas_and_preserves_a_new_pending_revision(live, monkeypatch):
    from src.infrastructure.web_live import PENDING

    uid = "a" * 64
    await register(live, uid)
    await live.redis.set("fudia:web:live:revision", "100")
    await live.redis.hset(live.key(uid) + ":pending", "state", "99")
    await live.redis.zadd(PENDING, {uid: 99})
    writes = []

    async def call(url, body):
        if url.endswith(":batchGet"):
            return [
                {
                    "found": {
                        "name": body["documents"][0],
                        "fields": {"version": {"integerValue": "100"}},
                        "updateTime": "2030-01-01T00:00:00Z",
                    }
                }
            ]
        writes.extend(body["writes"])
        # A later event races with the older publication acknowledgement.
        await live.redis.hset(live.key(uid) + ":pending", "state", "999")
        return {}

    monkeypatch.setattr(live, "call", call)
    await live.publish(uid, ["state"])
    assert len(writes) == 1
    assert writes[0]["currentDocument"] == {"updateTime": "2030-01-01T00:00:00Z"}
    payload = json.loads(writes[0]["update"]["fields"]["payload"]["stringValue"])
    assert payload["messages"][0]["text"] == "Tu pedido está listo"
    assert await live.redis.hget(live.key(uid) + ":pending", "state") == "999"
    assert await live.redis.zscore(PENDING, uid) is not None


@pytest.mark.asyncio
async def test_inactive_chat_sources_are_not_rebuilt_and_do_not_block_reconciliation(live, monkeypatch):
    from src.infrastructure.web_live import PENDING

    uid = "b" * 64
    await register(live, uid)
    await live.redis.hset(live.key(uid) + ":active", "state", "0")
    await live.redis.hset(live.key(uid) + ":pending", "state", "1")
    await live.redis.zadd(PENDING, {uid: 1})
    remote = AsyncMock()
    monkeypatch.setattr(live, "call", remote)
    await live.publish(uid)
    remote.assert_not_called()
    assert await live.redis.zscore(PENDING, uid) is None
    assert await live.redis.hget(live.key(uid) + ":pending", "state") == "1"


@pytest.mark.asyncio
async def test_suspended_chat_renews_scope_and_recovers_notice_without_initial_http_read(live, monkeypatch):
    import hashlib

    from fastapi.responses import JSONResponse

    from src.infrastructure.web_live import PENDING

    data = SimpleNamespace(qr="qr", visitor="visitor", capability="cap")
    request = Request({"type": "http", "path": "/internal/web-chat/state", "headers": []})
    request.state.web_live_request = SimpleNamespace(
        **vars(data), model_dump=lambda **_: vars(data),
    )
    request.state.web_live_table = SimpleNamespace(organizationId="company-a", locationId="local-a")
    await live.capture(request, JSONResponse({"messages": [], "pending": False}))
    uid = live.uid(data.capability)
    assert await live.redis.ttl(live.key(uid)) > 360
    assert await live.redis.ttl(live.key(uid) + ":models") > 360
    await live.redis.delete(live.key(uid) + ":pending")
    await live.redis.zrem(PENDING, uid)

    # The tab sleeps longer than its grant. A new notice must remain pending
    # without rebuilding inactive screen data or requiring another initial read.
    now = time.time()
    monkeypatch.setattr(time, "time", lambda: now + 600)
    await live.changed(data.capability)
    await live.publish(uid, ["state"])
    assert await live.redis.hget(live.key(uid) + ":pending", "state") is not None
    assert await live.redis.zscore(PENDING, uid) is None

    remote = AsyncMock(side_effect=[{}, {"signedBlob": "c2ln"}])
    monkeypatch.setattr(live, "call", remote)
    live.publisher.publish_http.reset_mock()
    result = await live.bootstrap(data, [hashlib.sha256(b"state").hexdigest()])
    assert result["renewAfterMs"] == 240000
    assert all(":commit" in call.args[0] or ":signBlob" in call.args[0]
               for call in remote.await_args_list)
    assert live.publisher.publish_http.await_args.args[2] == {"uids": [uid], "operations": ["state"]}

    writes = []

    async def publish_call(url, body):
        if url.endswith(":batchGet"):
            return [{"missing": name} for name in body["documents"]]
        writes.extend(body["writes"])
        return {}

    monkeypatch.setattr(live, "call", publish_call)
    await live.publish(uid, ["state"])
    payload = json.loads(writes[0]["update"]["fields"]["payload"]["stringValue"])
    assert payload["messages"][0]["text"] == "Tu pedido está listo"
    assert await live.redis.hget(live.key(uid) + ":pending", "state") is None
