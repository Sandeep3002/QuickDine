import os
import secrets
import logging
from pydantic import BaseModel

try:
    from dotenv import load_dotenv
    load_dotenv()
except ImportError:  # python-dotenv is optional at runtime
    pass

logger = logging.getLogger("quickdine.config")


def _env_bool(name: str, default: bool) -> bool:
    return os.getenv(name, str(default)).strip().lower() in ("1", "true", "yes", "on")


def _env_list(name: str, default: str) -> list[str]:
    return [o.strip() for o in os.getenv(name, default).split(",") if o.strip()]


class Settings(BaseModel):
    APP_NAME: str = "QuickDine API"
    APP_VERSION: str = "1.1.0"

    # MongoDB Config
    # MONGODB_URI is what Vercel's MongoDB Atlas integration sets automatically
    MONGO_URL: str = os.getenv("MONGO_URL") or os.getenv("MONGODB_URI") or "mongodb://localhost:27017"
    DB_NAME: str = os.getenv("DB_NAME", "quickdine")
    MONGO_TIMEOUT_MS: int = 2000
    # In production set ALLOW_MEMORY_DB=false so a bad MONGO_URL fails loudly instead of losing data
    ALLOW_MEMORY_DB: bool = _env_bool("ALLOW_MEMORY_DB", True)

    # Restaurant layout
    TABLE_COUNT: int = int(os.getenv("TABLE_COUNT", "10"))

    # CORS: comma-separated list of allowed frontend origins
    CORS_ORIGINS: list[str] = _env_list(
        "CORS_ORIGINS", "http://localhost:5173,http://127.0.0.1:5173"
    )
    # Also allow any Vercel deployment of the frontend (auth uses bearer tokens, not cookies)
    CORS_ORIGIN_REGEX: str = os.getenv("CORS_ORIGIN_REGEX", r"https://.*\.vercel\.app")

    # Staff auth. When false, the owner/kitchen dashboards and staff endpoints are open to anyone.
    AUTH_REQUIRED: bool = _env_bool("AUTH_REQUIRED", False)
    OWNER_PASSWORD: str = os.getenv("OWNER_PASSWORD", "")
    KITCHEN_PASSWORD: str = os.getenv("KITCHEN_PASSWORD", "")
    AUTH_SECRET: str = os.getenv("AUTH_SECRET", "")
    TOKEN_TTL_SECONDS: int = int(os.getenv("TOKEN_TTL_SECONDS", str(12 * 60 * 60)))

    # Swagger docs (disable in production)
    ENABLE_DOCS: bool = _env_bool("ENABLE_DOCS", True)


settings = Settings()

if not settings.AUTH_SECRET:
    # Tokens will stop working after a restart; set AUTH_SECRET in production.
    settings.AUTH_SECRET = secrets.token_urlsafe(32)
    logger.warning("AUTH_SECRET not set; using a random per-process secret.")
