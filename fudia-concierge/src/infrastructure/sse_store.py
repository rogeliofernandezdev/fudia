"""Atomic SSE credentials, connection admission and recoverable read models.

All keys derive from the authenticated browser capability. No browser-selected
tenant, Redis key, channel or session identifier is accepted here.
"""

from __future__ import annotations

import hashlib
import json
import secrets
import time
from typing import Any

from fastapi import HTTPException

from config.settings import Settings

CHANNEL = "fudia:web:sse:published"
GLOBAL_CONNECTIONS = "fudia:web:sse:connections"
LEASE_SECONDS = 90


def digest(value: str) -> str:
    return hashlib.sha256(value.encode()).hexdigest()


def source_id(operation: str) -> str:
    return digest(operation)


SOURCE_OPERATIONS = {source_id(operation): operation for operation in ("state", "menu", "tracking")}


class SSEStore:
    _ADMIT = """
    if redis.call('GET',KEYS[1]) ~= ARGV[1] then return -1 end
    local raw = redis.call('GET',KEYS[5])
    if not raw then return -1 end
    local bound, grant = cjson.decode(raw), cjson.decode(ARGV[1])
    if bound.qr ~= grant.qr or bound.visitor ~= grant.visitor or bound.channel ~= grant.channel then
      return -1
    end
    redis.call('ZREMRANGEBYSCORE',KEYS[3],'-inf',ARGV[3])
    redis.call('ZREMRANGEBYSCORE',KEYS[4],'-inf',ARGV[3])
    if redis.call('ZCARD',KEYS[3]) >= tonumber(ARGV[4])
      or redis.call('ZCARD',KEYS[4]) >= tonumber(ARGV[5]) then
      return -2
    end
    redis.call('DEL',KEYS[1])
    local expiry = tonumber(ARGV[3]) + tonumber(ARGV[6])
    redis.call('ZADD',KEYS[3],expiry,ARGV[2])
    redis.call('ZADD',KEYS[4],expiry,ARGV[2])
    redis.call('EXPIRE',KEYS[3],180)
    redis.call('EXPIRE',KEYS[4],180)
    local ttl = redis.call('PTTL',KEYS[5])
    if ttl <= 0 then return -1 end
    redis.call('SET',KEYS[2],ARGV[1],'PX',ttl)
    return 1
    """
    _REFRESH = """
    local now = tonumber(ARGV[1])
    redis.call('ZREMRANGEBYSCORE',KEYS[1],'-inf',now)
    redis.call('ZREMRANGEBYSCORE',KEYS[2],'-inf',now)
    local connections = cjson.decode(ARGV[2])
    for _,connection in ipairs(connections) do
      if redis.call('ZSCORE',KEYS[1],connection.id) then
        redis.call('ZADD',KEYS[1],now+90,connection.id)
        redis.call('ZADD',KEYS[2],now+90,connection.id)
        redis.call('HSET',KEYS[3],connection.id,cjson.encode(connection.sources))
      end
    end
    local alive = redis.call('ZRANGE',KEYS[1],0,-1)
    local active = {state=now-1, menu=now-1, tracking=now-1}
    for _,id in ipairs(alive) do
      local sources = redis.call('HGET',KEYS[3],id)
      if sources then
        for _,operation in ipairs(cjson.decode(sources)) do active[operation]=now+90 end
      end
    end
    for operation,expires in pairs(active) do redis.call('HSET',KEYS[4],operation,tostring(expires)) end
    for _,key in ipairs(KEYS) do redis.call('EXPIRE',key,180) end
    return #alive
    """
    _WRITE = """
    local previous = redis.call('HGET',KEYS[2],ARGV[1])
    if previous and tonumber(previous) >= tonumber(ARGV[2]) then return '' end
    local known = redis.call('HGET',KEYS[1],ARGV[1])
    local incoming = cjson.decode(ARGV[3])
    if known then
      local current = cjson.decode(known)
      if tonumber(current.version) > tonumber(ARGV[2]) then return '' end
      if current.payload == incoming.payload and current.status == incoming.status then
        redis.call('HSET',KEYS[2],ARGV[1],ARGV[2])
        return ''
      end
    end
    redis.call('HSET',KEYS[1],ARGV[1],ARGV[3])
    redis.call('HSET',KEYS[2],ARGV[1],ARGV[2])
    local id = redis.call('XADD',KEYS[3],'*','data',ARGV[3])
    redis.call('INCRBY',KEYS[4],string.len(ARGV[3]))
    local maxbytes, maxevents, minimum = tonumber(ARGV[5]),tonumber(ARGV[6]),tonumber(ARGV[7])
    while true do
      local first = redis.call('XRANGE',KEYS[3],'-','+','COUNT',1)
      if #first == 0 then break end
      local milliseconds = tonumber(string.match(first[1][1],'^(%d+)'))
      local within_budget = redis.call('XLEN',KEYS[3]) <= maxevents
        and tonumber(redis.call('GET',KEYS[4]) or '0') <= maxbytes
      if within_budget and milliseconds >= minimum then break end
      redis.call('INCRBY',KEYS[4],-string.len(first[1][2][2]))
      redis.call('XDEL',KEYS[3],first[1][1])
    end
    for _,key in ipairs(KEYS) do redis.call('EXPIRE',key,ARGV[4]) end
    redis.call('PUBLISH',ARGV[8],cjson.encode({uid=ARGV[9],id=id,model=incoming}))
    return id
    """
    _HISTORY = """
    local first = redis.call('XRANGE',KEYS[1],'-','+','COUNT',1)
    local last = redis.call('XREVRANGE',KEYS[1],'+','-','COUNT',1)
    local latest = #last > 0 and last[1][1] or '0-0'
    local function before(a,b)
      local am,as = string.match(a,'^(%d+)%-(%d+)$')
      local bm,bs = string.match(b,'^(%d+)%-(%d+)$')
      return tonumber(am)<tonumber(bm) or (tonumber(am)==tonumber(bm) and tonumber(as)<tonumber(bs))
    end
    local cursor = ARGV[1]
    if cursor == '' or #first == 0 or before(cursor,first[1][1]) or before(latest,cursor) then
      return cjson.encode({kind='snapshot',cursor=latest,models=redis.call('HVALS',KEYS[2])})
    end
    local entries = redis.call('XRANGE',KEYS[1],'('..cursor,'+','COUNT',512)
    return cjson.encode({kind='replay',cursor=latest,entries=entries})
    """

    def __init__(self, redis: Any, settings: Settings, web: Any) -> None:
        self.redis, self.cfg, self.web = redis, settings, web

    @staticmethod
    def key(uid: str) -> str:
        return "fudia:web:live:" + uid

    @staticmethod
    def stream(uid: str) -> str:
        return "fudia:web:sse:" + uid + ":stream"

    @staticmethod
    def leases(uid: str) -> str:
        return "fudia:web:sse:" + uid + ":connections"

    @staticmethod
    def control_key(token: str) -> str:
        return "fudia:web:sse:control:" + digest(token)

    async def issue(
        self, data: Any, meta: dict[str, Any], sources: list[str], origin: str = ""
    ) -> dict[str, Any]:
        origin = origin or self.cfg.web_chat_url.rstrip("/")
        allowed = {
            self.cfg.web_chat_url.rstrip("/"),
            *(value.rstrip("/") for value in self.cfg.sse_allowed_origins),
        }
        if origin not in allowed:
            raise HTTPException(403, "Origen del chat no autorizado.")
        bound = await self.web.resolve(data.capability)
        if not bound or bound["qr"] != data.qr or bound["visitor"] != data.visitor:
            raise HTTPException(410, "Tu sesión del chat terminó.")
        ticket, control = secrets.token_urlsafe(32), secrets.token_urlsafe(32)
        uid = digest("web:" + data.capability)
        grant = {
            "uid": uid,
            "connection": secrets.token_hex(16),
            "control": self.control_key(control),
            "capability": data.capability,
            "qr": data.qr,
            "visitor": data.visitor,
            "channel": bound["channel"],
            "organization": meta["organization"],
            "location": meta["location"],
            "origin": origin,
            "sources": [SOURCE_OPERATIONS[item] for item in sources if item in SOURCE_OPERATIONS],
        }
        await self.redis.set(
            "fudia:web:sse:ticket:" + digest(ticket), json.dumps(grant), ex=self.cfg.sse_ticket_ttl_seconds
        )
        return {
            "transport": "sse",
            "uid": uid,
            "ticket": ticket,
            "controlToken": control,
            "endpoint": self.cfg.sse_public_url.rstrip("/") + "/api/chat/live/events",
            "controlEndpoint": self.cfg.sse_public_url.rstrip("/") + "/api/chat/live/subscriptions",
            "expiresIn": self.cfg.sse_ticket_ttl_seconds,
            "backgroundTimeoutMs": int(self.cfg.sse_background_timeout_seconds * 1000),
        }

    async def consume(self, ticket: str, origin: str) -> dict[str, Any]:
        key = "fudia:web:sse:ticket:" + digest(ticket)
        raw = await self.redis.get(key)
        if not raw:
            raise HTTPException(401, "La autorización del canal venció o ya se utilizó.")
        grant = dict(json.loads(raw))
        if origin != grant["origin"]:
            raise HTTPException(403, "Origen del chat no autorizado.")
        result = await self.redis.eval(
            self._ADMIT,
            5,
            key,
            grant["control"],
            self.leases(grant["uid"]),
            GLOBAL_CONNECTIONS,
            self.web.key(grant["capability"]),
            raw,
            grant["connection"],
            time.time(),
            self.cfg.sse_max_connections_per_session,
            self.cfg.sse_max_connections,
            LEASE_SECONDS,
        )
        if int(result) == -2:
            raise HTTPException(
                429, "El canal está ocupado. Inténtalo en unos segundos.", headers={"Retry-After": "5"}
            )
        if int(result) != 1:
            raise HTTPException(401, "La autorización del canal ya no es válida.")
        return grant

    async def refresh(self, grouped: dict[str, list[dict[str, Any]]]) -> None:
        pipe = self.redis.pipeline(transaction=False)
        for uid, connections in grouped.items():
            pipe.eval(
                self._REFRESH,
                4,
                self.leases(uid),
                GLOBAL_CONNECTIONS,
                self.key(uid) + ":sse-sources",
                self.key(uid) + ":active",
                time.time(),
                json.dumps(connections),
            )
        if grouped:
            await pipe.execute()

    async def release(self, grant: dict[str, Any]) -> None:
        pipe = self.redis.pipeline(transaction=True)
        pipe.zrem(self.leases(grant["uid"]), grant["connection"])
        pipe.zrem(GLOBAL_CONNECTIONS, grant["connection"])
        pipe.hdel(self.key(grant["uid"]) + ":sse-sources", grant["connection"])
        pipe.delete(grant["control"])
        await pipe.execute()

    async def write(self, uid: str, operation: str, model: dict[str, Any]) -> str:
        encoded = json.dumps(model, separators=(",", ":"), ensure_ascii=False)
        if len(encoded.encode()) > self.cfg.sse_event_max_bytes:
            raise RuntimeError("SSE read model exceeds the configured event budget")
        return str(
            await self.redis.eval(
                self._WRITE,
                4,
                self.key(uid) + ":models",
                self.key(uid) + ":sse-versions",
                self.stream(uid),
                self.stream(uid) + ":bytes",
                operation,
                str(model["version"]),
                encoded,
                max(self.cfg.session_ttl_seconds, self.cfg.sse_replay_seconds),
                self.cfg.sse_stream_max_bytes,
                self.cfg.sse_stream_max_events,
                int((time.time() - self.cfg.sse_replay_seconds) * 1000),
                CHANNEL,
                uid,
            )
        )

    async def history(self, uid: str, cursor: str) -> dict[str, Any]:
        return dict(
            json.loads(
                await self.redis.eval(self._HISTORY, 2, self.stream(uid), self.key(uid) + ":models", cursor)
            )
        )
