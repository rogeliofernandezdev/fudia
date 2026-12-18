"""Private browser BFF API. Never accept organization, location or prices.

The BFF supplies its authenticated visitor cookie, never a browser phone claim.
The QR is resolved by Go; an opaque Redis capability binds every later request.
"""

from __future__ import annotations

import hashlib
import re
import time
from collections.abc import Callable, Coroutine
from typing import Any, Literal

import httpx
import redis.exceptions
from fastapi import APIRouter, HTTPException, Request, Response
from fastapi.routing import APIRoute
from pydantic import BaseModel, Field, ValidationError

from src.api.whatsapp_providers import manager, private_body
from src.domain.models import (
    TERMINAL_STAGES,
    ConversationSession,
    DeliveryTracking,
    GeoPoint,
    InboundMessage,
    TableContext,
)
from src.domain.web_chat import WebAction, WebOrderSummary
from src.infrastructure.state_store import RedisConversationStore
from src.infrastructure.web_live import replaying
from src.services.delivery_tools import can_append_order, delivery_summary
from src.services.ports import FudiaError
from src.services.reservations import reservation_preview
from src.services.tooling import cart_payload


class WebChatRoute(APIRoute):
    def get_route_handler(self) -> Callable[[Request], Coroutine[Any, Any, Response]]:
        original = super().get_route_handler()

        async def handle(request: Request) -> Response:
            try:
                response = await original(request)
                live = getattr(request.app.state, "web_live", None)
                if live is not None and not replaying.get():
                    await live.capture(request, response)
                return response
            except FudiaError as exc:
                raise HTTPException(exc.status_code, exc.message) from exc
            except (httpx.HTTPError, redis.exceptions.RedisError, RuntimeError) as exc:
                raise HTTPException(503, "El chat no está disponible. Inténtalo de nuevo.") from exc

        return handle


router = APIRouter(prefix="/internal/web-chat", tags=["internal-web-chat"], route_class=WebChatRoute)


class WebRequest(BaseModel):
    qr: str = Field(pattern=r"^[a-f0-9]{32}$")
    visitor: str = Field(pattern=r"^[A-Za-z0-9_-]{43}$")
    capability: str = Field(default="", max_length=100)
    requestId: str = Field(default="", max_length=80)
    text: str = Field(default="", max_length=2000)
    action: WebAction | None = None
    location: GeoPoint | None = None
    productId: str = Field(default="", max_length=80)
    # Reference of the QR scan that opened the page; a reload repeats it.
    scan: str = Field(default="", pattern=r"^[A-Za-z0-9_-]{0,40}$")


def request_document() -> dict[str, Any]:
    schema = WebRequest.model_json_schema()
    definitions = schema.pop("$defs", {})

    def inline(value: Any) -> Any:
        if isinstance(value, dict):
            if "$ref" in value:
                return inline(definitions[value["$ref"].split("/")[-1]])
            return {key: inline(item) for key, item in value.items()}
        if isinstance(value, list):
            return [inline(item) for item in value]
        return value

    return {
        "requestBody": {"required": True, "content": {"application/json": {"schema": inline(schema)}}},
        "parameters": [
            {"name": "X-Fudia-Concierge-Key", "in": "header", "required": True, "schema": {"type": "string"}}
        ],
    }


WEB_REQUEST_DOC = request_document()


class WebChatState(BaseModel):
    handoffPending: bool = False
    recommendedItems: list[dict[str, Any]] = Field(default_factory=list)
    reservationPreview: dict[str, Any] | None = None
    trackable: bool
    canRequestBill: bool
    registeredItems: list[dict[str, Any]]
    context: TableContext
    messages: list[dict[str, Any]]
    cart: dict[str, Any]
    orderSummary: WebOrderSummary
    confirmationRef: str | None
    mode: Literal["table", "counter", "delivery"]
    customerName: str
    pending: bool
    failed: bool
    active: bool


