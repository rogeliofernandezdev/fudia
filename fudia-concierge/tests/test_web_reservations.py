from __future__ import annotations

import json
from datetime import UTC, datetime, timedelta
from typing import Any

import httpx
import pytest

from src.infrastructure.fudia_client import FudiaClient
from src.infrastructure.state_store import MemoryConversationStore
from src.services.concierge_service import ConciergeService
from src.services.ports import FudiaError
from src.services.reservations import reservation_preview
from tests.test_concierge_service import FakeFudia
from tests.test_web_chat import QR, NoModel, message


class ReservationBackend(FakeFudia):
    def __init__(self) -> None:
        super().__init__()
        self.options_calls = 0
        self.reservation_calls: list[dict[str, Any]] = []
        self.receipts: dict[str, dict[str, Any]] = {}
        self.deposit = "25.00"
        self.fail_after_create = False
        self.disabled = False
        self.auto_confirm = False
        self.available = True
        self.availability_calls: list[dict[str, Any]] = []

    async def get_reservation_options(self, token: str) -> dict[str, Any]:
        assert token == QR
        self.options_calls += 1
        if self.disabled:
            raise FudiaError(
                403, "online_reservations_disabled", "Este local no recibe reservas por el chat."
            )
        return {
            "locationName": "Local de prueba",
            "country": "PE",
            "organizationName": "Restaurante de prueba",
            "locationAddress": "Av. de prueba 123",
            "locationPhone": "51999999999",
            "autoConfirm": self.auto_confirm,
            "durationMinutes": 90,
            "timezone": "America/Lima",
            "currentDate": datetime.now(UTC).date().isoformat(),
            "currencySymbol": "S/",
            "currencyDecimals": 2,
            "currencyPosition": "before",
            "depositAmount": self.deposit,
            "toleranceMinutes": 15,
        }

    async def create_reservation(self, token: str, reservation: dict[str, Any]) -> dict[str, Any]:
        assert token == QR
        self.reservation_calls.append(reservation)
        key = reservation["requestId"]
        if key in self.receipts:
            return self.receipts[key]
        if (
            reservation["expectedDepositAmount"] != self.deposit
            or reservation["expectedAutoConfirm"] != self.auto_confirm
        ):
            raise FudiaError(
                409, "reservation_policy_changed", "La garantía cambió. Revisa y vuelve a confirmar."
            )
        if not self.available:
            raise FudiaError(409, "reservation_unavailable", "Ese horario ya no está disponible.")
        duration = int(reservation.get("durationMinutes") or 90)
        start = datetime.fromisoformat(reservation["date"] + "T" + reservation["time"])
        end = start + timedelta(minutes=duration)
        receipt = {
            **{name: reservation[name] for name in ("customerName", "date", "time", "guests")},
            "status": "confirmed" if self.auto_confirm else "pending",
            "depositAmount": self.deposit,
            "toleranceMinutes": 15,
            "country": "PE",
            "organizationName": "Restaurante de prueba",
            "locationName": "Local de prueba",
            "locationAddress": "Av. de prueba 123",
            "locationPhone": "51999999999",
            "customerPhone": reservation["customerPhone"],
            "endDate": end.strftime("%Y-%m-%d"),
            "endTime": end.strftime("%H:%M"),
            "durationMinutes": duration,
            "tableName": "Mesa 1",
            "tableZone": "Terraza",
            "notes": reservation["notes"],
            "timezone": "America/Lima",
            "currencySymbol": "S/",
            "currencyDecimals": 2,
            "currencyPosition": "before",
            "depositStatus": "pending",
        }
        self.receipts[key] = receipt
        if self.fail_after_create:
            self.fail_after_create = False
            raise FudiaError(503, "fudia_unreachable", "No pudimos comunicarnos con Fudia.")
        return receipt

    async def get_reservation_availability(self, token: str, slot: dict[str, Any]) -> dict[str, Any]:
        assert token == QR
        self.availability_calls.append(slot)
        duration = int(slot.get("durationMinutes") or 90)
        end = datetime.fromisoformat(slot["date"] + "T" + slot["time"]) + timedelta(minutes=duration)
        return {
            "available": self.available,
            "durationMinutes": duration,
            "endDate": end.strftime("%Y-%m-%d"),
            "endTime": end.strftime("%H:%M"),
        }


