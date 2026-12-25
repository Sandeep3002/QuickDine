# Vercel serverless entry point: serves the FastAPI backend under /api on the same domain as the frontend
import asyncio
import os
import sys

sys.path.insert(0, os.path.join(os.path.dirname(os.path.dirname(os.path.abspath(__file__))), "backend"))

from app.main import app as fastapi_app  # noqa: E402
from app.database.database import db_manager  # noqa: E402
from app.services.menu_service import menu_service  # noqa: E402

_init_lock = asyncio.Lock()
_ready = False


async def _ensure_ready():
    # Serverless runtimes may not run FastAPI's lifespan, so connect on the first request per instance
    global _ready
    if _ready:
        return
    async with _init_lock:
        if not _ready:
            await db_manager.connect_to_storage()
            await menu_service.seed_initial_menu()
            _ready = True


async def app(scope, receive, send):
    if scope["type"] == "http":
        await _ensure_ready()
    await fastapi_app(scope, receive, send)
