import hmac
from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request
from redis.exceptions import RedisError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.dependencies import AuthContext, get_account, get_auth_context, get_db, get_tenant_db
from app.core.redis_client import redis_client
from app.models import AuthRefreshToken
from app.schemas.auth import (
    AccessSession,
    ActivationRequest,
    Identity,
    LoginRequest,
    LogoutRequest,
    LogoutResponse,
    ProfileResponse,
    RefreshRequest,
    TokenPairResponse,
)
from app.services.activation import activate
from app.services.auth_service import AuthServiceError, auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login", response_model=TokenPairResponse)
def login(
    request: Request, payload: LoginRequest, db: Session = Depends(get_db)
) -> TokenPairResponse:
    _guard(request, payload.email.strip().lower())
    try:
        bundle = auth_service.login(db, email=payload.email, password=payload.password)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    return TokenPairResponse(
        access_token=bundle.access_token,
        refresh_token=bundle.refresh_token,
        access_expires_in=bundle.access_expires_in,
        refresh_expires_in=bundle.refresh_expires_in,
    )


@router.post("/refresh", response_model=TokenPairResponse)
def refresh(payload: RefreshRequest, db: Session = Depends(get_db)) -> TokenPairResponse:
    try:
        bundle = auth_service.refresh(db, refresh_token=payload.refresh_token)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    return TokenPairResponse(
        access_token=bundle.access_token,
        refresh_token=bundle.refresh_token,
        access_expires_in=bundle.access_expires_in,
        refresh_expires_in=bundle.refresh_expires_in,
    )


@router.post("/logout", response_model=LogoutResponse)
def logout(payload: LogoutRequest, db: Session = Depends(get_db)) -> LogoutResponse:
    try:
        auth_service.logout(db, refresh_token=payload.refresh_token)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    return LogoutResponse(success=True)


@router.get("/me", response_model=ProfileResponse)
def me(
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_tenant_db),
) -> ProfileResponse:
    try:
        profile = auth_service.profile(db, context=context)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    return ProfileResponse(
        user_id=str(profile.user_id),
        tenant_id=str(profile.tenant_id),
        psychologist_id=str(profile.psychologist_id) if profile.psychologist_id else None,
        email=profile.email,
        full_name=profile.full_name,
        onboarding_completed=profile.onboarding_completed,
    )


@router.get("/identity")
def identity(context: AuthContext = Depends(get_account)) -> Identity:
    return Identity(
        user_id=context.user_id, role="patient" if context.patient_id else "professional"
    )


@router.get("/sessions")
def sessions(
    context: AuthContext = Depends(get_account), db: Session = Depends(get_db)
) -> list[AccessSession]:
    rows = db.scalars(
        select(AuthRefreshToken)
        .where(
            AuthRefreshToken.user_id == context.user_id,
            AuthRefreshToken.revoked_at.is_(None),
            AuthRefreshToken.expires_at > datetime.now(UTC),
        )
        .order_by(AuthRefreshToken.created_at.desc())
    )
    return [
        AccessSession(id=row.id, expires_at=row.expires_at, current=row.id == context.session_id)
        for row in rows
    ]


@router.delete("/sessions/{session_id}")
def revoke(
    session_id: UUID, context: AuthContext = Depends(get_account), db: Session = Depends(get_db)
) -> LogoutResponse:
    row = db.scalar(
        select(AuthRefreshToken)
        .where(AuthRefreshToken.id == session_id, AuthRefreshToken.user_id == context.user_id)
        .with_for_update()
    )
    if row is None:
        raise HTTPException(404, "Sessão não encontrada.")
    if row.revoked_at or row.expires_at <= datetime.now(UTC):
        raise HTTPException(409, "A sessão mudou. Atualize a lista antes de revogar.")
    row.revoked_at = datetime.now(UTC)
    row.web_push_subscription = None
    row.device_token = row.device_platform = None
    return LogoutResponse(success=True)


def _guard(request: Request, identity: str) -> None:
    # Separate fixed windows for origin and account. Neither identifier is stored verbatim.
    source = request.client.host if request.client else "unknown"
    for scope, value, limit in (("source", source, 120), ("account", identity, 12)):
        digest = hmac.digest(settings.jwt_secret_key.encode(), value.encode(), "sha256").hex()
        key = f"cori:access:{scope}:{digest}"
        try:
            with redis_client.pipeline() as pipe:
                pipe.incr(key)
                pipe.expire(key, 60, nx=True)
                count, _ = pipe.execute()
        except RedisError as exc:
            raise HTTPException(503, "Acesso temporariamente indisponível.") from exc
        if count > limit:
            raise HTTPException(
                429, "Aguarde antes de tentar novamente.", headers={"Retry-After": "60"}
            )


@router.post("/activate")
def activate_account(
    request: Request, payload: ActivationRequest, db: Session = Depends(get_db)
) -> LogoutResponse:
    _guard(request, payload.token)
    activate(db, payload.token, payload.password)
    return LogoutResponse(success=True)
