"""Savings must preserve live stock, mixed actions and provider parity."""

from __future__ import annotations

import json
from decimal import Decimal
from pathlib import Path
from types import SimpleNamespace
from typing import Any

import pytest
from google.genai import types

from src.ai.tool_output import model_tool_result
from src.domain.models import MenuResponse
from src.infrastructure.model_usage import record_model_usage
from src.infrastructure.openai_adapter import OpenAIToolAgent
from src.infrastructure.openai_adapter import _record_usage as record_openai_usage
from src.infrastructure.tool_schemas import ORDER_TOOL_SCHEMAS
from src.infrastructure.vertex_adapter import _record_usage
from src.services.ports import FudiaError
from src.services.tool_registry import ToolRegistry
from src.services.turn_cache import TurnScopedFudia
from src.services.usage_meter import metering
from tests.test_carta_media_by_intent import PAGES, CartaFudia
from tests.test_openai_adapter import SequenceResponses
from tests.test_stock import StockFudia, water
from tests.test_vertex_adapter import FakeClient, agent, call_response, prompt, session, text_response


@pytest.fixture(params=["vertex", "openai"])
def make_agent(request: Any, tmp_path: Path) -> Any:
    def make(responses: list[types.GenerateContentResponse]) -> tuple[Any, list[dict[str, Any]]]:
        if request.param == "vertex":
            client = FakeClient(responses)
            return agent(tmp_path, client), client.models.calls
        converted = []
        for index, response in enumerate(responses):
            calls = [SimpleNamespace(type="function_call", name=call.name,
                                     arguments=json.dumps(call.args or {}), call_id=call.id)
                     for call in response.function_calls or []]
            converted.append(SimpleNamespace(id=str(index), output_text=response.text or "",
                                             output=calls, usage=None))
        sequence = SequenceResponses(converted)
        instance = OpenAIToolAgent(
            SimpleNamespace(responses=sequence), "test-model",  # type: ignore[arg-type]
            prompt(tmp_path, "system.md", "SYSTEM"), prompt(tmp_path, "order.md", "ROLE"),
            ORDER_TOOL_SCHEMAS, "order",
        )
        return instance, sequence.calls
    return make


async def test_full_menu_is_sent_whole_with_one_model_call_and_its_images(make_agent: Any) -> None:
    current = session()
    registry = ToolRegistry(CartaFudia(), current, "la carta")
    instance, calls = make_agent([call_response("show_menu", {})])

    reply = await instance.reply(
        current, "la carta", lambda name, args: registry.execute_for("order", name, args))

    assert reply == "🍽️ Esta es nuestra carta:\n\n🍛 Platos:\n- Lomo saltado (S/ 32.50)\n\n¿Qué deseas pedir?"
    assert len(calls) == 1, "no second generation to copy already-rendered text"
    assert [image.url for image in registry.menu.media] == PAGES


@pytest.mark.parametrize("previous_write", [False, True])
async def test_full_menu_never_shortcuts_mixed_or_already_mutated_turns(
    make_agent: Any, previous_write: bool,
) -> None:
    write = call_response("add_item", {"productId": "p1", "quantity": 1})
    show = call_response("show_menu", {})
    if previous_write:
        responses = [write, show, text_response("Agregué el plato. Esta es la carta.")]
    else:
        assert write.candidates and show.candidates
        write.candidates[0].content.parts.extend(show.candidates[0].content.parts)
        responses = [write, text_response("Agregué el plato. Esta es la carta.")]
    instance, calls = make_agent(responses)
    executed = []

    async def handler(name: str, args: dict[str, Any]) -> dict[str, Any]:
        executed.append(name)
        return {"ok": True, "cartaText": "Carta vigente"}

    assert await instance.reply(session(), "agrega uno y muestra la carta", handler) == (
        "Agregué el plato. Esta es la carta.")
    assert executed == ["add_item", "show_menu"]
    assert len(calls) == (3 if previous_write else 2)


async def test_failed_menu_read_keeps_the_model_error_path(make_agent: Any) -> None:
    instance, calls = make_agent([call_response("show_menu", {}), text_response("No pudimos leer la carta.")])

    async def handler(name: str, args: dict[str, Any]) -> dict[str, Any]:
        return {"ok": False, "code": "unavailable"}

    assert await instance.reply(session(), "la carta", handler) == "No pudimos leer la carta."
    assert len(calls) == 2


async def test_recommendations_keep_all_structured_data_but_not_duplicate_carta(make_agent: Any) -> None:
    registry = ToolRegistry(CartaFudia(), session(), "¿qué recomiendas?")
    original = await registry.execute_for("menu", "search_menu", {"query": ""})
    original["items"][0]["description"] = "Pollo con arroz, sin picante"
    instance, calls = make_agent([
        call_response("search_menu", {"query": ""}), text_response("Te recomiendo pollo.")])

    async def handler(name: str, args: dict[str, Any]) -> dict[str, Any]:
        return original

    assert await instance.reply(session(), "algo sin picante", handler) == "Te recomiendo pollo."
    second = calls[1]
    if "contents" in second:
        sent = second["contents"][-1].parts[0].function_response.response["output"]
    else:
        sent = json.loads(second["input"][0]["output"])
    assert "cartaText" not in sent
    assert sent == {key: value for key, value in original.items() if key != "cartaText"}
    assert original["cartaText"], "do not mutate the live tool result or fallback"
    assert len(json.dumps(sent)) < len(json.dumps(original))


