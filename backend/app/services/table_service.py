from typing import List
from app.config import settings
from app.schemas.orders import KITCHEN_STATUSES
from app.services.order_service import order_service
from app.schemas.tables import TableOverview, TableDetailResponse


class TableService:
    def is_valid_table(self, table_number: str) -> bool:
        return table_number.isdigit() and 1 <= int(table_number) <= settings.TABLE_COUNT

    async def get_tables_overview(self) -> List[TableOverview]:
        unpaid = await order_service.get_unpaid_orders()
        by_table: dict[str, list] = {}
        for order in unpaid:
            by_table.setdefault(str(order.get("table_number")), []).append(order)

        overview = []
        for t in range(1, settings.TABLE_COUNT + 1):
            orders = by_table.get(str(t), [])
            overview.append(
                TableOverview(
                    table_number=str(t),
                    is_occupied=len(orders) > 0,
                    active_order_count=sum(1 for o in orders if o.get("status") in KITCHEN_STATUSES),
                    total_unpaid_amount=sum(o.get("total_amount", 0) for o in orders),
                    needs_bill=any(o.get("bill_requested") for o in orders),
                )
            )
        return overview

    async def get_table_details(self, table_number: str) -> TableDetailResponse:
        orders = await order_service.get_unpaid_orders(table_number)
        return TableDetailResponse(
            table_number=str(table_number),
            is_occupied=len(orders) > 0,
            needs_bill=any(o.get("bill_requested") for o in orders),
            orders=orders,
            total_bill=sum(o.get("total_amount", 0) for o in orders),
        )


table_service = TableService()
