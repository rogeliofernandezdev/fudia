from __future__ import annotations

import asyncio

from fastapi import APIRouter, Request, Response
from fastapi.responses import JSONResponse
from prometheus_client import CONTENT_TYPE_LATEST, generate_latest

router = APIRouter()


@router.get("/health")
@router.get("/live")
async def live() -> dict[str, str]:
    return {
        "status": "ok",
        "service": "fudia-concierge",
        "version": "0.3.0",
    }


@router.get("/ready")
async def ready(
    request: Request,
) -> JSONResponse:
    queue = request.app.state.inbound_queue
    store = request.app.state.conversation_store
    fudia = request.app.state.fudia

    results = await asyncio.gather(
        queue.ping(),
        store.ping(),
        fudia.ready(),
        return_exceptions=True,
    )
    checks = {
        "queue": results[0] is True,
        "sessionStore": results[1] is True,
        "foodsBackend": results[2] is True,
    }
    live_channel = getattr(request.app.state, "web_live", None)
    hub = getattr(live_channel, "hub", None)
    if hub is not None:
        checks["liveChannel"] = hub.ready.is_set()
    # With the worker in this process, a finished task means nobody reads the
    # queue: HTTP still answers but no message would be processed.
    task = getattr(request.app.state, "queue_worker_task", None)
    if task is not None:
        checks["worker"] = not task.done()
    is_ready = all(checks.values())
    return JSONResponse(
        status_code=200 if is_ready else 503,
        content={
            "status": (
                "ready"
                if is_ready
                else "not_ready"
            ),
            "checks": checks,
        },
    )


@router.get("/metrics")
async def metrics() -> Response:
    return Response(
        content=generate_latest(),
        media_type=CONTENT_TYPE_LATEST,
    )
