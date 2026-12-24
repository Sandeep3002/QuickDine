from pydantic import BaseModel, Field
from typing import List
from app.schemas.orders import OrderResponse


class TableOverview(BaseModel):
    table_number: str
    is_occupied: bool
    active_order_count: int
    total_unpaid_amount: int
    needs_bill: bool = False


class TableDetailResponse(BaseModel):
    table_number: str
    is_occupied: bool
    needs_bill: bool = False
    orders: List[OrderResponse]
    total_bill: int


class TableBillResponse(BaseModel):
    table_number: str
    orders_updated: int = Field(..., description="Number of orders affected")
    total_bill: int
