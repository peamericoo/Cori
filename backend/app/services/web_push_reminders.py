"""Standing authorization for one patient's appointment reminders, independent of opt-in."""

from datetime import UTC, datetime, timedelta
from os import getenv
from typing import Literal
from uuid import UUID

from pydantic import AwareDatetime, BaseModel, ConfigDict, ValidationError
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.config import settings
from app.models import NotificationDelivery, SessionReminder
from app.models import Session as Appointment

EVENT = "session_reminder_sent"
MAX_AGE = timedelta(minutes=15)


class Scope(BaseModel):
    model_config = ConfigDict(extra="forbid", frozen=True, strict=True)
    tenant_id: UUID
    account_id: UUID
    purpose: Literal["session_reminder_sent"]
    starts_at: AwareDatetime
    expires_at: AwareDatetime


def authorization(mode: str) -> Scope | None:
    if not settings.worker_enable_session_reminders or mode not in {"simulate", "provider"}:
        return None
    if getenv("CORI_WEB_PUSH_REMINDER_MODE") != mode:
        return None
    try:
        scope = Scope.model_validate_json(getenv("CORI_WEB_PUSH_REMINDER_SCOPE", ""))
    except ValidationError:
        return None
    return scope if scope.starts_at <= datetime.now(UTC) < scope.expires_at else None


def consent_deadline(db: Session, item: NotificationDelivery, scope: Scope) -> datetime | None:
    """Opt-in must predate the actual reminder threshold, including after downtime."""
    now = datetime.now(UTC)
    if (
        item.event_type != EVENT
        or item.category != "sessions"
        or item.tenant_id != scope.tenant_id
        or not max(scope.starts_at, now - MAX_AGE) <= item.queued_at <= now
        or now >= scope.expires_at
    ):
        return None
    try:
        session = UUID(str(item.metadata_payload["session_id"]))
        reminder = UUID(str(item.metadata_payload["reminder_id"]))
    except (KeyError, ValueError, TypeError):
        return None
    # A reschedule may reuse a reminder row. Its sent_at must predate the delivery,
    # and its scheduled threshold must still match the live appointment.
    active = db.execute(
        select(
            Appointment.scheduled_start_at,
            SessionReminder.scheduled_for,
            SessionReminder.reminder_hours_before,
        )
        .join(SessionReminder, SessionReminder.session_id == Appointment.id)
        .where(
            Appointment.id == session,
            Appointment.tenant_id == scope.tenant_id,
            Appointment.patient_id == item.patient_id,
            Appointment.scheduled_start_at > now,
            Appointment.patient_response.is_distinct_from("declined"),
            Appointment.status.in_(["scheduled", "confirmed", "rescheduled"]),
            SessionReminder.id == reminder,
            SessionReminder.tenant_id == scope.tenant_id,
            SessionReminder.patient_id == item.patient_id,
            SessionReminder.status == "sent",
            SessionReminder.scheduled_for.between(max(scope.starts_at, now - MAX_AGE), now),
            SessionReminder.sent_at.between(SessionReminder.scheduled_for, item.queued_at),
        )
        .with_for_update(skip_locked=True)
    ).one_or_none()
    if active is None:
        return None
    start, scheduled_for, hours = active._tuple()
    if start - scheduled_for != timedelta(hours=hours):
        return None
    return scheduled_for
