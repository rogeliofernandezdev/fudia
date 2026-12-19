from __future__ import annotations

import re
import unicodedata
from decimal import Decimal
from typing import Any
from uuid import uuid4

from src.domain.models import CartLine, CartModifier, CartSelection, ConversationSession, MenuItem
from src.services.confirmation import explicit_confirmation
from src.services.contact_name import full_customer_name, request_customer_name
from src.services.contact_phone import contact_phone_prompt
from src.services.delivery_tools import (
    COUNTER_PAYMENT,
    DeliveryTools,
    apply_quote,
    can_append_order,
    counter_summary,
    delivery_order,
    delivery_summary,
    unappendable_order_message,
)
from src.services.menu_tools import MenuTools
from src.services.ports import FudiaError
from src.services.tooling import ToolContext


def _plain(value: Decimal) -> int | float:
    return int(value) if value == value.to_integral_value() else float(value)


def _normalized_name(value: str) -> str:
    clean = unicodedata.normalize("NFKD", value.casefold())
    clean = "".join(ch for ch in clean if not unicodedata.combining(ch))
    clean = re.sub(r"[^a-z0-9 ]+", " ", clean)
    return " ".join(clean.split())


class OrderTools:
    def __init__(
        self,
        context: ToolContext,
        menu: MenuTools | None = None,
        delivery: DeliveryTools | None = None,
    ) -> None:
        self.context = context
        # The registry passes its own instances: the carta pages that search_menu
        # stores in `menu.media` must be the ones the reply attaches.
        self.menu = menu or MenuTools(context)
        self.delivery = delivery or DeliveryTools(context)

    async def execute(
        self,
        name: str,
        args: dict[str, Any],
    ) -> dict[str, Any]:
        if name in {
            "show_menu",
            "search_menu",
            "get_modifier_options",
            "get_combo_options",
        }:
            return await self.menu.execute(name, args)

        if name == "add_item":
            product_id = str(args.get("productId", "")).strip()
            quantity = float(args.get("quantity", 0))
            note = str(args.get("note", "")).strip()
            if not product_id or quantity <= 0:
                return {"ok": False, "code": "invalid_item"}

            item = await self.context.fudia.get_product(
                self.context.token(),
                product_id,
            )
            if item is None:
                return {"ok": False, "code": "product_not_found"}
            if item.status not in {"available", "low"}:
                return {
                    "ok": False,
                    "code": "product_unavailable",
                    "name": item.name,
                }
            if item.isCombo:
                return {
                    "ok": False,
                    "code": "combo_requires_options",
                    "name": item.name,
                }
            if item.hasModifiers:
                return {
                    "ok": False,
                    "code": "modifier_review_required",
                    "name": item.name,
                }
            shortfall = self._stock_shortfall(item, quantity)
            if shortfall:
                return shortfall

            existing = next(
                (
                    line
                    for line in self.context.session.cart
                    if line.product_id == product_id and not line.modifiers and not line.selections
                ),
                None,
            )
            if existing:
                existing.quantity += quantity
                if note:
                    existing.note = note
                existing.unit_price = item.price
                existing.name = item.name
            else:
                self.context.session.cart.append(
                    CartLine(
                        product_id=item.productId,
                        name=item.name,
                        quantity=quantity,
                        unit_price=item.price,
                        note=note,
                    )
                )
            return await self._cart_changed()

        if name == "add_modified_item":
            return await self._add_modified_item(args)

        if name == "add_combo_item":
            return await self._add_combo_item(args)

        if name == "remove_item":
            product_id = str(args.get("productId", "")).strip()
            cart_lines = self.context.session.cart
            matched = [line for line in cart_lines if line.product_id == product_id]
            if not matched and product_id:
                wanted = _normalized_name(product_id)
                by_name = [line for line in cart_lines if _normalized_name(line.name) == wanted]
                unique_ids = {line.product_id for line in by_name}
                if len(unique_ids) == 1:
                    product_id = next(iter(unique_ids))
                    matched = by_name
            if not matched:
                return {
                    "ok": False,
                    "code": "item_not_in_cart",
                    "message": (
                        "No se encontró ese producto en la lista actual. "
                        "Usa el productId exacto de cart.items."
                    ),
                    "cart": self.context.cart_payload(),
                }
            removed_name = matched[0].name
            self.context.session.cart = [
                line for line in cart_lines if line.product_id != product_id
            ]
            return await self._cart_changed(removed_name=removed_name)

        if name == "clear_cart":
            session = self.context.session
            if session.order_submission_started:
                return {"ok": False, "code": "order_submission_in_progress"}
            had_items = bool(session.cart)
            session.cart = []
            session.awaiting_customer_name = False
            session.awaiting_contact_phone = False
            self.context.invalidate_confirmation()
            cart = self.context.cart_payload()
            await self.context.journal.local_effect("cart", {"cart": cart, "cleared": True})
            return {
                "ok": True,
                "cleared": True,
                "hadItems": had_items,
                "hasConfirmedOrder": bool(session.last_order_id),
                "cart": cart,
            }

        if name == "view_cart":
            return {
                "ok": True,
                "cart": self.context.cart_payload(),
            }

        if name in {
            "get_delivery_options",
            "set_fulfillment",
            "set_delivery_details",
        }:
            return await self.delivery.execute(name, args)

        if name == "prepare_confirmation":
            session = self.context.session
            if not session.cart:
                return {"ok": False, "code": "empty_cart"}
            delivery: dict[str, Any] | None = None
            if session.mode == "delivery":
                if session.last_order_id:
                    previous = await self.context.fudia.get_order_status(
                        self.context.token(), session.last_order_id, session.conversation_id,
                    )
                    if not previous.active:
                        session.last_order_id = None
                        session.confirmed_delivery = None
                    elif can_append_order(previous):
                        session.confirmed_delivery = previous
                    else:
                        session.confirmed_delivery = None
                        if previous.channel == "recojo" and previous.supportsAdditions:
                            # En pedido en local, un pedido ya listo o con pago registrado
                            # no admite adiciones y no tiene envío: se inicia uno nuevo.
                            session.last_order_id = None
                        else:
                            code = (
                                "order_additions_unavailable"
                                if not previous.supportsAdditions
                                else (
                                    "paid_order_not_editable"
                                    if previous.paymentStatus in {"paid", "partial"}
                                    else "order_not_appendable"
                                )
                            )
                            phone = (
                                (session.venue.locationPhone if session.venue else "")
                                or (session.table.locationPhone if session.table else "")
                            )
                            return {
                                "ok": False,
                                "code": code,
                                "message": unappendable_order_message(previous, phone),
                            }
                delivery = delivery_summary(session)
                if "customerName" in delivery["missing"]:
                    return await request_customer_name(self.context)
                if delivery["missing"]:
                    return {
                        "ok": False,
                        "code": "delivery_details_required",
                        "missing": delivery["missing"],
                        "delivery": delivery,
                    }
            counter: dict[str, Any] | None = None
            if session.mode == "counter":
                counter = counter_summary(session)
                if counter["missing"]:
                    return await request_customer_name(self.context)
            if not session.contact_phone and requires_contact_phone(session):
                return await self._request_contact_phone()
            session.awaiting_confirmation = True
            if not session.pending_order_request_id:
                session.order_submission_started = False
            if not session.pending_order_request_id:
                session.pending_order_request_id = uuid4().hex
            cart = self.context.cart_payload()
            result: dict[str, Any] = {"cart": cart}
            if delivery is not None:
                result["delivery"] = delivery
            if counter is not None:
                result["counter"] = counter
            await self.context.journal.local_effect("confirmation", result)
            return {
                "ok": True,
                "requiresExplicitConfirmation": True,
                **result,
            }

        if name == "confirm_order":
            return await self._confirm_order()

        return {"ok": False, "code": "unknown_order_tool"}

    def _in_cart(self, product_id: str) -> Decimal:
        """Units of a product the cart already uses, alone or inside combos."""
        total = Decimal("0")
        for line in self.context.session.cart:
            quantity = Decimal(str(line.quantity))
            if line.product_id == product_id:
                total += quantity
            total += quantity * sum(1 for selection in line.selections if selection.product_id == product_id)
        return total

    def _stock_shortfall(self, item: MenuItem, quantity: float) -> dict[str, Any] | None:
        """Portions or units left today cap what the cart may hold, so the
        diner hears it while ordering instead of when confirming."""
        if item.remaining is None:
            return None
        in_cart = self._in_cart(item.productId)
        left = max(item.remaining - in_cart, Decimal("0"))
        if Decimal(str(quantity)) <= left:
            return None
        return {
            "ok": False,
            "code": "insufficient_stock",
            "name": item.name,
            "requested": _plain(Decimal(str(quantity))),
            "available": _plain(left),
            "inCart": _plain(in_cart),
        }

    async def _add_modified_item(
        self,
        args: dict[str, Any],
    ) -> dict[str, Any]:
        product_id = str(args.get("productId", "")).strip()
        quantity = float(args.get("quantity", 0))
        note = str(args.get("note", "")).strip()
        raw_modifiers = args.get("modifiers", [])
        if not product_id or quantity <= 0 or not isinstance(raw_modifiers, list):
            return {"ok": False, "code": "invalid_item"}

        item = await self.context.fudia.get_product(
            self.context.token(),
            product_id,
        )
        if item is None:
            return {"ok": False, "code": "product_not_found"}
        if item.status not in {"available", "low"}:
            return {
                "ok": False,
                "code": "product_unavailable",
                "name": item.name,
            }
        if item.isCombo:
            return {
                "ok": False,
                "code": "combo_requires_options",
                "name": item.name,
            }
        shortfall = self._stock_shortfall(item, quantity)
        if shortfall:
            return shortfall

        config = await self.context.fudia.get_modifiers(
            self.context.token(),
            product_id,
        )
        groups = {group.id: group for group in config.groups}
        selected_by_group: dict[str, list[str]] = {}
        seen: set[tuple[str, str]] = set()

        for raw in raw_modifiers:
            if not isinstance(raw, dict):
                return {
                    "ok": False,
                    "code": "invalid_modifier_selection",
                }
            group_id = str(raw.get("groupId", "")).strip()
            option_id = str(raw.get("optionId", "")).strip()
            key = (group_id, option_id)
            if not group_id or not option_id or key in seen or group_id not in groups:
                return {
                    "ok": False,
                    "code": "invalid_modifier_selection",
                }
            seen.add(key)
            selected_by_group.setdefault(group_id, []).append(option_id)

        selected_modifiers: list[CartModifier] = []
        surcharge_total = Decimal("0")
        for group in config.groups:
            selected = selected_by_group.get(group.id, [])
            minimum = max(
                group.minSelections,
                1 if group.required else 0,
            )
            if len(selected) < minimum or len(selected) > group.maxSelections:
                return {
                    "ok": False,
                    "code": "modifier_group_incomplete",
                    "group": group.name,
                    "minSelections": minimum,
                    "maxSelections": group.maxSelections,
                }
            options = {option.id: option for option in group.options}
            for option_id in selected:
                option = options.get(option_id)
                if option is None:
                    return {
                        "ok": False,
                        "code": "invalid_modifier_selection",
                        "group": group.name,
                    }
                selected_modifiers.append(
                    CartModifier(
                        group_id=group.id,
                        group_name=group.name,
                        option_id=option.id,
                        name=option.name,
                        surcharge=option.surcharge,
                    )
                )
                surcharge_total += option.surcharge

        self.context.session.cart.append(
            CartLine(
                product_id=item.productId,
                name=item.name,
                quantity=quantity,
                unit_price=item.price + surcharge_total,
                note=note,
                item_type="product",
                modifiers=selected_modifiers,
            )
        )
        return await self._cart_changed()

    async def _add_combo_item(
        self,
        args: dict[str, Any],
    ) -> dict[str, Any]:
        product_id = str(args.get("productId", "")).strip()
        quantity = float(args.get("quantity", 0))
        note = str(args.get("note", "")).strip()
        raw_selections = args.get("selections", [])
        if not product_id or quantity <= 0 or not isinstance(raw_selections, list):
            return {"ok": False, "code": "invalid_combo"}

        combo = await self.context.fudia.get_combo(
            self.context.token(),
            product_id,
        )
        groups = {group.id: group for group in combo.groups}
        selected_by_group: dict[str, list[str]] = {}
        seen: set[tuple[str, str]] = set()

        for raw in raw_selections:
            if not isinstance(raw, dict):
                return {
                    "ok": False,
                    "code": "invalid_combo_selection",
                }
            group_id = str(raw.get("groupId", "")).strip()
            option_id = str(raw.get("productId", "")).strip()
            key = (group_id, option_id)
            if not group_id or not option_id or key in seen or group_id not in groups:
                return {
                    "ok": False,
                    "code": "invalid_combo_selection",
                }
            seen.add(key)
            selected_by_group.setdefault(group_id, []).append(option_id)

        selections: list[CartSelection] = []
        surcharge_total = Decimal("0")
        for group in combo.groups:
            selected = selected_by_group.get(group.id, [])
            minimum = max(
                group.minSelections,
                1 if group.required else 0,
            )
            if len(selected) < minimum or len(selected) > group.maxSelections:
                return {
                    "ok": False,
                    "code": "combo_group_incomplete",
                    "group": group.name,
                    "minSelections": minimum,
                    "maxSelections": group.maxSelections,
                }
            options = {option.productId: option for option in group.options}
            for option_id in selected:
                option = options.get(option_id)
                if option is None:
                    return {
                        "ok": False,
                        "code": "invalid_combo_selection",
                        "group": group.name,
                    }
                if not option.available:
                    return {
                        "ok": False,
                        "code": "combo_option_unavailable",
                        "name": option.name,
                    }
                selections.append(
                    CartSelection(
                        group_id=group.id,
                        group_name=group.name,
                        product_id=option.productId,
                        name=option.name,
                        surcharge=option.surcharge,
                    )
                )
                surcharge_total += option.surcharge

        # The combo and each chosen dish draw from today's portions or stock.
        for stocked_id in [combo.id, *(selection.product_id for selection in selections)]:
            stocked = await self.context.fudia.get_product(self.context.token(), stocked_id)
            shortfall = self._stock_shortfall(stocked, quantity) if stocked else None
            if shortfall:
                return shortfall

        self.context.session.cart.append(
            CartLine(
                product_id=combo.id,
                name=combo.name,
                quantity=quantity,
                unit_price=combo.price + surcharge_total,
                note=note,
                item_type="combo",
                selections=selections,
            )
        )
        return await self._cart_changed()

    async def _cart_changed(self, *, removed_name: str = "") -> dict[str, Any]:
        self.context.invalidate_confirmation()
        if not self.context.session.cart:
            self.context.session.awaiting_customer_name = False
            self.context.session.awaiting_contact_phone = False
        cart = self.context.cart_payload()
        effect: dict[str, Any] = {"cart": cart}
        result: dict[str, Any] = {"ok": True, "cart": cart}
        if removed_name:
            effect["removedName"] = removed_name
            result["removedName"] = removed_name
        await self.context.journal.local_effect("cart", effect)
        return result

    async def _confirm_order(self) -> dict[str, Any]:
        session = self.context.session
        if not session.cart:
            return {"ok": False, "code": "empty_cart"}
        if not session.awaiting_confirmation or not explicit_confirmation(self.context.user_message):
            return {
                "ok": False,
                "code": "confirmation_required",
                "requiresExplicitConfirmation": True,
            }

        if session.mode in {"delivery", "counter"} and not full_customer_name(session.delivery.customer_name):
            return await request_customer_name(self.context)

        if not session.contact_phone and requires_contact_phone(session):
            return await self._request_contact_phone()

        # The idempotency key lives in the session before the backend sees
        # it: a retry after a crash, a lost lease or a network error reuses
        # it and recovers the same round instead of creating another one.
        if not session.pending_order_request_id:
            session.pending_order_request_id = uuid4().hex
        request_id = session.pending_order_request_id
        session.order_submission_started = True
        lines = order_lines(session.cart)
        if session.mode == "delivery":
            return await self._confirm_delivery_order(request_id, lines)
        counter = session.mode == "counter"
        customer_name = session.delivery.customer_name if counter else ""
        if counter and not customer_name:
            self.context.invalidate_confirmation()
            return {
                "ok": False,
                "code": "customer_name_required",
                "missing": ["customerName"],
            }
        payload: dict[str, Any] = {
            "token": self.context.token(),
            "phone": session.contact_phone,
            "conversationId": session.conversation_id,
            "lines": lines,
        }
        if counter:
            # Same endpoint as the table: foods-backend creates an independent
            # counter order because of the QR, not because of this payload.
            payload.update({"mode": "counter", "customerName": customer_name})
        await self.context.journal.before_effect(
            "create_order",
            request_id,
            payload,
        )
        try:
            result = await self.context.fudia.create_order(
                self.context.token(),
                session.contact_phone,
                lines,
                conversation_id=session.conversation_id,
                request_id=request_id,
                customer_name=customer_name,
            )
        except FudiaError as exc:
            definitive = 400 <= exc.status_code < 500
            await self.context.journal.effect_failed(exc.code, definitive)
            raise
        session.cart = []
        session.awaiting_confirmation = False
        session.pending_order_request_id = None
        session.order_submission_started = False
        session.last_order_id = result.id
        order = {
            "id": result.id,
            "code": result.code,
            "status": result.status,
            "total": str(result.total),
        }
        await self.context.journal.after_effect({"order": order})
        # The order is saved, not cooking yet: the waiter (table) or the cashier
        # (counter) reviews it and presses «Enviar comanda»; the diner then gets
        # an «en preparación» notice.
        if counter:
            # Independent order: the next one in this chat is a new order.
            if result.status == "listo":
                return {"ok": True, "order": order, "payment": COUNTER_PAYMENT, "readyForPickup": True}
            return {"ok": True, "order": order, "payment": COUNTER_PAYMENT, "awaitingStaff": "cashier"}
        return {"ok": True, "order": order, "awaitingStaff": "waiter"}

    async def _request_contact_phone(self) -> dict[str, Any]:
        session = self.context.session
        session.awaiting_contact_phone = True
        self.context.invalidate_confirmation()
        session.order_submission_started = False
        result = {
            "ok": False,
            "code": "customer_phone_required",
            "missing": ["customerPhone"],
            "message": contact_phone_prompt(session.country_code),
        }
        await self.context.journal.local_effect("contact", {"reply": result["message"]})
        return result

    async def _confirm_delivery_order(
        self,
        request_id: str,
        lines: list[dict[str, Any]],
    ) -> dict[str, Any]:
        session = self.context.session
        summary = delivery_summary(session)
        if session.last_order_id and session.confirmed_delivery is None:
            self.context.invalidate_confirmation()
            return {"ok": False, "code": "stale_confirmation"}
        if summary["missing"]:
            self.context.invalidate_confirmation()
            return {
                "ok": False,
                "code": "delivery_details_required",
                "missing": summary["missing"],
            }
        order = delivery_order(session, request_id, lines)
        if session.confirmed_delivery is not None:
            order["orderId"] = session.confirmed_delivery.orderId
            order["expectedOrderTotal"] = str(session.confirmed_delivery.total)
        await self.context.journal.before_effect(
            "create_order",
            request_id,
            {
                "token": self.context.token(),
                "phone": session.contact_phone,
                "conversationId": session.conversation_id,
                "mode": "delivery",
                "order": order,
            },
        )
        try:
            result = await self.context.fudia.create_delivery_order(
                self.context.token(),
                order,
            )
        except FudiaError as exc:
            definitive = 400 <= exc.status_code < 500
            await self.context.journal.effect_failed(exc.code, definitive)
            if exc.code == "delivery_fee_changed":
                await self._requote()
            elif exc.code in {
                "order_changed", "order_not_appendable", "delivery_details_changed",
                "paid_order_not_editable",
            }:
                if exc.code in {"order_not_appendable", "paid_order_not_editable"}:
                    if session.delivery.fulfillment == "pickup":
                        session.last_order_id = None
                    session.confirmed_delivery = None
                self.context.invalidate_confirmation()
            raise
        session.cart = []
        session.awaiting_confirmation = False
        session.pending_order_request_id = None
        session.order_submission_started = False
        session.last_order_id = result.id
        added = bool(order.get("orderId"))
        session.confirmed_delivery = None
        confirmed = {
            "id": result.id,
            "code": result.code,
            "status": result.status,
            "total": str(result.total),
            "fulfillment": summary["fulfillment"],
            "deliveryFee": summary["deliveryFee"],
            "addedToOrder": added,
        }
        await self.context.journal.after_effect({"order": confirmed})
        if result.status == "listo" and summary["fulfillment"] != "delivery":
            return {
                "ok": True,
                "order": confirmed,
                "payment": summary["payment"],
                "readyForPickup": True,
            }
        return {
            "ok": True,
            "order": confirmed,
            "payment": summary["payment"],
            "awaitingStaff": "cashier",
        }

    async def _requote(self) -> None:
        """The fee changed after the diner accepted it: refresh it so the
        next confirmation shows the current one."""
        session = self.context.session
        self.context.invalidate_confirmation()
        point = session.delivery.location
        if point is None:
            return
        try:
            quote = await self.context.fudia.quote_delivery(
                self.context.token(),
                point.latitude,
                point.longitude,
            )
        except FudiaError:
            return
        apply_quote(session, point, quote)


def requires_contact_phone(session: ConversationSession) -> bool:
    if session.provider != "FUDIA_WEB":
        return True
    return session.mode == "delivery" and session.delivery.fulfillment == "delivery"


def order_lines(cart: list[CartLine]) -> list[dict[str, Any]]:
    return [
        {
            "productId": line.product_id,
            "qty": line.quantity,
            "note": line.note,
            "selections": [
                {
                    "groupId": selection.group_id,
                    "productId": selection.product_id,
                }
                for selection in line.selections
            ],
            "modifiers": [
                {
                    "groupId": modifier.group_id,
                    "optionId": modifier.option_id,
                }
                for modifier in line.modifiers
            ],
        }
        for line in cart
    ]
