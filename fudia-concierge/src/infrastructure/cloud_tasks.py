"""HTTP task dispatch. Redis remains the durable inbox and recovery journal.

Only an opaque stream entry id leaves Redis. Task creation follows the durable
write; reconciliation recovers a crash between those two operations.
"""

from __future__ import annotations

import asyncio
import base64
import hashlib
import json
import time
from typing import Any

import google.auth
import httpx
import requests
from google.auth.transport.requests import Request as GoogleRequest
from google.oauth2 import id_token

from src.domain.models import InboundMessage
from src.infrastructure.queue import RedisInboundQueue, _conversation
from src.services.ports import QueueDelivery


class CloudTaskPublisher:
    def __init__(self, queue: str, target: str, identity: str, live_queue: str = "") -> None:
        self.queue = queue
        self.target = target.rstrip("/")
        self.identity = identity
        self.live_queue = live_queue or queue
        self.http = httpx.AsyncClient(timeout=15)
        self.credentials: Any = None
        self.auth_lock = asyncio.Lock()

    async def headers(self) -> dict[str, str]:
        async with self.auth_lock:
            if self.credentials is None:
                self.credentials, _ = await asyncio.to_thread(
                    google.auth.default, scopes=["https://www.googleapis.com/auth/cloud-platform"]
                )
            if not self.credentials.valid:
                await asyncio.to_thread(self.credentials.refresh, GoogleRequest())
        return {"Authorization": f"Bearer {self.credentials.token}"}

    async def publish(self, entry_id: str) -> None:
        digest = hashlib.sha256(entry_id.encode()).hexdigest()
        await self.publish_http(digest, "/internal/tasks/process", {"entryId": entry_id})

    async def publish_http(self, key: str, path: str, payload: dict[str, Any]) -> None:
        queue = self.queue if path == "/internal/tasks/process" else self.live_queue
        digest = hashlib.sha256((path + ":" + key).encode()).hexdigest()
        body = base64.b64encode(json.dumps(payload).encode()).decode()
        response = await self.http.post(
            f"https://cloudtasks.googleapis.com/v2/{queue}/tasks",
            headers=await self.headers(),
            json={"task": {
                "name": f"{queue}/tasks/{digest}",
                "dispatchDeadline": "600s",
                "httpRequest": {
                    "httpMethod": "POST", "url": self.target + path,
                    "headers": {"Content-Type": "application/json"}, "body": body,
                    "oidcToken": {"serviceAccountEmail": self.identity, "audience": self.target},
                },
            }},
        )
        if response.status_code not in (200, 409):
            # Never include response bodies: they can echo task/credential data.
            raise RuntimeError(f"Cloud Tasks create failed ({response.status_code})")

    async def close(self) -> None:
        await self.http.aclose()


class TaskIdentityVerifier:
    """Verify signature, expiry, audience and exact service account, not headers."""

    def __init__(self, audience: str, identity: str) -> None:
        self.audience = audience
        self.identity = identity
        self.http = requests.Session()
        self.cert_request = GoogleRequest(session=self.http)
        self.cached_certs: Any = None
        self.certs_until = 0.0

    def _certificates(self, *args: Any, **kwargs: Any) -> Any:
        if self.cached_certs is None or time.monotonic() >= self.certs_until:
            kwargs["timeout"] = 10
            self.cached_certs = self.cert_request(*args, **kwargs)
            self.certs_until = time.monotonic() + 300
        return self.cached_certs

    async def verify(self, authorization: str) -> bool:
        if not authorization.startswith("Bearer "):
            return False
        try:
            claims = await asyncio.to_thread(
                id_token.verify_oauth2_token,
                authorization[7:], self._certificates, self.audience,
            )
            return claims.get("email") == self.identity and claims.get("email_verified") is True
        except Exception:
            return False

    async def close(self) -> None:
        self.http.close()


