"""Re-scan -> keep ordering -> wait -> card -> append once to the active order."""

from decimal import Decimal
from typing import Any

import pytest

from src.api.web_chat import order_summary, registered_items
from src.domain.models import (
    DeliveryTracking,
    MenuItem,
    MenuResponse,
    OrderResult,
    OrderStatus,
    RegisteredOrderItem,
)
from src.domain.web_chat import WebAction
from src.infrastructure.state_store import MemoryConversationStore
from src.services.concierge_service import ConciergeService
from tests.test_contact_phone import ContactFudia
from tests.test_web_chat import NoModel, message


class AppendBackend(ContactFudia):
    created = 0
    supports = True
    status = "preparando"
    dispatch_status = ""

    def __init__(self):
        super().__init__()
        self.lines: list[dict[str, Any]] = []
        self.total = Decimal("0")
        self.id = "11111111-1111-4111-8111-111111111111"

    async def search_menu(self, token, query="", product_id=""):
        items = [
            MenuItem(productId="p1", name="Lomo saltado", price=Decimal("20.00")),
            MenuItem(productId="p2", name="Tallarín saltado", price=Decimal("14.00")),
        ]
        return MenuResponse(
            currencySymbol="S/", items=[i for i in items if not product_id or i.productId == product_id]
        )

    async def get_order_status(self, token, order_id, conversation_id=""):
        return OrderStatus(
            delivery=DeliveryTracking(dispatchStatus=self.dispatch_status) if self.dispatch_status else None,
            orderId=self.id,
            code="PED-PRUEBA",
            channel="delivery",
            status=self.status,
            subtotal=self.total - Decimal("8.00"),
            deliveryFee=Decimal("8.00"),
            total=self.total,
            active=self.status not in {"cancelado", "entregado"},
            supportsAdditions=self.supports,
            items=[
                RegisteredOrderItem(
                    productId=line["productId"],
                    name="Lomo saltado" if line["productId"] == "p1" else "Tallarín saltado",
                    qty=line["qty"],
                    unitPrice=Decimal("20.00") if line["productId"] == "p1" else Decimal("14.00"),
                )
                for line in self.lines
            ],
        )

    async def create_delivery_order(self, token, order):
        if order.get("orderId"):
            assert order["orderId"] == self.id and Decimal(order["expectedOrderTotal"]) == self.total
        else:
            self.created += 1
        self.delivery_orders.append(order)
        self.lines += order["items"]
        self.total = Decimal("8.00") + sum(
            (Decimal("20.00") if line["productId"] == "p1" else Decimal("14.00")) * Decimal(str(line["qty"]))
            for line in self.lines
        )
        return OrderResult(id=self.id, code="PED-PRUEBA", status="preparando", total=self.total)


class EagerAgent:
    async def reply(self, session, text, tool):
        raw = text.rsplit("Mensaje del cliente:\n", 1)[-1]
        if "Tallarín" in raw:
            await tool("add_item", {"productId": "p2", "quantity": 1})
            # Reproduce the reported bug: the model tries to prepare before
            # its question has an answer and then invents a textual summary.
            result = await tool("prepare_confirmation", {})
            assert result["code"] == "continue_ordering"
            return "¿Deseas algo más? Tu pedido: 1 tallarín, Total S/ 22.00."
        await tool("prepare_confirmation", {})
        return "Resumen en texto que no debe llegar al navegador."


async def first_order():
    store, backend = MemoryConversationStore(), AppendBackend()
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(message("start", "FUDIA:" + "a" * 32))
    for ref, action in [
        ("add", WebAction(name="add_item", args={"productId": "p1", "quantity": 1})),
        ("pickup", WebAction(name="set_fulfillment", args={"type": "pickup"})),
        (
            "details",
            WebAction(name="set_delivery_details", args={"customerName": "Ana Quispe", "address": "Calle 1"}),
        ),
    ]:
        await service.process_inbound(message(ref, "Actualizar pedido", action))
    from tests.test_delivery import PIN

    await service.process_inbound(message("pin", "Mi ubicación").model_copy(update={"location": PIN}))
    await service.process_inbound(message("phone", "987654321"))
    session = await store.get("browser-session", "web-route")
    assert session and session.pending_order_request_id
    await service.process_inbound(
        message(
            "confirm",
            "Sí, confirmo mi pedido",
            WebAction(
                name="confirm_order",
                confirmation_ref=session.pending_order_request_id,
            ),
        )
    )
    assert backend.created == 1 and backend.total == Decimal("28.00")
    return store, backend


