"""Guided web reservations. Data and confirmation never depend on the model."""

from __future__ import annotations

import re
import unicodedata
from dataclasses import dataclass
from datetime import date, timedelta
from typing import Any
from uuid import uuid4

from src.domain.models import ConversationSession, ReservationDraft
from src.services.contact_name import full_customer_name
from src.services.contact_phone import contact_phone_prompt, normalize_contact_phone
from src.services.ports import FudiaBackend, FudiaError
from src.services.tooling import EffectJournal

RESERVATION_REVIEW_REPLY = "Revisa los datos de tu reserva y toca **Confirmar reserva** para guardarla."
_RESTART_RESERVATION_RE = re.compile(
    r"^(?:cambiar|nueva|otra|hacer(?:\s+una)?|quiero(?:\s+(?:hacer\s+)?una)?|quiero)?\s*"
    r"(?:reservar(?:\s+una\s+mesa)?|reserva|reservacion)$"
)
_RESTART_RESERVATION_PREFIX_RE = re.compile(
    r"^(?:cambiar|nueva|otra|hacer(?:\s+una)?|quiero(?:\s+(?:hacer\s+)?una)?|quiero)?\s*"
    r"(?:reservar|reserva|reservacion)\b"
)

_MONTHS: dict[str, int] = {
    "enero": 1,
    "ene": 1,
    "febrero": 2,
    "feb": 2,
    "marzo": 3,
    "mar": 3,
    "abril": 4,
    "abr": 4,
    "mayo": 5,
    "may": 5,
    "junio": 6,
    "jun": 6,
    "julio": 7,
    "jul": 7,
    "agosto": 8,
    "ago": 8,
    "septiembre": 9,
    "setiembre": 9,
    "sep": 9,
    "set": 9,
    "octubre": 10,
    "oct": 10,
    "noviembre": 11,
    "nov": 11,
    "diciembre": 12,
    "dic": 12,
}

_WEEKDAYS: dict[str, int] = {
    "lunes": 0,
    "martes": 1,
    "miercoles": 2,
    "jueves": 3,
    "viernes": 4,
    "sabado": 5,
    "domingo": 6,
}

_SPANISH_NUMBERS: dict[str, int] = {
    "un": 1,
    "una": 1,
    "uno": 1,
    "dos": 2,
    "tres": 3,
    "cuatro": 4,
    "cinco": 5,
    "seis": 6,
    "siete": 7,
    "ocho": 8,
    "nueve": 9,
    "diez": 10,
    "once": 11,
    "doce": 12,
    "trece": 13,
    "catorce": 14,
    "quince": 15,
    "dieciseis": 16,
    "diecisiete": 17,
    "dieciocho": 18,
    "diecinueve": 19,
    "veinte": 20,
}

_MONTH_ALT = "|".join(sorted(_MONTHS, key=len, reverse=True))
_WEEKDAY_ALT = "|".join(_WEEKDAYS)
_NUM_WORDS_ALT = "|".join(sorted(_SPANISH_NUMBERS, key=len, reverse=True))
_NUM_TOKEN = rf"(?:\d{{1,4}}|{_NUM_WORDS_ALT})"

_RE_TIME_AMPM = re.compile(
    r"(?<!\d)(?:a\s+las?\s+|las?\s+)?(\d{1,2})(?::(\d{2}))?\s*(a\.?\s*m\.?|p\.?\s*m\.?)(?![a-z0-9])"
)
_RE_TIME_PERIOD = re.compile(
    r"(?<!\d)(?:a\s+las?\s+|las?\s+)?(\d{1,2})(?::(\d{2}))?\s+(?:de|en|por)\s+la\s+"
    r"(manana|tarde|noche|madrugada)\b"
)
_RE_TIME_NOON = re.compile(r"\b(?:al\s+|a\s+las?\s+)?mediodia\b")
_RE_TIME_24H = re.compile(r"(?<!\d)(?<!:)(?:a\s+las?\s+|las?\s+)?(\d{1,2}):(\d{2})(?![:\d])")
_RE_TIME_HOUR_ONLY = re.compile(
    r"(?<!\d)(?:a\s+las?\s+(\d{1,2})\b(?!\s*(?:de\s+(?:" + _MONTH_ALT + r")|:|\.\d))|"
    r"(\d{1,2})\s*(?:horas?|hrs?\.?|h)\b)"
)