def order_summary(session: ConversationSession | None, service_type: str) -> WebOrderSummary:
    subtotal = cart_payload(session)["total"] if session else "0.00"
    mode = session.mode if session else service_type
    symbol = session.currency_symbol if session else ""
    if mode != "delivery":
        return WebOrderSummary(
            subtotal=subtotal,
            deliveryFee="0.00",
            total=subtotal,
            currencySymbol=symbol,
            fulfillment="counter" if mode == "counter" else "table",
        )
    delivery = session.delivery if session else None
    fulfillment = delivery.fulfillment if delivery else None
    # An unquoted/out-of-range delivery has no known price, never a free one.
    quoted = bool(delivery and delivery.location and delivery.covered and delivery.fee is not None)
    known = fulfillment == "pickup" or (fulfillment == "delivery" and quoted)
    summary = delivery_summary(session) if session else {}
    return WebOrderSummary(
        subtotal=str(summary.get("subtotal", subtotal)),
        deliveryFee=str(summary["deliveryFee"]) if known else None,
        total=str(summary["total"]) if known else None,
        currencySymbol=symbol or (delivery.currency_symbol if delivery else ""),
        fulfillment=fulfillment,
        addingToOrder=bool(
            session and session.confirmed_delivery and can_append_order(session.confirmed_delivery)
        ),
    )


async def body(request: Request) -> WebRequest:
    data = await private_body(request)
    try:
        parsed = WebRequest.model_validate(data)
        request.state.web_live_request = parsed
        live = getattr(request.app.state, "web_live", None)
        if live is not None:
            await live.begin_read(request)
        return parsed
    except ValidationError as exc:
        raise HTTPException(400, "La solicitud de chat no es válida.") from exc


# Every open chat polls /state. What cannot change between two polls is kept
# in the process: the table of the QR for a few seconds and the stage of
# messages that already finished. Writes always read foods-backend again.
POLLED_TABLE_SECONDS = 30.0
POLLED_TABLES_LIMIT = 2_048
SETTLED_STAGES_LIMIT = 20_000


async def polled_table(request: Request, qr: str) -> TableContext:
    cache: dict[str, tuple[float, TableContext]] | None
    cache = getattr(request.app.state, "web_polled_tables", None)
    if cache is None:
        cache = request.app.state.web_polled_tables = {}
    now = time.monotonic()
    known = cache.get(qr)
    if known is not None and known[0] > now:
        request.state.web_live_table = known[1]
        return known[1]
    table: TableContext = await request.app.state.fudia.resolve_table(qr)
    if len(cache) >= POLLED_TABLES_LIMIT:
        cache.clear()
    cache[qr] = (now + POLLED_TABLE_SECONDS, table)
    request.state.web_live_table = table
    return table


def polled_stages(request: Request) -> dict[str, str]:
    cache: dict[str, str] | None = getattr(request.app.state, "web_settled_stages", None)
    if cache is None:
        cache = request.app.state.web_settled_stages = {}
    return cache


async def context(request: Request, data: WebRequest, *, writing: bool = False) -> dict[str, Any]:
    providers = manager(request)
    bound = await providers.web.resolve(data.capability)
    if not bound or bound["qr"] != data.qr or bound["visitor"] != data.visitor:
        raise HTTPException(410, "Tu sesión venció. Vuelve a abrir el chat desde el QR.")
    if writing:
        routes = await providers.routes(fresh=True)
        if not any(
            r.routingKey == bound["channel"] and r.provider == "FUDIA_WEB" and r.active for r in routes
        ):
            raise HTTPException(409, "El canal de este local cambió. Vuelve a escanear el QR.")
        table = await request.app.state.fudia.resolve_table(data.qr)
        request.state.web_live_table = table
        if not table.conciergeEnabled:
            raise HTTPException(404, "El chat del local no está habilitado.")
    return bound


def inbound(
    data: WebRequest, bound: dict[str, Any], request_id: str, text: str, action: WebAction | None = None
) -> InboundMessage:
    return InboundMessage(
        provider="FUDIA_WEB",
        country_code=bound["country"],
        subject=data.visitor,
        phone=data.capability,
        sender_phone_id=bound["channel"],
        bound_qr=data.qr,
        message_id=f"web:{data.capability}:{request_id}",
        text=text,
        sent_at=time.time(),
        web_action=action,
        location=data.location,
    )


