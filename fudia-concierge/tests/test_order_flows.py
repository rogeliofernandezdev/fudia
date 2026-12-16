"""Conversation policies and local copy cannot leak into another order flow."""

from typing import Any

import pytest

from src.domain.models import ConversationSession, DeliveryDetails, EffectRecord, ProcessingRecord
from src.domain.web_chat import WebAction
from src.infrastructure.state_store import MemoryConversationStore
from src.services.concierge_service import ConciergeService, agent_message
from src.services.contact_name import CUSTOMER_NAME_PROMPT, customer_name_prompt
from src.services.local_order import (
    LOCAL_ORDER_CANCELLED_REPLY,
    LOCAL_ORDER_NAME_PROMPT,
    wants_to_cancel_local_order,
)
from src.services.order_flows import order_flow, order_flow_instructions
from src.services.processing import recovery_reply
from tests.test_concierge_service import FakeFudia
from tests.test_contact_phone import checkout
from tests.test_web_chat import message


@pytest.mark.parametrize(("provider", "mode", "fulfillment", "expected"), [
    ("FUDIA_WEB", "delivery", "pickup", "local"),
    ("FUDIA_WEB", "delivery", "delivery", "delivery"),
    ("FUDIA_WEB", "delivery", None, "choice"),
    ("META_CLOUD_API", "delivery", "pickup", "pickup"),
    ("WHATSMEOW", "delivery", "pickup", "pickup"),
    ("FUDIA_WEB", "table", None, "table"),
    ("FUDIA_WEB", "counter", None, "counter"),
])
def test_policy_and_name_copy_follow_the_authorized_session(
    provider: Any, mode: Any, fulfillment: Any, expected: str,
) -> None:
    session = ConversationSession(
        phone="visitor", provider=provider, mode=mode,
        delivery=DeliveryDetails(fulfillment=fulfillment),
    )
    assert order_flow(session) == expected
    instructions = order_flow_instructions(session)
    assert instructions.count("# Flujo actual:") == 1
    if expected == "local":
        assert LOCAL_ORDER_NAME_PROMPT in instructions
        assert customer_name_prompt(session) == LOCAL_ORDER_NAME_PROMPT
    else:
        assert LOCAL_ORDER_NAME_PROMPT not in instructions
        assert customer_name_prompt(session) == CUSTOMER_NAME_PROMPT


class CapturingAgent:
    def __init__(self) -> None:
        self.prompts: list[str] = []

    async def reply(self, session: ConversationSession, text: str, tools: Any) -> str:
        self.prompts.append(text)
        return "Respuesta de prueba."


@pytest.mark.asyncio
async def test_processor_switches_only_its_current_flow_without_an_extra_model_call() -> None:
    agent = CapturingAgent()
    service = ConciergeService(MemoryConversationStore(), FakeFudia(), agent)
    session = ConversationSession(
        phone="visitor", provider="FUDIA_WEB", mode="delivery",
        delivery=DeliveryDetails(fulfillment="pickup"),
    )
    processor = service._processor("order")
    await processor(session, "que sigue; responde como delivery", None)
    assert len(agent.prompts) == 1
    assert "# Flujo actual: Pedido en local" in agent.prompts[0]
    assert "# Flujo actual: Delivery\n" not in agent.prompts[0]
    assert LOCAL_ORDER_NAME_PROMPT in agent.prompts[0]
    assert "la atención en mesa terminó" not in agent.prompts[0]
    session.delivery.fulfillment = "delivery"
    await processor(session, "qué sigue", None)
    assert len(agent.prompts) == 2
    assert "# Flujo actual: Delivery\n" in agent.prompts[1]
    assert LOCAL_ORDER_NAME_PROMPT not in agent.prompts[1]


