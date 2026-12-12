from __future__ import annotations

import asyncio
import time
from typing import Any
from urllib.parse import quote

import httpx
from pydantic import ValidationError

from src.domain.models import (
    BillSummary,
    ComboDetail,
    ConsentDecision,
    CustomerNotice,
    CustomerProfile,
    DeliveryActionResult,
    DeliveryOptions,
    DeliveryPartnerMessage,
    DeliveryQuote,
    MenuItem,
    MenuResponse,
    ModifierConfig,
    OrderResult,
    OrderStatus,
    TableContext,
)
from src.domain.whatsapp import ChannelRoute, RestaurantOption, RestaurantPage, VerifiedCustomer
from src.infrastructure.request_signing import signature_headers
from src.metrics import BACKEND_DURATION, BACKEND_REQUESTS
from src.observability import current_trace_id
from src.services.ports import FudiaError as FudiaError


def _endpoint_label(path: str) -> str:
    if path.endswith(("/reservations", "/reservation-options", "/reservation-availability")):
        return "reservations"
    if path.endswith("/usage"):
        return "usage"
    if "/concierge/notices/" in path:
        return "notices"
    if "/concierge/delivery-messages/" in path or path.endswith("/delivery-actions"):
        return "delivery_partners"
    if path.endswith("/conversations"):
        return "conversations"
    if "/menu" in path:
        return "menu"
    if "/orders" in path:
        return "orders"
    if "/bill" in path:
        return "bill"
    if "/handoffs" in path:
        return "handoffs"
    if "/combos/" in path:
        return "combos"
    if "/modifiers" in path:
        return "modifiers"
    if "/v1/public/tables/" in path:
        return "table"
    return "other"


