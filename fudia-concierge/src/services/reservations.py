"""Guided web reservations. Data and confirmation never depend on the model."""

from __future__ import annotations

import re
import unicodedata
from datetime import date, time
from typing import Any
from uuid import uuid4

from src.domain.models import ConversationSession, ReservationDraft
from src.services.contact_name import full_customer_name
from src.services.contact_phone import normalize_contact_phone
from src.services.ports import FudiaBackend, FudiaError
from src.services.tooling import EffectJournal

RESERVATION_REVIEW_REPLY = "Revisa los datos de tu reserva y toca **Confirmar reserva** para guardarla."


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
            "durationMinutes": draft.options["durationMinutes"],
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
    if receipt.get("status") == "confirmed":
        return "Tu reserva está confirmada. Te esperamos en el local."
    if receipt.get("tableName"):
        return "Recibimos tu reserva. El equipo del local debe confirmarla."
    return (
        f"Registramos tu solicitud de reserva a nombre de {receipt['customerName']} "
        f"para el {receipt['date']} a las {receipt['time']}, {receipt['guests']} personas.\n\n"
        "Estado: Pendiente. El equipo del local debe confirmar la disponibilidad y asignar la mesa. "
        "Puedes comunicarte con el local para consultar la confirmación."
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
        restart = value == "cambiar reserva"
        if draft is None or restart:
            if not restart and not re.search(r"\b(reservar|reservas?|reservacion(?:es)?)\b", value):
                return None
            try:
                options = await self.backend.get_reservation_options(session.qr_token)
            except FudiaError as exc:
                return exc.message
            draft = ReservationDraft(options=options)
            session.reservation = draft
            reply = (
                f"Puedes solicitar una reserva en {options['locationName']}. "
                "Primero comprobaremos la disponibilidad.\n\n"
                f"¿Para qué fecha? Escríbela como AAAA-MM-DD (hoy en el local: {options['currentDate']}). "
                "Puedes escribir Cancelar reserva para salir."
            )
        elif draft.step == "date":
            try:
                selected = date.fromisoformat(text.strip())
                if selected.isoformat() != text.strip() or selected < date.fromisoformat(
                    draft.options["currentDate"]
                ):
                    raise ValueError
            except ValueError:
                return "Escribe una fecha válida desde hoy como AAAA-MM-DD."
            draft.date, draft.step = selected.isoformat(), "time"
            reply = "¿A qué hora? Usa HH:MM en formato de 24 horas, según la hora del local."
        elif draft.step == "time":
            try:
                selected_time = time.fromisoformat(text.strip())
                if selected_time.strftime("%H:%M") != text.strip():
                    raise ValueError
            except ValueError:
                return "Escribe una hora válida como HH:MM; por ejemplo, 19:30."
            draft.time, draft.step = text.strip(), "guests"
            reply = "¿Para cuántas personas? Escribe un número entre 1 y 100."
        elif draft.step == "guests":
            if not re.fullmatch(r"[0-9]{1,3}", text.strip()) or not 1 <= int(text) <= 100:
                return "Escribe un número de personas entre 1 y 100."
            draft.guests = int(text)
            try:
                availability = await self.backend.get_reservation_availability(
                    session.qr_token,
                    {
                        "date": draft.date,
                        "time": draft.time,
                        "guests": draft.guests,
                    },
                )
            except FudiaError as exc:
                return exc.message + " Vuelve a indicar la cantidad de personas para comprobar el horario."
            if not availability["available"]:
                draft.step = "date"
                reply = (
                    "No hay una mesa disponible para esa fecha, hora y cantidad de personas. "
                    "¿Qué otra fecha deseas? Escríbela como AAAA-MM-DD."
                )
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
            reply = "¿Cuáles son los nombres y apellidos de quien reserva?"
            if draft.step == "phone":
                reply = self._phone_or_notes(session, draft)
        elif draft.step == "name":
            if not full_customer_name(text.strip()):
                return "Escribe los nombres y apellidos de quien reserva (hasta 160 caracteres)."
            draft.customer_name, draft.step = text.strip(), "phone"
            reply = self._phone_or_notes(session, draft)
        elif draft.step == "phone":
            phone = normalize_contact_phone(text, session.country_code)
            if not phone:
                return (
                    "Escribe un celular válido; en Perú puedes usar 9 dígitos. "
                    "Para otro país, incluye + y su código."
                )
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
                    draft.step = "date"
                    draft.request_id = ""
                    reply = (
                        "Ese horario ya no está disponible. No se registró la reserva. "
                        "¿Qué otra fecha deseas? Escríbela como AAAA-MM-DD."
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

    @staticmethod
    def _phone_or_notes(session: ConversationSession, draft: ReservationDraft) -> str:
        if session.contact_phone:
            draft.customer_phone, draft.step = session.contact_phone, "notes"
            return "¿Deseas agregar alguna indicación para el local? Escribe tus notas o Sin notas."
        return "¿Cuál es tu celular de contacto? En Perú puedes escribir los 9 dígitos."
