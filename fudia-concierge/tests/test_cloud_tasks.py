from __future__ import annotations

import asyncio
import base64
import json
import os
from types import SimpleNamespace
from unittest.mock import AsyncMock
from uuid import uuid4

import httpx
import pytest
from fastapi import FastAPI

from config.settings import Settings
from src.api.tasks import router
from src.domain.models import InboundMessage, ProcessingRecord
from src.infrastructure.cloud_tasks import CloudTaskPublisher, CloudTasksInboundQueue, TaskIdentityVerifier
from src.services.ports import LocalProcessingRecords
from src.services.queue_worker import QueueWorker

QUEUE = "projects/foods-test/locations/us-central1/queues/concierge"
TARGET = "https://processor.example.test"
IDENTITY = "tasks@foods-test.iam.gserviceaccount.com"
redis_test = pytest.mark.skipif(
    os.getenv("FUDIA_REDIS_INTEGRATION") != "1",
    reason="requires an isolated Redis",
)


@pytest.mark.asyncio
async def test_task_creation_is_named_oidc_authenticated_and_contains_only_the_inbox_reference() -> None:
    calls = []

    def respond(request: httpx.Request) -> httpx.Response:
        calls.append(json.loads(request.content))
        return httpx.Response(409)  # a lost create response is safe to retry

    publisher = CloudTaskPublisher(QUEUE, TARGET, IDENTITY)
    await publisher.http.aclose()
    publisher.http = httpx.AsyncClient(transport=httpx.MockTransport(respond))
    publisher.credentials = SimpleNamespace(valid=True, token="test-token")
    try:
        await publisher.publish("123-0")
        await publisher.publish("123-0")
        assert calls[0] == calls[1]
        task = calls[0]["task"]
        assert task["dispatchDeadline"] == "600s"
        assert task["httpRequest"]["oidcToken"] == {
            "serviceAccountEmail": IDENTITY,
            "audience": TARGET,
        }
        assert json.loads(base64.b64decode(task["httpRequest"]["body"])) == {"entryId": "123-0"}
    finally:
        await publisher.close()


@pytest.mark.asyncio
async def test_task_identity_requires_google_signature_exact_audience_and_verified_service_account(
    monkeypatch,
):
    verifier = TaskIdentityVerifier(TARGET, IDENTITY)
    claims = {"email": IDENTITY, "email_verified": True}

    def verify(token, request, audience):
        assert audience == TARGET
        if token == "forged":
            raise ValueError("bad signature")
        return claims

    monkeypatch.setattr("src.infrastructure.cloud_tasks.id_token.verify_oauth2_token", verify)
    try:
        assert not await verifier.verify("")
        assert not await verifier.verify("Bearer forged")
        assert await verifier.verify("Bearer signed")
        claims["email"] = "other@foods-test.iam.gserviceaccount.com"
        assert not await verifier.verify("Bearer signed")
        claims.update(email=IDENTITY, email_verified=False)
        assert not await verifier.verify("Bearer signed")
    finally:
        await verifier.close()


def test_cloud_tasks_configuration_rejects_continuous_workers_and_incomplete_authentication():
    config = dict(
        _env_file=None,
        queue_transport="cloud_tasks",
        worker_enabled=False,
        cloud_tasks_queue=QUEUE,
        cloud_tasks_target=TARGET,
        cloud_tasks_identity=IDENTITY,
    )
    assert Settings(**config).queue_transport == "cloud_tasks"
    for override in [
        dict(worker_enabled=True),
        dict(cloud_tasks_identity=""),
        dict(cloud_tasks_target="http://localhost"),
        dict(cloud_tasks_queue="short-name"),
    ]:
        with pytest.raises(ValueError):
            Settings(**(config | override))


@pytest.fixture
async def task_queue(monkeypatch):
    publisher = SimpleNamespace(publish=AsyncMock(), close=AsyncMock())
    queue = CloudTasksInboundQueue(
        os.environ.get("REDIS_URL", "redis://localhost:16431/0"),
        stream="fudia:tasks:test:" + uuid4().hex,
        publisher=publisher,
        max_attempts=2,
    )
    monkeypatch.setattr(queue, "_dedup_key", lambda value: queue.stream + ":dedup:" + value)
    monkeypatch.setattr(queue, "_sequence_key", lambda value: queue.stream + ":seq:" + value)
    monkeypatch.setattr(queue, "_done_key", lambda value: queue.stream + ":done:" + value)
    await queue.start()
    yield queue
    # The integration environment is disposable. Never run against a business DB.
    keys = [key async for key in queue.client.scan_iter(match=queue.stream + "*")]
    if keys:
        await queue.client.delete(*keys)
    await queue.close()


def message(id: str, phone: str = "test-visitor") -> InboundMessage:
    return InboundMessage(message_id=id, phone=phone, sender_phone_id="test-channel", text="hola")


