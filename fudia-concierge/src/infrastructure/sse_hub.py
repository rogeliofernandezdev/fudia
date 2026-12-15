"""One asynchronous Redis subscription per ASGI process; bounded local fanout."""

from __future__ import annotations

import asyncio
import contextlib
import json
import logging
import time
from collections import defaultdict
from dataclasses import dataclass, field
from typing import Any

from prometheus_client import Counter, Gauge, Histogram

from src.infrastructure.sse_store import CHANNEL, SSEStore

logger = logging.getLogger(__name__)
CONNECTIONS = Gauge("fudia_concierge_sse_connections", "Active local SSE connections")
CLOSED = Counter("fudia_concierge_sse_closed_total", "Closed SSE connections", ["reason"])
EVENTS = Counter("fudia_concierge_sse_events_total", "SSE data frames", ["kind"])
BUFFERED = Gauge("fudia_concierge_sse_buffered_bytes", "Bounded process fanout memory")
LATENCY = Histogram(
    "fudia_concierge_sse_delivery_seconds",
    "Redis commit to local SSE delivery",
    buckets=(0.01, 0.05, 0.1, 0.25, 0.5, 1, 5, 30),
)


@dataclass(frozen=True)
class Frame:
    name: str
    data: str
    cursor: str = ""

    @property
    def size(self) -> int:
        return len(self.data.encode())

    def encode(self) -> str:
        identifier = "id: " + self.cursor + "\n" if self.cursor else ""
        return identifier + "event: " + self.name + "\ndata: " + self.data + "\n\n"


@dataclass(eq=False)
class Connection:
    grant: dict[str, Any]
    sources: set[str]
    queue: asyncio.Queue[Frame] = field(default_factory=lambda: asyncio.Queue(maxsize=32))
    buffered: int = 0
    activity: float = field(default_factory=time.monotonic)
    hidden_since: float | None = None
    closed: bool = False
    control_revision: str = ""