async def prepared(
    auto_confirm: bool = False,
    *, guests: int = 4, duration: str = "90 minutos",
) -> tuple[ConciergeService, MemoryConversationStore, ReservationBackend]:
    store, backend = MemoryConversationStore(), ReservationBackend()
    service = ConciergeService(store, backend, NoModel())
    backend.auto_confirm = auto_confirm
    await service.process_inbound(message("start", "FUDIA:" + QR))
    future = (datetime.now(UTC) + timedelta(days=2)).date().isoformat()
    steps = (
        "Quiero reservar una mesa",
        future,
        "19:30",
        str(guests),
        duration,
        "Ana Pérez",
        "987654321",
        "Sin notas",
    )
    for index, text in enumerate(steps):
        result = await service.process_inbound(message(f"data-{index}", text))
    assert "Confirmar reserva" in result.reply
    return service, store, backend


async def test_reservation_requires_its_own_explicit_confirmation_and_creates_once() -> None:
    service, store, backend = await prepared()
    assert backend.options_calls == 1 and not backend.reservation_calls
    session = await store.get("browser-session", "web-route")
    assert session and session.reservation and not session.profile_phone
    assert session.reservation.customer_phone == "51987654321"
    assert not session.contact_phone  # Typed contact never becomes an authenticated identity.
    for text in ("sí", "Confirmar pedido", "confirmar reserva y cambia a 5 personas"):
        result = await service.process_inbound(message(text, text))
        assert "Confirmar reserva" in result.reply and not backend.reservation_calls
    confirm = message("confirm-reservation", "Confirmar reserva")
    result = await service.process_inbound(confirm)
    again = await service.process_inbound(confirm)
    assert result.reply == again.reply
    assert "se realizó con éxito" in result.reply
    assert "Tolerancia 15 min o su reserva se cancelará automáticamente." in result.reply
    assert "debe confirmarla" in result.reply
    assert len(backend.availability_calls) == 1
    assert len(backend.receipts) == len(backend.reservation_calls) == 1
    assert not backend.order_calls
    session = await store.get("browser-session", "web-route")
    assert session and session.reservation is None


async def test_recovery_reuses_request_after_backend_committed_without_a_response() -> None:
    service, store, backend = await prepared()
    backend.fail_after_create = True
    confirm = message("uncertain", "Confirmar reserva")
    with pytest.raises(FudiaError):
        await service.process_inbound(confirm)
    result = await service.process_inbound(confirm)
    assert "debe confirmarla" in result.reply
    assert len(backend.receipts) == 1
    assert backend.reservation_calls[0] == backend.reservation_calls[1]
    session = await store.get("browser-session", "web-route")
    assert session and session.reservation is None


async def test_policy_change_is_shown_and_requires_a_new_confirmation() -> None:
    service, store, backend = await prepared()
    backend.deposit = "40.00"
    result = await service.process_inbound(message("changed", "Confirmar reserva"))
    preview = reservation_preview(await store.get("browser-session", "web-route"))
    assert preview and preview["details"]["depositAmount"] == "40.00" and not backend.receipts
    result = await service.process_inbound(message("accept-changed", "Confirmar reserva"))
    assert "debe confirmarla" in result.reply and len(backend.receipts) == 1
    assert backend.reservation_calls[0]["requestId"] != backend.reservation_calls[1]["requestId"]


async def test_cancel_discards_only_draft_and_preserves_cart() -> None:
    service, store, backend = await prepared()
    from tests.test_web_chat import add_item

    await service.process_inbound(add_item("cart"))
    await service.process_inbound(message("cancel", "Cancelar reserva"))
    session = await store.get("browser-session", "web-route")
    assert session and session.reservation is None and session.cart
    assert not backend.reservation_calls


