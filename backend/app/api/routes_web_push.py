"""Each authenticated browser manages its current session's subscription only."""

from datetime import UTC, datetime
from typing import Annotated

from fastapi import APIRouter, Depends, HTTPException, Request, Response
from pydantic import BaseModel, ConfigDict, StrictBool
from sqlalchemy import select, update
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.dependencies import AuthContext, get_account, get_db, get_patient
from app.models import AuthRefreshToken, User
from app.services import web_push
from app.services.web_push import BrowserSubscription


def _origin(request: Request, response: Response) -> None:
    response.headers["Cache-Control"] = "no-store"
    sources = request.headers.getlist("origin")
    # Browsers may omit Origin on same-site GET. All writes require an explicit origin.
    if not sources and request.method == "GET":
        return
    if len(sources) != 1 or sources[0] not in settings.web_origins:
        raise HTTPException(403, "Origem não autorizada.")


router = APIRouter(prefix="/v1/push", tags=["web-push"], dependencies=[Depends(_origin)])
Account = Annotated[AuthContext, Depends(get_account)]
PatientAccess = Annotated[AuthContext, Depends(get_patient)]
DB = Annotated[Session, Depends(get_db)]


class Config(BaseModel):
    available: bool
    public_key: str | None


class Status(BaseModel):
    model_config = ConfigDict(extra="forbid")
    enabled: StrictBool


def _current(db: Session, ctx: AuthContext, *, lock: bool = False) -> AuthRefreshToken:
    query = select(AuthRefreshToken).where(
        AuthRefreshToken.id == ctx.session_id,
        AuthRefreshToken.tenant_id == ctx.tenant_id,
        AuthRefreshToken.user_id == ctx.user_id,
        AuthRefreshToken.revoked_at.is_(None),
        AuthRefreshToken.expires_at > datetime.now(UTC),
    )
    row = db.scalar(query.with_for_update() if lock else query)
    if row is None:
        raise HTTPException(401, "Sessão inválida.")
    return row


@router.get("/config")
def configuration(context: Account) -> Config:
    key = web_push.public_key() if settings.web_origins else None
    return Config(available=key is not None, public_key=key)


@router.get("/subscription")
def status(context: Account, db: DB) -> Status:
    data = _current(db, context).web_push_subscription
    return Status(enabled=web_push.stored(data) is not None)


@router.get("/reminders")
def reminder_status(context: PatientAccess, db: DB) -> Status:
    sub = web_push.stored(_current(db, context).web_push_subscription)
    return Status(enabled=sub is not None and sub.reminders_since_us is not None)


@router.put("/reminders")
def reminders(payload: Status, context: PatientAccess, db: DB) -> Status:
    row = _current(db, context, lock=True)
    sub = web_push.stored(row.web_push_subscription)
    if not sub:
        if payload.enabled:
            raise HTTPException(409, "Primeiro permita avisos neste aparelho.")
        return Status(enabled=False)
    if payload.enabled:
        if not web_push.public_key():
            raise HTTPException(503, "Avisos indisponíveis.")
        if sub.reminders_since_us is None:
            sub.reminders_since_us = int(datetime.now(UTC).timestamp() * 1_000_000)
    else:
        sub.reminders_since_us = None
    row.web_push_subscription = sub.model_dump()
    return payload


@router.put("/subscription")
def subscribe(payload: BrowserSubscription, context: Account, db: DB) -> Status:
    if payload.expired():
        raise HTTPException(422, "Inscrição expirada.")
    if not web_push.public_key():
        raise HTTPException(503, "Avisos neste dispositivo indisponíveis.")
    # Follow the same user -> session lock order as token rotation and global opt-out.
    user = db.scalar(
        select(User)
        .where(
            User.id == context.user_id,
            User.tenant_id == context.tenant_id,
            User.is_active.is_(True),
        )
        .with_for_update()
    )
    if user is None:
        raise HTTPException(401, "Sessão inválida.")
    row = _current(db, context, lock=True)
    db.execute(
        update(AuthRefreshToken)
        .where(
            AuthRefreshToken.tenant_id == context.tenant_id,
            AuthRefreshToken.user_id == context.user_id,
            AuthRefreshToken.id != context.session_id,
            AuthRefreshToken.web_push_subscription["endpoint"].astext == payload.endpoint,
        )
        .values(web_push_subscription=None)
        .execution_options(synchronize_session=False)
    )
    if context.patient_id:
        user.push_enabled = True
    previous = web_push.stored(row.web_push_subscription)
    if previous is None or previous.endpoint != payload.endpoint or previous.keys != payload.keys:
        row.web_push_subscription = payload.model_dump()
    else:
        # Retrying a PUT on the same session must not reset a separately recorded opt-in.
        row.web_push_subscription = {
            **payload.model_dump(),
            "reminders_since_us": previous.reminders_since_us,
        }
    try:
        db.flush()
    except IntegrityError:
        # The endpoint may still belong to another account. Never identify it.
        raise HTTPException(409, "Renove a inscrição deste navegador.") from None
    return Status(enabled=True)


@router.delete("/subscription")
def unsubscribe(context: Account, db: DB) -> Status:
    _current(db, context, lock=True).web_push_subscription = None
    return Status(enabled=False)
