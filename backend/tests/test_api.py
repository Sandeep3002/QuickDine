import os

os.environ.update({
    "MONGO_URL": "mongodb://127.0.0.1:1",  # unreachable -> in-memory store
    "ALLOW_MEMORY_DB": "true",
    "AUTH_REQUIRED": "true",
    "OWNER_PASSWORD": "owner-pass",
    "KITCHEN_PASSWORD": "kitchen-pass",
    "AUTH_SECRET": "test-secret",
    "CORS_ORIGINS": "http://localhost:5173",
})

import pytest
from fastapi.testclient import TestClient

from app.main import app
from app.database.database import db_manager


@pytest.fixture()
def client():
    with TestClient(app) as c:
        db_manager.memory_orders.clear()
        yield c


def login(client, role):
    r = client.post("/api/auth/login", json={"role": role, "password": f"{role}-pass"})
    assert r.status_code == 200, r.text
    return {"Authorization": f"Bearer {r.json()['access_token']}"}


def place(client, table=3, items=None, request_id=None):
    body = {"table_number": table, "items": items or [{"menu_id": "menu-1", "quantity": 2}]}
    if request_id:
        body["client_request_id"] = request_id
    return client.post("/api/orders", json=body)


def test_menu_public(client):
    r = client.get("/api/menu")
    assert r.status_code == 200
    assert any(i["id"] == "menu-1" for i in r.json())
    assert all("_id" not in i for i in r.json())


def test_total_computed_on_server(client):
    r = place(client, items=[{"menu_id": "menu-1", "quantity": 2}, {"menu_id": "menu-5", "quantity": 1}])
    assert r.status_code == 201, r.text
    assert r.json()["total_amount"] == 340 * 2 + 210
    # Client-supplied totals/prices are rejected (extra fields ignored, price not accepted)
    r = client.post("/api/orders", json={"table_number": 3, "total_amount": 0,
                                         "items": [{"menu_id": "menu-1", "quantity": 1, "price": "₹0"}]})
    assert r.json()["total_amount"] == 340


def test_order_validation(client):
    assert place(client, items=[{"menu_id": "nope", "quantity": 1}]).status_code == 400
    assert place(client, table=99).status_code == 400
    assert place(client, table=0).status_code == 422
    assert place(client, items=[{"menu_id": "menu-1", "quantity": 0}]).status_code == 422


def test_idempotent_create(client):
    a = place(client, request_id="abcdef123456")
    b = place(client, request_id="abcdef123456")
    assert a.json()["id"] == b.json()["id"]
    assert len(db_manager.memory_orders) == 1


def test_write_endpoints_require_auth(client):
    oid = place(client).json()["id"]
    assert client.get("/api/orders").status_code == 401
    assert client.get("/api/tables").status_code == 401
    assert client.put(f"/api/orders/{oid}/status", json={"status": "preparing"}).status_code == 401
    assert client.delete(f"/api/orders/{oid}").status_code == 401
    assert client.post("/api/tables/3/settle").status_code == 401
    assert client.post("/api/menu", json={}).status_code == 401
    bad = {"Authorization": "Bearer owner.9999999999.forged"}
    assert client.get("/api/orders", headers=bad).status_code == 401
    assert client.post("/api/auth/login", json={"role": "owner", "password": "wrong"}).status_code == 401


def test_kitchen_workflow_and_role_limits(client):
    k = login(client, "kitchen")
    oid = place(client).json()["id"]
    url = f"/api/orders/{oid}/status"
    assert client.put(url, json={"status": "preparing"}, headers=k).status_code == 200
    # Same status again is a no-op, not a 404
    assert client.put(url, json={"status": "preparing"}, headers=k).status_code == 200
    assert client.put(url, json={"status": "paid"}, headers=k).status_code == 409
    assert client.put(url, json={"status": "ready_for_waiter"}, headers=k).status_code == 200
    assert client.put(url, json={"status": "served"}, headers=k).status_code == 200
    assert client.put(url, json={"status": "pending"}, headers=k).status_code == 409
    assert client.post("/api/tables/3/settle", headers=k).status_code == 403
    assert client.put("/api/orders/QD-NOPE/status", json={"status": "preparing"}, headers=k).status_code == 404
    active = client.get("/api/orders?status=pending,preparing,ready_for_waiter", headers=k).json()
    assert active == []


def test_bill_does_not_double_count(client):
    o = login(client, "owner")
    place(client, table=2)
    place(client, table=2, items=[{"menu_id": "menu-7", "quantity": 1}])
    expected = 340 * 2 + 230

    r = client.post("/api/tables/2/bill")
    assert r.status_code == 200 and r.json()["total_bill"] == expected
    client.post("/api/tables/2/bill")  # repeat press
    assert len(db_manager.memory_orders) == 2

    tables = {t["table_number"]: t for t in client.get("/api/tables", headers=o).json()}
    assert tables["2"]["total_unpaid_amount"] == expected
    assert tables["2"]["needs_bill"] is True
    # Kitchen still sees bill-flagged orders that aren't cooked yet
    assert tables["2"]["active_order_count"] == 2

    detail = client.get("/api/tables/2", headers=o).json()
    assert detail["total_bill"] == expected and len(detail["orders"]) == 2

    public = client.get("/api/tables/2/orders").json()
    assert len(public) == 2 and all(p["bill_requested"] for p in public)

    r = client.post("/api/tables/2/settle", headers=o)
    assert r.json()["orders_updated"] == 2
    tables = {t["table_number"]: t for t in client.get("/api/tables", headers=o).json()}
    assert tables["2"]["is_occupied"] is False and tables["2"]["total_unpaid_amount"] == 0
    assert client.get("/api/tables/2/orders").json() == []


def test_bill_without_orders(client):
    assert client.post("/api/tables/5/bill").status_code == 409
    assert client.post("/api/tables/abc/bill").status_code == 404
    assert client.get("/api/tables/11/orders").status_code == 404


def test_owner_cancel_and_menu_add(client):
    o = login(client, "owner")
    oid = place(client).json()["id"]
    assert client.put(f"/api/orders/{oid}/status", json={"status": "cancelled"}, headers=o).status_code == 200
    r = client.post("/api/menu", headers=o, json={
        "title": "Masala Dosa", "desc": "Crispy", "price": "₹150", "category": "indian", "img": "/dosa.png"})
    assert r.status_code == 201, r.text
    r = client.post("/api/menu", headers=o, json={
        "title": "x", "desc": "y", "price": "₹1", "category": "indian", "img": "javascript:alert(1)"})
    assert r.status_code == 422


def test_cors(client):
    r = client.options("/api/orders", headers={"Origin": "https://evil.example", "Access-Control-Request-Method": "POST"})
    assert r.headers.get("access-control-allow-origin") is None
    r = client.options("/api/orders", headers={"Origin": "http://localhost:5173", "Access-Control-Request-Method": "POST"})
    assert r.headers.get("access-control-allow-origin") == "http://localhost:5173"