async def test_invalid_values_do_not_advance_and_options_are_loaded_only_once() -> None:
    store, backend = MemoryConversationStore(), ReservationBackend()
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(message("start", "FUDIA:" + QR))
    await service.process_inbound(message("reserve", "Reservar"))
    for value in ("2020-01-01", "2027-02-30", "20270101", "nunca"):
        result = await service.process_inbound(message(value, value))
        assert "fecha válida" in result.reply
    future = (datetime.now(UTC) + timedelta(days=2)).date().isoformat()
    await service.process_inbound(message("date", future))
    for value in ("25:00", "19:30:00", "1930"):
        assert "hora válida" in (await service.process_inbound(message(value, value))).reply
    await service.process_inbound(message("time", "19:30"))
    for value in ("0", "101", "2.5", "muchos"):
        assert "entre 1 y 100" in (await service.process_inbound(message(value, value))).reply
    assert backend.options_calls == 1


async def test_disabled_reservations_have_an_explicit_error_without_a_draft() -> None:
    store, backend = MemoryConversationStore(), ReservationBackend()
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(message("start", "FUDIA:" + QR))
    backend.disabled = True
    result = await service.process_inbound(message("reserve", "Reservar"))
    assert "no recibe reservas" in result.reply
    session = await store.get("browser-session", "web-route")
    assert session and session.reservation is None


async def test_client_signs_reservations_and_retries_with_the_same_body() -> None:
    calls: list[httpx.Request] = []

    def respond(request: httpx.Request) -> httpx.Response:
        calls.append(request)
        assert request.headers.get("X-Fudia-Signature")
        assert not request.headers.get("X-Fudia-Concierge-Key")
        return httpx.Response(503 if len(calls) == 1 else 200, json={"status": "pending"})

    async with httpx.AsyncClient(transport=httpx.MockTransport(respond)) as http:
        client = FudiaClient("https://backend.test", "private-key", http)
        await client.create_reservation(QR, {"requestId": "stable", "customerPhone": "51987654321"})
    assert len(calls) == 2 and calls[0].content == calls[1].content
    assert calls[0].headers["X-Fudia-Nonce"] != calls[1].headers["X-Fudia-Nonce"]
    assert json.loads(calls[0].content)["requestId"] == "stable"


async def test_automatic_confirmation_is_communicated_and_recovered() -> None:
    service, _, backend = await prepared(auto_confirm=True)
    backend.fail_after_create = True
    confirm = message("automatic", "Confirmar reserva")
    with pytest.raises(FudiaError):
        await service.process_inbound(confirm)
    record = await service.process_inbound(confirm)
    assert "se realizó con éxito" in record.reply
    assert "Está confirmada" in record.reply and "debe confirmar" not in record.reply
    assert "Tolerancia 15 min o su reserva se cancelará automáticamente." in record.reply
    receipt = next(iter(backend.receipts.values()))
    assert receipt["status"] == "confirmed" and receipt["tableName"] == "Mesa 1"
    assert len(backend.availability_calls) == 1


async def test_unavailable_slot_is_rejected_before_contact_and_can_choose_another_date() -> None:
    store, backend = MemoryConversationStore(), ReservationBackend()
    backend.available = False
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(message("start", "FUDIA:" + QR))
    future = (datetime.now(UTC) + timedelta(days=2)).date().isoformat()
    for i, text in enumerate(("Reservar", future, "19:30", "4", "2 horas")):
        record = await service.process_inbound(message(f"unavailable-{i}", text))
    assert "Para esa hora las mesas están ocupadas" in record.reply and not backend.reservation_calls
    assert "asientos" not in record.reply and "cantidad de personas" not in record.reply
    session = await store.get("browser-session", "web-route")
    assert session and session.reservation and session.reservation.step == "date"
    backend.available = True
    for i, text in enumerate((future, "21:00", "4")):
        record = await service.process_inbound(message(f"alternative-{i}", text))
    assert "nombres y apellidos" in record.reply
    assert backend.availability_calls[-1]["durationMinutes"] == 120


