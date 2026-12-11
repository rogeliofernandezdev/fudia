"""Per-turn token metering for the monthly Concierge usage.

Prometheus keeps low-cardinality totals by role and tier; the per-company
figures are persisted by foods-backend. Model adapters record into the meter of
the turn being processed through a ContextVar, so neither the agents nor the
tools carry it as a parameter, and no company, conversation or phone ever
becomes a metric label.
"""

from __future__ import annotations

from collections.abc import Iterator
from contextlib import contextmanager
from contextvars import ContextVar
from typing import Any


class TokenMeter:
    def __init__(self) -> None:
        self._tiers: dict[str, list[int]] = {}
        self._details: dict[tuple[str, str, str], dict[str, int]] = {}
        self.qr_token = ""
        self.conversation_id = ""

    def add(
        self, tier: str, input_tokens: int, output_tokens: int, *,
        role: str = "", model: str = "", cached_input_tokens: int = 0, reasoning_tokens: int = 0,
    ) -> None:
        totals = self._tiers.setdefault(tier, [0, 0])
        totals[0] += max(0, int(input_tokens))
        totals[1] += max(0, int(output_tokens))
        if role:
            detail = self._details.setdefault((role, tier, model), {
                "uncachedInputTokens": 0, "cachedInputTokens": 0,
                "textOutputTokens": 0, "reasoningTokens": 0,
            })
            cached = min(max(0, cached_input_tokens), max(0, input_tokens))
            reasoning = min(max(0, reasoning_tokens), max(0, output_tokens))
            detail["uncachedInputTokens"] += max(0, input_tokens) - cached
            detail["cachedInputTokens"] += cached
            detail["textOutputTokens"] += max(0, output_tokens) - reasoning
            detail["reasoningTokens"] += reasoning

    def details(self) -> list[dict[str, Any]]:
        return [
            {"role": role, "tier": tier, "model": model, **tokens}
            for (role, tier, model), tokens in sorted(self._details.items())
        ]

    def bind(self, qr_token: str | None, conversation_id: str) -> None:
        """The conversation the turn's tokens belong to."""
        self.qr_token = qr_token or ""
        self.conversation_id = conversation_id

    def tiers(self) -> list[dict[str, Any]]:
        return [
            {"tier": tier, "inputTokens": used[0], "outputTokens": used[1]}
            for tier, used in sorted(self._tiers.items())
            if used[0] or used[1]
        ]


_CURRENT: ContextVar[TokenMeter | None] = ContextVar(
    "concierge_token_meter", default=None
)


def record_tokens(
    tier: str, input_tokens: int, output_tokens: int, *, role: str = "", model: str = "",
    cached_input_tokens: int = 0, reasoning_tokens: int = 0,
) -> None:
    meter = _CURRENT.get()
    if meter is not None and (input_tokens or output_tokens):
        meter.add(tier, input_tokens, output_tokens, role=role, model=model,
                  cached_input_tokens=cached_input_tokens, reasoning_tokens=reasoning_tokens)


def current_meter() -> TokenMeter | None:
    return _CURRENT.get()


@contextmanager
def metering() -> Iterator[TokenMeter]:
    """Meter the model calls made while the block runs, including tasks it
    creates (they copy the context and share this meter)."""
    meter = TokenMeter()
    token = _CURRENT.set(meter)
    try:
        yield meter
    finally:
        _CURRENT.reset(token)