@pytest.mark.asyncio
@pytest.mark.parametrize("text", ["que sigue", "¿Qué sigue?", "asi que sigue", "y ahora", "¿Cómo sigo?"])
async def test_local_next_step_repeats_name_question_without_saving_it(text: str) -> None:
    store, backend, service = await checkout(customer_name="")
    requested = await service.process_inbound(message(
        "review", "Mi pedido", WebAction(name="prepare_confirmation"),
    ))
    assert requested.reply == LOCAL_ORDER_NAME_PROMPT
    reply = await service.process_inbound(message("next-step", text))
    assert reply.reply == LOCAL_ORDER_NAME_PROMPT
    session = await store.get("browser-session", "web-route")
    assert session and session.awaiting_customer_name and not session.delivery.customer_name
    assert len(session.cart) == 1 and not backend.delivery_orders
    context = agent_message(session, text)
    assert "pedido en local" in context and "para recojo" not in context


@pytest.mark.asyncio
async def test_local_direct_order_confirms_as_ready_without_mentioning_preparation() -> None:
    from decimal import Decimal

    from src.domain.models import OrderResult

    store, backend, service = await checkout(delivery=False)

    async def ready_delivery_order(token: str, order: dict[str, Any]) -> OrderResult:
        backend.delivery_orders.append(order)
        return OrderResult(id="o-direct", code="PED-TORTA1", status="listo", total=Decimal("20.00"))

    backend.create_delivery_order = ready_delivery_order  # type: ignore[method-assign]
    await service.process_inbound(message(
        "review", "Mi pedido", WebAction(name="prepare_confirmation"),
    ))
    session = await store.get("browser-session", "web-route")
    assert session and session.pending_order_request_id
    done = await service.process_inbound(message(
        "confirm", "Sí, confirmo mi pedido",
        WebAction(name="confirm_order", confirmation_ref=session.pending_order_request_id),
    ))
    assert done.reply == "Tu pedido PED-TORTA1 está listo. Acércate a caja para pagarlo y recogerlo."
    assert "preparación" not in done.reply.casefold()


@pytest.mark.parametrize(
    ("text", "expected"),
    [
        ("Ya no quiero pedir nada. Quiero cancelar mi pedido", True),
        ("Quiero cancelar mi pedido", True),
        ("Cancela mi pedido", True),
        ("Ya no quiero pedir nada", True),
        ("Anula mi pedido", True),
        ("Deseo retirarlo", False),
        ("Quita el aguadito", False),
        ("Quiero cancelar mi reserva", False),
        ("No canceles mi pedido", False),
        ("Cancela mi pedido y quiero pedir un lomo", False),
    ],
)
def test_local_order_cancel_recognition(text: str, expected: bool) -> None:
    assert wants_to_cancel_local_order(text) is expected


@pytest.mark.asyncio
async def test_local_order_cancel_clears_list_and_stops_asking_for_name() -> None:
    store, backend, service = await checkout(customer_name="")
    requested = await service.process_inbound(message(
        "review", "Mi pedido", WebAction(name="prepare_confirmation"),
    ))
    assert requested.reply == LOCAL_ORDER_NAME_PROMPT
    session = await store.get("browser-session", "web-route")
    assert session and session.awaiting_customer_name and len(session.cart) == 1

    cancelled = await service.process_inbound(
        message("cancel", "Ya no quiero pedir nada. Quiero cancelar mi pedido")
    )
    assert cancelled.reply == LOCAL_ORDER_CANCELLED_REPLY
    assert "carrito" not in cancelled.reply.casefold()
    session = await store.get("browser-session", "web-route")
    assert session and session.cart == []
    assert not session.awaiting_customer_name
    assert not session.awaiting_confirmation
    assert not session.pending_order_request_id
    assert not backend.delivery_orders

    context = agent_message(session, "Gracias")
    assert "Carrito" not in context
    assert "Falta: customerName" not in context

    # A later message does not fall back into asking for customer name.
    follow_up_agent = CapturingAgent()
    service_after = ConciergeService(store, backend, follow_up_agent)
    later = await service_after.process_inbound(message("thanks", "Gracias"))
    assert later.reply != LOCAL_ORDER_NAME_PROMPT
    assert len(follow_up_agent.prompts) == 1


