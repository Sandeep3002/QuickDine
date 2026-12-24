from typing import List, Optional
import asyncio
import datetime
import uuid

from pymongo.errors import DuplicateKeyError

from app.config import settings
from app.database.database import db_manager
from app.schemas.orders import OrderCreate, OrderStatus, UNPAID_STATUSES
from app.services.menu_service import menu_service, price_to_int


class OrderError(Exception):
    """Raised for invalid order requests; message is safe to show to clients."""


# Allowed status changes. bill_requested is legacy and treated like served.
STATUS_TRANSITIONS = {
    "pending": {"preparing", "cancelled"},
    "preparing": {"ready_for_waiter", "cancelled"},
    "ready_for_waiter": {"served", "cancelled"},
    "served": {"paid"},
    "bill_requested": {"paid"},
    "paid": set(),
    "cancelled": set(),
}

# Kitchen staff may only move orders through the cooking workflow
KITCHEN_ALLOWED_TARGETS = {"preparing", "ready_for_waiter", "served"}


def _now() -> str:
    return datetime.datetime.now(datetime.timezone.utc).isoformat()


def _clean(doc: dict) -> dict:
    doc = dict(doc)
    doc.pop("_id", None)
    doc.pop("client_request_id", None)
    doc.setdefault("bill_requested", doc.get("status") == OrderStatus.BILL_REQUESTED.value)
    return doc