async def test_chat_keeps_the_real_group_size_above_the_qr_table_seats() -> None:
    service, store, backend = await prepared(guests=12)
    session = await store.get("browser-session", "web-route")
    assert session and session.table and session.table.seats == 4
    assert session.reservation and session.reservation.guests == 12
    assert backend.availability_calls[-1]["guests"] == 12
    preview = reservation_preview(session)
    assert preview and preview["details"]["guests"] == 12
    assert not backend.reservation_calls, "the group still needs explicit confirmation"
    record = await service.process_inbound(message("large-group-confirm", "Confirmar reserva"))
    assert "Recibimos tu reserva" in record.reply
    assert backend.reservation_calls[-1]["guests"] == 12
    assert next(iter(backend.receipts.values()))["guests"] == 12


async def test_slot_taken_during_checkout_does_not_create_or_lose_contact_details() -> None:
    service, store, backend = await prepared()
    backend.available = False
    record = await service.process_inbound(message("taken", "Confirmar reserva"))
    assert "Para esa hora las mesas están ocupadas" in record.reply
    assert "No se registró" in record.reply and not backend.receipts
    session = await store.get("browser-session", "web-route")
    assert session and session.reservation and session.reservation.step == "date"
    assert session.reservation.customer_phone == "51987654321"
    backend.available = True
    future = (datetime.now(UTC) + timedelta(days=3)).date().isoformat()
    for i, text in enumerate((future, "20:00", "4")):
        record = await service.process_inbound(message(f"retry-slot-{i}", text))
    preview = reservation_preview(await store.get("browser-session", "web-route"))
    assert "Confirmar reserva" in record.reply and preview
    assert preview["details"]["customerName"] == "Ana Pérez"
    assert preview["details"]["customerPhone"] == "51987654321"


async def test_web_transcript_preserves_the_receipt_and_deduplicates_delivery() -> None:
    from src.infrastructure.web_chat import WebChatAdapter, WebChatStore

    class TranscriptRedis:
        def __init__(self) -> None:
            self.entries: list[str] = []
            self.seen: set[str] = set()

        async def get(self, key: str) -> str:
            return json.dumps({"channel": "web-route"})

        async def eval(self, script: str, count: int, *args: Any) -> int:
            if args[3] in self.seen:
                return 0
            self.seen.add(args[3])
            self.entries.append(args[4])
            return 1

        async def lrange(self, *args: Any) -> list[str]:
            return self.entries

    service, _, backend = await prepared(True)
    await service.process_inbound(message("transcript-card", "Confirmar reserva"))
    receipt = next(iter(backend.receipts.values()))
    web = WebChatStore("redis://localhost:1", 600)
    await web.close()
    web.client = TranscriptRedis()
    adapter = WebChatAdapter(web, "web-route")
    await adapter.send_reservation(
        "private-capability", "Tu reserva está confirmada.", receipt, "stable-reply"
    )
    await adapter.send_reservation(
        "private-capability", "Tu reserva está confirmada.", receipt, "stable-reply"
    )
    entries = await web.messages("private-capability")
    assert len(entries) == 1 and entries[0]["reservation"] == receipt


async def test_reservation_button_requires_the_current_preview_and_keeps_the_order() -> None:
    from src.domain.web_chat import WebAction
    from tests.test_web_chat import add_item

    service, store, backend = await prepared(True)
    await service.process_inbound(add_item("keep-order"))
    preview = reservation_preview(await store.get("browser-session", "web-route"))
    assert preview and preview["details"]["endTime"] == "21:00"
    assert "status" not in preview["details"] and "tableName" not in preview["details"]
    stale = await service.process_inbound(
        message(
            "stale-reservation-button",
            action=WebAction(
                name="confirm_reservation",
                confirmation_ref="old-preview",
            ),
        )
    )
    assert "cambió" in stale.reply and not backend.reservation_calls
    button = message(
        "reservation-button",
        action=WebAction(
            name="confirm_reservation",
            confirmation_ref=preview["confirmationRef"],
        ),
    )
    record = await service.process_inbound(button)
    assert "Está confirmada" in record.reply and "se realizó con éxito" in record.reply
    await service.process_inbound(button)
    assert len(backend.receipts) == len(backend.reservation_calls) == 1
    session = await store.get("browser-session", "web-route")
    assert session and session.cart and not session.reservation
    assert reservation_preview(session) is None


