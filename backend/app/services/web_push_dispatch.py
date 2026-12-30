"""Opt-in Web Push. Simulation is read-only and never opens a provider connection."""

import json
import re
from datetime import UTC, datetime
from os import getenv
from pathlib import Path
from uuid import UUID

from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models import AuthRefreshToken, NotificationDelivery, Patient, Psychologist, User
from app.services import web_push
from app.services.web_push_reminders import EVENT, Scope, authorization, consent_deadline
from app.worker.approved_push import _target


def _eligible(
    db: Session,
    delivery: NotificationDelivery,
    account: UUID,
    scope: Scope | None = None,
) -> list[tuple[AuthRefreshToken, web_push.BrowserSubscription]]:
    deadline = delivery.queued_at
    if scope:
        scheduled = consent_deadline(db, delivery, scope)
        if scope.account_id != account or scheduled is None:
            return []
        deadline = scheduled
    active = db.scalar(
        select(Patient.id).where(
            Patient.tenant_id == delivery.tenant_id,
            Patient.id == delivery.patient_id,
            Patient.archived_at.is_(None),
        )
    )
    if active is None:
        return []
    user = db.scalar(
        select(User)
        .where(
            User.tenant_id == delivery.tenant_id,
            User.id == account,
            User.is_active.is_(True),
        )
        .with_for_update()
    )
    if not user or (scope and user.patient_id is None):
        return []
    if user.patient_id is not None:
        if not user.push_enabled or user.patient_id != delivery.patient_id:
            return []
    elif not db.scalar(
        select(Psychologist.id).where(
            Psychologist.user_id == user.id, Psychologist.tenant_id == delivery.tenant_id
        )
    ):
        return []
    rows = db.scalars(
        select(AuthRefreshToken)
        .where(
            AuthRefreshToken.tenant_id == delivery.tenant_id,
            AuthRefreshToken.user_id == account,
            AuthRefreshToken.expires_at > datetime.now(UTC),
            AuthRefreshToken.revoked_at.is_(None),
            AuthRefreshToken.web_push_subscription.is_not(None),
        )
        .order_by(AuthRefreshToken.id)
        .with_for_update()
    )
    result: list[tuple[AuthRefreshToken, web_push.BrowserSubscription]] = []
    for row in rows:
        sub = web_push.stored(row.web_push_subscription)
        if not sub:
            continue
        if user.patient_id is not None and delivery.event_type == EVENT:
            if (
                sub.reminders_since_us is None
                or sub.reminders_since_us > deadline.timestamp() * 1_000_000
            ):
                continue
        result.append((row, sub))
    return result


def simulate(tenant: UUID, delivery: UUID, account: UUID, *, scope: Scope | None = None) -> int:
    with SessionLocal() as db:
        item = _target(db, tenant, delivery)
        if item is None or item.push_attempted_at is not None:
            return 0
        return len(_eligible(db, item, account, scope))


def _sender_settings() -> tuple[str, str] | None:
    # The API only needs the public key. Keep signing material exclusively on the worker.
    secret = Path(getenv("CORI_VAPID_PRIVATE_KEY_FILE", ""))
    subject = getenv("CORI_VAPID_SUBJECT", "")
    try:
        if not secret.is_absolute() or not secret.is_file():
            return None
    except OSError:
        return None
    if not re.fullmatch(r"mailto:[^@\s]+@[^@\s]+", subject):
        return None
    return str(secret), subject


def _approved(delivery: UUID, account: UUID, scope: Scope | None) -> bool:
    if web_push.public_key() is None or _sender_settings() is None:
        return False
    if scope is not None:
        return scope.account_id == account and authorization("provider") == scope
    return getenv("CORI_WEB_PUSH_APPROVED_ID") == str(delivery) and getenv(
        "CORI_WEB_PUSH_APPROVED_ACCOUNT"
    ) == str(account)


def _send(
    sub: web_push.BrowserSubscription, delivery: UUID, account: UUID, scope: Scope | None
) -> str:
    config = _sender_settings()
    if not config or not _approved(delivery, account, scope):
        return "disabled"
    from pywebpush import WebPushException, webpush
    from requests import Session as Transport

    try:
        with Transport() as transport:
            # Redirects must never forward a signed request to another endpoint.
            transport.max_redirects = 0
            response = webpush(
                subscription_info=sub.model_dump(include={"endpoint", "keys"}),
                data=json.dumps({"kind": "refresh", "notice": str(delivery)}),
                vapid_private_key=config[0],
                vapid_claims={"sub": config[1]},
                requests_session=transport,
                timeout=6,
                ttl=0,
                verbose=False,
            )
            return (
                "accepted" if getattr(response, "status_code", 0) in (200, 201, 202) else "rejected"
            )
    except WebPushException as error:
        code = getattr(error.response, "status_code", 0)
        if code in (404, 410):
            return "unregistered"
        return "rejected" if code else "indeterminate"
    except Exception:
        # Transport and crypto errors can contain a private endpoint or key path.
        return "indeterminate"


def dispatch(tenant: UUID, delivery: UUID, account: UUID, *, scope: Scope | None = None) -> str:
    """One deliberate attempt per delivery. Cannot race a native push or repeat a crash."""
    if not _approved(delivery, account, scope):
        return "disabled"
    with SessionLocal() as db, db.begin():
        item = _target(db, tenant, delivery)
        if item is None or item.push_attempted_at is not None:
            return "skipped"
        if not _eligible(db, item, account, scope):
            return "no_devices"
        item.push_attempted_at = datetime.now(UTC)
        item.push_result = "indeterminate"

    # Recheck eligibility after the durable reservation, immediately before the provider.
    with SessionLocal() as db, db.begin():
        item = _target(db, tenant, delivery)
        if item is None:
            return "skipped"
        states: set[str] = set()
        for row, sub in _eligible(db, item, account, scope):
            if not _approved(delivery, account, scope):
                states.add("disabled")
                break
            result = _send(sub, delivery, account, scope)
            if result == "unregistered":
                row.web_push_subscription = None
            states.add(result)
        status = "partial" if len(states) > 1 else next(iter(states), "no_devices")
        item.push_result = status
        return status


if __name__ == "__main__":
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--tenant", type=UUID, required=True)
    parser.add_argument("--delivery", type=UUID, required=True)
    parser.add_argument("--account", type=UUID, required=True)
    parser.add_argument("--dispatch", action="store_true")
    args = parser.parse_args()
    try:
        result = (dispatch if args.dispatch else simulate)(args.tenant, args.delivery, args.account)
        print(result)
    except Exception:
        raise SystemExit("Falha de processamento. Confira o registro antes de repetir.") from None
