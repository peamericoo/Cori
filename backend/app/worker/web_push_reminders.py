"""Check recently committed reminders. Disabled unless an exact worker scope is configured."""

import logging
from datetime import UTC, datetime

from sqlalchemy import select, text

from app.core.database import SessionLocal
from app.models import NotificationDelivery, User
from app.services import web_push_dispatch
from app.services.web_push_reminders import EVENT, MAX_AGE, Scope, authorization

logger = logging.getLogger("cori-worker")


def _tick(scope: Scope, *, preview: bool) -> int:
    with SessionLocal() as db, db.begin():
        db.execute(text("SET LOCAL ROLE cori_app"))
        db.execute(
            text("SELECT set_config('app.current_tenant_id', :id, true)"),
            {"id": str(scope.tenant_id)},
        )
        ids = db.scalars(
            select(NotificationDelivery.id)
            .join(User, User.patient_id == NotificationDelivery.patient_id)
            .where(
                NotificationDelivery.tenant_id == scope.tenant_id,
                User.id == scope.account_id,
                User.tenant_id == scope.tenant_id,
                User.is_active.is_(True),
                User.push_enabled.is_(True),
                NotificationDelivery.event_type == EVENT,
                NotificationDelivery.channel_push.is_(True),
                NotificationDelivery.status == "delivered",
                NotificationDelivery.push_attempted_at.is_(None),
                NotificationDelivery.queued_at >= max(scope.starts_at, datetime.now(UTC) - MAX_AGE),
            )
            .order_by(NotificationDelivery.queued_at.desc())
            .limit(10)
        ).all()
    # At most one eligible delivery per tick. The committed reservation is shared
    # with other workers and with the manual native and Web Push commands.
    for item in ids:
        if preview:
            if web_push_dispatch.simulate(scope.tenant_id, item, scope.account_id, scope=scope):
                return 1
        else:
            state = web_push_dispatch.dispatch(scope.tenant_id, item, scope.account_id, scope=scope)
            if state not in {"skipped", "disabled", "no_devices"}:
                return 1
    return 0


def tick() -> int:
    try:
        preview = authorization("simulate")
        if preview:
            count = _tick(preview, preview=True)
            logger.info("web_push_reminder_simulation eligible=%d", count)
            return count
        scope = authorization("provider")
        if scope:
            return _tick(scope, preview=False)
    except Exception as exc:
        logger.warning("web_push_reminder_deferred error=%s", type(exc).__name__)
    return 0