@pytest.mark.asyncio
async def test_rescan_waits_then_confirms_into_the_same_order_with_one_delivery_fee():
    store, backend = await first_order()
    service = ConciergeService(store, backend, EagerAgent())
    await service.process_inbound(message("start:again", "FUDIA:" + "a" * 32))
    added = await service.process_inbound(message("add-more", "Agrega Tallarín saltado"))
    assert added.reply == "Agregué 1 × Tallarín saltado a tu pedido. ¿Deseas agregar algo más?"
    session = await store.get("browser-session", "web-route")
    assert session and session.last_order_id == backend.id and not session.awaiting_confirmation
    assert backend.created == 1 and len(backend.delivery_orders) == 1
    reviewed = await service.process_inbound(message("done", "No, eso es todo"))
    assert reviewed.reply == "Revisa tu pedido y toca **Confirmar pedido** para enviarlo."
    session = await store.get("browser-session", "web-route")
    assert session and session.pending_order_request_id
    summary = order_summary(session, "delivery")
    assert summary.addingToOrder and summary.subtotal == "34.00"
    assert summary.deliveryFee == "8.00" and summary.total == "42.00"
    assert registered_items(session)[0]["name"] == "Lomo saltado"
    confirm = message(
        "confirm-addition",
        "Sí, confirmo mi pedido",
        WebAction(
            name="confirm_order",
            confirmation_ref=session.pending_order_request_id,
        ),
    )
    done = await service.process_inbound(confirm)
    await service.process_inbound(confirm)
    assert "Agregué los productos a tu pedido" in done.reply
    assert backend.created == 1 and len(backend.delivery_orders) == 2 and backend.total == Decimal("42.00")
    assert backend.delivery_orders[-1]["orderId"] == backend.id
    assert Decimal(backend.delivery_orders[-1]["expectedOrderTotal"]) == Decimal("28.00")


@pytest.mark.asyncio
@pytest.mark.parametrize("unsupported", [False, True])
async def test_unappendable_or_old_backend_never_silently_starts_another_order(unsupported):
    store, backend = await first_order()
    backend.supports = not unsupported
    backend.status = "en_camino" if not unsupported else "preparando"
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(
        message(
            "add-more",
            "Agregar",
            WebAction(
                name="add_item",
                args={"productId": "p2", "quantity": 1},
            ),
        )
    )
    reviewed = await service.process_inbound(
        message("review", "Mi pedido", WebAction(name="prepare_confirmation"))
    )
    assert "personal" in reviewed.reply
    assert "pedido anterior" in reviewed.reply
    assert "salió del local" not in reviewed.reply
    session = await store.get("browser-session", "web-route")
    assert session and not session.awaiting_confirmation and session.cart
    assert registered_items(session) == []
    assert not order_summary(session, "delivery").addingToOrder
    assert backend.created == 1 and len(backend.delivery_orders) == 1


