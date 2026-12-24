from fastapi import APIRouter, Depends, HTTPException
from typing import List
from app.auth import require_owner, require_staff
from app.schemas.orders import OrderResponse
from app.schemas.tables import TableBillResponse, TableDetailResponse, TableOverview
from app.services.order_service import order_service
from app.services.table_service import table_service

router = APIRouter(prefix="/api/tables", tags=["Tables"])


def _validate(table_number: str) -> str:
    if not table_service.is_valid_table(table_number):
        raise HTTPException(status_code=404, detail="Unknown table")
    return str(int(table_number))


@router.get("", response_model=List[TableOverview], dependencies=[Depends(require_staff)])
async def get_tables_overview():
    """Occupancy, active order counts and unpaid totals for every table (staff only)."""
    return await table_service.get_tables_overview()


@router.get("/{table_number}", response_model=TableDetailResponse, dependencies=[Depends(require_staff)])
async def get_table_detail(table_number: str):
    """Unpaid orders and running bill for one table (staff only)."""
    return await table_service.get_table_details(_validate(table_number))


@router.get("/{table_number}/orders", response_model=List[OrderResponse])
async def get_table_orders(table_number: str):
    """Public: the table's current unpaid orders, so diners can follow kitchen status."""
    return await order_service.get_unpaid_orders(_validate(table_number))


@router.post("/{table_number}/bill", response_model=TableBillResponse)
async def request_bill(table_number: str):
    """Public: diner asks for the bill. Flags existing orders; never creates new ones."""
    table = _validate(table_number)
    orders = await order_service.request_bill(table)
    if not orders:
        raise HTTPException(status_code=409, detail="No unpaid orders for this table")
    return TableBillResponse(
        table_number=table,
        orders_updated=len(orders),
        total_bill=sum(o.get("total_amount", 0) for o in orders),
    )


@router.post("/{table_number}/settle", response_model=TableBillResponse, dependencies=[Depends(require_owner)])
async def settle_table(table_number: str):
    """Owner marks every unpaid order of the table as paid and frees the table."""
    table = _validate(table_number)
    orders = await order_service.settle_table(table)
    return TableBillResponse(
        table_number=table,
        orders_updated=len(orders),
        total_bill=sum(o.get("total_amount", 0) for o in orders),
    )