def test_legacy_draft_without_a_slot_does_not_break_polling() -> None:
    from src.domain.models import ConversationSession, ReservationDraft

    session = ConversationSession(
        phone="visitor", reservation=ReservationDraft(step="confirm", request_id="old")
    )
    assert reservation_preview(session) is None


async def test_confirmation_mode_change_requires_another_review() -> None:
    service, store, backend = await prepared()
    backend.auto_confirm = True
    record = await service.process_inbound(message("mode-changed", "Confirmar reserva"))
    preview = reservation_preview(await store.get("browser-session", "web-route"))
    assert preview and preview["autoConfirm"] and not backend.receipts
    record = await service.process_inbound(message("mode-accepted", "Confirmar reserva"))
    assert "Está confirmada" in record.reply and len(backend.receipts) == 1


@pytest.mark.parametrize("auto_confirm", [False, True])
async def test_outbox_delivers_the_persisted_receipt_without_another_backend_read(auto_confirm: bool) -> None:
    from src.services.outbox import ReplyDispatcher

    service, store, backend = await prepared(auto_confirm)
    confirm = message("card", "Confirmar reserva")
    record = await service.process_inbound(confirm)
    delivered: list[dict[str, Any]] = []

    class CardSender:
        async def send_reservation(
            self, phone: str, text: str, receipt: dict[str, Any], callback_ref: str = ""
        ) -> None:
            assert callback_ref
            delivered.append(receipt)

        async def send_text(self, *args: Any, **kwargs: Any) -> None:
            raise AssertionError("The reservation must be delivered as structured data")

    dispatcher = ReplyDispatcher(store, CardSender())
    await dispatcher.deliver(confirm, record)
    await dispatcher.deliver(confirm, record)
    assert len(delivered) == 1 and delivered[0] == next(iter(backend.receipts.values()))
    assert backend.options_calls == len(backend.availability_calls) == 1


async def test_natural_spanish_single_message_reservation_and_guests_phrases() -> None:
    store, backend = MemoryConversationStore(), ReservationBackend()
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(message("start", "FUDIA:" + QR))
    today = datetime.now(UTC).date()

    result = await service.process_inbound(
        message("nl-1", "Quiero reservar para 2 personas a las 8:00 pm del día de hoy por 2 horas")
    )
    assert "nombres y apellidos" in result.reply
    assert backend.availability_calls == [
        {"date": today.isoformat(), "time": "20:00", "guests": 2, "durationMinutes": 120}
    ]
    session = await store.get("browser-session", "web-route")
    assert session and session.reservation and session.reservation.step == "name"


async def test_natural_spanish_date_time_guests_step_by_step_and_morning_phrase() -> None:
    store, backend = MemoryConversationStore(), ReservationBackend()
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(message("start", "FUDIA:" + QR))
    today = datetime.now(UTC).date()
    tomorrow = today + timedelta(days=1)

    intro = await service.process_inbound(message("s1", "Reservar"))
    assert "fecha, hora, cantidad de personas y cuánto tiempo" in intro.reply
    assert "Puedes solicitar una reserva" not in intro.reply
    r_date = await service.process_inbound(message("s2", "mañana"))
    assert "hora y la cantidad de personas" in r_date.reply
    assert str(tomorrow.day) in r_date.reply
    r_time = await service.process_inbound(message("s3", "9 de la mañana"))
    assert "9:00 am" in r_time.reply
    r_guests = await service.process_inbound(message("s4", "2 sillas"))
    assert "cuánto tiempo" in r_guests.reply
    r_ambiguous = await service.process_inbound(message("s5-bad", "2"))
    assert "horas o minutos" in r_ambiguous.reply
    r_out_of_range = await service.process_inbound(message("s5-oob", "8 horas"))
    assert "entre 15 minutos y 6 horas" in r_out_of_range.reply
    r_duration = await service.process_inbound(message("s5", "1 hora y media"))
    assert "nombres y apellidos" in r_duration.reply
    assert backend.availability_calls == [
        {"date": tomorrow.isoformat(), "time": "09:00", "guests": 2, "durationMinutes": 90}
    ]