class PickupAppendBackend(ContactFudia):
    def __init__(self):
        super().__init__()
        self.created = 0
        self.status = "preparando"
        self.payment_status = "pending"
        self.lines: list[dict[str, Any]] = []
        self.total = Decimal("0")
        self.order_id = "22222222-2222-4222-8222-222222222222"

    async def search_menu(self, token, query="", product_id=""):
        items = [
            MenuItem(productId="p1", name="Sopa de menestron", price=Decimal("15.00")),
            MenuItem(productId="p2", name="Arroz con Mariscos", price=Decimal("20.00")),
        ]
        return MenuResponse(
            currencySymbol="S/", items=[i for i in items if not product_id or i.productId == product_id]
        )

    async def get_order_status(self, token, order_id, conversation_id=""):
        return OrderStatus(
            orderId=self.order_id,
            code="PED-LOCAL",
            channel="recojo",
            status=self.status,
            subtotal=self.total,
            deliveryFee=Decimal("0.00"),
            total=self.total,
            paymentStatus=self.payment_status,
            active=self.status not in {"cancelado", "entregado"},
            supportsAdditions=True,
            items=[
                RegisteredOrderItem(
                    productId=line["productId"],
                    name="Sopa de menestron" if line["productId"] == "p1" else "Arroz con Mariscos",
                    qty=line["qty"],
                    unitPrice=Decimal("15.00") if line["productId"] == "p1" else Decimal("20.00"),
                )
                for line in self.lines
            ],
        )

    async def create_delivery_order(self, token, order):
        if order.get("orderId"):
            assert order["orderId"] == self.order_id
            assert Decimal(order["expectedOrderTotal"]) == self.total
            self.lines += order["items"]
        else:
            self.created += 1
            self.order_id = f"22222222-2222-4222-8222-22222222222{self.created}"
            self.lines = list(order["items"])
        self.delivery_orders.append(order)
        self.total = sum(
            (Decimal("15.00") if line["productId"] == "p1" else Decimal("20.00"))
            * Decimal(str(line["qty"]))
            for line in self.lines
        )
        return OrderResult(
            id=self.order_id,
            code=f"PED-LOCAL-{self.created}",
            status="preparando",
            total=self.total,
        )


class PickupOrderAgent:
    async def reply(self, session, text, tool):
        raw = text.rsplit("Mensaje del cliente:\n", 1)[-1].casefold()
        if "arroz" in raw:
            await tool("add_item", {"productId": "p2", "quantity": 1})
            return "¿Deseas agregar algo más?"
        await tool("prepare_confirmation", {})
        return "Listo."


async def first_pickup_order():
    store, backend = MemoryConversationStore(), PickupAppendBackend()
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(message("start", "FUDIA:" + "a" * 32))
    for ref, action in [
        ("pickup", WebAction(name="set_fulfillment", args={"type": "pickup"})),
        ("add", WebAction(name="add_item", args={"productId": "p1", "quantity": 1})),
        ("details", WebAction(name="set_delivery_details", args={"customerName": "Ana Quispe"})),
    ]:
        await service.process_inbound(message(ref, "Actualizar pedido", action))
    await service.process_inbound(message("review-1", "Mi pedido", WebAction(name="prepare_confirmation")))
    await service.process_inbound(message("phone", "987654321"))
    session = await store.get("browser-session", "web-route")
    assert session and session.pending_order_request_id
    await service.process_inbound(
        message(
            "confirm-1",
            "Sí, confirmo mi pedido",
            WebAction(name="confirm_order", confirmation_ref=session.pending_order_request_id),
        )
    )
    assert backend.created == 1 and backend.total == Decimal("15.00")
    return store, backend


@pytest.mark.asyncio
@pytest.mark.parametrize(
    ("previous_status", "payment_status"),
    [
        ("listo", "paid"),
        ("listo", "pending"),
        ("preparando", "paid"),
    ],
)
async def test_pickup_ready_or_paid_starts_fresh_order_without_mixing_old_items(
    previous_status, payment_status
):
    store, backend = await first_pickup_order()
    backend.status = previous_status
    backend.payment_status = payment_status
    service = ConciergeService(store, backend, PickupOrderAgent())

    added = await service.process_inbound(message("add-new", "Un arroz con mariscos"))
    assert added.reply == "Agregué 1 × Arroz con Mariscos a tu pedido. ¿Deseas agregar algo más?"
    session = await store.get("browser-session", "web-route")
    assert session is not None
    assert registered_items(session) == []
    summary = order_summary(session, "delivery")
    assert not summary.addingToOrder
    assert summary.subtotal == "20.00" and summary.total == "20.00"

    reviewed = await service.process_inbound(message("done", "Nada más"))
    assert reviewed.reply == "Revisa tu pedido y toca **Confirmar pedido** para enviarlo."
    session = await store.get("browser-session", "web-route")
    assert session and session.awaiting_confirmation and session.pending_order_request_id
    assert registered_items(session) == []
    assert order_summary(session, "delivery").total == "20.00"

    confirmed = await service.process_inbound(
        message(
            "confirm-2",
            "Sí, confirmo mi pedido",
            WebAction(name="confirm_order", confirmation_ref=session.pending_order_request_id),
        )
    )
    assert "registrado" in confirmed.reply
    assert backend.created == 2
    assert "orderId" not in backend.delivery_orders[-1]
    assert backend.total == Decimal("20.00")