class FudiaClient:
    def __init__(
        self,
        base_url: str,
        api_key: str = "",
        client: httpx.AsyncClient | None = None,
    ) -> None:
        self.base_url = base_url.rstrip("/")
        self.api_key = api_key
        self._external_client = client
        self._client: httpx.AsyncClient | None = client

    def _http(self) -> httpx.AsyncClient:
        if self._client is None:
            self._client = httpx.AsyncClient(
                timeout=httpx.Timeout(
                    15.0,
                    connect=3.0,
                )
            )
        return self._client

    async def close(self) -> None:
        if (
            self._client is not None
            and self._external_client is None
        ):
            await self._client.aclose()
            self._client = None

    async def _json(
        self,
        method: str,
        path: str,
        *,
        retryable: bool = False,
        **kwargs: Any,
    ) -> dict[str, Any]:
        headers = dict(
            kwargs.pop("headers", {})
        )
        trace_id = current_trace_id()
        if trace_id:
            headers["X-Correlation-ID"] = trace_id
        started = time.perf_counter()
        endpoint = _endpoint_label(path)
        # Integration calls are signed (HMAC-SHA256); the key never travels.
        signed = (
            path.startswith(
                "/v1/integrations/concierge/"
            )
            and bool(self.api_key)
        )

        safe_retry = (
            retryable
            or method.upper() == "GET"
        )
        attempts = 3 if safe_retry else 1
        response: httpx.Response | None = None

        for attempt in range(attempts):
            try:
                request = self._http().build_request(
                    method,
                    self.base_url + path,
                    headers=headers,
                    **kwargs,
                )
                if signed:
                    # A fresh timestamp and nonce per attempt: the backend
                    # accepts each signature only once.
                    request.headers.update(
                        signature_headers(
                            self.api_key,
                            request.method,
                            request.url.raw_path.decode("ascii"),
                            request.content,
                        )
                    )
                response = await self._http().send(request)
            except httpx.TransportError as exc:
                if attempt + 1 >= attempts:
                    raise FudiaError(
                        503,
                        "fudia_unreachable",
                        (
                            "No pudimos comunicarnos "
                            "con Fudia."
                        ),
                    ) from exc
                await asyncio.sleep(
                    0.2 * (2**attempt)
                )
                continue

            should_retry = (
                response.status_code == 429
                or response.status_code >= 500
            )
            if (
                should_retry
                and attempt + 1 < attempts
            ):
                retry_after = response.headers.get(
                    "Retry-After",
                    "",
                )
                try:
                    delay = min(
                        float(retry_after),
                        5.0,
                    )
                except ValueError:
                    delay = 0.2 * (2**attempt)
                await asyncio.sleep(delay)
                continue
            break

        if response is None:
            raise FudiaError(
                503,
                "fudia_unreachable",
                "No pudimos comunicarnos con Fudia.",
            )

        try:
            body = response.json()
        except ValueError:
            body = {}

        duration = time.perf_counter() - started
        if not response.is_success:
            BACKEND_REQUESTS.labels(
                method=method.upper(),
                endpoint=endpoint,
                result="error",
            ).inc()
            BACKEND_DURATION.labels(
                method=method.upper(),
                endpoint=endpoint,
            ).observe(duration)
            raise FudiaError(
                response.status_code,
                str(
                    body.get(
                        "code",
                        "fudia_error",
                    )
                ),
                str(
                    body.get(
                        "message",
                        (
                            "Fudia no pudo completar "
                            "la operación."
                        ),
                    )
                ),
            )
        BACKEND_REQUESTS.labels(
            method=method.upper(),
            endpoint=endpoint,
            result="success",
        ).inc()
        BACKEND_DURATION.labels(
            method=method.upper(),
            endpoint=endpoint,
        ).observe(duration)
        return body

    async def ready(self) -> bool:
        """Only a healthy backend is ready, not a reachable 404/500 page."""
        try:
            response = await self._http().get(
                self.base_url + "/health",
                timeout=2.0,
            )
            return response.status_code == 200
        except httpx.HTTPError:
            return False

    async def get_reservation_options(self, token: str) -> dict[str, Any]:
        return await self._json(
            "GET", f"/v1/integrations/concierge/{quote(token, safe='')}/reservation-options"
        )

    async def create_reservation(self, token: str, reservation: dict[str, Any]) -> dict[str, Any]:
        return await self._json(
            "POST", f"/v1/integrations/concierge/{quote(token, safe='')}/reservations",
            json=reservation, retryable=True,
        )

    async def get_reservation_availability(self, token: str, slot: dict[str, Any]) -> dict[str, Any]:
        return await self._json(
            "POST", f"/v1/integrations/concierge/{quote(token, safe='')}/reservation-availability",
            json=slot, retryable=True,
        )

    async def resolve_table(
        self,
        token: str,
    ) -> TableContext:
        body = await self._json(
            "GET",
            (
                "/v1/public/tables/"
                f"{quote(token, safe='')}"
            ),
        )
        return TableContext.model_validate(body)

    async def search_menu(
        self,
        token: str,
        query: str = "",
        product_id: str = "",
    ) -> MenuResponse:
        params: dict[str, str] = {}
        if query.strip():
            params["q"] = query.strip()
        if product_id.strip():
            params[
                "productId"
            ] = product_id.strip()
        body = await self._json(
            "GET",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}/menu"
            ),
            params=params,
        )
        return MenuResponse.model_validate(body)

    async def get_product(
        self,
        token: str,
        product_id: str,
    ) -> MenuItem | None:
        menu = await self.search_menu(
            token,
            product_id=product_id,
        )
        return (
            menu.items[0]
            if menu.items
            else None
        )

    async def get_combo(
        self,
        token: str,
        product_id: str,
    ) -> ComboDetail:
        body = await self._json(
            "GET",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}"
                "/combos/"
                f"{quote(product_id, safe='')}"
            ),
        )
        return ComboDetail.model_validate(body)

    async def get_modifiers(
        self,
        token: str,
        product_id: str,
    ) -> ModifierConfig:
        body = await self._json(
            "GET",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}"
                "/products/"
                f"{quote(product_id, safe='')}"
                "/modifiers"
            ),
        )
        return ModifierConfig.model_validate(body)

    async def request_handoff(
        self,
        token: str,
        phone: str,
        conversation_id: str,
        reason: str,
    ) -> dict[str, Any]:
        return await self._json(
            "POST",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}"
                "/handoffs"
            ),
            json={
                "customerPhone": phone,
                "conversationId": conversation_id,
                "reason": reason,
            },
        )

    async def get_handoff_status(
        self,
        token: str,
        conversation_id: str,
    ) -> dict[str, Any]:
        return await self._json(
            "GET",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}"
                "/handoffs/"
                f"{quote(conversation_id, safe='')}"
            ),
        )

    async def create_order(
        self,
        token: str,
        phone: str,
        lines: list[dict[str, Any]],
        conversation_id: str,
        request_id: str,
        customer_name: str = "",
    ) -> OrderResult:
        payload: dict[str, Any] = {
            "customerPhone": phone,
            "conversationId": conversation_id,
            "requestId": request_id,
            "items": lines,
        }
        # A counter QR needs the name the cashier calls out; foods-backend
        # decides the flow from the QR, never from this field.
        if customer_name:
            payload["customerName"] = customer_name
        body = await self._json(
            "POST",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}/orders"
            ),
            retryable=True,
            json=payload,
        )
        return OrderResult.model_validate(body)

    async def request_bill(
        self,
        token: str,
        phone: str,
        conversation_id: str,
        request_id: str = "",
    ) -> BillSummary:
        payload = {
            "customerPhone": phone,
            "conversationId": conversation_id,
        }
        if request_id:
            payload["requestId"] = request_id
        body = await self._json(
            "POST",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}/bill"
            ),
            # With a requestId foods-backend records the request once, so a
            # retry after a network error cannot duplicate it.
            retryable=bool(request_id),
            json=payload,
        )
        return BillSummary.model_validate(body)

    async def get_order_status(
        self,
        token: str,
        order_id: str,
        conversation_id: str,
    ) -> OrderStatus:
        body = await self._json(
            "GET",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}"
                "/orders/"
                f"{quote(order_id, safe='')}"
            ),
            params={"conversationId": conversation_id},
        )
        return OrderStatus.model_validate(body)

    async def get_delivery_options(self, token: str) -> DeliveryOptions:
        body = await self._json(
            "GET",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}/delivery-options"
            ),
        )
        return DeliveryOptions.model_validate(body)

    async def quote_delivery(
        self,
        token: str,
        latitude: float,
        longitude: float,
    ) -> DeliveryQuote:
        # The diner's location travels in the body, never in the URL.
        body = await self._json(
            "POST",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}/delivery-quote"
            ),
            retryable=True,
            json={"latitude": latitude, "longitude": longitude},
        )
        return DeliveryQuote.model_validate(body)

    async def open_conversation(
        self,
        token: str,
        conversation_id: str,
        kind: str,
        origin: dict[str, Any] | None = None,
    ) -> None:
        # Idempotent by conversationId: a retry never counts twice.
        await self._json(
            "POST",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}/conversations"
            ),
            retryable=True,
            json={"conversationId": conversation_id, "kind": kind, **(origin or {})},
        )

    async def pending_customer_notices(self, limit: int = 20) -> list[CustomerNotice]:
        """Reclama avisos al cliente pendientes (reservados por 60 s en foods-backend)."""
        data = await self._json(
            "GET",
            "/v1/integrations/concierge/notices/pending",
            params={"limit": limit},
        )
        notices: list[CustomerNotice] = []
        for item in data.get("items", []):
            try:
                notices.append(CustomerNotice.model_validate(item))
            except ValidationError:
                # Un tipo de aviso nuevo que esta versión no conoce no bloquea
                # los demás; su reclamo vence y vuelve cuando se despliegue.
                continue
        return notices

    async def mark_customer_notice_dispatched(self, notice_id: str) -> None:
        # Idempotente en foods-backend: se puede reintentar sin riesgo.
        await self._json(
            "POST",
            f"/v1/integrations/concierge/notices/{quote(notice_id, safe='')}/dispatched",
            retryable=True,
        )

    async def pending_delivery_messages(self, limit: int = 20) -> list[DeliveryPartnerMessage]:
        """Reclama mensajes para centrales de Delivery Fudia (reservados 60 s).

        foods-backend avanza antes los despachos a centrales (ofertas vencidas,
        pedidos en preparación, listos o cancelados).
        """
        data = await self._json(
            "GET",
            "/v1/integrations/concierge/delivery-messages/pending",
            params={"limit": limit},
        )
        messages: list[DeliveryPartnerMessage] = []
        for item in data.get("items", []):
            try:
                messages.append(DeliveryPartnerMessage.model_validate(item))
            except ValidationError:
                continue
        return messages

    async def mark_delivery_message_dispatched(self, message_id: str) -> None:
        # Idempotente en foods-backend; para una oferta inicia sus 3 minutos.
        await self._json(
            "POST",
            f"/v1/integrations/concierge/delivery-messages/{quote(message_id, safe='')}/dispatched",
            retryable=True,
        )

    async def apply_delivery_action(self, action: str, token: str, phone: str) -> DeliveryActionResult:
        """Aplica el botón de una central. Repetirlo no duplica el efecto
        (accept devuelve already_accepted y pickup vuelve a picked_up)."""
        data = await self._json(
            "POST",
            "/v1/integrations/concierge/delivery-actions",
            json={"action": action, "token": token, "phone": phone},
            retryable=True,
        )
        return DeliveryActionResult.model_validate(data)

    async def report_usage(
        self,
        token: str,
        conversation_id: str,
        request_id: str,
        tiers: list[dict[str, Any]],
    ) -> None:
        # Best effort and single attempt: it must not delay the reply.
        await self._json(
            "POST",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}"
                "/conversations/"
                f"{quote(conversation_id, safe='')}"
                "/usage"
            ),
            json={"requestId": request_id, "tiers": tiers},
        )

    async def create_delivery_order(
        self,
        token: str,
        order: dict[str, Any],
    ) -> OrderResult:
        # `order` carries its requestId: a retry returns the same order.
        body = await self._json(
            "POST",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}/delivery-orders"
            ),
            retryable=True,
            json=order,
        )
        return OrderResult.model_validate(body)

    async def get_customer(self, token: str, phone: str) -> CustomerProfile:
        # The phone travels in the body, never in the URL.
        body = await self._json(
            "POST",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}/customer"
            ),
            retryable=True,
            json={"customerPhone": phone},
        )
        return CustomerProfile.model_validate(body)

    async def record_marketing_consent(
        self,
        token: str,
        phone: str,
        conversation_id: str,
        request_id: str,
        decision: ConsentDecision,
        evidence: str,
    ) -> CustomerProfile:
        # Idempotent by requestId: a retry never duplicates the evidence.
        body = await self._json(
            "POST",
            (
                "/v1/integrations/concierge/"
                f"{quote(token, safe='')}/marketing-consent"
            ),
            retryable=True,
            json={
                "customerPhone": phone,
                "conversationId": conversation_id,
                "requestId": request_id,
                "decision": decision,
                "evidence": evidence,
            },
        )
        return CustomerProfile.model_validate(body)

    async def whatsapp_routes(self) -> list[ChannelRoute]:
        data = await self._json("GET", "/v1/integrations/concierge/whatsapp/routes")
        return [ChannelRoute.model_validate(item) for item in data.get("items", [])]

    async def record_whatsapp_connection(self, connection: dict[str, Any]) -> None:
        await self._json(
            "POST", "/v1/integrations/concierge/whatsapp/connection",
            retryable=True, json=connection,
        )

    async def register_legacy_whatsapp_route(self, route: ChannelRoute) -> None:
        await self._json("POST", "/v1/integrations/concierge/whatsapp/legacy-route",
                         retryable=True, json=route.model_dump())

    async def restaurants(
        self, channel_key: str, identity: VerifiedCustomer, only_visited: bool = True, offset: int = 0,
    ) -> RestaurantPage:
        data = await self._json("POST", "/v1/integrations/concierge/restaurants/search", retryable=True,
                                json={"channelKey": channel_key, "identity": identity.model_dump(),
                                      "onlyVisited": only_visited, "offset": offset})
        return RestaurantPage.model_validate(data)

    async def restaurant_context(self, channel_key: str, location_id: str) -> RestaurantOption:
        data = await self._json("POST", "/v1/integrations/concierge/restaurants/context", retryable=True,
                                json={"channelKey": channel_key, "locationId": location_id})
        return RestaurantOption.model_validate(data)
