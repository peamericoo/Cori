from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy.orm import Session

from app.api.browser_auth import guard, login_response, trusted_origin
from app.core.dependencies import AuthContext, get_account, get_db
from app.schemas.auth import (
    EmptyRequest,
    PasskeyChallenge,
    PasskeyRevocation,
    PasskeySummary,
    RememberedResponse,
    TokenPairResponse,
    VerifyLoginPasskey,
    VerifyPasskey,
)
from app.services import passkeys
from app.services.auth_service import AuthServiceError

router = APIRouter(prefix="/auth/passkeys", tags=["auth"])
Origin = Annotated[str, Depends(trusted_origin)]
Account = Annotated[AuthContext, Depends(get_account)]
DB = Annotated[Session, Depends(get_db)]


@router.get("")
def list_keys(ctx: Account, db: DB) -> list[PasskeySummary]:
    return passkeys.list_keys(db, ctx)


@router.delete("/{key_id}")
def remove_key(key_id: UUID, origin: Origin, ctx: Account, db: DB) -> PasskeyRevocation:
    current = passkeys.remove_key(db, ctx, key_id)
    return PasskeyRevocation(success=True, current_revoked=current)


@router.post("/register/options")
def register_options(
    request: Request, payload: EmptyRequest, origin: Origin, ctx: Account, db: DB
) -> PasskeyChallenge:
    guard(request, str(ctx.user_id), scope="register-options")
    return passkeys.register_options(db, ctx, origin)


@router.post("/register/verify")
def register(
    request: Request, payload: VerifyPasskey, origin: Origin, ctx: Account, db: DB
) -> PasskeySummary:
    guard(request, str(ctx.user_id), scope="register-verify")
    return passkeys.register(db, ctx, origin, payload)


@router.post("/login/options")
def login_options(request: Request, payload: EmptyRequest, origin: Origin) -> PasskeyChallenge:
    guard(request, scope="login-options", source_limit=30)
    return passkeys.login_options(origin)


@router.post("/login/verify")
def login(
    request: Request, response: Response, payload: VerifyLoginPasskey, origin: Origin, db: DB
) -> TokenPairResponse | RememberedResponse:
    credential_id = payload.credential.get("id")
    guard(
        request,
        credential_id if isinstance(credential_id, str) else None,
        scope="login-verify",
        source_limit=30,
    )
    try:
        bundle = passkeys.login(db, origin, payload, remember=payload.remember)
    except AuthServiceError as exc:
        raise HTTPException(status_code=401, detail="Sessão indisponível.") from exc
    return login_response(response, bundle, origin if payload.remember else None)