_RE_DATE_ISO = re.compile(r"(?<!\d)(\d{4})-(\d{1,2})-(\d{1,2})(?!\d)")
_RE_DATE_SPANISH = re.compile(
    rf"(?<!\d)(\d{{1,2}})\s*(?:de\s+)?({_MONTH_ALT})\b(?:\s*(?:de|del)?\s*(\d{{4}}))?"
)
_RE_DATE_SLASH = re.compile(r"(?<!\d)(\d{1,2})/(\d{1,2})(?:/(\d{2,4}))?(?!\d)")
_RE_DATE_DMY_DASH = re.compile(r"(?<!\d)(\d{1,2})-(\d{1,2})-(\d{4})(?!\d)")
_RE_DATE_DAY_AFTER = re.compile(r"\bpasado\s+manana\b")
_RE_DATE_TODAY = re.compile(r"\b(?:(?:del|el)\s+dia\s+de\s+|dia\s+de\s+)?hoy\b|\besta\s+(?:noche|tarde)\b")
_RE_DATE_TOMORROW = re.compile(r"(?<!\bla\s)\bmanana\b")
_RE_DATE_WEEKDAY = re.compile(
    rf"\b(?:(este|el|para\s+el|proximo|proxima|siguiente)\s+)?({_WEEKDAY_ALT})\b"
)

_RE_GUESTS_DECIMAL = re.compile(
    r"(?<!\d)\d+[.,]\d+\s*(?:personas?|comensales?|invitados?|adultos?|pax)\b"
)
_RE_GUESTS_UNIT = re.compile(
    rf"(?<!\d)(?<!\.)({_NUM_TOKEN})(?!\.\d)\s*(?:personas?|comensales?|invitados?|adultos?|asientos?|sillas?|pax)\b"
)
_RE_GUESTS_PREFIX = re.compile(
    rf"\b(?:mesa\s+para|para|somos|seremos)\s+({_NUM_TOKEN})(?!\.\d)"
    rf"(?!\s*(?:de\s+(?:{_MONTH_ALT})|:|am\b|pm\b|a\.|p\.|horas?|hrs?\.?|h\b|minutos?|mins?\.?))"
    r"(?:\s*(?:personas?|comensales?|invitados?|asientos?|sillas?))?\b"
)

_DURATION_MIN_MINUTES = 15
_DURATION_MAX_MINUTES = 360
_DURATION_HOURS_WORDS = "un|una|uno|dos|tres|cuatro|cinco|seis"
_RE_DURATION_HALF_HOUR = re.compile(r"\b(?:(?:por|durante)\s+)?media\s+hora\b")
_RE_DURATION_HOURS_AND_HALF = re.compile(
    rf"\b(?:(?:por|durante)\s+)?({_NUM_TOKEN})\s*(?:horas?|hrs?\.?|h)\s*(?:y\s+)?medi[ao]\b"
)
_RE_DURATION_HOURS_AND_MINUTES = re.compile(
    rf"\b(?:(?:por|durante)\s+)?({_NUM_TOKEN})\s*(?:horas?|hrs?\.?|h)\s*(?:y\s+)?(\d{{1,3}})\s*(?:minutos?|mins?\.?|m)\b"
)
_RE_DURATION_DECIMAL_HOURS = re.compile(
    r"(?<!\d)(?:(?:por|durante)\s+)?(\d+[.,]\d+)\s*(?:horas?|hrs?\.?|h)\b"
)
_RE_DURATION_MINUTES = re.compile(
    rf"\b(?:(?:por|durante)\s+)?({_NUM_TOKEN})\s*(?:minutos?|mins?\.?)\b"
)
_RE_DURATION_MINUTES_SHORT = re.compile(r"\b(?:por|durante)\s+(\d{1,3})\s*m\b")
_RE_DURATION_MINUTES_SHORT_BARE = re.compile(r"(?<!\d)(\d{1,3})\s*m\b")
_RE_DURATION_PREFIX_HOURS = re.compile(
    rf"\b(?:por|durante)\s+({_NUM_TOKEN})\s*(?:horas?|hrs?\.?|h)\b"
)
_RE_DURATION_WORD_OR_SMALL_HOURS = re.compile(
    rf"(?<!a\s)(?<!la\s)(?<!las\s)\b(?:({_DURATION_HOURS_WORDS})|([1-6]))\s*(?:horas?|hrs?\.?|h)\b"
)
_RE_DURATION_ANY_HOURS = re.compile(
    rf"(?<!a\s)(?<!la\s)(?<!las\s)\b({_NUM_TOKEN})\s*(?:horas?|hrs?\.?|h)\b"
)


@dataclass(frozen=True)
class ParsedReservationSlot:
    date: str | None = None
    date_in_past: str | None = None
    time: str | None = None
    ambiguous_time: bool = False
    guests: int | None = None
    guests_out_of_range: bool = False
    duration_minutes: int | None = None
    duration_out_of_range: bool = False
    ambiguous_duration: bool = False

    @property
    def has_any_valid(self) -> bool:
        return bool(
            self.date or self.time or self.guests is not None or self.duration_minutes is not None
        )


def _fold(text: str) -> str:
    return "".join(
        char for char in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(char)
    )


def _mask(text: str, spans: list[tuple[int, int]]) -> str:
    if not spans:
        return text
    chars = list(text)
    for start, end in spans:
        for index in range(start, end):
            chars[index] = " "
    return "".join(chars)