@router.post("/session", openapi_extra=WEB_REQUEST_DOC)
async def open_chat(request: Request) -> dict[str, Any]:
    data = await body(request)
    providers = manager(request)
    providers.web_origin()
    table = await request.app.state.fudia.resolve_table(data.qr)
    if not table.conciergeEnabled:
        raise HTTPException(404, "El chat del local no está habilitado.")
    routes = [
        r for r in await providers.routes(fresh=True) if r.active and r.countryCode == table.countryCode
    ]
    if len(routes) != 1 or routes[0].provider != "FUDIA_WEB":
        raise HTTPException(409, "El país no tiene el chat web activo. Vuelve a escanear el QR.")
    # A reload repeats the reference of its scan and the queue deduplicates it;
    # a new scan is a new start message. The worker opens a new context only
    # when the attention of this QR is over, so a live cart is never reset.
    start = f"start:{data.scan}" if data.scan else "start"
    if data.capability:
        bound = await context(request, data, writing=True)
    else:
        limiter = getattr(request.app.state, "web_session_limiter", None)
        if limiter is not None and not await limiter.allow(f"web-session:{data.qr}"):
            raise HTTPException(
                429, "Hay muchas personas abriendo este chat. Inténtalo de nuevo en unos minutos."
            )
        data.capability = await providers.web.open(
            data.qr, data.visitor, routes[0].routingKey, table.countryCode, start
        )
        opened = await providers.web.resolve(data.capability)
        assert opened is not None
        bound = opened
    # No synthetic start text is displayed.
    await request.app.state.inbound_queue.enqueue(inbound(data, bound, start, f"FUDIA:{data.qr}"))
    return {"capability": data.capability, "expiresIn": providers.web.ttl}


@router.post("/state", response_model=WebChatState, openapi_extra=WEB_REQUEST_DOC)
async def chat_state(request: Request) -> dict[str, Any]:
    data = await body(request)
    bound = await context(request, data)
    table = await polled_table(request, data.qr)
    if not table.conciergeEnabled:
        raise HTTPException(404, "El chat del local no está habilitado.")
    store = request.app.state.conversation_store
    records: dict[str, Any] | None = None
    if isinstance(store, RedisConversationStore):
        session, messages, records = await manager(request).web.snapshot(
            data.capability, bound["channel"], bound.get("start", "start")
        )
    else:
        session = await store.get(data.capability, bound["channel"])
        messages = await manager(request).web.messages(data.capability)
    failures = {
        entry["id"].removeprefix("failure:") for entry in messages if entry["id"].startswith("failure:")
    }
    pending = False
    failed = False
    settled = polled_stages(request)
    # Read the durable processing status, not a timeout that could resubmit an order.
    # Only the latest user turn drives the bottom alert so an old failure clears
    # as soon as a newer message is sent or succeeds.
    for entry in messages[-20:]:
        if entry["role"] == "user":
            if entry["id"] in failures:
                entry["status"] = "failed"
                failed = True
                continue
            stage = settled.get(entry["id"])
            if stage is None:
                record = (
                    records.get(entry["id"]) if records is not None else await store.get_record(entry["id"])
                )
                stage = record.stage if record else "queued"
                if stage in TERMINAL_STAGES:
                    # A finished message never changes again: later polls skip Redis.
                    if len(settled) >= SETTLED_STAGES_LIMIT:
                        settled.clear()
                    settled[entry["id"]] = stage
            entry["status"] = stage
            pending = pending or stage not in TERMINAL_STAGES
            failed = stage == "failed"
    if session is None:
        start = f"web:{data.capability}:{bound.get('start') or 'start'}"
        record = records.get(start) if records is not None else await store.get_record(start)
        start_failed = start in failures
        pending = not start_failed and (record is None or not record.terminal)
        failed = start_failed or bool(record and record.stage == "failed")
    routes = await manager(request).routes()
    active = any(r.active and r.routingKey == bound["channel"] for r in routes)
    # The echo of a cart button is tracked above but not displayed: the reply
    # already names the dish, so each tap leaves one bubble instead of two.
    messages = [entry for entry in messages if not entry.get("hidden")]
    # Internal ids contain the private recipient capability. The browser only
    # needs stable display keys, never the capability hidden by its HttpOnly cookie.
    for entry in messages:
        entry["id"] = hashlib.sha256(entry["id"].encode()).hexdigest()
    can_request_bill = False
    if active and session and session.mode == "table" and session.last_order_id and not session.cart:
        # La entrega cambia fuera del chat: consultar Go en cada sondeo, sin
        # inferirla del historial ni guardar la capacidad en la sesión efímera.
        try:
            order = await request.app.state.fudia.get_order_status(
                data.qr,
                session.last_order_id,
                session.conversation_id,
            )
            can_request_bill = order.canRequestBill
        except FudiaError:
            # Sin un estado vigente no se ofrece pedir la cuenta. La lectura
            # del chat sigue disponible y el siguiente sondeo vuelve a probar.
            pass
    handoff_pending = bool(session and session.handoff_pending)
    if active and session and session.mode == "table" and handoff_pending:
        # El mozo puede atender el llamado fuera del chat; verificar en Go
        # para volver a habilitar «Llamar mozo» sin esperar otro mensaje.
        try:
            handoff = await request.app.state.fudia.get_handoff_status(
                data.qr,
                session.conversation_id,
            )
            if str(handoff.get("status", "")) != "pending":
                handoff_pending = False
                session.handoff_pending = False
                await store.save(session)
        except FudiaError:
            pass
    return {
        "handoffPending": handoff_pending,
        "recommendedItems": [
            item.model_dump(mode="json") for item in session.recommended_items
        ]
        if session and session.mode == "table"
        else [],
        "trackable": trackable(session),
        "reservationPreview": reservation_preview(session),
        "canRequestBill": can_request_bill,
        "context": table.model_dump(mode="json"),
        "messages": messages,
        "cart": cart_payload(session) if session else {"items": [], "total": "0.00"},
        "registeredItems": registered_items(session),
        "orderSummary": order_summary(session, table.serviceType).model_dump(mode="json"),
        "confirmationRef": session.pending_order_request_id
        if session and session.awaiting_confirmation
        else None,
        "mode": session.mode if session else table.serviceType,
        "customerName": session.delivery.customer_name if session else "",
        "pending": pending,
        "failed": failed,
        "active": active,
    }


