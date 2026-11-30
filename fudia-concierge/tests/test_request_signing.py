from __future__ import annotations

import httpx
import pytest

from src.infrastructure.fudia_client import FudiaClient
from src.infrastructure.request_signing import sign, signature_headers
from src.services.ports import FudiaError


def test_vector_matches_backend_servicesign() -> None:
    # Same vector as foods-backend/internal/platform/servicesign TestCanonicalVector.
    assert (
        sign(
            "vector-secret",
            "post",
            "/v1/integrations/concierge/abc/orders?limit=2",
            "1800000000",
            "vector-nonce-0000000001",
            b'{"a":1}',
        )
        == "v1=c53a246dc57d499c16cf8a1e4bf6df9d29e5e9b305942c43dd1db649165c55ae"
    )


def test_headers_use_fresh_nonce_and_timestamp() -> None:
    first = signature_headers("s", "GET", "/v1/integrations/concierge/x/menu", b"", now=1_800_000_000)
    second = signature_headers("s", "GET", "/v1/integrations/concierge/x/menu", b"", now=1_800_000_000)
    assert first["X-Fudia-Timestamp"] == "1800000000"
    assert first["X-Fudia-Nonce"] != second["X-Fudia-Nonce"]
    assert first["X-Fudia-Signature"] != second["X-Fudia-Signature"]


@pytest.mark.asyncio
async def test_client_signs_every_attempt_with_query_and_body_and_never_sends_the_key() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        if len(seen) == 1:
            return httpx.Response(503, headers={"Retry-After": "0"})
        return httpx.Response(200, json={"items": []})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    fudia = FudiaClient("https://api.test", "secret", client=client)
    await fudia.pending_customer_notices(limit=3)
    await client.aclose()

    assert len(seen) == 2
    signatures = set()
    for request in seen:
        assert "X-Fudia-Concierge-Key" not in request.headers
        target = request.url.raw_path.decode()
        assert target.endswith("?limit=3")
        expected = sign(
            "secret",
            request.method,
            target,
            request.headers["X-Fudia-Timestamp"],
            request.headers["X-Fudia-Nonce"],
            request.content,
        )
        assert request.headers["X-Fudia-Signature"] == expected
        signatures.add(expected)
    assert len(signatures) == 2, "a retry must not reuse the signature"


@pytest.mark.asyncio
async def test_public_routes_are_not_signed() -> None:
    seen: list[httpx.Request] = []

    def handler(request: httpx.Request) -> httpx.Response:
        seen.append(request)
        return httpx.Response(404, json={"code": "table_not_found", "message": "No existe."})

    client = httpx.AsyncClient(transport=httpx.MockTransport(handler))
    fudia = FudiaClient("https://api.test", "secret", client=client)
    with pytest.raises(FudiaError, match="No existe"):
        await fudia.resolve_table("qr")
    await client.aclose()
    assert seen and "X-Fudia-Signature" not in seen[0].headers
