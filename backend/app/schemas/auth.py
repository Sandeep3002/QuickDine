from pydantic import BaseModel, Field
from typing import Literal


class LoginRequest(BaseModel):
    role: Literal["owner", "kitchen"]
    password: str = Field(..., min_length=1, max_length=200)


class LoginResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    role: str
    expires_at: int