class CloudTasksInboundQueue(RedisInboundQueue):
    # The task can be delivered again long after the message dedup TTL. Removing
    # a finished inbox entry atomically with ACK prevents resurrection; journals
    # and dead letters keep their existing retention independently.
    _ACK_SCRIPT = RedisInboundQueue._ACK_SCRIPT.replace(
        "redis.call('XACK', KEYS[1], ARGV[1], ARGV[2])",
        "redis.call('XACK', KEYS[1], ARGV[1], ARGV[2])\n"
        "    redis.call('XDEL', KEYS[1], ARGV[2])",
    )
    _RETRY_SCRIPT = RedisInboundQueue._RETRY_SCRIPT.replace(
        "redis.call('XACK', KEYS[1], ARGV[1], ARGV[2])",
        "redis.call('XACK', KEYS[1], ARGV[1], ARGV[2])\n"
        "      redis.call('XDEL', KEYS[1], ARGV[2])",
    )
    _TASK_ENQUEUE = RedisInboundQueue._ENQUEUE_SCRIPT.replace(
        "if status and status ~= 'failed' then\n      return 0",
        "if status and status ~= 'failed' then\n"
        "      if string.sub(status, 1, 7) == 'queued:' then return string.sub(status, 8) end\n"
        "      return 0",
    ).replace(
        "if legacy and legacy ~= 'failed'", "if KEYS[5] ~= KEYS[1] and legacy and legacy ~= 'failed'",
    ).replace(
        "redis.call(\n      'XADD'", "local entry = redis.call(\n      'XADD'", 1,
    ).replace("'queued', 'EX'", "'queued:' .. entry, 'EX'", 1).replace("return seq", "return entry")

    def __init__(self, *args: Any, publisher: CloudTaskPublisher, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.publisher = publisher

    async def enqueue(self, message: InboundMessage) -> bool:
        if not message.message_id:
            return False
        await self.start()
        if not message.received_at:
            message = message.model_copy(update={"received_at": time.time()})
        conversation = _conversation(message)
        entry = await self.client.eval(
            self._TASK_ENQUEUE, 5, self._dedup_key(message.message_id), self.stream,
            self._sequence_key(conversation), self._done_key(conversation),
            self._dedup_key(message.legacy_message_id or message.message_id),
            message.model_dump_json(), self.dedup_ttl_seconds, self.order_ttl_seconds, conversation,
        )
        if not entry:
            return False
        # Failure propagates to ingress. A duplicate ingress retries this exact
        # task name; the scheduler also finds the unacknowledged stream entry.
        await self.publisher.publish(str(entry))
        return True

    async def load(self, entry_id: str) -> QueueDelivery | None:
        entries: Any = await self.client.xrange(self.stream, min=entry_id, max=entry_id)
        if not entries:
            return None
        delivery = self._delivery(entry_id, entries[0][1])
        status = await self.client.get(self._dedup_key(delivery.message.message_id))
        if status in ("completed", "failed"):
            return None
        delivery.attempt = int(await self.client.hget(self.stream + ":task-attempts", entry_id) or 0)
        await self.client.xclaim(self.stream, self.group, self.consumer, 0, [entry_id], force=True)
        return delivery

    async def wait_turn(self, delivery: QueueDelivery, timeout: float) -> bool:
        # Cloud Tasks does not preserve order. Never skip a slow predecessor.
        deadline = asyncio.get_running_loop().time() + timeout
        while True:
            done = int(await self.client.get(self._done_key(delivery.conversation)) or 0)
            if delivery.sequence <= done + 1:
                return True
            if asyncio.get_running_loop().time() >= deadline:
                return False
            await asyncio.sleep(0.05)

    async def ack(self, delivery: QueueDelivery) -> None:
        await super().ack(delivery)
        await self.client.hdel(self.stream + ":task-attempts", delivery.entry_id)

    async def retry(self, delivery: QueueDelivery, error: str = "") -> bool:
        if delivery.attempt + 1 >= self.max_attempts:
            await super().retry(delivery, error)
            await self.client.hdel(self.stream + ":task-attempts", delivery.entry_id)
            return False
        # Keep the same Cloud Task, message, sequence and inbox entry. HTTP
        # reports a retryable outcome; Cloud Tasks owns the delivery backoff.
        await self.client.hset(self.stream + ":task-attempts", delivery.entry_id, delivery.attempt + 1)
        return True

    async def reconcile(self, limit: int = 100) -> int:
        await self.start()
        cursor_key = self.stream + ":task-reconcile-cursor"
        cursor = await self.client.get(cursor_key)
        pending: Any = await self.client.xpending_range(
            self.stream, self.group, "(" + str(cursor) if cursor else "-", "+", limit,
        )
        entries = {str(item["message_id"]) for item in pending}
        batches: Any = await self.client.xreadgroup(
            self.group, self.consumer, {self.stream: ">"}, count=limit,
        )
        for _, batch in batches or []:
            entries.update(str(entry_id) for entry_id, _ in batch)
        for entry_id in entries:
            raw: Any = await self.client.xrange(self.stream, min=entry_id, max=entry_id)
            if not raw:
                continue
            conversation = str(raw[0][1].get("conversation", ""))
            # Keep order state alive while an earlier task remains pending.
            await self.client.expire(self._sequence_key(conversation), self.order_ttl_seconds)
            await self.client.expire(self._done_key(conversation), self.order_ttl_seconds)
            await self.publisher.publish(entry_id)
        if pending:
            await self.client.set(cursor_key, str(pending[-1]["message_id"]))
        else:
            await self.client.delete(cursor_key)
        return len(entries)

    async def close(self) -> None:
        await self.publisher.close()
        await super().close()
