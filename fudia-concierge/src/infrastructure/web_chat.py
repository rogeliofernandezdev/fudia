"""Ephemeral browser capabilities and an idempotent outbound transcript.

Only the authenticated BFF can open/read a capability. Business state is still
written exclusively by ConversationStore's fenced worker commit.
"""

from __future__ import annotations

import asyncio
import contextlib
import hashlib
import json
import logging
import secrets
import time
from collections.abc import Awaitable, Callable
from typing import Any

import redis.asyncio as redis

from src.domain.models import ConversationSession, ProcessingRecord
from src.infrastructure.state_store import record_key, session_key
from src.services.ports import conversation_identity

logger = logging.getLogger(__name__)

# Aviso sin datos de que el chat cambió: el navegador vuelve a leer /state.
EVENTS_SUFFIX = ":events"
EVENTS_PATTERN = "fudia:web:*" + EVENTS_SUFFIX


class WebChatStore:
    _APPEND = """
    if redis.call('EXISTS', KEYS[1]) == 0 then return -1 end
    if redis.call('SADD', KEYS[2], ARGV[1]) == 0 then return 0 end
    redis.call('RPUSH', KEYS[3], ARGV[2])
    redis.call('LTRIM', KEYS[3], -200, -1)
    redis.call('PUBLISH', KEYS[1] .. ARGV[4], '1')
    redis.call('EXPIRE', KEYS[2], ARGV[3])
    redis.call('EXPIRE', KEYS[3], ARGV[3])
    return 1
    """

    def __init__(self, url: str, ttl: int) -> None:
        self.client = redis.Redis(
            connection_pool=redis.BlockingConnectionPool.from_url(
                url, decode_responses=True, max_connections=64, timeout=5
            )
        )
        self.ttl = ttl
        self.live_changed: Callable[[str], Awaitable[None]] | None = None

    def key(self, ref: str) -> str:
        return "fudia:web:" + hashlib.sha256(ref.encode()).hexdigest()

    async def open(self, qr: str, visitor: str, channel: str, country: str, start: str = "start") -> str:
        ref = secrets.token_urlsafe(32)
        data = {
            "qr": qr,
            "visitor": visitor,
            "channel": channel,
            "country": country,
            # Request id of the message that opens the welcome turn.
            "start": start,
            "createdAt": time.time(),
        }
        pointer = self.key("visitor:" + visitor + ":" + qr + ":" + channel)
        # Concurrent refreshes share the same conversation and welcome turn.
        script = """
        local current = redis.call('GET', KEYS[1])
        if current then return current end
        redis.call('SET', KEYS[2], ARGV[2], 'EX', ARGV[3])
        redis.call('SET', KEYS[1], ARGV[1], 'EX', ARGV[3])
        return ARGV[1]
        """
        result = await self.client.eval(script, 2, pointer, self.key(ref), ref, json.dumps(data), self.ttl)
        return str(result)

    async def resolve(self, ref: str) -> dict[str, Any] | None:
        raw = await self.client.get(self.key(ref))
        return dict(json.loads(raw)) if raw else None

    async def append(
        self,
        ref: str,
        message_id: str,
        role: str,
        text: str,
        image: str = "",
        *,
        hidden: bool = False,
        reservation: dict[str, Any] | None = None,
        notify: bool = True,
    ) -> None:
        key = self.key(ref)
        entry: dict[str, Any] = {
            "id": message_id,
            "role": role,
            "text": text,
            "imageUrl": image,
            "createdAt": time.time(),
        }
        if hidden:
            # Kept to follow its processing; never shown as a bubble.
            entry["hidden"] = True
        if reservation is not None:
            entry["reservation"] = reservation
        result = await self.client.eval(
            self._APPEND,
            3,
            key,
            key + ":seen",
            key + ":messages",
            message_id,
            json.dumps(entry),
            self.ttl,
            EVENTS_SUFFIX,
        )
        if int(result) < 0:
            raise RuntimeError("La sesión del chat venció.")
        if int(result) > 0 and notify and self.live_changed is not None:
            await self.live_changed(ref)

    def events_channel(self, ref: str) -> str:
        return self.key(ref) + EVENTS_SUFFIX

    async def publish(self, ref: str) -> None:
        """Avisa a los navegadores del chat que su estado cambió (sin datos)."""
        await self.client.publish(self.events_channel(ref), "1")
        if self.live_changed is not None:
            await self.live_changed(ref)

    async def messages(self, ref: str) -> list[dict[str, Any]]:
        return [dict(json.loads(raw)) for raw in await self.client.lrange(self.key(ref) + ":messages", 0, -1)]

    async def snapshot(
        self,
        ref: str,
        channel: str,
        start: str,
    ) -> tuple[ConversationSession | None, list[dict[str, Any]], dict[str, ProcessingRecord | None]]:
        """Discover record keys, then read the entire view atomically in Redis.

        A concurrent append causes a bounded retry, never an inconsistent mix
        of transcript/session/processing records or a network read per message.
        """
        script = """
        if redis.call('EXISTS',KEYS[1]) == 0 then return '' end
        local messages = redis.call('LRANGE',KEYS[2],0,-1)
        local keys = cjson.decode(ARGV[1])
        for index=math.max(1,#messages-19),#messages do
          local entry = cjson.decode(messages[index])
          if entry.role == 'user' and not keys[entry.id] then return 'retry' end
        end
        local records = {}
        for id,key in pairs(keys) do records[id] = redis.call('GET',key) or false end
        return cjson.encode({session=redis.call('GET',KEYS[3]) or false,messages=messages,records=records})
        """
        for _ in range(3):
            messages = await self.messages(ref)
            ids = [entry["id"] for entry in messages[-20:] if entry["role"] == "user"]
            ids.append("web:" + ref + ":" + (start or "start"))
            records = {message_id: record_key(message_id) for message_id in ids}
            raw = await self.client.eval(
                script,
                3,
                self.key(ref),
                self.key(ref) + ":messages",
                session_key(conversation_identity(ref, channel)),
                json.dumps(records),
            )
            if not raw:
                raise RuntimeError("Chat capability expired during snapshot")
            if raw == "retry":
                continue
            value = json.loads(raw)
            return (
                ConversationSession.model_validate_json(value["session"]) if value["session"] else None,
                [json.loads(message) for message in value["messages"]] if value["messages"] else [],
                {
                    message_id: ProcessingRecord.model_validate_json(record) if record else None
                    for message_id, record in value["records"].items()
                },
            )
        raise RuntimeError("Chat changed repeatedly while building a consistent snapshot")

    async def close(self) -> None:
        await self.client.aclose(close_connection_pool=True)