def _parse_int_token(token: str) -> int | None:
    if token.isdigit():
        return int(token)
    return _SPANISH_NUMBERS.get(token)


def _resolve_day_month(
    day: int, month: int, year_raw: str | None, today: date
) -> tuple[str | None, str | None]:
    if year_raw:
        year = int(year_raw)
        if len(year_raw) == 2:
            year += 2000
        try:
            candidate = date(year, month, day)
        except ValueError:
            return None, None
        return (
            (candidate.isoformat(), None) if candidate >= today else (None, candidate.isoformat())
        )
    try:
        candidate = date(today.year, month, day)
    except ValueError:
        if month == 2 and day == 29:
            try:
                candidate = date(today.year + 1, month, day)
            except ValueError:
                return None, None
            return candidate.isoformat(), None
        return None, None
    if candidate >= today:
        return candidate.isoformat(), None
    if month < today.month:
        try:
            next_year = date(today.year + 1, month, day)
        except ValueError:
            return None, None
        return next_year.isoformat(), None
    return None, candidate.isoformat()


def _extract_time(folded: str) -> tuple[str | None, bool, list[tuple[int, int]]]:
    match = _RE_TIME_AMPM.search(folded)
    if match:
        hour, minute_raw, meridiem = int(match.group(1)), match.group(2), match.group(3)
        minute = int(minute_raw) if minute_raw is not None else 0
        if 1 <= hour <= 12 and 0 <= minute <= 59:
            is_pm = meridiem.startswith("p")
            hour24 = (12 if hour == 12 else hour + 12) if is_pm else (0 if hour == 12 else hour)
            return f"{hour24:02d}:{minute:02d}", False, [match.span()]

    match = _RE_TIME_PERIOD.search(folded)
    if match:
        hour, minute_raw, period = int(match.group(1)), match.group(2), match.group(3)
        minute = int(minute_raw) if minute_raw is not None else 0
        if 1 <= hour <= 12 and 0 <= minute <= 59:
            if period == "tarde":
                hour24 = 12 if hour == 12 else hour + 12
            elif period == "noche":
                hour24 = 0 if hour == 12 else hour + 12
            else:
                hour24 = 0 if hour == 12 else hour
            return f"{hour24:02d}:{minute:02d}", False, [match.span()]

    match = _RE_TIME_NOON.search(folded)
    if match:
        return "12:00", False, [match.span()]

    match = _RE_TIME_24H.search(folded)
    if match:
        hour, minute = int(match.group(1)), int(match.group(2))
        if 0 <= hour <= 23 and 0 <= minute <= 59:
            return f"{hour:02d}:{minute:02d}", False, [match.span()]

    match = _RE_TIME_HOUR_ONLY.search(folded)
    if match:
        hour = int(match.group(1) or match.group(2))
        if 13 <= hour <= 23 or hour in {0, 12}:
            return f"{hour:02d}:00", False, [match.span()]
        if 1 <= hour <= 11:
            return None, True, [match.span()]

    return None, False, []


def _extract_date(
    folded: str, today: date, masked_spans: list[tuple[int, int]]
) -> tuple[str | None, str | None, list[tuple[int, int]]]:
    text = _mask(folded, masked_spans)

    match = _RE_DATE_ISO.search(text)
    if match:
        try:
            selected = date(int(match.group(1)), int(match.group(2)), int(match.group(3)))
        except ValueError:
            return None, None, [match.span()]
        if selected < today:
            return None, selected.isoformat(), [match.span()]
        return selected.isoformat(), None, [match.span()]

    match = _RE_DATE_SPANISH.search(text)
    if match:
        iso, past = _resolve_day_month(
            int(match.group(1)), _MONTHS[match.group(2)], match.group(3), today
        )
        return iso, past, [match.span()]

    match = _RE_DATE_SLASH.search(text)
    if match:
        iso, past = _resolve_day_month(int(match.group(1)), int(match.group(2)), match.group(3), today)
        return iso, past, [match.span()]

    match = _RE_DATE_DMY_DASH.search(text)
    if match:
        iso, past = _resolve_day_month(int(match.group(1)), int(match.group(2)), match.group(3), today)
        return iso, past, [match.span()]

    match = _RE_DATE_DAY_AFTER.search(text)
    if match:
        return (today + timedelta(days=2)).isoformat(), None, [match.span()]

    match = _RE_DATE_TODAY.search(text)
    if match:
        return today.isoformat(), None, [match.span()]

    match = _RE_DATE_TOMORROW.search(text)
    if match:
        return (today + timedelta(days=1)).isoformat(), None, [match.span()]

    match = _RE_DATE_WEEKDAY.search(text)
    if match:
        qualifier, day_name = match.group(1) or "", match.group(2)
        delta = (_WEEKDAYS[day_name] - today.weekday()) % 7
        if delta == 0 and qualifier in {"proximo", "proxima", "siguiente"}:
            delta = 7
        return (today + timedelta(days=delta)).isoformat(), None, [match.span()]

    return None, None, []


