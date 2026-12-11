"""Bounded HTTP work; no background consumer or relay loops in Cloud Run."""

from __future__ import annotations

import asyncio
import secrets
from typing import Any

from fastapi import APIRouter, HTTPException, Request, Response
from pydantic import BaseModel, Field

from src.infrastructure.cloud_tasks import CloudTasksInboundQueue

router = APIRouter(prefix="/internal/tasks", tags=["internal-tasks"])


class TaskRequest(BaseModel):
    entryId: str = Field(pattern=r"^\d{1,20}-\d{1,20}$")


class WebLiveTask(BaseModel):
    uids: list[str] | None = Field(default=None, max_length=100)
    signals: list[dict[str, Any]] | None = Field(default=None, max_length=100)
    operations: list[str] | None = Field(default=None, max_length=3)
    cursor: str = Field(default="", pattern=r"^([a-f0-9]{64})?$")


async def authenticated_queue(request: Request) -> CloudTasksInboundQueue:
    verifier = getattr(request.app.state, "task_identity_verifier", None)
    queue = request.app.state.inbound_queue
    if verifier is None or not isinstance(queue, CloudTasksInboundQueue):
        raise HTTPException(404)
    if not await verifier.verify(request.headers.get("Authorization", "")):
        raise HTTPException(401, "Identidad de tarea inválida.")
    return queue


@router.post("/process", status_code=204)
async def process(request: Request, body: TaskRequest) -> Response:
    queue = await authenticated_queue(request)
    # This lease spans BOTH processing and sending, preventing a duplicate
    # HTTP delivery from sending the same prepared reply concurrently.
    key = queue.stream + ":http-lease:" + body.entryId
    token = secrets.token_hex(24)
    if not await queue.client.set(key, token, nx=True, ex=660):
        raise HTTPException(409, "La tarea sigue en proceso.")
    try:
        async with asyncio.timeout(540):
            delivery = await queue.load(body.entryId)
            if delivery is None:
                return Response(status_code=204)
            await request.app.state.queue_worker.process(delivery)
            status = await queue.client.get(queue._dedup_key(delivery.message.message_id))
            if status not in ("completed", "failed"):
                raise HTTPException(409, "La tarea requiere otro intento.")
    finally:
        await queue.client.eval(
            "if redis.call('GET', KEYS[1]) == ARGV[1] then return redis.call('DEL', KEYS[1]) end return 0",
            1,
            key,
            token,
        )
    return Response(status_code=204)


@router.post("/reconcile", status_code=204)
async def reconcile(request: Request) -> Response:
    queue = await authenticated_queue(request)
    async with asyncio.timeout(240):
        await relay(request)
        await queue.reconcile()
        await queue.trim()
        live = getattr(request.app.state, "web_live", None)
        if live is not None:
            await live.reconcile_pending()
    return Response(status_code=204)


@router.post("/web-live", status_code=204)
async def web_live(request: Request, body: WebLiveTask) -> Response:
    await authenticated_queue(request)
    live = getattr(request.app.state, "web_live", None)
    if live is None:
        raise HTTPException(404)
    async with asyncio.timeout(240):
        await live.reconcile(body.signals, body.uids, body.operations, body.cursor)
    return Response(status_code=204)


@router.post("/relay", status_code=204)
async def relay(request: Request) -> Response:
    await authenticated_queue(request)
    async with asyncio.timeout(240):
        worker = request.app.state.queue_worker
        for _ in range(10):
            notices = await worker.notices.poll_once() if worker.notices is not None else 0
            partners = await worker.partner_messages.poll_once() if worker.partner_messages is not None else 0
            if not notices and not partners:
                break
    return Response(status_code=204)
