from fastapi import APIRouter, Depends, HTTPException, Query
from typing import List, Optional
from app.auth import require_owner, require_staff
from app.schemas.orders import OrderCreate, OrderResponse, OrderStatusUpdate
from app.services.order_service import OrderError, order_service

router = APIRouter(prefix="/api/orders", tags=["Orders"])


@router.post("", response_model=OrderResponse, status_code=201)
async def create_order(order: OrderCreate):
    """Creates a new table order (public: used by customers after scanning the table QR)."""
    try:
        return await order_service.create_order(order)
    except OrderError as e:
        raise HTTPException(status_code=400, detail=str(e))


@router.get("", response_model=List[OrderResponse], dependencies=[Depends(require_staff)])
async def get_orders(
    table_number: Optional[str] = Query(None, description="Filter orders by table number"),
    status: Optional[str] = Query(None, description="Filter by status; comma-separate several, e.g. pending,preparing"),
):
    """Retrieves orders with optional table or status filtering (staff only)."""
    statuses = {s.strip() for s in status.split(",") if s.strip()} if status else None
    return await order_service.get_orders(table_number=table_number, statuses=statuses)


@router.get("/{order_id}", response_model=OrderResponse, dependencies=[Depends(require_staff)])
async def get_order_by_id(order_id: str):
    order = await order_service.get_order_by_id(order_id)
    if not order:
        raise HTTPException(status_code=404, detail="Order not found")
    return order


@router.put("/{order_id}/status", response_model=OrderResponse)
async def update_order_status(
    order_id: str,
    body: OrderStatusUpdate,
    role: str = Depends(require_staff),
):
    """Moves an order through the workflow. Kitchen: preparing/ready/served. Owner: any valid step."""
    try:
        return await order_service.update_order_status(order_id, body.status.value, role)
    except LookupError:
        raise HTTPException(status_code=404, detail="Order not found")
    except OrderError as e:
        raise HTTPException(status_code=409, detail=str(e))


@router.delete("/{order_id}", dependencies=[Depends(require_owner)])
async def delete_order(order_id: str):
    """Permanently deletes an order (owner only)."""
    if not await order_service.delete_order(order_id):
        raise HTTPException(status_code=404, detail="Order not found")
    return {"message": f"Order {order_id} deleted successfully"}