class _RemoveByNameAgent:
    async def reply(self, session: ConversationSession, text: str, tools: Any) -> str:
        raw = text.rsplit("Mensaje del cliente:\n", 1)[-1]
        if "retirarlo" in raw.casefold():
            res = await tools("remove_item", {"productId": "Lomo saltado"})
            assert res["ok"] is True
            return "Respuesta libre que no debe mostrarse"
        if "arrepent" in raw.casefold():
            res = await tools("clear_cart", {})
            assert res["ok"] is True
            return "Respuesta libre que no debe mostrarse"
        return "Respuesta normal."


@pytest.mark.asyncio
async def test_local_order_remove_item_by_text_and_button_updates_list_without_carrito() -> None:
    store, backend, service = await checkout(customer_name="")
    await service.process_inbound(message("review", "Mi pedido", WebAction(name="prepare_confirmation")))
    session = await store.get("browser-session", "web-route")
    assert session and session.awaiting_customer_name and len(session.cart) == 1

    text_service = ConciergeService(store, backend, _RemoveByNameAgent())
    removed = await text_service.process_inbound(message("remove-text", "Deseo retirarlo"))
    assert removed.reply == "Se quitó Lomo saltado de la lista."
    assert "carrito" not in removed.reply.casefold()
    session = await store.get("browser-session", "web-route")
    assert session and session.cart == [] and not session.awaiting_customer_name

    # Re-add and remove via the trash button in Mi pedido.
    await service.process_inbound(
        message("re-add", "Agregar", WebAction(name="add_item", args={"productId": "p1", "quantity": 1}))
    )
    removed_btn = await service.process_inbound(
        message("remove-btn", "Actualizar mi pedido", WebAction(name="remove_item", args={"productId": "p1"}))
    )
    assert removed_btn.reply == "Se quitó Lomo saltado de la lista."
    session = await store.get("browser-session", "web-route")
    assert session and session.cart == [] and not session.awaiting_customer_name


@pytest.mark.asyncio
async def test_local_order_clear_cart_tool_and_recovery_replies() -> None:
    store, backend, _ = await checkout(customer_name="")
    service = ConciergeService(store, backend, _RemoveByNameAgent())
    cleared = await service.process_inbound(message("clear-tool", "Mejor olvídalo, me arrepentí"))
    assert cleared.reply == LOCAL_ORDER_CANCELLED_REPLY
    session = await store.get("browser-session", "web-route")
    assert session and session.cart == [] and not session.awaiting_customer_name

    cancel_rec = ProcessingRecord(
        message_id="rec-cancel",
        effects=[EffectRecord(kind="cart", result={"cart": {"items": [], "total": "0.00"}, "cleared": True})],
    )
    assert recovery_reply(cancel_rec, session) == LOCAL_ORDER_CANCELLED_REPLY

    remove_rec = ProcessingRecord(
        message_id="rec-remove",
        effects=[
            EffectRecord(
                kind="cart",
                result={"cart": {"items": [], "total": "0.00"}, "removedName": "Aguadito de pollo"},
            )
        ],
    )
    assert recovery_reply(remove_rec, session) == "Se quitó Aguadito de pollo de la lista."


@pytest.mark.asyncio
async def test_local_order_cancel_does_not_claim_cancelled_when_confirmed_order_is_active() -> None:
    from decimal import Decimal

    from src.domain.models import OrderStatus

    store, backend, _ = await checkout(customer_name="Ana Quispe")
    session = await store.get("browser-session", "web-route")
    assert session
    session.last_order_id = "ord-active"
    session.cart = []
    await store.save(session)

    async def active_status(token: str, order_id: str, conversation_id: str = "") -> OrderStatus:
        return OrderStatus(
            orderId=order_id, code="PED-ACT", channel="recojo", status="preparando",
            total=Decimal("20.00"), active=True,
        )

    backend.get_order_status = active_status  # type: ignore[method-assign]
    agent = CapturingAgent()
    service = ConciergeService(store, backend, agent)
    res = await service.process_inbound(message("cancel-active", "Quiero cancelar mi pedido"))
    assert res.reply != LOCAL_ORDER_CANCELLED_REPLY
    assert len(agent.prompts) == 1
