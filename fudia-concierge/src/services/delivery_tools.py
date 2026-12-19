"""Delivery y recojo cuando la atención en mesa terminó.

foods-backend define si hay delivery, la distancia y la tarifa; el bot solo
guarda lo que el cliente eligió y lo que el backend cotizó para su pin.
"""

from __future__ import annotations

from decimal import Decimal
from typing import Any

from src.domain.models import (
    ConversationSession,
    DeliveryQuote,
    GeoPoint,
    OrderStatus,
)
from src.services.contact_name import full_customer_name, request_customer_name
from src.services.tooling import ToolContext, cart_payload

NOT_IN_DELIVERY_MODE = {
    "ok": False,
    "code": "not_available_at_table",
    "message": (
        "Mientras la atención en mesa está abierta los pedidos van a la "
        "mesa; delivery y recojo están disponibles al terminar la atención."
    ),
}


COUNTER_PAYMENT = "Se recoge en el mostrador y se paga en caja."
COUNTER_PICKUP_ONLY = {
    "ok": False,
    "code": "counter_pickup_only",
    "message": (
        "En el mostrador cada pedido se recoge en el local y se paga en caja; "
        "no hay delivery."
    ),
}


def counter_summary(session: ConversationSession) -> dict[str, Any]:
    """What a counter order needs: the cart and the name the cashier calls."""
    cart = cart_payload(session)
    name = session.delivery.customer_name
    return {
        "fulfillment": "counter",
        "customerName": name,
        "total": _money(Decimal(cart["total"])),
        "payment": COUNTER_PAYMENT,
        "missing": [] if full_customer_name(name) else ["customerName"],
    }


def _money(value: Decimal | None) -> str:
    return str((value or Decimal("0")).quantize(Decimal("0.01")))


def can_append_order(status: OrderStatus) -> bool:
    """True only when foods-backend accepts appending new items to this order."""
    if not status.active or not status.supportsAdditions:
        return False
    allowed_statuses = (
        {"nuevo", "confirmado", "preparando", "listo"}
        if status.channel == "delivery"
        else {"nuevo", "confirmado", "preparando"}
    )
    if status.status not in allowed_statuses:
        return False
    if status.paymentStatus in {"paid", "partial"}:
        return False
    if (
        status.channel == "delivery"
        and status.delivery is not None
        and status.delivery.dispatchStatus not in {"", "own", "unassigned"}
    ):
        return False
    return True


def unappendable_order_message(status: OrderStatus, location_phone: str = "") -> str:
    """Clear explanation when a previous order can no longer receive additions."""
    phone = location_phone.strip()
    contact = (
        f"Coordínalo con el personal del local al {phone}."
        if phone
        else "Coordínalo con el personal del local."
    )
    extra_contact = (
        f"Si necesitas algo adicional, coordínalo con el personal del local al {phone}."
        if phone
        else "Si necesitas algo adicional, coordínalo con el personal del local."
    )
    if not status.supportsAdditions:
        return (
            "No podemos agregar productos a tu pedido anterior desde el chat. "
            f"{contact}"
        )
    if status.paymentStatus in {"paid", "partial"}:
        return (
            "Tu pedido anterior ya tiene un pago registrado y no podemos agregarle "
            f"más productos desde el chat. {contact}"
        )
    if status.status == "en_camino":
        return (
            "Tu pedido anterior ya salió con el motorizado y no podemos agregarle más productos. "
            f"{extra_contact}"
        )
    if status.status == "listo":
        if status.channel == "recojo":
            return (
                "Tu pedido anterior ya está listo para recoger y no podemos agregarle "
                f"más productos. {contact}"
            )
        return (
            "El envío de tu pedido anterior ya está coordinado con un motorizado y no podemos "
            f"agregarle más productos. {extra_contact}"
        )
    return (
        "El envío de tu pedido anterior ya está coordinado y no podemos agregarle más productos. "
        f"{extra_contact}"
    )


def apply_quote(
    session: ConversationSession,
    point: GeoPoint,
    quote: DeliveryQuote,
) -> None:
    """A shared pin means delivery: store it with the backend's quote."""
    delivery = session.delivery
    delivery.fulfillment = "delivery"
    delivery.location = point
    delivery.covered = quote.covered
    delivery.distance_km = quote.distanceKm
    delivery.fee = quote.fee if quote.covered else None
    delivery.max_distance_km = quote.maxDistanceKm
    delivery.currency_symbol = quote.currencySymbol


def missing_details(session: ConversationSession) -> list[str]:
    delivery = session.delivery
    missing: list[str] = []
    if delivery.fulfillment is None:
        return ["fulfillment"]
    if not full_customer_name(delivery.customer_name):
        missing.append("customerName")
    if delivery.fulfillment == "delivery":
        if delivery.location is None:
            missing.append("location")
        elif not delivery.covered:
            missing.append("locationInRange")
        elif not delivery.address:
            missing.append("address")
    return missing


def delivery_summary(session: ConversationSession) -> dict[str, Any]:
    delivery = session.delivery
    cart = cart_payload(session)
    subtotal = Decimal(cart["total"])
    fee = (
        delivery.fee or Decimal("0")
        if delivery.fulfillment == "delivery"
        else Decimal("0")
    )
    summary: dict[str, Any] = {
        "fulfillment": delivery.fulfillment,
        "customerName": delivery.customer_name,
        "subtotal": _money(subtotal),
        "deliveryFee": _money(fee),
        "total": _money(subtotal + fee),
        "currencySymbol": delivery.currency_symbol,
        "payment": "Se paga al recibir o al recoger el pedido.",
        "missing": missing_details(session),
    }
    previous = session.confirmed_delivery
    if previous is not None and can_append_order(previous):
        summary["previousSubtotal"] = _money(previous.subtotal)
        summary["subtotal"] = _money(previous.subtotal + subtotal)
        summary["deliveryFee"] = _money(previous.deliveryFee)
        summary["total"] = _money(previous.total + subtotal)
        summary["addingToOrder"] = True
    if delivery.fulfillment == "delivery":
        summary.update(
            {
                "address": delivery.address,
                "reference": delivery.reference,
                "locationShared": delivery.location is not None,
                "covered": delivery.covered,
                "distanceKm": (
                    _money(delivery.distance_km)
                    if delivery.distance_km is not None
                    else None
                ),
                "maxDistanceKm": (
                    _money(delivery.max_distance_km)
                    if delivery.max_distance_km is not None
                    else None
                ),
            }
        )
    return summary


