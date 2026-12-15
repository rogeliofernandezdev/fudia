"""Conversation policies and local copy cannot leak into another order flow."""

from typing import Any

import pytest

from src.domain.models import ConversationSession, DeliveryDetails
from src.domain.web_chat import WebAction
from src.infrastructure.state_store import MemoryConversationStore
from src.services.concierge_service import ConciergeService, agent_message
from src.services.contact_name import CUSTOMER_NAME_PROMPT, customer_name_prompt
from src.services.local_order import LOCAL_ORDER_NAME_PROMPT
from src.services.order_flows import order_flow, order_flow_instructions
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