def _extract_guests(
    folded: str, masked_spans: list[tuple[int, int]], allow_bare: bool
) -> tuple[int | None, bool]:
    text = _mask(folded, masked_spans)

    if _RE_GUESTS_DECIMAL.search(text):
        return None, True

    for pattern in (_RE_GUESTS_UNIT, _RE_GUESTS_PREFIX):
        match = pattern.search(text)
        if match:
            count = _parse_int_token(match.group(1))
            if count is not None:
                return (count, False) if 1 <= count <= 100 else (None, True)

    if allow_bare and not masked_spans:
        bare = text.strip(" \t\r\n¿?¡!.,")
        if re.fullmatch(r"\d+[.,]\d+", bare):
            return None, True
        count = _parse_int_token(bare)
        if count is not None:
            return (count, False) if 1 <= count <= 100 else (None, True)

    return None, False


def _validate_duration(
    minutes: int, span: tuple[int, int]
) -> tuple[int | None, bool, bool, list[tuple[int, int]]]:
    if _DURATION_MIN_MINUTES <= minutes <= _DURATION_MAX_MINUTES:
        return minutes, False, False, [span]
    return None, True, False, [span]


def _extract_duration(
    folded: str, *, allow_bare: bool
) -> tuple[int | None, bool, bool, list[tuple[int, int]]]:
    match = _RE_DURATION_HOURS_AND_MINUTES.search(folded)
    if match:
        hours = _parse_int_token(match.group(1))
        mins = int(match.group(2))
        if hours is not None:
            return _validate_duration(hours * 60 + mins, match.span())

    match = _RE_DURATION_HOURS_AND_HALF.search(folded)
    if match:
        hours = _parse_int_token(match.group(1))
        if hours is not None:
            return _validate_duration(hours * 60 + 30, match.span())

    match = _RE_DURATION_HALF_HOUR.search(folded)
    if match:
        return 30, False, False, [match.span()]

    match = _RE_DURATION_DECIMAL_HOURS.search(folded)
    if match:
        hours_f = float(match.group(1).replace(",", "."))
        return _validate_duration(round(hours_f * 60), match.span())

    match = _RE_DURATION_MINUTES.search(folded)
    if match:
        parsed_mins = _parse_int_token(match.group(1))
        if parsed_mins is not None:
            return _validate_duration(parsed_mins, match.span())

    match = _RE_DURATION_MINUTES_SHORT.search(folded)
    if match:
        return _validate_duration(int(match.group(1)), match.span())

    if allow_bare:
        match = _RE_DURATION_MINUTES_SHORT_BARE.search(folded)
        if match:
            return _validate_duration(int(match.group(1)), match.span())

    match = _RE_DURATION_PREFIX_HOURS.search(folded)
    if match:
        hours = _parse_int_token(match.group(1))
        if hours is not None:
            return _validate_duration(hours * 60, match.span())

    hours_pattern = _RE_DURATION_ANY_HOURS if allow_bare else _RE_DURATION_WORD_OR_SMALL_HOURS
    match = hours_pattern.search(folded)
    if match:
        raw = match.group(1) if allow_bare else (match.group(1) or match.group(2))
        hours = _parse_int_token(raw)
        if hours is not None:
            return _validate_duration(hours * 60, match.span())

    if allow_bare:
        bare = folded.strip(" \t\r\n¿?¡!.,")
        if re.fullmatch(r"\d+[.,]\d+", bare):
            return None, False, True, []
        value = _parse_int_token(bare)
        if value is not None:
            if _DURATION_MIN_MINUTES <= value <= _DURATION_MAX_MINUTES:
                return value, False, False, []
            if 1 <= value <= 6:
                return None, False, True, []
            return None, True, False, []

    return None, False, False, []


def parse_reservation_slot(
    text: str,
    today: date,
    *,
    allow_bare_guests: bool,
    allow_bare_duration: bool = False,
) -> ParsedReservationSlot:
    folded = _fold(text)
    parsed_duration, duration_out_of_range, ambiguous_duration, duration_spans = _extract_duration(
        folded, allow_bare=allow_bare_duration
    )
    without_duration = _mask(folded, duration_spans)
    parsed_time, ambiguous_time, time_spans = _extract_time(without_duration)
    parsed_date, date_in_past, date_spans = _extract_date(
        folded, today, duration_spans + time_spans
    )
    parsed_guests, guests_out_of_range = _extract_guests(
        folded, duration_spans + time_spans + date_spans, allow_bare_guests
    )
    return ParsedReservationSlot(
        date=parsed_date,
        date_in_past=date_in_past,
        time=parsed_time,
        ambiguous_time=ambiguous_time,
        guests=parsed_guests,
        guests_out_of_range=guests_out_of_range,
        duration_minutes=parsed_duration,
        duration_out_of_range=duration_out_of_range,
        ambiguous_duration=ambiguous_duration,
    )


