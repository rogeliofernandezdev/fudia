"""Presentation of live tool results, never a cache of catalog/business data."""

from __future__ import annotations

from typing import Any


def direct_tool_reply(name: str, result: dict[str, Any]) -> str:
    """Only an explicit full-carta tool may finish a read-only model turn."""
    if name != "show_menu" or result.get("ok") is not True:
        return ""
    text = result.get("cartaText")
    if not isinstance(text, str) or not text:
        return ""
    if result.get("noneAvailable") is True:
        return f"{text}\n\nSi necesitas ayuda, puedo avisar al personal del local."
    return f"🍽️ Esta es nuestra carta:\n\n{text}\n\n¿Qué deseas pedir?"


def model_tool_result(name: str, result: dict[str, Any]) -> dict[str, Any]:
    """A successful search keeps all structured data; avoid its duplicate text.

    Missing/sold-out results keep the canonical carta for the existing fallback.
    No result is stored or shared with another turn, conversation or restaurant.
    """
    if (name == "search_menu" and result.get("ok") is True
            and not result.get("unavailable") and not result.get("noneAvailable")):
        return {key: value for key, value in result.items() if key != "cartaText"}
    return result
