"""Complete ephemeral chat read models, published by bounded HTTP tasks.

The same authenticated ASGI handlers build the payloads. A durable Redis index
recovers a failed task creation; a Firestore CAS prevents stale task overwrites.
"""

from __future__ import annotations

import asyncio
import base64
import gzip
import hashlib
import json
import time
from contextvars import ContextVar
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
from fastapi import FastAPI, HTTPException, Request, Response

from config.settings import Settings
from src.infrastructure.cloud_tasks import CloudTaskPublisher

replaying: ContextVar[bool] = ContextVar("web_live_replay", default=False)
OPERATIONS = frozenset({"state", "menu", "tracking"})
INDEX = "fudia:web:live:index"
ACTIVE = "fudia:web:live:active"
PENDING = "fudia:web:live:pending"


class WebLive:
    def __init__(self, app: FastAPI, settings: Settings, publisher: CloudTaskPublisher) -> None:
        self.app, self.cfg, self.publisher = app, settings, publisher

    async def start(self) -> None:
        """Firestore owns no permanent consumer in this process."""

    async def close(self) -> None:
        """The queue owns the shared task publisher's lifecycle."""

    async def begin_read(self, request: Request) -> None:
        if request.url.path.rsplit("/", 1)[-1] in OPERATIONS and not replaying.get():
            request.state.web_live_revision = await self.redis.incr("fudia:web:live:revision")

    @property
    def scope_ttl(self) -> int:
        # A suspended browser can outlive its short Firestore grant. Keep the
        # authenticated scope until the chat expires so renewal needs no HTTP
        # read of screen data. Active-source leases remain short.
        return max(360, self.cfg.session_ttl_seconds)

    @property
    def redis(self) -> Any:
        return self.app.state.whatsapp.web.client

    def uid(self, capability: str) -> str:
        return hashlib.sha256(("web:" + capability).encode()).hexdigest()

    def key(self, uid: str) -> str:
        return "fudia:web:live:" + uid

    def documents(self) -> str:
        return f"projects/{self.cfg.firebase_project_id}/databases/(default)/documents"

    async def call(self, url: str, data: dict[str, Any]) -> Any:
        response = await self.publisher.http.post(url, headers=await self.publisher.headers(), json=data)
        if not response.is_success:
            raise RuntimeError(f"Firestore live request failed ({response.status_code})")
        return response.json() if response.content else {}

    async def capture(self, request: Request, response: Response) -> None:
        operation = request.url.path.rsplit("/", 1)[-1]
        data = getattr(request.state, "web_live_request", None)
        if replaying.get() or operation not in OPERATIONS or response.status_code != 200 or data is None:
            return
        payload = bytes(getattr(response, "body", b""))
        if len(payload) > 8 * 1024 * 1024:
            return
        table = getattr(request.state, "web_live_table", None)
        if table is None:
            from src.api.web_chat import polled_table

            table = await polled_table(request, data.qr)
        uid = self.uid(data.capability)
        id = hashlib.sha256(operation.encode()).hexdigest()
        version = getattr(request.state, "web_live_revision", None)
        if version is None:
            version = await self.redis.incr("fudia:web:live:revision")
        source = f"/api/public/chat/{data.qr}/{operation}"
        model = {
            "source": source,
            "version": str(version),
            "status": 200,
            "payload": payload.decode(),
            "topics": ["menu" if operation == "menu" else "chat"],
        }
        meta = {
            "request": data.model_dump(mode="json"),
            "organization": table.organizationId,
            "location": table.locationId,
            "expires": time.time() + 300,
        }
        pipe = self.redis.pipeline(transaction=True)
        pipe.set(self.key(uid), json.dumps(meta), ex=self.scope_ttl)
        pipe.hset(self.key(uid) + ":models", operation, json.dumps(model))
        pipe.expire(self.key(uid) + ":models", self.scope_ttl)
        pipe.zadd(INDEX, {uid: time.time() + 300})
        pipe.zadd(ACTIVE, {uid: 0})
        pipe.hset(self.key(uid) + ":active", operation, str(time.time() + 300))
        pipe.expire(self.key(uid) + ":active", 360)
        pipe.hset(self.key(uid) + ":pending", operation, str(version))
        pipe.expire(self.key(uid) + ":pending", self.scope_ttl)
        pipe.zadd(PENDING, {uid: float(version)})
        await pipe.execute()
        response.headers.update(
            {"X-Fudia-Live-UID": uid, "X-Fudia-Live-Source": id, "X-Fudia-Live-Version": str(version)}
        )
        # If Tasks is unavailable the captured read remains valid. Scheduler
        # recovers the durable publication marker; the client keeps its fallback.
        try:
            await self.publisher.publish_http(
                f"web:{uid}:{version}", "/internal/tasks/web-live", {"uids": [uid], "operations": [operation]}
            )
        except Exception:
            pass

    async def changed(self, capability: str) -> None:
        uid = self.uid(capability)
        if not await self.redis.exists(self.key(uid)):
            return
        revision = await self.redis.incr("fudia:web:live:revision")
        operations = [op for op in await self.redis.hkeys(self.key(uid) + ":models") if op != "menu"]
        if not operations:
            return
        pipe = self.redis.pipeline(transaction=True)
        pipe.hset(self.key(uid) + ":pending", mapping={op: str(revision) for op in operations})
        pipe.expire(self.key(uid) + ":pending", self.scope_ttl)
        pipe.zadd(PENDING, {uid: float(revision)})
        await pipe.execute()
        try:
            await self.publisher.publish_http(
                f"web:{uid}:{revision}", "/internal/tasks/web-live", {"uids": [uid], "operations": operations}
            )
        except Exception:
            pass  # The durable pending marker is reconciled by Scheduler.

    async def bootstrap(
        self, data: Any, sources: list[str] | None = None, origin: str = ""
    ) -> dict[str, Any]:
        uid = self.uid(data.capability)
        raw = await self.redis.get(self.key(uid))
        if not raw:
            raise HTTPException(503, "El canal espera la carga inicial del chat.")
        meta = json.loads(raw)
        bound = meta.get("request", {})
        if any(bound.get(key) != getattr(data, key) for key in ("qr", "visitor", "capability")):
            raise HTTPException(410, "La sesión del chat no está disponible.")
        if raw:
            meta["expires"] = time.time() + 300
            await self.redis.set(self.key(uid), json.dumps(meta), ex=self.scope_ttl)
            await self.redis.expire(self.key(uid) + ":models", self.scope_ttl)
            await self.redis.zadd(INDEX, {uid: time.time() + 300})
            active = {
                op: str(time.time() + 300)
                for op in await self.redis.hkeys(self.key(uid) + ":models")
                if sources is not None and hashlib.sha256(op.encode()).hexdigest() in sources
            }
            if active:
                await self.redis.hset(self.key(uid) + ":active", mapping=active)
                await self.redis.expire(self.key(uid) + ":active", 360)
                await self.redis.zadd(ACTIVE, {uid: 0})
                pending = await self.redis.hgetall(self.key(uid) + ":pending")
                missed = [op for op in active if op in pending]
                if missed:
                    revision = await self.redis.incr("fudia:web:live:revision")
                    await self.redis.zadd(PENDING, {uid: float(revision)})
                    # Resume only business changes retained during suspension.
                    # An ordinary credential renewal schedules no screen read.
                    await self.publisher.publish_http(
                        f"web-resume:{uid}:{revision}",
                        "/internal/tasks/web-live",
                        {"uids": [uid], "operations": missed},
                    )
        now = datetime.now(UTC)
        scope = {
            "organization": meta["organization"],
            "location": meta["location"],
            "user": hashlib.sha256(data.visitor.encode()).hexdigest(),
        }
        fields: dict[str, Any] = {key: {"stringValue": value} for key, value in scope.items()}
        fields.update(
            active={"booleanValue": True},
            expiresAt={"timestampValue": (now + timedelta(minutes=6)).isoformat()},
        )
        await self.call(
            f"https://firestore.googleapis.com/v1/{self.documents()}:commit",
            {
                "writes": [
                    {"update": {"name": self.documents() + "/liveAccess/" + uid, "fields": fields}},
                ]
            },
        )

        def encode(value: Any) -> str:
            return base64.urlsafe_b64encode(json.dumps(value).encode()).decode().rstrip("=")

        signer = self.cfg.firebase_service_account
        unsigned = (
            encode({"alg": "RS256", "typ": "JWT"})
            + "."
            + encode(
                {
                    "iss": signer,
                    "sub": signer,
                    "aud": "https://identitytoolkit.googleapis.com/google.identity.identitytoolkit.v1.IdentityToolkit",
                    "iat": int(now.timestamp()),
                    "exp": int(now.timestamp()) + 3600,
                    "uid": uid,
                    "claims": scope,
                }
            )
        )
        signed = await self.call(
            f"https://iamcredentials.googleapis.com/v1/projects/-/serviceAccounts/{signer}:signBlob",
            {"payload": base64.b64encode(unsigned.encode()).decode()},
        )
        signature = base64.urlsafe_b64encode(base64.b64decode(signed["signedBlob"])).decode().rstrip("=")
        return {
            "transport": "firestore",
            "uid": uid,
            "token": unsigned + "." + signature,
            "config": {
                "apiKey": self.cfg.firebase_web_api_key,
                "projectId": self.cfg.firebase_project_id,
                "authDomain": self.cfg.firebase_project_id + ".firebaseapp.com",
            },
            "renewAfterMs": 240000,
        }

    async def read_models(
        self,
        uid: str,
        requested: list[str] | None = None,
    ) -> tuple[list[dict[str, Any]], list[str], dict[str, str]]:
        raw = await self.redis.get(self.key(uid))
        if not raw:
            await self.redis.zrem(PENDING, uid)
            await self.redis.zrem(ACTIVE, uid)
            return [], [], {}
        meta = json.loads(raw)
        active = await self.redis.hgetall(self.key(uid) + ":active")
        requested_operations = [
            op
            for op in await self.redis.hkeys(self.key(uid) + ":models")
            if requested is None or op in requested
        ]
        operations = [op for op in requested_operations if float(active.get(op, "0")) > time.time()]
        pending = await self.redis.hgetall(self.key(uid) + ":pending")
        models: list[dict[str, Any]] = []
        token = replaying.set(True)
        try:
            async with httpx.AsyncClient(
                transport=httpx.ASGITransport(app=self.app), base_url="http://live.internal"
            ) as client:
                for operation in operations:
                    version = int(await self.redis.incr("fudia:web:live:revision"))
                    response = await client.post(
                        "/internal/web-chat/" + operation,
                        headers={"X-Fudia-Concierge-Key": self.cfg.fudia_concierge_api_key},
                        json=meta["request"],
                    )
                    if response.status_code >= 500:
                        raise RuntimeError("Chat live read model unavailable")
                    if len(response.content) > 8 * 1024 * 1024:
                        raise RuntimeError("Chat live read model exceeds document limit")
                    models.append(
                        {
                            "id": hashlib.sha256(operation.encode()).hexdigest(),
                            "source": f"/api/public/chat/{meta['request']['qr']}/{operation}",
                            "status": response.status_code,
                            "payload": response.text,
                            "version": version,
                            "topics": ["menu" if operation == "menu" else "chat"],
                        }
                    )
        finally:
            replaying.reset(token)
        return models, operations, pending

    async def publish(self, uid: str, requested: list[str] | None = None) -> None:
        models, operations, pending = await self.read_models(uid, requested)
        if not models:
            # Stop retrying an inactive source, but retain its change marker.
            # Renewing that source can then deliver the missed business event.
            await self.redis.zrem(PENDING, uid)
            return
        names = [self.documents() + f"/liveUsers/{uid}/queries/{model['id']}" for model in models]
        snapshots = await self.call(
            f"https://firestore.googleapis.com/v1/{self.documents()}:batchGet",
            {"documents": names, "mask": {"fieldPaths": ["version"]}},
        )
        known = {
            snapshot["found"]["name"]: snapshot["found"] for snapshot in snapshots if "found" in snapshot
        }
        writes = []
        for name, model in zip(names, models, strict=True):
            previous = known.get(name)
            stored = previous.get("fields", {}).get("version", {}) if previous else {}
            if int(stored.get("stringValue", stored.get("integerValue", "0"))) >= model["version"]:
                continue
            content = model["payload"].encode()
            encoding = "json"
            if len(content) > 768 * 1024:
                content = base64.b64encode(gzip.compress(content, compresslevel=1, mtime=0))
                encoding = "gzip-base64"
            if len(content) > 768 * 1024:
                raise RuntimeError("Chat live payload exceeds compressed document limit")
            fields = {
                "source": {"stringValue": model["source"]},
                "payload": {"stringValue": content.decode()},
                "encoding": {"stringValue": encoding},
            }
            fields.update(
                version={"stringValue": str(model["version"])},
                status={"integerValue": str(model["status"])},
                topics={"arrayValue": {"values": [{"stringValue": topic} for topic in model["topics"]]}},
                expiresAt={"timestampValue": (datetime.now(UTC) + timedelta(hours=24)).isoformat()},
            )
            writes.append(
                {
                    "update": {"name": name, "fields": fields},
                    "currentDocument": {"updateTime": previous["updateTime"]}
                    if previous
                    else {"exists": False},
                }
            )
        if writes:
            await self.call(
                f"https://firestore.googleapis.com/v1/{self.documents()}:commit", {"writes": writes}
            )
        await self.acknowledge(uid, operations, pending)

    async def acknowledge(self, uid: str, operations: list[str], pending: dict[str, str]) -> None:
        for operation in operations:
            await self.redis.eval(
                "if redis.call('HGET',KEYS[1],ARGV[1]) == ARGV[2] then "
                "redis.call('HDEL',KEYS[1],ARGV[1]) end "
                "if redis.call('HLEN',KEYS[1]) == 0 then redis.call('ZREM',KEYS[2],ARGV[3]) end return 1",
                2,
                self.key(uid) + ":pending",
                PENDING,
                operation,
                str(pending.get(operation, "")),
                uid,
            )

    async def reconcile(
        self,
        signals: list[dict[str, Any]] | None = None,
        uids: list[str] | None = None,
        operations: list[str] | None = None,
        cursor: str = "",
    ) -> None:
        paged = uids is None
        if uids is None:
            uids = list(await self.redis.zrangebylex(ACTIVE, "(" + cursor if cursor else "-", "+", 0, 3))
        raw_entries = await self.redis.mget([self.key(uid) for uid in uids]) if uids else []
        failed = False
        for uid, raw in zip(uids, raw_entries, strict=True):
            if not raw:
                await self.redis.zrem(ACTIVE, uid)
                continue
            meta = json.loads(raw)
            if signals is not None and not any(
                signal.get("payload", {}).get("organization") == meta["organization"]
                and signal.get("payload", {}).get("location") in ("", meta["location"])
                for signal in signals
            ):
                continue
            selected = operations
            if signals is not None:
                topics = {str(signal.get("payload", {}).get("topic", "")) for signal in signals}
                selected = ["menu"] if topics & {"catalog", "availability", "inventory"} else []
                if topics - {"catalog", "availability", "inventory"}:
                    selected.extend(["state", "tracking"])
            try:
                async with asyncio.timeout(45):
                    await self.publish(uid, selected)
            except Exception:
                failed = True
        if paged and len(uids) == 3:
            body = {"signals": signals, "cursor": uids[-1], "operations": operations}
            digest = hashlib.sha256(json.dumps(body, sort_keys=True).encode()).hexdigest()
            await self.publisher.publish_http(digest, "/internal/tasks/web-live", body)
        if failed:
            raise RuntimeError("Chat live publication requires another attempt")

    async def reconcile_pending(self) -> None:
        expired = await self.redis.zrangebyscore(INDEX, "-inf", time.time(), start=0, num=1000)
        if expired:
            pipe = self.redis.pipeline(transaction=True)
            pipe.zrem(INDEX, *expired)
            pipe.zrem(ACTIVE, *expired)
            pipe.zrem(PENDING, *expired)
            await pipe.execute()
        uids = list(await self.redis.zrange(PENDING, 0, 3))
        failed = False
        for uid in uids:
            operations = list(await self.redis.hkeys(self.key(uid) + ":pending"))
            try:
                async with asyncio.timeout(45):
                    await self.publish(uid, operations)
            except Exception:
                failed = True
        if failed:
            raise RuntimeError("Chat pending publication requires another attempt")