def reservation_preview(session: ConversationSession | None) -> dict[str, Any] | None:
    draft = session.reservation if session else None
    if not draft or draft.step != "confirm" or not draft.request_id or not draft.availability.get("endDate"):
        return None
    return {
        "confirmationRef": draft.request_id,
        "autoConfirm": bool(draft.options.get("autoConfirm")),
        "details": {
            **{
                key: draft.options.get(key, "")
                for key in (
                    "country",
                    "organizationName",
                    "locationName",
                    "locationAddress",
                    "locationPhone",
                    "timezone",
                    "currencySymbol",
                    "currencyPosition",
                )
            },
            "currencyDecimals": draft.options.get("currencyDecimals", 2),
            "durationMinutes": draft.duration_minutes
            or draft.availability.get("durationMinutes")
            or draft.options["durationMinutes"],
            "customerName": draft.customer_name,
            "customerPhone": draft.customer_phone,
            "date": draft.date,
            "time": draft.time,
            "endDate": draft.availability["endDate"],
            "endTime": draft.availability["endTime"],
            "guests": draft.guests,
            "notes": draft.notes,
            "depositAmount": draft.options["depositAmount"],
            "toleranceMinutes": draft.options["toleranceMinutes"],
        },
    }


def normalized(text: str) -> str:
    return " ".join(
        "".join(
            char for char in unicodedata.normalize("NFKD", text.lower()) if not unicodedata.combining(char)
        )
        .strip("¿?¡!.")
        .split()
    )


def reservation_receipt(receipt: dict[str, Any]) -> str:
    tolerance = receipt.get("toleranceMinutes")
    tolerance_notice = (
        f" Tolerancia {tolerance} min o su reserva se cancelará automáticamente."
        if tolerance is not None
        else ""
    )
    if receipt.get("status") == "confirmed":
        return (
            "¡Tu reserva se realizó con éxito! "
            f"Está confirmada y te esperamos en el local.{tolerance_notice}"
        )
    if receipt.get("tableName"):
        return (
            "¡Tu reserva se realizó con éxito! "
            f"Recibimos tu reserva y el equipo del local debe confirmarla.{tolerance_notice}"
        )
    return (
        "¡Tu reserva se realizó con éxito! Registramos tu solicitud de reserva a nombre de "
        f"{receipt['customerName']} "
        f"para el {receipt['date']} a las {receipt['time']}, {receipt['guests']} personas.\n\n"
        "Estado: Pendiente. El equipo del local debe confirmar la disponibilidad y asignar la mesa. "
        f"Puedes comunicarte con el local para consultar la confirmación.{tolerance_notice}"
    )


_WEEKDAY_NAMES = (
    "lunes",
    "martes",
    "miércoles",
    "jueves",
    "viernes",
    "sábado",
    "domingo",
)
_MONTH_NAMES = (
    "enero",
    "febrero",
    "marzo",
    "abril",
    "mayo",
    "junio",
    "julio",
    "agosto",
    "septiembre",
    "octubre",
    "noviembre",
    "diciembre",
)


def _format_people(count: int) -> str:
    return "1 persona" if count == 1 else f"{count} personas"


def _format_date_es(iso_date: str, reference: date | None = None) -> str:
    try:
        parsed = date.fromisoformat(iso_date)
    except ValueError:
        return iso_date
    label = f"{_WEEKDAY_NAMES[parsed.weekday()]} {parsed.day} de {_MONTH_NAMES[parsed.month - 1]}"
    if reference is not None and parsed.year != reference.year:
        return f"{label} de {parsed.year}"
    return label


def _format_time_es(hhmm: str) -> str:
    try:
        hour_s, minute_s = hhmm.split(":", 1)
        hour, minute = int(hour_s), int(minute_s)
    except ValueError:
        return hhmm
    if not (0 <= hour <= 23 and 0 <= minute <= 59):
        return hhmm
    period = "am" if hour < 12 else "pm"
    hour12 = 12 if hour % 12 == 0 else hour % 12
    return f"{hour12}:{minute:02d} {period}"


def _format_duration_es(minutes: int) -> str:
    hours, rem = divmod(minutes, 60)
    if hours == 0:
        return f"{rem} minutos"
    hour_label = "1 hora" if hours == 1 else f"{hours} horas"
    if rem == 0:
        return hour_label
    return f"{hour_label} y {rem} minutos"


def _retry_slot(draft: ReservationDraft) -> None:
    draft.availability = {}
    draft.request_id = ""
    draft.step = "date"


def _is_retrying_slot(draft: ReservationDraft) -> bool:
    return (
        draft.step == "date"
        and bool(draft.date and draft.time and draft.guests and draft.duration_minutes)
        and not draft.availability
    )