# Canal en vivo del chat. Un aviso no lleva datos: el navegador vuelve a leer
# /state con su capacidad. Agrupa los avisos seguidos (respuesta y cierre del
# turno). Firestore entrega los DTO sin lecturas recurrentes de la API.


@router.post("/events", openapi_extra=WEB_REQUEST_DOC)
async def chat_events(request: Request) -> Response:
    data = await body(request)
    live = getattr(request.app.state, "web_live", None)
    # Renew the capability, not the screen's table/menu/order data.
    await context(request, data)
    if live is not None:
        from fastapi.responses import JSONResponse

        return JSONResponse(
            await live.bootstrap(
                data,
                request.headers.get("X-Fudia-Live-Sources", "").split(",")[:100],
                request.headers.get("X-Fudia-Chat-Origin", ""),
            ),
            headers={"Cache-Control": "no-store"},
        )
    raise HTTPException(503, "El canal Firestore del chat no está configurado.")


def trackable(session: ConversationSession | None) -> bool:
    """A registered delivery or pickup order of this chat can be followed."""
    return bool(session and session.mode == "delivery" and session.last_order_id)


class WebOrderTracking(BaseModel):
    available: bool
    code: str = ""
    status: str = ""
    channel: str = ""
    requiresPreparation: bool = True
    delivery: DeliveryTracking | None = None


@router.post("/tracking", response_model=WebOrderTracking, openapi_extra=WEB_REQUEST_DOC)
async def chat_tracking(request: Request) -> WebOrderTracking:
    """Status and courier position of the order registered in this chat.

    Only the order bound to the session is read; the browser never names one.
    The chat asks while its tracking panel is open, not on every state poll.
    """
    data = await body(request)
    bound = await context(request, data)
    session = await request.app.state.conversation_store.get(data.capability, bound["channel"])
    if session is None or not trackable(session):
        return WebOrderTracking(available=False)
    order = await request.app.state.fudia.get_order_status(
        data.qr,
        session.last_order_id,
        session.conversation_id,
    )
    return WebOrderTracking(
        available=True,
        code=order.code,
        status=order.status,
        channel=order.channel,
        requiresPreparation=order.requiresPreparation,
        delivery=order.delivery,
    )