class OrderService:
    def __init__(self):
        # Serialises writes in in-memory mode so idempotency checks are race-free
        self._memory_lock = asyncio.Lock()

    async def create_order(self, order_in: OrderCreate) -> dict:
        """Creates an order. Prices and totals are taken from the menu, never from the client."""
        if order_in.table_number > settings.TABLE_COUNT:
            raise OrderError(f"Table must be between 1 and {settings.TABLE_COUNT}")

        if order_in.client_request_id:
            existing = await self._find_by_request_id(order_in.client_request_id)
            if existing:
                return existing

        menu_items = await menu_service.get_items_by_ids([i.menu_id for i in order_in.items])
        items, total = [], 0
        for line in order_in.items:
            dish = menu_items.get(line.menu_id)
            if dish is None:
                raise OrderError(f"Unknown menu item '{line.menu_id}'")
            if not dish.get("is_available", True):
                raise OrderError(f"'{dish['title']}' is currently unavailable")
            unit_price = price_to_int(dish["price"])
            total += unit_price * line.quantity
            items.append({
                "menu_id": dish["id"],
                "title": dish["title"],
                "price": dish["price"],
                "unit_price": unit_price,
                "quantity": line.quantity,
                "note": line.note,
            })

        now = _now()
        new_order = {
            "id": "QD-" + uuid.uuid4().hex[:8].upper(),
            "table_number": str(order_in.table_number),
            "items": items,
            "total_amount": total,
            "status": OrderStatus.PENDING.value,
            "bill_requested": False,
            "special_instructions": order_in.special_instructions,
            "created_at": now,
            "updated_at": now,
        }
        if order_in.client_request_id:
            new_order["client_request_id"] = order_in.client_request_id

        if db_manager.use_memory_db:
            async with self._memory_lock:
                if order_in.client_request_id:
                    existing = await self._find_by_request_id(order_in.client_request_id)
                    if existing:
                        return existing
                db_manager.memory_orders.append(new_order)
        else:
            try:
                await db_manager.orders_collection.insert_one(new_order.copy())
            except DuplicateKeyError:
                # A concurrent retry with the same client_request_id won the race
                existing = await self._find_by_request_id(order_in.client_request_id or "")
                if existing:
                    return existing
                raise

        return _clean(new_order)

    async def _find_by_request_id(self, request_id: str) -> Optional[dict]:
        if db_manager.use_memory_db:
            for order in db_manager.memory_orders:
                if order.get("client_request_id") == request_id:
                    return _clean(order)
            return None
        doc = await db_manager.orders_collection.find_one({"client_request_id": request_id})
        return _clean(doc) if doc else None

    async def get_orders(
        self,
        table_number: Optional[str] = None,
        status: Optional[str] = None,
        statuses: Optional[set] = None,
    ) -> List[dict]:
        if db_manager.use_memory_db:
            orders = list(db_manager.memory_orders)
            if table_number:
                orders = [o for o in orders if str(o.get("table_number")) == str(table_number)]
            if status:
                orders = [o for o in orders if o.get("status") == status]
            if statuses:
                orders = [o for o in orders if o.get("status") in statuses]
            orders = sorted(orders, key=lambda x: x.get("created_at", ""), reverse=True)
            return [_clean(o) for o in orders]

        query: dict = {}
        if table_number:
            query["table_number"] = str(table_number)
        if status:
            query["status"] = status
        elif statuses:
            query["status"] = {"$in": list(statuses)}

        orders = []
        async for doc in db_manager.orders_collection.find(query).sort("created_at", -1):
            orders.append(_clean(doc))
        return orders

    async def get_unpaid_orders(self, table_number: Optional[str] = None) -> List[dict]:
        return await self.get_orders(table_number=table_number, statuses=UNPAID_STATUSES)

    async def get_order_by_id(self, order_id: str) -> Optional[dict]:
        if db_manager.use_memory_db:
            for order in db_manager.memory_orders:
                if order.get("id") == order_id:
                    return _clean(order)
            return None

        doc = await db_manager.orders_collection.find_one({"id": order_id})
        return _clean(doc) if doc else None

    async def update_order_status(self, order_id: str, new_status: str, role: str) -> dict:
        """Moves an order to a new status, enforcing the allowed workflow.
        Raises LookupError if the order is missing and OrderError for invalid transitions."""
        order = await self.get_order_by_id(order_id)
        if order is None:
            raise LookupError(order_id)

        current = order.get("status")
        if current == new_status:
            return order
        if role == "kitchen" and new_status not in KITCHEN_ALLOWED_TARGETS:
            raise OrderError("Kitchen staff cannot set this status")
        if new_status not in STATUS_TRANSITIONS.get(current, set()):
            raise OrderError(f"Cannot change order from '{current}' to '{new_status}'")

        return await self._set_fields({"id": order_id}, {"status": new_status}) or order

    async def _set_fields(self, match: dict, fields: dict) -> Optional[dict]:
        """Updates one order and returns it (or None if not found)."""
        fields = {**fields, "updated_at": _now()}
        if db_manager.use_memory_db:
            for order in db_manager.memory_orders:
                if all(order.get(k) == v for k, v in match.items()):
                    order.update(fields)
                    return _clean(order)
            return None

        col = db_manager.orders_collection
        result = await col.update_one(match, {"$set": fields})
        if result.matched_count == 0:
            return None
        return await self.get_order_by_id(match["id"])

    async def request_bill(self, table_number: str) -> List[dict]:
        """Flags every unpaid order of the table as bill requested (no new records are created)."""
        orders = await self.get_unpaid_orders(table_number)
        updated = []
        for order in orders:
            if order.get("bill_requested"):
                updated.append(order)
                continue
            result = await self._set_fields({"id": order["id"]}, {"bill_requested": True})
            if result:
                updated.append(result)
        return updated

    async def settle_table(self, table_number: str) -> List[dict]:
        """Marks every unpaid order of the table as paid."""
        orders = await self.get_unpaid_orders(table_number)
        settled = []
        for order in orders:
            result = await self._set_fields(
                {"id": order["id"]},
                {"status": OrderStatus.PAID.value, "bill_requested": False},
            )
            if result:
                settled.append(result)
        return settled

    async def delete_order(self, order_id: str) -> bool:
        if db_manager.use_memory_db:
            before_count = len(db_manager.memory_orders)
            db_manager.memory_orders = [o for o in db_manager.memory_orders if o.get("id") != order_id]
            return len(db_manager.memory_orders) < before_count

        result = await db_manager.orders_collection.delete_one({"id": order_id})
        return result.deleted_count > 0


order_service = OrderService()
