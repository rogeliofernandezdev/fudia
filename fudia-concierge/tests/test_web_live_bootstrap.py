from __future__ import annotations

import hashlib
import json
from types import SimpleNamespace
from unittest.mock import AsyncMock

import pytest
from fastapi import FastAPI, HTTPException

from src.infrastructure.web_live import WebLive


@pytest.mark.asyncio
async def test_bootstrap_renews_stored_scope_without_reading_screen_data() -> None:
    data = SimpleNamespace(qr="qr", visitor="visitor", capability="private-capability")
    meta = {"request": vars(data), "organization": "company", "location": "local"}
    cache = SimpleNamespace(**{name: AsyncMock() for name in (
        "get", "set", "expire", "zadd", "hkeys", "hset", "hgetall", "incr",
    )})
    cache.get.return_value = json.dumps(meta)
    cache.hkeys.return_value = ["state", "menu"]
    cache.hgetall.return_value = {}
    app = FastAPI()
    app.state.whatsapp = SimpleNamespace(web=SimpleNamespace(client=cache))
    app.state.fudia = SimpleNamespace(resolve_table=AsyncMock(side_effect=AssertionError("HTTP read")))
    live = WebLive(app, SimpleNamespace(firebase_project_id="synthetic",
                   firebase_service_account="signer@example.invalid", firebase_web_api_key="synthetic",
                   session_ttl_seconds=43_200), SimpleNamespace(publish_http=AsyncMock()))
    live.call = AsyncMock(side_effect=[{}, {"signedBlob": "c2ln"}, {}, {"signedBlob": "c2ln"}])
    for _ in range(2):
        result = await live.bootstrap(data, [hashlib.sha256(b"state").hexdigest()])
        assert result["transport"] == "firestore" and result["uid"] == live.uid(data.capability)
    app.state.fudia.resolve_table.assert_not_called()
    live.publisher.publish_http.assert_not_awaited()
    assert all(call.kwargs["ex"] == 43_200 for call in cache.set.await_args_list)
    cache.hset.assert_awaited()
    assert set(cache.hset.call_args.kwargs["mapping"]) == {"state"}
    assert all(":commit" in args.args[0] or ":signBlob" in args.args[0]
               for args in live.call.await_args_list)
    # Stored scopes cannot be used by another visitor; absent scopes never read HTTP as fallback.
    cache.get.return_value = json.dumps({**meta, "request": {**vars(data), "visitor": "other"}})
    with pytest.raises(HTTPException) as denied:
        await live.bootstrap(data)
    assert denied.value.status_code == 410
    cache.get.return_value = None
    with pytest.raises(HTTPException) as absent:
        await live.bootstrap(data)
    assert absent.value.status_code == 503


@pytest.mark.asyncio
async def test_bootstrap_resumes_only_missed_business_events_without_reading_screen_data() -> None:
    data = SimpleNamespace(qr="qr", visitor="visitor", capability="private-capability")
    meta = {"request": vars(data), "organization": "company", "location": "local"}
    cache = SimpleNamespace(**{name: AsyncMock() for name in (
        "get", "set", "expire", "zadd", "hkeys", "hset", "hgetall", "incr",
    )})
    cache.get.return_value = json.dumps(meta)
    cache.hkeys.return_value = ["state", "menu", "tracking"]
    cache.hgetall.return_value = {"state": "9", "tracking": "9"}
    cache.incr.return_value = 10
    app = FastAPI()
    app.state.whatsapp = SimpleNamespace(web=SimpleNamespace(client=cache))
    app.state.fudia = SimpleNamespace(resolve_table=AsyncMock(side_effect=AssertionError("HTTP read")))
    publisher = SimpleNamespace(publish_http=AsyncMock())
    live = WebLive(app, SimpleNamespace(firebase_project_id="synthetic",
                   firebase_service_account="signer@example.invalid", firebase_web_api_key="synthetic",
                   session_ttl_seconds=43_200), publisher)
    live.call = AsyncMock(side_effect=[{}, {"signedBlob": "c2ln"}])
    await live.bootstrap(data, [hashlib.sha256(b"state").hexdigest()])
    publisher.publish_http.assert_awaited_once_with(
        f"web-resume:{live.uid(data.capability)}:10", "/internal/tasks/web-live",
        {"uids": [live.uid(data.capability)], "operations": ["state"]},
    )
    app.state.fudia.resolve_table.assert_not_called()
