from datetime import datetime
from typing import Literal
from uuid import UUID

from pydantic import BaseModel, ConfigDict, Field, StrictBool


class LoginRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    remember: StrictBool = False
    email: str = Field(min_length=5, max_length=255)
    password: str = Field(min_length=3, max_length=128)


class RefreshRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    refresh_token: str = Field(min_length=20, max_length=4096)


class LogoutRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    refresh_token: str = Field(min_length=20, max_length=4096)


class RememberedResponse(BaseModel):
    access_token: str
    token_type: str = "bearer"
    access_expires_in: int
    refresh_expires_in: int


class TokenPairResponse(RememberedResponse):
    refresh_token: str


class EmptyRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")


class PasskeyChallenge(BaseModel):
    challenge_id: UUID
    publicKey: dict[str, object]


class VerifyPasskey(EmptyRequest):
    challenge_id: UUID
    credential: dict[str, object]


class VerifyLoginPasskey(VerifyPasskey):
    remember: StrictBool = False


class PasskeySummary(BaseModel):
    id: UUID
    created_at: datetime
    last_used_at: datetime | None


class PasskeyRevocation(BaseModel):
    success: bool
    current_revoked: bool


class LogoutResponse(BaseModel):
    success: bool


class ProfileResponse(BaseModel):
    user_id: str
    tenant_id: str
    psychologist_id: str | None
    email: str
    full_name: str
    onboarding_completed: bool


class ActivationRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")
    token: str = Field(min_length=32, max_length=128)
    password: str = Field(min_length=12, max_length=128)


class Identity(BaseModel):
    user_id: UUID
    role: Literal["patient", "professional"]


class AccessSession(BaseModel):
    id: UUID
    expires_at: datetime
    current: bool