class SSEHub:
    def __init__(self, store: SSEStore) -> None:
        self.store, self.cfg = store, store.cfg
        self.connections: dict[str, Connection] = {}
        self.listeners: dict[str, set[Connection]] = defaultdict(set)
        self.ready = asyncio.Event()
        self.tasks: list[asyncio.Task[None]] = []
        self.buffered = 0
        self.stopped = False
        self.flags: dict[str, tuple[bool, bool]] = {}

    async def start(self) -> None:
        if not self.tasks:
            self.tasks = [asyncio.create_task(self._listen()), asyncio.create_task(self._maintain())]
        await asyncio.wait_for(self.ready.wait(), timeout=10)

    async def attach(self, grant: dict[str, Any]) -> Connection:
        await self.start()
        connection = Connection(grant, set(grant["sources"]))
        self.connections[grant["control"]] = connection
        self.listeners[grant["uid"]].add(connection)
        CONNECTIONS.inc()
        await self.refresh(grant["uid"])
        return connection

    def push(self, connection: Connection, frame: Frame) -> None:
        if connection.closed:
            return
        if (
            connection.queue.full()
            or connection.buffered + frame.size > self.cfg.sse_queue_max_bytes
            or self.buffered + frame.size > self.cfg.sse_total_buffer_bytes
        ):
            self.terminate(connection, "slow")
            return
        connection.queue.put_nowait(frame)
        connection.buffered += frame.size
        self.buffered += frame.size
        BUFFERED.set(self.buffered)

    def popped(self, connection: Connection, frame: Frame) -> None:
        connection.buffered -= frame.size
        self.buffered -= frame.size
        BUFFERED.set(self.buffered)

    def terminate(self, connection: Connection, reason: str) -> None:
        if connection.closed:
            return
        while not connection.queue.empty():
            self.popped(connection, connection.queue.get_nowait())
        frame = Frame(reason, "{}")
        connection.queue.put_nowait(frame)
        connection.buffered += frame.size
        self.buffered += frame.size
        BUFFERED.set(self.buffered)
        connection.closed = True
        CLOSED.labels(reason).inc()

    async def detach(self, connection: Connection) -> None:
        if self.connections.pop(connection.grant["control"], None) is None:
            return
        group = self.listeners[connection.grant["uid"]]
        group.discard(connection)
        if not group:
            del self.listeners[connection.grant["uid"]]
            self.flags.pop(connection.grant["uid"], None)
        while not connection.queue.empty():
            self.popped(connection, connection.queue.get_nowait())
        CONNECTIONS.dec()
        with contextlib.suppress(Exception):
            await self.store.release(connection.grant)
        await self.refresh(connection.grant["uid"])

    async def refresh(self, only_uid: str | None = None) -> None:
        grouped: dict[str, list[dict[str, Any]]] = defaultdict(list)
        if only_uid is not None:
            grouped[only_uid] = []
        for connection in self.connections.values():
            if not connection.closed and (only_uid is None or connection.grant["uid"] == only_uid):
                grouped[connection.grant["uid"]].append(
                    {"id": connection.grant["connection"], "sources": sorted(connection.sources)}
                )
        await self.store.refresh(grouped)

    def observe(self, uid: str, model: dict[str, Any]) -> None:
        if str(model["source"]).endswith("/state") and int(model["status"]) == 200:
            state = json.loads(model["payload"])
            self.flags[uid] = (bool(state.get("pending")), bool(state.get("handoffPending")))

    def control(self, grant: dict[str, Any], models: list[str] | None = None) -> None:
        connection = self.connections.get(grant["control"])
        if connection is None or connection.closed:
            return
        revision = str(grant.get("revision", ""))
        if revision and revision != connection.control_revision:
            connection.control_revision = revision
            connection.sources = set(grant["sources"])
            connection.activity = time.monotonic() - max(0, time.time() - grant["activityAt"])
            hidden = grant.get("hiddenSince")
            connection.hidden_since = time.monotonic() - max(0, time.time() - hidden) if hidden else None
        for model in models or []:
            self.push(connection, Frame("snapshot", model))

    async def _listen(self) -> None:
        delay = 0.5
        while not self.stopped:
            pubsub = self.store.redis.pubsub()
            try:
                await pubsub.subscribe(CHANNEL)
                self.ready.set()
                delay = 0.5
                async for message in pubsub.listen():
                    if message.get("type") != "message":
                        continue
                    packet = json.loads(message["data"])
                    if packet.get("kind") == "control":
                        self.control(packet["grant"], packet.get("models"))
                        continue
                    model = packet["model"]
                    self.observe(packet["uid"], model)
                    operation = str(model["source"]).rsplit("/", 1)[-1]
                    frame = Frame(
                        "model",
                        json.dumps(model, separators=(",", ":"), ensure_ascii=False),
                        packet["uid"] + ":" + packet["id"],
                    )
                    for connection in tuple(self.listeners.get(packet["uid"], ())):
                        if operation in connection.sources:
                            self.push(connection, frame)
                        else:
                            self.push(connection, Frame("cursor", "{}", frame.cursor))
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.warning(
                    "concierge.sse.subscription_failed", extra={"error_type": type(error).__name__}
                )
                self.ready.clear()
                for connection in tuple(self.connections.values()):
                    self.terminate(connection, "unavailable")
                await asyncio.sleep(delay)
                delay = min(5, delay * 2)
            finally:
                with contextlib.suppress(Exception):
                    await pubsub.aclose()

    async def _maintain(self) -> None:
        while not self.stopped:
            await asyncio.sleep(15)
            try:
                values = list(self.connections.values())
                # A single batch validates capabilities and revocable controls.
                keys = [
                    key
                    for connection in values
                    for key in (
                        self.store.web.key(connection.grant["capability"]),
                        connection.grant["control"],
                    )
                ]
                raw = await self.store.redis.mget(keys) if keys else []
                for index, connection in enumerate(values):
                    bound = json.loads(raw[index * 2]) if raw[index * 2] else {}
                    if not raw[index * 2 + 1] or any(
                        bound.get(key) != connection.grant[key] for key in ("qr", "visitor", "channel")
                    ):
                        self.terminate(connection, "expired")
                    elif not connection.closed:
                        self.control(json.loads(raw[index * 2 + 1]))
                await self.refresh()
            except asyncio.CancelledError:
                raise
            except Exception as error:
                logger.warning("concierge.sse.maintenance_failed", extra={"error_type": type(error).__name__})
                for connection in tuple(self.connections.values()):
                    self.terminate(connection, "unavailable")

    async def close(self) -> None:
        self.stopped = True
        for connection in tuple(self.connections.values()):
            self.terminate(connection, "maintenance")
        for task in self.tasks:
            task.cancel()
        await asyncio.gather(*self.tasks, return_exceptions=True)
        self.tasks.clear()
