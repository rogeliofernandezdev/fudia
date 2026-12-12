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
        "get", "set", "expire", "zadd", "hkeys", "hset",
    )})
    cache.get.return_value = json.dumps(meta)
    cache.hkeys.return_value = ["state", "menu"]
    app = FastAPI()
    app.state.whatsapp = SimpleNamespace(web=SimpleNamespace(client=cache))
    app.state.fudia = SimpleNamespace(resolve_table=AsyncMock(side_effect=AssertionError("HTTP read")))
    live = WebLive(app, SimpleNamespace(firebase_project_id="synthetic",
                   firebase_service_account="signer@example.invalid", firebase_web_api_key="synthetic"), None)
    live.call = AsyncMock(side_effect=[{}, {"signedBlob": "c2ln"}, {}, {"signedBlob": "c2ln"}])
    for _ in range(2):
        result = await live.bootstrap(data, [hashlib.sha256(b"state").hexdigest()])
        assert result["transport"] == "firestore" and result["uid"] == live.uid(data.capability)
    app.state.fudia.resolve_table.assert_not_called()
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