async def test_past_time_breaks_loop_and_accepts_full_correction_sentence() -> None:
    class PastOnceBackend(ReservationBackend):
        async def get_reservation_availability(
            self, token: str, slot: dict[str, Any]
        ) -> dict[str, Any]:
            if slot["time"] == "08:00":
                raise FudiaError(400, "invalid_reservation_date", "Elige una fecha y hora futuras.")
            return await super().get_reservation_availability(token, slot)

    store, backend = MemoryConversationStore(), PastOnceBackend()
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(message("start", "FUDIA:" + QR))
    today = datetime.now(UTC).date().isoformat()

    await service.process_inbound(message("p1", "Reservar"))
    await service.process_inbound(message("p2", "hoy"))
    await service.process_inbound(message("p3", "08:00"))
    await service.process_inbound(message("p4", "2 personas"))
    past_reply = await service.process_inbound(message("p4b", "90 minutos"))
    assert "ya pasó" in past_reply.reply
    assert "1 y 100" not in past_reply.reply
    session = await store.get("browser-session", "web-route")
    assert session and session.reservation
    assert session.reservation.step == "time"
    assert session.reservation.guests == 2
    assert session.reservation.duration_minutes == 90

    # User responds with full natural sentence correcting date, time and guests:
    fixed = await service.process_inbound(
        message(
            "p5",
            "Te estoy diciendo para 2 personas a las 8:00 pm del día de hoy",
        )
    )
    assert "nombres y apellidos" in fixed.reply
    assert backend.availability_calls == [
        {"date": today, "time": "20:00", "guests": 2, "durationMinutes": 90}
    ]


def test_parse_reservation_slot_spanish_month_and_past_day_in_current_month() -> None:
    from datetime import date as dt_date

    from src.services.reservations import parse_reservation_slot

    today = dt_date(2026, 12, 8)
    # Yesterday in current month is flagged as past instead of silently booking next year:
    past = parse_reservation_slot(
        "7 de diciembre para 2 personas a las 8:00 pm", today, allow_bare_guests=True
    )
    assert past.date is None
    assert past.date_in_past == "2026-12-07"
    assert past.time == "20:00"
    assert past.guests == 2

    # Future month in next year rolls over naturally:
    next_year = parse_reservation_slot(
        "2 de enero a las 7:30 p.m. para cuatro personas", today, allow_bare_guests=False
    )
    assert next_year.date == "2027-01-02"
    assert next_year.time == "19:30"
    assert next_year.guests == 4

    # Same-day Spanish month works and "de la mañana" does not trigger tomorrow:
    morning_today = parse_reservation_slot(
        "hoy a las 9 de la mañana para dos", today, allow_bare_guests=False
    )
    assert morning_today.date == "2026-12-08"
    assert morning_today.time == "09:00"
    assert morning_today.guests == 2