async def entries(queue):
    return [entry_id for entry_id, _ in await queue.client.xrange(queue.stream)]


@redis_test
@pytest.mark.asyncio
async def test_enqueue_recovers_a_lost_cloud_create_without_changing_the_message_or_sequence(task_queue):
    queue = task_queue
    msg = message("cloud-create-" + uuid4().hex)
    queue.publisher.publish.side_effect = RuntimeError("temporary cloud failure")
    with pytest.raises(RuntimeError):
        await queue.enqueue(msg)
    [entry_id] = await entries(queue)
    queue.publisher.publish.side_effect = None
    await queue.enqueue(msg)
    assert await entries(queue) == [entry_id]
    assert (await queue.load(entry_id)).sequence == 1
    assert queue.publisher.publish.call_args.args == (entry_id,)


@redis_test
@pytest.mark.asyncio
async def test_out_of_order_tasks_wait_and_business_retry_goes_to_dead_letter_once(task_queue):
    queue = task_queue
    await queue.enqueue(message("first-" + uuid4().hex))
    await queue.enqueue(message("second-" + uuid4().hex))
    one, two = [await queue.load(entry_id) for entry_id in await entries(queue)]
    assert not await queue.wait_turn(two, 0.01)
    assert await queue.retry(one, "Transient")
    retried = await queue.load(one.entry_id)
    assert retried.attempt == 1
    assert retried.sequence == one.sequence
    assert not await queue.wait_turn(two, 0.01)
    assert not await queue.retry(retried, "Permanent")
    assert await queue.load(one.entry_id) is None
    assert len(await queue.dead_letters()) == 1
    assert await queue.wait_turn(two, 0.01)
    await queue.ack(two)
    assert await queue.load(two.entry_id) is None


@redis_test
@pytest.mark.asyncio
async def test_scheduler_recovers_unscheduled_entries_and_legacy_dead_letter_replays(task_queue):
    queue = task_queue
    queue.publisher.publish.side_effect = RuntimeError("crash after Redis commit")
    with pytest.raises(RuntimeError):
        await queue.enqueue(message("reconcile-" + uuid4().hex))
    queue.publisher.publish.side_effect = None
    assert await queue.reconcile() == 1
    [entry_id] = await entries(queue)
    delivery = await queue.load(entry_id)
    await queue.retry(delivery)
    await queue.retry(await queue.load(entry_id))
    [letter] = await queue.dead_letters()
    assert await queue.requeue_dead(letter.entry_id)
    assert await queue.reconcile() == 1
    [replay] = await entries(queue)
    assert replay != entry_id
    assert (await queue.load(replay)).message.message_id == delivery.message.message_id


@redis_test
@pytest.mark.asyncio
async def test_duplicate_http_delivery_cannot_run_or_send_concurrently_and_forged_headers_are_rejected(
    task_queue,
):
    queue = task_queue
    msg = message("http-duplicate-" + uuid4().hex)
    await queue.enqueue(msg)
    [entry_id] = await entries(queue)
    started, finish = asyncio.Event(), asyncio.Event()

    async def process(message):
        started.set()
        await finish.wait()
        return ProcessingRecord(message_id=message.message_id, stage="reply_ready", reply="Hola")

    service = SimpleNamespace(process_inbound=AsyncMock(side_effect=process))
    sender = SimpleNamespace(send_text=AsyncMock())
    worker = QueueWorker(queue, service, sender, records=LocalProcessingRecords())
    app = FastAPI()
    app.include_router(router)
    app.state.inbound_queue = queue
    app.state.queue_worker = worker
    app.state.task_identity_verifier = SimpleNamespace(
        verify=AsyncMock(side_effect=lambda h: h == "Bearer signed")
    )
    async with httpx.AsyncClient(transport=httpx.ASGITransport(app=app), base_url=TARGET) as client:
        forged = await client.post(
            "/internal/tasks/process", json={"entryId": entry_id}, headers={"X-CloudTasks-TaskName": "forged"}
        )
        assert forged.status_code == 401
        first = asyncio.create_task(
            client.post(
                "/internal/tasks/process",
                json={"entryId": entry_id},
                headers={"Authorization": "Bearer signed"},
            )
        )
        await started.wait()
        duplicate = await client.post(
            "/internal/tasks/process", json={"entryId": entry_id}, headers={"Authorization": "Bearer signed"}
        )
        assert duplicate.status_code == 409
        finish.set()
        assert (await first).status_code == 204
        repeated = await client.post(
            "/internal/tasks/process", json={"entryId": entry_id}, headers={"Authorization": "Bearer signed"}
        )
        assert repeated.status_code == 204
    assert service.process_inbound.await_count == 1
    assert sender.send_text.await_count == 1