def registered_items(session: ConversationSession | None) -> list[dict[str, Any]]:
    previous = session.confirmed_delivery if session else None
    if previous is None or not can_append_order(previous):
        return []
    return [
        {
            "productId": item.productId,
            "name": item.name,
            "quantity": float(item.qty),
            "unitPrice": str(item.unitPrice),
            "lineTotal": f"{item.qty * item.unitPrice:.2f}",
            "note": item.note,
            "modifiers": [],
            "selections": [{"name": name} for name in item.options],
        }
        for item in previous.items
    ]


@router.post("/menu", openapi_extra=WEB_REQUEST_DOC)
async def chat_menu(request: Request) -> dict[str, Any]:
    data = await body(request)
    await context(request, data, writing=True)
    return dict((await request.app.state.fudia.search_menu(data.qr)).model_dump(mode="json"))


@router.post("/options", openapi_extra=WEB_REQUEST_DOC)
async def chat_options(request: Request) -> dict[str, Any]:
    data = await body(request)
    await context(request, data, writing=True)
    item = await request.app.state.fudia.get_product(data.qr, data.productId)
    if item is None:
        raise HTTPException(404, "El plato ya no está disponible.")
    detail = (
        await request.app.state.fudia.get_combo(data.qr, data.productId)
        if item.isCombo
        else await request.app.state.fudia.get_modifiers(data.qr, data.productId)
    )
    return {"kind": "combo" if item.isCombo else "modifiers", "detail": detail.model_dump(mode="json")}


@router.post("/messages", openapi_extra=WEB_REQUEST_DOC)
async def send_message(request: Request) -> dict[str, Any]:
    data = await body(request)
    bound = await context(request, data, writing=True)
    if not re.fullmatch(r"[A-Za-z0-9_-]{16,80}", data.requestId):
        raise HTTPException(400, "La referencia del mensaje no es válida.")
    if data.action and data.location:
        raise HTTPException(400, "Envía una acción o una ubicación por mensaje.")
    if not data.action and not data.text.strip() and data.location is None:
        raise HTTPException(400, "Escribe un mensaje.")
    if data.action:
        args = data.action.args
        # Bound numeric input before tools convert to floats/Decimals.
        if data.action.name.startswith("add_"):
            quantity = args.get("quantity", 1)
            if not isinstance(quantity, (int, float)) or not 0 < quantity <= 50:
                raise HTTPException(400, "La cantidad no es válida.")
        live_table = getattr(request.state, "web_live_table", None)
        is_table = getattr(live_table, "serviceType", "") == "table"
        labels = {
            "confirm_order": "Sí, confirmo mi pedido",
            "confirm_reservation": "Confirmar reserva",
            "prepare_confirmation": "Revisar mi pedido",
            "view_cart": "Ver mi pedido",
            "request_bill": "Pedir la cuenta",
            "request_human": "Llamar al mozo" if is_table else "Solicitar atención",
        }
        text = labels.get(data.action.name, "Actualizar mi pedido")
        if data.action.name == "set_fulfillment":
            text = "Pedido en local" if args.get("type") == "pickup" else "Delivery"
        if data.action.name.startswith("add_"):
            item = await request.app.state.fudia.get_product(data.qr, str(args.get("productId", "")))
            if item is None:
                raise HTTPException(404, "El plato ya no está disponible.")
            text = f"Agregar {args.get('quantity', 1):g} × {item.name}"

    else:
        text = data.text.strip() or "Compartí mi ubicación para la entrega."
    message = inbound(data, bound, data.requestId, text, data.action)
    hidden = data.action is not None and (
        data.action.name.startswith("add_") or data.action.name in {"remove_item", "prepare_confirmation"}
    )
    # Store transcript before enqueue: retry repairs a transient queue failure.
    # Both append and enqueue deduplicate by the SAME stable message id.
    await manager(request).web.append(data.capability, message.message_id, "user", text, hidden=hidden)
    await request.app.state.inbound_queue.enqueue(message)
    return {"accepted": True}
