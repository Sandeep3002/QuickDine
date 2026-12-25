# Vercel serverless entry point when the Vercel project root is frontend/.
# The install step copies backend/app to frontend/api/app; locally it falls back to ../../backend.
import asyncio
import os
import sys

_here = os.path.dirname(os.path.abspath(__file__))
if not os.path.isdir(os.path.join(_here, "app")):
    sys.path.insert(0, os.path.join(_here, "..", "..", "backend"))
else:
    sys.path.insert(0, _here)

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
