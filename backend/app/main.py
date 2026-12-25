import asyncio
from contextlib import asynccontextmanager
from fastapi import FastAPI, Request
from fastapi.middleware.cors import CORSMiddleware
from app.config import settings
from app.database.database import db_manager
from app.services.menu_service import menu_service
from app.routes.auth import router as auth_router
from app.routes.orders import router as orders_router
from app.routes.menu import router as menu_router
from app.routes.tables import router as tables_router
from app.routes.health import router as health_router


_init_lock = asyncio.Lock()
_ready = False


async def ensure_storage_ready():
    global _ready
    if _ready:
        return
    async with _init_lock:
        if not _ready:
            await db_manager.connect_to_storage()
            await menu_service.seed_initial_menu()
            _ready = True


@asynccontextmanager
async def lifespan(app: FastAPI):
    await ensure_storage_ready()
    yield
    await db_manager.close_connection()


app = FastAPI(
    title=settings.APP_NAME,
    version=settings.APP_VERSION,
    description="Backend API for QuickDine QR Code Dining & Table Ordering System",
    lifespan=lifespan,
    docs_url="/docs" if settings.ENABLE_DOCS else None,
    redoc_url="/redoc" if settings.ENABLE_DOCS else None,
    openapi_url="/openapi.json" if settings.ENABLE_DOCS else None,
    redirect_slashes=True,
)

# Bearer tokens are sent in headers, so cookies/credentials are not needed
app.add_middleware(
    CORSMiddleware,
    allow_origins=settings.CORS_ORIGINS,
    allow_origin_regex=settings.CORS_ORIGIN_REGEX or None,
    allow_credentials=False,
    allow_methods=["GET", "POST", "PUT", "DELETE", "OPTIONS"],
    allow_headers=["Authorization", "Content-Type"],
)

# Serverless hosts (Vercel) may skip lifespan, so also connect on the first request
@app.middleware("http")
async def storage_ready_middleware(request: Request, call_next):
    await ensure_storage_ready()
    return await call_next(request)


app.include_router(auth_router)
app.include_router(orders_router)
app.include_router(menu_router)
app.include_router(tables_router)
app.include_router(health_router)


@app.get("/", tags=["Root"])
async def root():
    return {"app_name": settings.APP_NAME, "version": settings.APP_VERSION, "status": "online"}