class WebChatEvents:
    """Reparte los avisos de los chats abiertos en este proceso.

    Una sola conexión de Redis escucha el patrón de todos los chats y entrega el
    aviso solo a las colas suscritas a ese chat. La cola guarda como máximo un
    aviso pendiente: varios cambios seguidos se leen con una sola consulta. Si
    se pierde Redis, las colas reciben ``None`` y el navegador reconecta o
    sigue con su consulta periódica.
    """

    def __init__(self, client: redis.Redis) -> None:
        self.client = client
        self.listeners: dict[str, set[asyncio.Queue[bool | None]]] = {}
        self.task: asyncio.Task[None] | None = None
        self.ready = asyncio.Event()

    async def subscribe(self, channel: str) -> asyncio.Queue[bool | None]:
        if self.task is None or self.task.done():
            self.ready = asyncio.Event()
            self.task = asyncio.create_task(self._run())
        await asyncio.wait_for(self.ready.wait(), timeout=5)
        queue: asyncio.Queue[bool | None] = asyncio.Queue(maxsize=1)
        self.listeners.setdefault(channel, set()).add(queue)
        return queue

    def unsubscribe(self, channel: str, queue: asyncio.Queue[bool | None]) -> None:
        queues = self.listeners.get(channel)
        if queues is None:
            return
        queues.discard(queue)
        if not queues:
            del self.listeners[channel]

    def count(self) -> int:
        return sum(len(queues) for queues in self.listeners.values())

    async def _run(self) -> None:
        pubsub = self.client.pubsub()
        try:
            await pubsub.psubscribe(EVENTS_PATTERN)
            self.ready.set()
            async for message in pubsub.listen():
                if message.get("type") != "pmessage":
                    continue
                for queue in tuple(self.listeners.get(str(message["channel"]), ())):
                    if queue.empty():
                        queue.put_nowait(True)
        except asyncio.CancelledError:
            raise
        except Exception:
            logger.warning("web chat events listener stopped", exc_info=True)
        finally:
            for queues in self.listeners.values():
                for queue in queues:
                    with contextlib.suppress(asyncio.QueueEmpty):
                        queue.get_nowait()
                    queue.put_nowait(None)
            self.listeners.clear()
            with contextlib.suppress(Exception):
                await pubsub.aclose()

    async def close(self) -> None:
        if self.task is not None:
            self.task.cancel()
            with contextlib.suppress(asyncio.CancelledError, Exception):
                await self.task
            self.task = None


class WebChatAdapter:
    supports_templates = False
    supports_deferred_settle = True

    def __init__(self, store: WebChatStore, channel: str) -> None:
        self.store, self.channel = store, channel

    async def _append(
        self,
        recipient: str,
        text: str,
        image: str,
        callback: str,
        reservation: dict[str, Any] | None = None,
        *,
        notify: bool = True,
    ) -> None:
        bound = await self.store.resolve(recipient)
        if not bound or bound["channel"] != self.channel:
            raise RuntimeError("El destinatario no pertenece al chat original.")
        if not callback:
            raise RuntimeError("El chat requiere una referencia idempotente.")
        if reservation is not None:
            await self.store.append(
                recipient, callback, "assistant", text, image, reservation=reservation, notify=notify
            )
        else:
            await self.store.append(recipient, callback, "assistant", text, image, notify=notify)

    async def send_reservation(
        self,
        phone: str,
        message: str,
        reservation: dict[str, Any],
        callback_ref: str = "",
        *,
        notify: bool = True,
    ) -> None:
        await self._append(phone, message, "", callback_ref, reservation, notify=notify)

    async def settled(self, recipient: str) -> None:
        """La respuesta del mensaje terminó: el chat deja de mostrar «escribiendo»."""
        await self.store.publish(recipient)

    async def send_text(
        self, phone: str, message: str, callback_ref: str = "", *, notify: bool = True
    ) -> None:
        await self._append(phone, message, "", callback_ref, notify=notify)

    async def notify_failure(self, phone: str, message_id: str, text: str) -> None:
        # An idempotent terminal transport marker also survives queue-key expiry.
        await self._append(phone, text, "", "failure:" + message_id)

    async def send_image(
        self, phone: str, url: str, caption: str = "", callback_ref: str = "", *, notify: bool = True
    ) -> None:
        await self._append(phone, caption, url, callback_ref, notify=notify)

    async def send_buttons(self, phone: str, body: str, buttons: list[tuple[str, str]]) -> None:
        raise RuntimeError("Los botones de centrales requieren un transporte de WhatsApp.")

    async def send_template(
        self, phone: str, name: str, language: str, body: list[str], button_payloads: list[str]
    ) -> None:
        raise RuntimeError("El chat web no envía plantillas de WhatsApp.")