@pytest.mark.parametrize("flag", ["unavailable", "noneAvailable"])
def test_sold_out_fallback_keeps_the_full_canonical_menu(flag: str) -> None:
    result = {"ok": True, flag: True, "cartaText": "Carta completa", "items": []}
    assert model_tool_result("search_menu", result) == result


class ChangingStockFudia(StockFudia):
    async def search_menu(self, token: str, query: str = "", product_id: str = "") -> MenuResponse:
        return MenuResponse(items=list(self.products.values()), currencySymbol="S/")

    async def create_order(self, *args: Any, **kwargs: Any) -> Any:
        # Models the authoritative backend race: another table consumed the last unit.
        assert self.products["water"].remaining == 0
        raise FudiaError(409, "insufficient_stock", "El plato se agotó.")


async def test_new_turn_sees_sold_out_stock_even_with_the_same_model_instructions(make_agent: Any) -> None:
    backend = ChangingStockFudia(water("1"))
    current = session()

    async def show() -> str:
        registry = ToolRegistry(TurnScopedFudia(backend), current, "la carta")
        instance, _ = make_agent([call_response("show_menu", {})])
        return await instance.reply(current, "la carta", lambda n, a: registry.execute_for("menu", n, a))

    assert "Agua mineral" in await show()
    backend.products["water"].remaining = Decimal("0")
    backend.products["water"].status = "out"
    assert "Agua mineral" not in await show()
    registry = ToolRegistry(TurnScopedFudia(backend), current, "un agua")
    result = await registry.execute_for("order", "add_item", {"productId": "water", "quantity": 1})
    assert result["code"] == "product_unavailable"
    assert not current.cart


async def test_confirm_still_calls_backend_when_stock_disappears_after_adding() -> None:
    backend = ChangingStockFudia(water("1"))
    current = session()
    first = ToolRegistry(TurnScopedFudia(backend), current, "un agua")
    assert (await first.execute_for("order", "add_item", {"productId": "water", "quantity": 1}))["ok"]
    assert (await first.execute_for("order", "prepare_confirmation", {}))["ok"]
    backend.products["water"].remaining = Decimal("0")
    confirm = ToolRegistry(TurnScopedFudia(backend), current, "sí, confirma")
    result = await confirm.execute_for("order", "confirm_order", {})
    assert result["code"] == "insufficient_stock"
    assert current.cart, "a rejected confirmation must not pretend the order was registered"
    assert current.last_order_id is None


def test_vertex_usage_separates_cache_and_reasoning_without_changing_monthly_totals() -> None:
    response = text_response("listo")
    response.usage_metadata = types.GenerateContentResponseUsageMetadata(
        prompt_token_count=100, cached_content_token_count=60,
        candidates_token_count=10, thoughts_token_count=20,
    )
    with metering() as meter:
        assert _record_usage(response, "menu", "flash", "gemini-test") == (100, 30)
    assert meter.tiers() == [{"tier": "flash", "inputTokens": 100, "outputTokens": 30}]
    assert meter.details() == [{"role": "menu", "tier": "flash", "model": "gemini-test",
                                "uncachedInputTokens": 40, "cachedInputTokens": 60,
                                "textOutputTokens": 10, "reasoningTokens": 20}]


def test_usage_components_are_bounded_and_do_not_escape_the_turn() -> None:
    with metering() as first:
        record_model_usage("router", "lite", "test", 10, 4, cached_input_tokens=50, reasoning_tokens=9)
    with metering() as second:
        record_model_usage("router", "lite", "test", 3, 2)
    assert first.details()[0]["uncachedInputTokens"] == 0
    assert first.details()[0]["cachedInputTokens"] == 10
    assert first.details()[0]["textOutputTokens"] == 0
    assert first.details()[0]["reasoningTokens"] == 4
    assert second.details()[0]["cachedInputTokens"] == 0
    assert second.tiers() == [{"tier": "lite", "inputTokens": 3, "outputTokens": 2}]


def test_openai_output_already_includes_reasoning_and_is_not_counted_twice() -> None:
    response = SimpleNamespace(usage=SimpleNamespace(
        input_tokens=100, output_tokens=30,
        input_tokens_details=SimpleNamespace(cached_tokens=60),
        output_tokens_details=SimpleNamespace(reasoning_tokens=20),
    ))
    with metering() as meter:
        assert record_openai_usage(response, "order", "flash", "test") == (100, 30)
    assert meter.details()[0] == {
        "role": "order", "tier": "flash", "model": "test",
        "uncachedInputTokens": 40, "cachedInputTokens": 60,
        "textOutputTokens": 10, "reasoningTokens": 20,
    }
