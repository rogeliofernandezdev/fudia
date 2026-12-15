"""Complete chat DTOs over SSE, with no Firestore publication tasks.

The existing authenticated route handlers build the read models. The durable
pending markers and business-signal reconciler remain shared with WebLive.
"""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import re
import secrets
import time
from collections.abc import AsyncIterator
from typing import Any

from fastapi import HTTPException, Request, Response

from src.infrastructure.sse_hub import EVENTS, LATENCY, Connection, Frame, SSEHub
from src.infrastructure.sse_store import CHANNEL, SOURCE_OPERATIONS, SSEStore, source_id
from src.infrastructure.web_live import ACTIVE, INDEX, OPERATIONS, PENDING, WebLive, replaying

logger = logging.getLogger(__name__)


class SSELive(WebLive):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, **kwargs)
        self.store = SSEStore(self.redis, self.cfg, self.app.state.whatsapp.web)
        self.hub = SSEHub(self.store)
        self.publish_locks: dict[str, tuple[asyncio.Lock, int]] = {}

    async def start(self) -> None:
        await self.hub.start()

    async def close(self) -> None:
        await self.hub.close()

    async def capture(self, request: Request, response: Response) -> None:
        operation = request.url.path.rsplit("/", 1)[-1]
        data = getattr(request.state, "web_live_request", None)
        if replaying.get() or operation not in OPERATIONS or response.status_code != 200 or data is None:
            return
        payload = bytes(getattr(response, "body", b""))
        if len(payload) > self.cfg.sse_event_max_bytes - 4096:
            raise RuntimeError("Chat read model exceeds the configured SSE budget")
        table = getattr(request.state, "web_live_table", None)
        if table is None:
            from src.api.web_chat import polled_table

            table = await polled_table(request, data.qr)
        uid = self.uid(data.capability)
        version = getattr(request.state, "web_live_revision", None)
        if version is None:
            version = await self.redis.incr("fudia:web:live:revision")
        meta = {
            "request": data.model_dump(mode="json"),
            "organization": table.organizationId,
            "location": table.locationId,
            "expires": time.time() + self.scope_ttl,
        }
        pipe = self.redis.pipeline(transaction=True)
        pipe.set(self.key(uid), json.dumps(meta), ex=self.scope_ttl)
        pipe.zadd(INDEX, {uid: time.time() + self.scope_ttl})
        pipe.zadd(ACTIVE, {uid: 0})
        await pipe.execute()
        model: dict[str, Any] = {
            "id": source_id(operation),
            "source": f"/api/public/chat/{data.qr}/{operation}",
            "version": str(version),
            "status": 200,
            "payload": payload.decode(),
            "topics": ["menu" if operation == "menu" else "chat"],
        }
        await self.store.write(uid, operation, model)
        response.headers.update(
            {
                "X-Fudia-Live-UID": uid,
                "X-Fudia-Live-Source": model["id"],
                "X-Fudia-Live-Version": str(version),
            }
        )

    async def bootstrap(
        self, data: Any, sources: list[str] | None = None, origin: str = ""
    ) -> dict[str, Any]:
        raw = await self.redis.get(self.key(self.uid(data.capability)))
        if raw:
            meta = json.loads(raw)
            if any(
                meta.get("request", {}).get(key) != getattr(data, key)
                for key in ("qr", "visitor", "capability")
            ):
                raise HTTPException(410, "La sesión del chat no está disponible.")
        else:
            # The ticket can precede the first state request. Resolve its scope
            # once; do not load menu/state/order data to authorize a connection.
            table = await self.app.state.fudia.resolve_table(data.qr)
            if not table.conciergeEnabled:
                raise HTTPException(404, "El chat del local no está habilitado.")
            meta = {"organization": table.organizationId, "location": table.locationId}
        return await self.store.issue(data, meta, sources or [], origin)

    async def changed(self, capability: str) -> None:
        uid = self.uid(capability)
        if not await self.redis.exists(self.key(uid)):
            return
        revision = await self.redis.incr("fudia:web:live:revision")
        operations = [
            operation
            for operation in await self.redis.hkeys(self.key(uid) + ":models")
            if operation != "menu"
        ]
        if not operations:
            return
        pipe = self.redis.pipeline(transaction=True)
        pipe.hset(self.key(uid) + ":pending", mapping={operation: str(revision) for operation in operations})
        pipe.expire(self.key(uid) + ":pending", self.scope_ttl)
        pipe.zadd(PENDING, {uid: float(revision)})
        await pipe.execute()
        try:
            # The HTTP processing request publishes its own result. There is no
            # Cloud Task for a local DTO, heartbeat, ticket or connection.
            await self.publish(uid, operations)
        except Exception as error:
            logger.warning("concierge.sse.publication_pending", extra={"error_type": type(error).__name__})

    async def publish(self, uid: str, requested: list[str] | None = None) -> None:
        # Local single-flight coalesces concurrent transcript/settled signals;
        # Redis revision CAS remains authoritative across ASGI processes.
        lock, users = self.publish_locks.get(uid, (asyncio.Lock(), 0))
        self.publish_locks[uid] = (lock, users + 1)
        try:
            async with lock:
                if requested:
                    known = set(await self.redis.hkeys(self.key(uid) + ":models"))
                    selected = known.intersection(requested)
                    if selected:
                        revision = await self.redis.incr("fudia:web:live:revision")
                        pipe = self.redis.pipeline(transaction=True)
                        pipe.hset(
                            self.key(uid) + ":pending",
                            mapping={operation: str(revision) for operation in selected},
                        )
                        pipe.expire(self.key(uid) + ":pending", self.scope_ttl)
                        pipe.zadd(PENDING, {uid: float(revision)})
                        await pipe.execute()
                models, operations, pending = await self.read_models(uid, requested)
                if not models:
                    await self.redis.zrem(PENDING, uid)
                    return
                for model in models:
                    operation = model["source"].rsplit("/", 1)[-1]
                    model["version"] = str(model["version"])
                    await self.store.write(uid, operation, model)
                await self.acknowledge(uid, operations, pending)
        finally:
            _, remaining = self.publish_locks[uid]
            if remaining == 1:
                del self.publish_locks[uid]
            else:
                self.publish_locks[uid] = (lock, remaining - 1)

    async def update(
        self, token: str, origin: str, sources: list[str], *, activity: bool, hidden: bool
    ) -> None:
        key = self.store.control_key(token)
        raw = await self.redis.get(key)
        connection = self.hub.connections.get(key)
        if not raw or (connection is not None and connection.closed):
            raise HTTPException(410, "La conexión del chat terminó.")
        grant = json.loads(raw)
        if origin != grant["origin"]:
            raise HTTPException(403, "Origen del chat no autorizado.")
        bound = await self.app.state.whatsapp.web.resolve(grant["capability"])
        if not bound or any(bound.get(name) != grant[name] for name in ("qr", "visitor", "channel")):
            if connection is not None:
                self.hub.terminate(connection, "expired")
            raise HTTPException(410, "Tu sesión del chat terminó.")
        previous = set(grant["sources"])
        selected = {SOURCE_OPERATIONS[item] for item in sources if item in SOURCE_OPERATIONS}
        now = time.time()
        grant.update(
            sources=sorted(selected),
            revision=secrets.token_hex(12),
            activityAt=now if activity else grant.get("activityAt", now),
            hiddenSince=(grant.get("hiddenSince") or now) if hidden else None,
        )
        if not await self.redis.set(key, json.dumps(grant), xx=True, keepttl=True):
            raise HTTPException(410, "La conexión del chat terminó.")
        await self.store.refresh({grant["uid"]: [{"id": grant["connection"], "sources": sorted(selected)}]})
        added = selected - previous
        models = []
        if added:
            models = [
                value
                for value in await self.redis.hmget(self.key(grant["uid"]) + ":models", sorted(added))
                if value
            ]
        # Control requests may reach a different ASGI process/VM. Persist their
        # revision and fan it out; no sticky session or local-state authority.
        await self.redis.publish(CHANNEL, json.dumps({"kind": "control", "grant": grant, "models": models}))
        if connection is not None:
            self.hub.control(grant)
        if added:
            pending = await self.redis.hgetall(self.key(grant["uid"]) + ":pending")
            missed = [operation for operation in added if operation in pending]
            if missed:
                await self.publish(grant["uid"], missed)

    @staticmethod
    def cursor(uid: str, cursor: str) -> str:
        if not cursor:
            return ""
        if not re.fullmatch(r"[a-f0-9]{64}:\d{1,20}-\d{1,20}", cursor) or not cursor.startswith(uid + ":"):
            raise HTTPException(400, "El cursor no pertenece a esta conversación.")
        return cursor.split(":", 1)[1]

    async def events(self, request: Request, connection: Connection, cursor: str) -> AsyncIterator[str]:
        uid = connection.grant["uid"]
        try:
            pending = await self.redis.hgetall(self.key(uid) + ":pending")
            missed = sorted(connection.sources.intersection(pending))
            if missed:
                # Only a retained business change permits rebuilding a source
                # on resume. A normal connect/reconnect performs no API read.
                await self.publish(uid, missed)
            history = await self.store.history(uid, cursor)
            yield Frame("ready", "{}").encode()
            if history["kind"] == "snapshot":
                for raw in history.get("models", []):
                    model = json.loads(raw)
                    self.hub.observe(uid, model)
                    if model["source"].rsplit("/", 1)[-1] in connection.sources:
                        EVENTS.labels("snapshot").inc()
                        yield Frame("snapshot", raw).encode()
                yield Frame("cursor", "{}", uid + ":" + history["cursor"]).encode()
            else:
                for identifier, fields in history.get("entries", []):
                    model = json.loads(fields[1])
                    self.hub.observe(uid, model)
                    if model["source"].rsplit("/", 1)[-1] in connection.sources:
                        EVENTS.labels("replay").inc()
                        yield Frame("model", fields[1], uid + ":" + identifier).encode()
                    else:
                        yield Frame("cursor", "{}", uid + ":" + identifier).encode()
            while True:
                if await request.is_disconnected():
                    return
                try:
                    frame = await asyncio.wait_for(
                        connection.queue.get(), timeout=self.cfg.sse_heartbeat_seconds
                    )
                    self.hub.popped(connection, frame)
                    if frame.name == "model":
                        EVENTS.labels("live").inc()
                        LATENCY.observe(
                            max(0, time.time() - int(frame.cursor.split(":", 1)[1].split("-", 1)[0]) / 1000)
                        )
                    yield frame.encode()
                    if connection.closed:
                        return
                except TimeoutError:
                    now = time.monotonic()
                    pending, human = self.hub.flags.get(uid, (False, False))
                    if (
                        connection.hidden_since is not None
                        and now - connection.hidden_since >= self.cfg.sse_background_timeout_seconds
                    ):
                        self.hub.terminate(connection, "suspended")
                    elif (
                        now - connection.activity >= self.cfg.sse_idle_timeout_seconds
                        and not pending
                        and not human
                        and "tracking" not in connection.sources
                    ):
                        self.hub.terminate(connection, "idle")
                    else:
                        yield ": heartbeat\n\n"
        finally:
            with contextlib.suppress(Exception):
                await self.hub.detach(connection)
