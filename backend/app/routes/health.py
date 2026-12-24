from fastapi import APIRouter
from app.database.database import db_manager

router = APIRouter(prefix="/api/health", tags=["Health"])


@router.get("")
async def health_check():
    """Liveness check used by the hosting platform."""
    return {
        "status": "online",
        "database": "memory" if db_manager.use_memory_db else "mongodb",
    }
