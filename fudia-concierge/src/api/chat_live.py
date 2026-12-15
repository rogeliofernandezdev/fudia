"""Public, directly connected SSE. All commercial commands remain in the BFF."""

from __future__ import annotations

from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response, Security
from fastapi.responses import StreamingResponse
from fastapi.security import HTTPBearer
from pydantic import BaseModel, Field

from src.infrastructure.sse_live import SSELive

router = APIRouter(prefix="/api/chat/live", tags=["chat-live"])
ticket_scheme = HTTPBearer(scheme_name="ChatStreamTicket", auto_error=False)
control_scheme = HTTPBearer(scheme_name="ChatStreamControl", auto_error=False)


def live(request: Request) -> SSELive:
    transport: Any = request.app.state.web_live
    if not isinstance(transport, SSELive):
        raise HTTPException(404)
    return transport


def bearer(request: Request) -> str:
    authorization = request.headers.get("Authorization", "")
    if not authorization.startswith("Bearer ") or not 40 <= len(authorization[7:]) <= 100:
        raise HTTPException(401, "El canal requiere autorización.")
    return authorization[7:]


class Subscription(BaseModel):
    sources: list[str] = Field(default_factory=list, max_length=3)
    activity: bool = False
    hidden: bool = False


@router.get(
    "/events",
    dependencies=[Security(ticket_scheme)],
    responses={200: {"content": {"text/event-stream": {"schema": {"type": "string"}}}}},
    openapi_extra={
        "parameters": [
            {"in": "header", "name": "Origin", "required": True, "schema": {"type": "string"}},
            {"in": "header", "name": "Last-Event-ID", "required": False, "schema": {"type": "string"}},
        ]
    },
)
async def events(request: Request) -> StreamingResponse:
    transport = live(request)
    grant = await transport.store.consume(bearer(request), request.headers.get("Origin", ""))
    try:
        cursor = transport.cursor(grant["uid"], request.headers.get("Last-Event-ID", ""))
        connection = await transport.hub.attach(grant)
    except BaseException:
        await transport.store.release(grant)
        raise
    return StreamingResponse(
        transport.events(request, connection, cursor),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache, no-transform",
            "X-Accel-Buffering": "no",
            "Referrer-Policy": "no-referrer",
        },
    )


@router.post("/subscriptions", status_code=204, dependencies=[Security(control_scheme)])
async def subscriptions(request: Request, body: Subscription) -> Response:
    await live(request).update(
        bearer(request),
        request.headers.get("Origin", ""),
        body.sources,
        activity=body.activity,
        hidden=body.hidden,
    )
    return Response(status_code=204)
