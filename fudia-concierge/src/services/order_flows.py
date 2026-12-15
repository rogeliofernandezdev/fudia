"""Select one conversation policy from authorized session state, never user text."""

from functools import cache
from pathlib import Path
from typing import Literal

from src.domain.models import ConversationSession
from src.services.local_order import LOCAL_ORDER_NAME_PROMPT, is_local_order

OrderFlow = Literal["local", "delivery", "pickup", "choice", "table", "counter"]
PROMPTS = Path(__file__).resolve().parents[2] / "prompts"


def order_flow(session: ConversationSession) -> OrderFlow:
    if is_local_order(session):
        return "local"
    if session.mode == "counter":
        return "counter"
    if session.mode == "table":
        return "table"
    if session.delivery.fulfillment == "pickup":
        return "pickup"
    if session.delivery.fulfillment is None:
        return "choice"
    return "delivery"


@cache
def _instructions(flow: OrderFlow) -> str:
    text = (PROMPTS / f"order_{flow}.md").read_text(encoding="utf-8")
    return text.replace("{{customer_name_prompt}}", LOCAL_ORDER_NAME_PROMPT)


def order_flow_instructions(session: ConversationSession) -> str:
    return _instructions(order_flow(session))
