from typing import Optional
from urllib.parse import urlsplit
import asyncio
import motor.motor_asyncio
import logging
from app.config import settings

logger = logging.getLogger("quickdine.database")


class DatabaseManager:
    def __init__(self):
        self.client: Optional[motor.motor_asyncio.AsyncIOMotorClient] = None
        self.db = None
        self.use_memory_db: bool = False
        # In-memory storage structures for fallback mode (local development only)
        self.memory_orders: list[dict] = []
        self.memory_menu: list[dict] = []

    async def _mongo_port_open(self) -> bool:
        """Quick TCP probe for plain mongodb:// URLs, so no pymongo client (and its background
        threads) is created when MongoDB isn't running locally. SRV/Atlas URLs skip the probe."""
        if not settings.MONGO_URL.startswith("mongodb://"):
            return True
        try:
            first_host = urlsplit(settings.MONGO_URL).netloc.rsplit("@", 1)[-1].split(",")[0]
            host, _, port = first_host.rpartition(":") if ":" in first_host else (first_host, "", "27017")
            _, writer = await asyncio.wait_for(
                asyncio.open_connection(host.strip("[]") or "localhost", int(port or 27017)),
                timeout=settings.MONGO_TIMEOUT_MS / 1000,
            )
            writer.close()
            await writer.wait_closed()
            return True
        except (OSError, ValueError, asyncio.TimeoutError):
            return False

    async def connect_to_storage(self):
        """Connects to MongoDB. Falls back to in-memory storage only when ALLOW_MEMORY_DB is enabled."""
        try:
            if not await self._mongo_port_open():
                raise ConnectionError(f"cannot reach {settings.MONGO_URL}")
            self.client = motor.motor_asyncio.AsyncIOMotorClient(
                settings.MONGO_URL,
                serverSelectionTimeoutMS=settings.MONGO_TIMEOUT_MS
            )
            await self.client.server_info()
            self.db = self.client[settings.DB_NAME]
            self.use_memory_db = False
            await self._ensure_indexes()
            logger.info("Connected to MongoDB successfully!")
        except Exception as e:
            if not settings.ALLOW_MEMORY_DB:
                logger.error(f"MongoDB connection failed ({e}) and ALLOW_MEMORY_DB is false.")
                raise
            logger.warning(f"MongoDB connection failed ({e}). Using in-memory storage; data is lost on restart.")
            if self.client:
                self.client.close()
                self.client = None
            self.use_memory_db = True

    async def _ensure_indexes(self):
        orders = self.db.get_collection("orders")
        await orders.create_index("id", unique=True)
        await orders.create_index("client_request_id", unique=True, sparse=True)
        await orders.create_index([("table_number", 1), ("status", 1)])
        await self.db.get_collection("menu").create_index("id", unique=True)

    async def close_connection(self):
        if self.client:
            self.client.close()
            logger.info("MongoDB client connection closed.")

    @property
    def orders_collection(self):
        if not self.use_memory_db and self.db is not None:
            return self.db.get_collection("orders")
        return None

    @property
    def menu_collection(self):
        if not self.use_memory_db and self.db is not None:
            return self.db.get_collection("menu")
        return None


db_manager = DatabaseManager()
