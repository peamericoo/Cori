from collections.abc import Generator
from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from fastapi import Depends, HTTPException, Request
from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.core.security import TokenType, TokenValidationError, decode_token, oauth2_scheme
from app.models import AuthRefreshToken, Patient, Psychologist, User


@dataclass(frozen=True)
class AuthContext:
    user_id: UUID
    tenant_id: UUID
    session_id: UUID | None = None
    patient_id: UUID | None = None


def build_auth_context(token: str) -> AuthContext:
    data = decode_token(token, expected_type=TokenType.ACCESS)
    return AuthContext(data.user_id, data.tenant_id, data.jti)


def get_tenant_id_from_request(request: Request) -> UUID | None:
    try:
        return UUID(str(getattr(request.state, "tenant_id", None)))
    except ValueError:
        return None


def get_db() -> Generator[Session, None, None]:
    with SessionLocal() as db, db.begin():
        db.execute(text("SET LOCAL ROLE cori_app"))
        yield db
    from app.services.notification_outbox import flush_realtime

    flush_realtime(db)


def has_active_profile(db: Session, account: User) -> bool:
    if account.patient_id:
        active = db.scalar(
            select(Patient.id).where(
                Patient.id == account.patient_id,
                Patient.tenant_id == account.tenant_id,
                Patient.archived_at.is_(None),
            )
        )
    else:
        active = db.scalar(
            select(Psychologist.id).where(
                Psychologist.user_id == account.id, Psychologist.tenant_id == account.tenant_id
            )
        )
    return active is not None


def resolve_account(token: str, db: Session) -> AuthContext:
    ctx = build_auth_context(token)
    db.execute(
        text("SELECT set_config('app.current_tenant_id', :id, true)"), {"id": str(ctx.tenant_id)}
    )
    account = db.scalar(
        select(User)
        .join(AuthRefreshToken)
        .where(
            User.id == ctx.user_id,
            User.tenant_id == ctx.tenant_id,
            User.is_active.is_(True),
            AuthRefreshToken.id == ctx.session_id,
            AuthRefreshToken.tenant_id == ctx.tenant_id,
            AuthRefreshToken.revoked_at.is_(None),
            AuthRefreshToken.expires_at > datetime.now(UTC),
        )
    )
    if account is None:
        raise TokenValidationError("Sessão encerrada.")
    if not has_active_profile(db, account):
        raise TokenValidationError("Perfil indisponível.")
    return AuthContext(ctx.user_id, ctx.tenant_id, ctx.session_id, account.patient_id)


def get_account(token: str = Depends(oauth2_scheme), db: Session = Depends(get_db)) -> AuthContext:
    try:
        return resolve_account(token, db)
    except TokenValidationError as exc:
        raise HTTPException(401, str(exc)) from exc


def get_auth_context(context: AuthContext = Depends(get_account)) -> AuthContext:
    """Every legacy authenticated route requires an active professional."""
    if context.patient_id:
        raise HTTPException(403, "Acesso restrito à profissional.")
    return context


def get_patient(context: AuthContext = Depends(get_account)) -> AuthContext:
    if not context.patient_id:
        raise HTTPException(403, "Acesso restrito ao paciente.")
    return context


def get_tenant_db(
    context: AuthContext = Depends(get_auth_context), db: Session = Depends(get_db)
) -> Session:
    # FastAPI caches get_db per request. Keep authorization and writes in one transaction.
    return db