async def test_unavailable_slot_keeps_date_and_time_when_user_changes_only_guests_or_time() -> None:
    class BusyTimeBackend(ReservationBackend):
        async def get_reservation_availability(
            self, token: str, slot: dict[str, Any]
        ) -> dict[str, Any]:
            self.available = slot["time"] != "19:00"
            return await super().get_reservation_availability(token, slot)

    store, backend = MemoryConversationStore(), BusyTimeBackend()
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(message("start", "FUDIA:" + QR))
    future = (datetime.now(UTC) + timedelta(days=2)).date().isoformat()

    await service.process_inbound(message("u1", "Reservar"))
    await service.process_inbound(message("u2", future))
    await service.process_inbound(message("u3", "7pm"))
    await service.process_inbound(message("u4", "4"))
    rejected = await service.process_inbound(message("u4b", "2 horas"))
    assert "Para esa hora las mesas están ocupadas" in rejected.reply

    # Changing guests alone does not free an occupied time or compare chair counts.
    fixed = await service.process_inbound(message("u5", "2"))
    assert "Para esa hora las mesas están ocupadas" in fixed.reply
    assert backend.availability_calls[-1] == {
        "date": future,
        "time": "19:00",
        "guests": 2,
        "durationMinutes": 120,
    }
    fixed = await service.process_inbound(message("u6", "8pm"))
    assert "nombres y apellidos" in fixed.reply
    assert backend.availability_calls[-1] == {
        "date": future,
        "time": "20:00",
        "guests": 2,
        "durationMinutes": 120,
    }

    # Same if time is unavailable and the customer replies only another time:
    store2, backend2 = MemoryConversationStore(), BusyTimeBackend()
    service2 = ConciergeService(store2, backend2, NoModel())
    await service2.process_inbound(message("start2", "FUDIA:" + QR))
    await service2.process_inbound(
        message("t1", f"Quiero reservar el {future} a las 7pm para 2 por 90 minutos")
    )
    fixed_time = await service2.process_inbound(message("t2", "8pm"))
    assert "nombres y apellidos" in fixed_time.reply
    assert backend2.availability_calls[-1] == {
        "date": future,
        "time": "20:00",
        "guests": 2,
        "durationMinutes": 90,
    }


async def test_reservation_phone_prompt_omits_country_and_digit_count_for_configured_local() -> None:
    store, backend = MemoryConversationStore(), ReservationBackend()
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(message("start", "FUDIA:" + QR))
    future = (datetime.now(UTC) + timedelta(days=2)).date().isoformat()
    await service.process_inbound(
        message("r1", f"Quiero reservar el {future} a las 8pm para 2 personas por 1 hora")
    )
    phone_prompt = await service.process_inbound(message("r2", "Rogelio Fernandez"))
    assert phone_prompt.reply == "¿Cuál es tu número de contacto?"
    assert "Perú" not in phone_prompt.reply and "9 dígitos" not in phone_prompt.reply
    invalid = await service.process_inbound(message("r3", "12345"))
    assert "número de contacto válido" in invalid.reply
    assert "Perú" not in invalid.reply and "9 dígitos" not in invalid.reply
    restarted = await service.process_inbound(message("r-restart", "reserva"))
    assert "fecha, hora, cantidad de personas y cuánto tiempo" in restarted.reply
    await service.process_inbound(message("r-slot", f"{future} 8pm 2 personas 2 horas"))
    await service.process_inbound(message("r-name", "Rogelio Fernandez"))
    notes_prompt = await service.process_inbound(message("r4", "987654321"))
    assert "Sin notas" in notes_prompt.reply
    session = await store.get("browser-session", "web-route")
    assert session and session.reservation and session.reservation.customer_phone == "51987654321"


async def test_starting_reservation_clears_unused_delivery_fulfillment_only_when_cart_is_empty() -> None:
    store, backend = MemoryConversationStore(), ReservationBackend()
    service = ConciergeService(store, backend, NoModel())
    await service.process_inbound(message("start", "FUDIA:" + QR))
    session = await store.get("browser-session", "web-route")
    assert session
    session.mode = "delivery"
    session.delivery.fulfillment = "delivery"
    await store.save(session)

    await service.process_inbound(message("res", "Reservar"))
    updated = await store.get("browser-session", "web-route")
    assert updated and updated.reservation and updated.delivery.fulfillment is None