def delivery_order(
    session: ConversationSession,
    request_id: str,
    lines: list[dict[str, Any]],
) -> dict[str, Any]:
    """Body of POST delivery-orders; persisted as the replay payload."""
    delivery = session.delivery
    order: dict[str, Any] = {
        "fulfillment": delivery.fulfillment,
        "customerName": delivery.customer_name,
        "customerPhone": session.contact_phone,
        "conversationId": session.conversation_id,
        "requestId": request_id,
        "items": lines,
    }
    if delivery.fulfillment == "delivery" and delivery.location is not None:
        order.update(
            {
                "address": delivery.address,
                "reference": delivery.reference,
                "latitude": delivery.location.latitude,
                "longitude": delivery.location.longitude,
                "quotedFee": _money(delivery.fee),
            }
        )
    return order


class DeliveryTools:
    def __init__(self, context: ToolContext) -> None:
        self.context = context

    async def execute(
        self,
        name: str,
        args: dict[str, Any],
    ) -> dict[str, Any]:
        if name == "get_delivery_options":
            return await self._options()
        if self.context.session.mode == "counter":
            if name == "set_delivery_details":
                return await self._set_counter_name(args)
            return dict(COUNTER_PICKUP_ONLY)
        if self.context.session.mode != "delivery":
            return dict(NOT_IN_DELIVERY_MODE)
        if name == "set_fulfillment":
            return await self._set_fulfillment(args)
        if name == "set_delivery_details":
            return await self._set_details(args)
        return {"ok": False, "code": "unknown_delivery_tool"}

    async def _options(self) -> dict[str, Any]:
        options = await self.context.fudia.get_delivery_options(
            self.context.token()
        )
        return {
            "ok": True,
            "atTable": self.context.session.mode == "table",
            "locationName": options.locationName,
            "locationAddress": options.locationAddress,
            "currencySymbol": options.currencySymbol,
            "pickupAvailable": options.pickupAvailable,
            "deliveryAvailable": options.deliveryAvailable,
            "maxDistanceKm": _money(options.maxDistanceKm),
            "tiers": [
                {
                    "upToKm": _money(tier.maxDistanceKm),
                    "fee": _money(tier.fee),
                }
                for tier in options.tiers
            ],
            "distanceRule": "Distancia en línea recta desde el local.",
            "payment": "Se paga al recibir o al recoger el pedido.",
        }

    async def _set_fulfillment(self, args: dict[str, Any]) -> dict[str, Any]:
        kind = str(args.get("type", "")).strip()
        if kind not in {"pickup", "delivery"}:
            return {"ok": False, "code": "invalid_fulfillment"}
        if kind == "delivery":
            options = await self.context.fudia.get_delivery_options(
                self.context.token()
            )
            if not options.deliveryAvailable:
                return {
                    "ok": False,
                    "code": "delivery_unavailable",
                    "pickupAvailable": options.pickupAvailable,
                    "locationAddress": options.locationAddress,
                }
            self.context.session.delivery.currency_symbol = (
                options.currencySymbol
            )
        self.context.session.delivery.fulfillment = kind  # type: ignore[assignment]
        if kind == "pickup" and self.context.session.provider == "FUDIA_WEB":
            self.context.session.awaiting_contact_phone = False
        return await self._changed()

    async def _set_details(self, args: dict[str, Any]) -> dict[str, Any]:
        delivery = self.context.session.delivery
        name = str(args.get("customerName", "")).strip()
        address = str(args.get("address", "")).strip()
        reference = str(args.get("reference", "")).strip()
        if len(name) > 160 or len(address) > 240 or len(reference) > 240:
            return {"ok": False, "code": "delivery_details_too_long"}
        if name and not full_customer_name(name):
            return await request_customer_name(self.context)
        if name:
            delivery.customer_name = " ".join(name.split())
            self.context.session.awaiting_customer_name = False
        if address:
            delivery.address = address
        if reference:
            if not delivery.address:
                delivery.address = reference
            else:
                delivery.reference = reference
        return await self._changed()

    async def _set_counter_name(self, args: dict[str, Any]) -> dict[str, Any]:
        """At the counter only the name applies; there is no address."""
        name = str(args.get("customerName", "")).strip()
        if len(name) > 160:
            return {"ok": False, "code": "delivery_details_too_long"}
        if not full_customer_name(name):
            return await request_customer_name(self.context)
        self.context.session.delivery.customer_name = " ".join(name.split())
        self.context.session.awaiting_customer_name = False
        self.context.invalidate_confirmation()
        summary = counter_summary(self.context.session)
        await self.context.journal.local_effect("delivery", summary)
        return {"ok": True, "counter": summary}

    async def _changed(self) -> dict[str, Any]:
        # Fulfillment, address or fee changes need a new confirmation.
        self.context.invalidate_confirmation()
        summary = delivery_summary(self.context.session)
        await self.context.journal.local_effect("delivery", summary)
        return {"ok": True, "delivery": summary}
