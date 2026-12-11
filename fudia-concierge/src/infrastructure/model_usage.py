"""Provider-neutral token breakdown; monthly API totals remain unchanged."""

from __future__ import annotations

from src.metrics import MODEL_TOKEN_COMPONENTS, MODEL_TOKENS
from src.services.usage_meter import record_tokens


def record_model_usage(
    role: str, tier: str, model: str, input_tokens: int, output_tokens: int, *,
    cached_input_tokens: int = 0, reasoning_tokens: int = 0,
) -> tuple[int, int]:
    used_in, used_out = max(0, input_tokens), max(0, output_tokens)
    cached = min(used_in, max(0, cached_input_tokens))
    reasoning = min(used_out, max(0, reasoning_tokens))
    MODEL_TOKENS.labels(role=role, tier=tier, direction="input").inc(used_in)
    MODEL_TOKENS.labels(role=role, tier=tier, direction="output").inc(used_out)
    for component, value in {
        "uncached_input": used_in - cached, "cached_input": cached,
        "text_output": used_out - reasoning, "reasoning": reasoning,
    }.items():
        MODEL_TOKEN_COMPONENTS.labels(role=role, tier=tier, component=component).inc(value)
    record_tokens(tier, used_in, used_out, role=role, model=model,
                  cached_input_tokens=cached, reasoning_tokens=reasoning)
    return used_in, used_out
