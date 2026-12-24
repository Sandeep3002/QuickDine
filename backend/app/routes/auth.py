from fastapi import APIRouter, HTTPException
from app.auth import check_password, create_token
from app.config import settings
from app.schemas.auth import LoginRequest, LoginResponse

router = APIRouter(prefix="/api/auth", tags=["Auth"])


@router.post("/login", response_model=LoginResponse)
async def login(body: LoginRequest):
    """Exchanges a staff password for a bearer token."""
    configured = settings.OWNER_PASSWORD if body.role == "owner" else settings.KITCHEN_PASSWORD
    if not configured:
        raise HTTPException(
            status_code=503,
            detail=f"{body.role.upper()}_PASSWORD is not configured on the server",
        )
    if not check_password(body.role, body.password):
        raise HTTPException(status_code=401, detail="Incorrect password")

    token, expires_at = create_token(body.role)
    return LoginResponse(access_token=token, role=body.role, expires_at=expires_at)
