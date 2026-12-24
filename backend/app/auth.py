import base64
import hashlib
import hmac
import time
from typing import Optional

from fastapi import Depends, HTTPException, status
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer

from app.config import settings

ROLES = ("owner", "kitchen")

_bearer = HTTPBearer(auto_error=False)


def _sign(payload: str) -> str:
    digest = hmac.new(settings.AUTH_SECRET.encode(), payload.encode(), hashlib.sha256).digest()
    return base64.urlsafe_b64encode(digest).decode().rstrip("=")


def create_token(role: str) -> tuple[str, int]:
    expires_at = int(time.time()) + settings.TOKEN_TTL_SECONDS
    payload = f"{role}.{expires_at}"
    return f"{payload}.{_sign(payload)}", expires_at


def verify_token(token: str) -> Optional[str]:
    """Returns the role encoded in a valid, unexpired token, else None."""
    try:
        role, expires_at, signature = token.split(".")
    except ValueError:
        return None
    if role not in ROLES:
        return None
    if not hmac.compare_digest(signature, _sign(f"{role}.{expires_at}")):
        return None
    if not expires_at.isdigit() or int(expires_at) < time.time():
        return None
    return role


def check_password(role: str, password: str) -> bool:
    expected = settings.OWNER_PASSWORD if role == "owner" else settings.KITCHEN_PASSWORD
    if not expected:
        return False
    return hmac.compare_digest(password.encode(), expected.encode())


def require_roles(*allowed: str):
    """FastAPI dependency: request must carry a Bearer token for one of the allowed roles."""

    async def dependency(
        creds: Optional[HTTPAuthorizationCredentials] = Depends(_bearer),
    ) -> str:
        if not settings.AUTH_REQUIRED:
            return "owner"  # login disabled: treat every caller as full staff
        if creds is None or creds.scheme.lower() != "bearer":
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Login required",
                headers={"WWW-Authenticate": "Bearer"},
            )
        role = verify_token(creds.credentials)
        if role is None:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Session expired or invalid. Please log in again.",
                headers={"WWW-Authenticate": "Bearer"},
            )
        if role not in allowed:
            raise HTTPException(status_code=status.HTTP_403_FORBIDDEN, detail="Not allowed for this role")
        return role

    return dependency


require_staff = require_roles("owner", "kitchen")
require_owner = require_roles("owner")