class WebReservations:
    def __init__(self, backend: FudiaBackend) -> None:
        self.backend = backend

    async def handle(
        self,
        session: ConversationSession,
        text: str,
        journal: EffectJournal,
    ) -> str | None:
        if session.provider != "FUDIA_WEB" or not session.qr_token:
            return None
        value = normalized(text)
        draft = session.reservation
        if value == "cancelar reserva":
            if draft is None:
                return (
                    "No tienes una solicitud de reserva en curso. "
                    "Para cancelar una ya enviada, comunícate con el local."
                )
            session.reservation = None
            reply = "Descarté los datos de la solicitud. Tus pedidos se conservan."
            await journal.local_effect("reservation", {"reply": reply})
            return reply
        restart_command = bool(_RESTART_RESERVATION_RE.fullmatch(value))
        restart_with_slot = (
            draft is not None
            and draft.step != "notes"
            and bool(_RESTART_RESERVATION_PREFIX_RE.match(value))
        )
        restart = draft is not None and (restart_command or restart_with_slot)
        if draft is None or restart:
            if not restart and not re.search(r"\b(reservar|reservas?|reservacion(?:es)?)\b", value):
                return None
            try:
                options = await self.backend.get_reservation_options(session.qr_token)
            except FudiaError as exc:
                return exc.message
            draft = ReservationDraft(options=options)
            session.reservation = draft
            if session.mode == "delivery" and not session.cart and not session.last_order_id:
                session.delivery.fulfillment = None
            if value != "cambiar reserva":
                today = date.fromisoformat(options["currentDate"])
                parsed = parse_reservation_slot(text, today, allow_bare_guests=False)
                if (
                    parsed.has_any_valid
                    or parsed.date_in_past
                    or parsed.guests_out_of_range
                    or parsed.duration_out_of_range
                    or parsed.ambiguous_duration
                ):
                    return await self._advance_slot(
                        session, session.qr_token, draft, parsed, today, journal
                    )
            reply = (
                "¡Claro! Indícame la nueva fecha, hora, cantidad de personas y cuánto tiempo deseas reservar "
                "(por ejemplo: hoy a las 8:00 pm para 2 personas por 2 horas)."
                if value == "cambiar reserva"
                else "¡Claro! Indícame la fecha, hora, cantidad de personas y cuánto tiempo deseas reservar "
                "(por ejemplo: hoy a las 8:00 pm para 2 personas por 2 horas)."
            )
        elif draft.step in {"date", "time", "guests", "duration"}:
            today = date.fromisoformat(draft.options["currentDate"])
            retrying = _is_retrying_slot(draft)
            parsed = parse_reservation_slot(
                text,
                today,
                allow_bare_guests=(draft.step == "guests" or retrying),
                allow_bare_duration=(draft.step == "duration"),
            )
            return await self._advance_slot(
                session, session.qr_token, draft, parsed, today, journal, retrying=retrying
            )
        elif draft.step == "name":
            if not full_customer_name(text.strip()):
                return "Escribe los nombres y apellidos de quien reserva (hasta 160 caracteres)."
            draft.customer_name, draft.step = text.strip(), "phone"
            reply = self._phone_or_notes(session, draft)
        elif draft.step == "phone":
            country = self._country_code(session, draft)
            phone = normalize_contact_phone(text, country)
            if not phone:
                return contact_phone_prompt(country, invalid=True)
            draft.customer_phone, draft.step = phone, "notes"
            reply = "¿Deseas agregar alguna indicación para el local? Escribe tus notas o Sin notas."
        elif draft.step == "notes":
            if len(text.strip()) > 500:
                return "Las notas admiten hasta 500 caracteres. Puedes escribir Sin notas."
            draft.notes = "" if value == "sin notas" else text.strip()
            draft.step, draft.request_id = "confirm", uuid4().hex
            reply = RESERVATION_REVIEW_REPLY
        else:
            if value != "confirmar reserva":
                return RESERVATION_REVIEW_REPLY
            payload = {
                "conversationId": session.conversation_id,
                "requestId": draft.request_id,
                "customerName": draft.customer_name,
                "customerPhone": draft.customer_phone,
                "date": draft.date,
                "time": draft.time,
                "guests": draft.guests,
                "durationMinutes": draft.duration_minutes or draft.options["durationMinutes"],
                "notes": draft.notes,
                "expectedDepositAmount": draft.options["depositAmount"],
                "expectedToleranceMinutes": draft.options["toleranceMinutes"],
                "expectedAutoConfirm": bool(draft.options.get("autoConfirm", False)),
            }
            await journal.before_effect(
                "create_reservation",
                draft.request_id,
                {
                    "token": session.qr_token,
                    "conversationId": session.conversation_id,
                    "reservation": payload,
                },
            )
            try:
                receipt = await self.backend.create_reservation(session.qr_token, payload)
            except FudiaError as exc:
                if exc.status_code >= 500:
                    raise
                await journal.effect_failed(exc.code, True)
                if exc.code == "reservation_policy_changed":
                    draft.options = await self.backend.get_reservation_options(session.qr_token)
                    draft.request_id = uuid4().hex
                    reply = exc.message + "\n\n" + RESERVATION_REVIEW_REPLY
                elif exc.code in {"reservation_unavailable", "reservation_conflict"}:
                    _retry_slot(draft)
                    reply = (
                        "Para esa hora las mesas están ocupadas. No se registró la reserva. "
                        "¿Deseas probar con otra fecha u hora?"
                    )
                else:
                    session.reservation = None
                    reply = exc.message + " Escribe Reservar para revisar los datos y volver a intentarlo."
                await journal.local_effect("reservation", {"reply": reply})
                return reply
            session.reservation = None
            await journal.after_effect(receipt)
            return reservation_receipt(receipt)
        await journal.local_effect("reservation", {"reply": reply})
        return reply

    async def _advance_slot(
        self,
        session: ConversationSession,
        qr_token: str,
        draft: ReservationDraft,
        parsed: ParsedReservationSlot,
        today: date,
        journal: EffectJournal,
        *,
        retrying: bool = False,
    ) -> str:
        if (
            retrying
            and parsed.date
            and not parsed.time
            and parsed.guests is None
            and parsed.duration_minutes is None
        ):
            draft.time = ""
            draft.guests = 0
        if parsed.date:
            draft.date = parsed.date
        if parsed.time:
            draft.time = parsed.time
        if parsed.guests is not None:
            draft.guests = parsed.guests
        if parsed.duration_minutes is not None:
            draft.duration_minutes = parsed.duration_minutes

        if parsed.date_in_past:
            draft.date = ""
            draft.step = "date"
            reply = (
                f"La fecha {_format_date_es(parsed.date_in_past, today)} ya pasó "
                f"(hoy es {_format_date_es(today.isoformat(), today)}). "
                "Escribe una fecha válida desde hoy (por ejemplo: hoy, mañana o 15 de diciembre)."
            )
            await journal.local_effect("reservation", {"reply": reply})
            return reply

        if parsed.guests_out_of_range:
            draft.guests = 0
            draft.step = "guests"
            reply = "Indica una cantidad válida de personas (entre 1 y 100)."
            await journal.local_effect("reservation", {"reply": reply})
            return reply

        if parsed.duration_out_of_range:
            draft.duration_minutes = 0
            draft.step = "duration"
            reply = (
                "Indica una duración válida entre 15 minutos y 6 horas "
                "(por ejemplo: 1 hora, 90 minutos o 2 horas)."
            )
            await journal.local_effect("reservation", {"reply": reply})
            return reply

        if parsed.ambiguous_duration and parsed.duration_minutes is None:
            draft.duration_minutes = 0
            draft.step = "duration"
            reply = "Indica si son horas o minutos (por ejemplo: 2 horas o 90 minutos)."
            await journal.local_effect("reservation", {"reply": reply})
            return reply

        if parsed.ambiguous_time and not parsed.time:
            draft.time = ""
            draft.step = "time"
            reply = "Indica una hora válida especificando AM o PM (por ejemplo: 8:00 pm o 20:00)."
            await journal.local_effect("reservation", {"reply": reply})
            return reply

        if not parsed.has_any_valid:
            if retrying:
                return (
                    "Indícame otra fecha, hora, cantidad de personas o duración "
                    "(por ejemplo: 9:00 pm, mañana a las 8:00 pm o 2 horas)."
                )
            if draft.step == "date":
                return (
                    "Escribe una fecha válida desde hoy "
                    "(por ejemplo: hoy, mañana, 15 de diciembre o AAAA-MM-DD)."
                )
            if draft.step == "time":
                return "Escribe una hora válida (por ejemplo: 8:00 pm o 19:30)."
            if draft.step == "duration":
                return (
                    "Indica cuánto tiempo deseas reservar la mesa en minutos u horas "
                    "(por ejemplo: 1 hora, 90 minutos o 2 horas)."
                )
            return "Indica cuántas personas vendrán (un número entre 1 y 100)."

        if not draft.date:
            draft.step = "date"
            if draft.time and draft.guests:
                reply = (
                    f"Anoté a las {_format_time_es(draft.time)} para {_format_people(draft.guests)}. "
                    "¿Para qué fecha deseas la reserva? (Por ejemplo: hoy, mañana o 15 de diciembre)."
                )
            elif draft.time:
                reply = (
                    f"Anoté a las {_format_time_es(draft.time)}. "
                    "Indícame la fecha y la cantidad de personas (por ejemplo: mañana para 2 personas)."
                )
            elif draft.guests:
                reply = (
                    f"Anoté para {_format_people(draft.guests)}. "
                    "Indícame la fecha y la hora (por ejemplo: hoy a las 8:00 pm)."
                )
            else:
                reply = (
                    f"Anoté una duración de {_format_duration_es(draft.duration_minutes)}. "
                    "Indícame la fecha, hora y cantidad de personas "
                    "(por ejemplo: hoy a las 8:00 pm para 2 personas)."
                )
            await journal.local_effect("reservation", {"reply": reply})
            return reply

        if not draft.time:
            draft.step = "time"
            date_label = _format_date_es(draft.date, today)
            if draft.guests:
                reply = (
                    f"¿A qué hora el {date_label} para {_format_people(draft.guests)}? "
                    "(Por ejemplo: 8:00 pm o 19:30)."
                )
            else:
                reply = (
                    f"Perfecto, para el {date_label}. Indícame la hora y la cantidad de personas "
                    "(por ejemplo: 8:00 pm para 2 personas)."
                )
            await journal.local_effect("reservation", {"reply": reply})
            return reply

        if not draft.guests:
            draft.step = "guests"
            date_label = _format_date_es(draft.date, today)
            reply = f"¿Para cuántas personas el {date_label} a las {_format_time_es(draft.time)}?"
            await journal.local_effect("reservation", {"reply": reply})
            return reply

        if not draft.duration_minutes:
            draft.step = "duration"
            date_label = _format_date_es(draft.date, today)
            reply = (
                f"¿Por cuánto tiempo deseas reservar la mesa el {date_label} "
                f"a las {_format_time_es(draft.time)} para {_format_people(draft.guests)}? "
                "(Por ejemplo: 1 hora, 90 minutos o 2 horas)."
            )
            await journal.local_effect("reservation", {"reply": reply})
            return reply

        try:
            availability = await self.backend.get_reservation_availability(
                qr_token,
                {
                    "date": draft.date,
                    "time": draft.time,
                    "guests": draft.guests,
                    "durationMinutes": draft.duration_minutes,
                },
            )
        except FudiaError as exc:
            if exc.code == "invalid_reservation_guests":
                draft.guests = 0
                draft.step = "guests"
                reply = "Indica una cantidad válida de personas (entre 1 y 100)."
                await journal.local_effect("reservation", {"reply": reply})
                return reply
            if exc.code == "invalid_reservation_duration":
                draft.duration_minutes = 0
                draft.step = "duration"
                reply = (
                    "Indica una duración válida entre 15 minutos y 6 horas "
                    "(por ejemplo: 1 hora, 90 minutos o 2 horas)."
                )
                await journal.local_effect("reservation", {"reply": reply})
                return reply
            if exc.code == "invalid_reservation_date":
                if draft.date == today.isoformat():
                    bad_time = draft.time
                    draft.time = ""
                    draft.step = "time"
                    reply = (
                        f"La hora {_format_time_es(bad_time)} ya pasó para hoy "
                        f"({_format_date_es(draft.date, today)}). "
                        "¿A qué otra hora o fecha deseas reservar? "
                        "(Por ejemplo: 8:00 pm o mañana a las 7:30 pm)."
                    )
                else:
                    draft.date = ""
                    draft.time = ""
                    draft.step = "date"
                    reply = (
                        "La fecha y hora elegidas ya pasaron. "
                        "¿Para qué fecha y hora deseas reservar? "
                        "(Por ejemplo: hoy a las 8:00 pm o mañana a las 7:30 pm)."
                    )
                await journal.local_effect("reservation", {"reply": reply})
                return reply
            return exc.message + " Inténtalo nuevamente."

        if not availability["available"]:
            _retry_slot(draft)
            reply = "Para esa hora las mesas están ocupadas. ¿Deseas probar con otra fecha u hora?"
            await journal.local_effect("reservation", {"reply": reply})
            return reply

        draft.availability = availability
        if draft.customer_name and draft.customer_phone:
            draft.step, draft.request_id = "confirm", uuid4().hex
            reply = RESERVATION_REVIEW_REPLY
            await journal.local_effect("reservation", {"reply": reply})
            return reply

        draft.step = "name"
        if full_customer_name(session.delivery.customer_name):
            draft.customer_name, draft.step = session.delivery.customer_name, "phone"
        slot_summary = (
            f"Hay disponibilidad para el {_format_date_es(draft.date, today)} "
            f"a las {_format_time_es(draft.time)} ({_format_people(draft.guests)}, "
            f"{_format_duration_es(draft.duration_minutes)}). "
        )
        if draft.step == "phone":
            reply = slot_summary + self._phone_or_notes(session, draft)
        else:
            reply = slot_summary + "¿Cuáles son los nombres y apellidos de quien reserva?"
        await journal.local_effect("reservation", {"reply": reply})
        return reply

    @staticmethod
    def _country_code(session: ConversationSession, draft: ReservationDraft) -> str:
        return session.country_code or str(draft.options.get("country") or "")

    @classmethod
    def _phone_or_notes(cls, session: ConversationSession, draft: ReservationDraft) -> str:
        if session.contact_phone:
            draft.customer_phone, draft.step = session.contact_phone, "notes"
            return "¿Deseas agregar alguna indicación para el local? Escribe tus notas o Sin notas."
        return contact_phone_prompt(cls._country_code(session, draft))
