from datetime import UTC, datetime
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.api.browser_auth import (
    cookie_name,
    forget_cookie,
    guard,
    login_response,
    remember_cookie,
    trusted_origin,
)
from app.core.dependencies import AuthContext, get_account, get_auth_context, get_db, get_tenant_db
from app.models import AuthRefreshToken
from app.schemas.auth import (
    AccessSession,
    ActivationRequest,
    EmptyRequest,
    Identity,
    LoginRequest,
    LogoutRequest,
    LogoutResponse,
    ProfileResponse,
    RefreshRequest,
    RememberedResponse,
    TokenPairResponse,
)
from app.services.activation import activate
from app.services.auth_service import AuthServiceError, auth_service

router = APIRouter(prefix="/auth", tags=["auth"])


@router.post("/login")
def login(
    request: Request, response: Response, payload: LoginRequest, db: Session = Depends(get_db)
) -> TokenPairResponse | RememberedResponse:
    origin = trusted_origin(request) if payload.remember else None
    guard(request, payload.email.strip().lower())
    try:
        bundle = auth_service.login(
            db, email=payload.email, password=payload.password, remember_origin=origin
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    return login_response(response, bundle, origin)


@router.post("/remember")
def remember(
    request: Request,
    response: Response,
    payload: RefreshRequest,
    origin: str = Depends(trusted_origin),
    context: AuthContext = Depends(get_account),
    db: Session = Depends(get_db),
) -> RememberedResponse:
    guard(request, str(context.user_id), scope="remember")
    try:
        bundle = auth_service.refresh(
            db, refresh_token=payload.refresh_token, cookie_origin=origin, upgrade=context
        )
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc
    return remember_cookie(response, origin, bundle)


@router.post("/resume")
def resume(
    request: Request,
    response: Response,
    payload: EmptyRequest,
    origin: str = Depends(trusted_origin),
    db: Session = Depends(get_db),
) -> RememberedResponse:
    guard(request, scope="resume")
    cookie = request.cookies.get(cookie_name(origin))
    if not cookie:
        raise HTTPException(401, "Sessão encerrada.")
    try:
        bundle = auth_service.refresh(db, refresh_token=cookie, cookie_origin=origin)
    except AuthServiceError as exc:
        raise HTTPException(status_code=401, detail="Sessão encerrada.") from exc
    return remember_cookie(response, origin, bundle)


@router.post("/forget")
def forget(
    request: Request,
    response: Response,
    payload: EmptyRequest,
    origin: str = Depends(trusted_origin),
    db: Session = Depends(get_db),
) -> LogoutResponse:
    cookie = request.cookies.get(cookie_name(origin))
    if cookie:
        try:
            auth_service.logout(db, refresh_token=cookie, cookie_origin=origin)
        except AuthServiceError:
            # An expired or already revoked cookie can still be safely cleared.
            pass
    forget_cookie(response, origin)
    return LogoutResponse(success=True)


@router.post("/refresh", response_model=TokenPairResponse)
def refresh(payload: RefreshRequest, db: Session = Depends(get_db)) -> TokenPairResponse:
    try:
        bundle = auth_service.refresh(db, refresh_token=payload.refresh_token)
    except AuthServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    return TokenPairResponse.model_validate(bundle, from_attributes=True)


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
    auth_service.revoke(row)
    return LogoutResponse(success=True)


@router.post("/activate")
def activate_account(
    request: Request, payload: ActivationRequest, db: Session = Depends(get_db)
) -> LogoutResponse:
    guard(request, payload.token)
    activate(db, payload.token, payload.password)
    return LogoutResponse(success=True)