@pytest.mark.asyncio
async def test_pickup_still_preparing_and_unpaid_appends_to_active_order():
    store, backend = await first_pickup_order()
    service = ConciergeService(store, backend, PickupOrderAgent())

    await service.process_inbound(message("add-more", "Un arroz con mariscos"))
    reviewed = await service.process_inbound(message("done", "Nada más"))
    assert reviewed.reply == "Revisa tu pedido y toca **Confirmar pedido** para enviarlo."
    session = await store.get("browser-session", "web-route")
    assert session and session.pending_order_request_id
    assert [item["name"] for item in registered_items(session)] == ["Sopa de menestron"]
    summary = order_summary(session, "delivery")
    assert summary.addingToOrder and summary.total == "35.00"

    confirmed = await service.process_inbound(
        message(
            "confirm-append",
            "Sí, confirmo mi pedido",
            WebAction(name="confirm_order", confirmation_ref=session.pending_order_request_id),
        )
    )
    assert "Agregué los productos a tu pedido" in confirmed.reply
    assert backend.created == 1 and backend.total == Decimal("35.00")
    assert backend.delivery_orders[-1]["orderId"] == backend.order_id


@pytest.mark.asyncio
async def test_ready_delivery_without_courier_still_appends_with_single_delivery_fee():
    store, backend = await first_order()
    backend.status = "listo"
    backend.dispatch_status = "unassigned"
    service = ConciergeService(store, backend, EagerAgent())

    await service.process_inbound(message("add-more", "Agrega Tallarín saltado"))
    reviewed = await service.process_inbound(message("done", "No, eso es todo"))
    assert reviewed.reply == "Revisa tu pedido y toca **Confirmar pedido** para enviarlo."
    session = await store.get("browser-session", "web-route")
    assert session and session.awaiting_confirmation and session.pending_order_request_id
    summary = order_summary(session, "delivery")
    assert summary.addingToOrder and summary.deliveryFee == "8.00" and summary.total == "42.00"

    confirmed = await service.process_inbound(
        message(
            "confirm-ready-add",
            "Sí, confirmo mi pedido",
            WebAction(name="confirm_order", confirmation_ref=session.pending_order_request_id),
        )
    )
    assert "Agregué los productos a tu pedido" in confirmed.reply
    assert backend.created == 1 and backend.total == Decimal("42.00")
    assert backend.delivery_orders[-1]["orderId"] == backend.id


@pytest.mark.asyncio
async def test_ready_delivery_with_accepted_courier_blocks_append_cleanly():
    store, backend = await first_order()
    backend.status = "listo"
    backend.dispatch_status = "accepted"
    service = ConciergeService(store, backend, NoModel())

    await service.process_inbound(
        message("add-more", "Agregar", WebAction(name="add_item", args={"productId": "p2", "quantity": 1}))
    )
    reviewed = await service.process_inbound(
        message("review", "Mi pedido", WebAction(name="prepare_confirmation"))
    )
    assert "motorizado" in reviewed.reply and "personal" in reviewed.reply
    session = await store.get("browser-session", "web-route")
    assert session and not session.awaiting_confirmation
    assert registered_items(session) == []
    assert not order_summary(session, "delivery").addingToOrder


class HallucinatingConfirmAgent:
    async def reply(self, session, text, tool):
        return "Revisa tu pedido y toca **Confirmar pedido** para enviarlo."


@pytest.mark.asyncio
async def test_web_guard_never_tells_diner_to_tap_confirmar_when_not_awaiting_confirmation():
    store, backend = await first_order()
    backend.status = "en_camino"
    service = ConciergeService(store, backend, HallucinatingConfirmAgent())

    await service.process_inbound(
        message("add-more", "Agregar", WebAction(name="add_item", args={"productId": "p2", "quantity": 1}))
    )
    asked = await service.process_inbound(
        message("how", "Entonces dime qué hago para confirmar el pedido")
    )
    assert "Revisar pedido" in asked.reply
    assert "toca **Confirmar pedido**" not in asked.reply
