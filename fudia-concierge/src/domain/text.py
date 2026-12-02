"""Texto legible de las descripciones que el admin guarda con su editor enriquecido."""

from __future__ import annotations

import html
import re

_BREAKS = re.compile(r"<\s*(br|/p|/li|/div|/h\d)\s*/?>", re.IGNORECASE)
_TAGS = re.compile(r"<[^>]*>")
_SPACES = re.compile(r"\s+")


def plain_text(value: str | None) -> str:
    """«<p>Sopa con arrocillo</p>» → «Sopa con arrocillo».

    Quita etiquetas, decodifica entidades y une espacios, igual que
    `plainText` de foods-admin-web. El modelo y el chat solo ven texto.
    """
    if not value:
        return ""
    text = _TAGS.sub("", _BREAKS.sub(" ", value))
    return _SPACES.sub(" ", html.unescape(text)).strip()
