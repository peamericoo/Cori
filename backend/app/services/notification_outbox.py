"""Publish committed inbox changes. Never include clinical details on the bus."""

import json
import logging
from uuid import UUID

from redis import Redis
from sqlalchemy import event, select, text, update
from sqlalchemy.orm import Session, SessionTransaction

from app.core.config import settings
from app.core.database import SessionLocal
from app.models import NotificationDelivery

logger = logging.getLogger("cori-outbox")
BATCH_SIZE = 100
PENDING_KEY = "cori.realtime"
# Keep legacy event labels, never the user-supplied inbox title or body.
PUBLIC_LABELS = {
    "activity_assigned": "Nova atividade atribuida",
    "form_assigned": "Novo formulario disponivel",
    "session_confirmed_by_patient": "Paciente confirmou presenca",
}
publisher = Redis.from_url(
    settings.redis_url, decode_responses=True, socket_connect_timeout=1, socket_timeout=1
)


def enqueue_realtime(db: Session, delivery: NotificationDelivery) -> None:
    """Set a durable dirty bit and a per-request hint in the same transaction."""
    if delivery.channel_realtime:
        delivery.realtime_pending = True
        db.info.setdefault(PENDING_KEY, {}).setdefault(delivery.tenant_id, set()).add(delivery.id)


def _message(delivery: NotificationDelivery) -> str:
    metadata = delivery.metadata_payload
    return json.dumps(
        {
            "type": "notification",
            "id": str(delivery.id),
            "tenant_id": str(delivery.tenant_id),
            "patient_id": str(delivery.patient_id),
            "title": PUBLIC_LABELS.get(delivery.event_type, "Atualização no Cori"),
            "body": "Você tem uma atualização no Cori.",
            "event_type": delivery.event_type,
            "entity_id": metadata.get("entity_id"),
            "entity_type": metadata.get("entity_type"),
            "metadata": {
                k: metadata[k]
                for k in (
                    "source_template_id",
                    "send_mode",
                    "activity_id",
                    "form_id",
                    "session_id",
                    "entity_type",
                    "entity_id",
                )
                if k in metadata
            },
            "created_at": delivery.created_at.isoformat(),
            "updated_at": delivery.updated_at.isoformat(),
            "category": delivery.category,
            "status": delivery.status,
        },
        separators=(",", ":"),
    )


def _publish_batch(*, tenant_id: UUID | None, ids: set[UUID] | None) -> int:
    """Publish in order within one batch. Mark only rows accepted by Redis."""
    channel = settings.realtime_pubsub_channel.strip()
    if not channel:
        return 0
    with SessionLocal() as db, db.begin():
        db.execute(text("SET LOCAL ROLE cori_app"))
        q = select(NotificationDelivery).where(NotificationDelivery.realtime_pending.is_(True))
        if tenant_id is None:
            # The cross-tenant recovery pass is exclusively a worker operation.
            db.execute(text("SELECT set_config('app.rls_bypass', 'on', true)"))
        else:
            db.execute(
                text("SELECT set_config('app.current_tenant_id', :id, true)"),
                {"id": str(tenant_id)},
            )
            q = q.where(
                NotificationDelivery.tenant_id == tenant_id,
                NotificationDelivery.id.in_(ids or set()),
            )
        batch = db.scalars(
            q.order_by(NotificationDelivery.updated_at, NotificationDelivery.id)
            .with_for_update(skip_locked=True)
            .limit(BATCH_SIZE)
        ).all()
        if not batch:
            return 0

        with publisher.pipeline(transaction=False) as pipe:
            for row in batch:
                pipe.publish(channel, _message(row))
            subscribers = pipe.execute()

        # A subscriber count of zero leaves the row available for recovery.
        sent = [row.id for row, count in zip(batch, subscribers, strict=True) if count > 0]
        if sent:
            db.execute(
                update(NotificationDelivery)
                .where(NotificationDelivery.id.in_(sent))
                .values(realtime_pending=False, updated_at=NotificationDelivery.updated_at)
            )
        return len(sent)


def invalidate_availability(db: Session, tenant_id: UUID) -> None:
    """Ask all current clients to fetch slots after an explicit schedule policy change."""
    db.info.setdefault("cori.availability", set()).add(tenant_id)


def invalidate_slots(db: Session, tenant_id: UUID) -> None:
    """One transient change per practice and commit, even for a weekly series."""
    db.info.setdefault("cori.slots", set()).add(tenant_id)


@event.listens_for(Session, "after_soft_rollback")
def _discard_changes(db: Session, previous: SessionTransaction) -> None:
    if previous.parent is None:
        for key in ("cori.availability", "cori.slots", PENDING_KEY):
            db.info.pop(key, None)


def flush_realtime(db: Session) -> None:
    """Best effort after a successful request commit, without the original connection."""
    policies = db.info.pop("cori.availability", set())
    changed_slots = db.info.pop("cori.slots", set())
    for tenant_id in policies | changed_slots:
        kind = "availability_changed" if tenant_id in policies else "slots_changed"
        try:
            publisher.publish(
                settings.realtime_pubsub_channel,
                json.dumps({"type": kind, "tenant_id": str(tenant_id)}),
            )
        except Exception as exc:
            logger.warning("availability_hint_lost error=%s", type(exc).__name__)
    for tenant_id, ids in db.info.pop(PENDING_KEY, {}).items():
        try:
            _publish_batch(tenant_id=tenant_id, ids=ids)
        except Exception as exc:
            # Never fail a committed request or log SQL parameters or server addresses.
            logger.warning("outbox_deferred error=%s", type(exc).__name__)


def recover_realtime() -> int:
    """Drain a bounded batch of committed changes after crashes and broker downtime."""
    try:
        return _publish_batch(tenant_id=None, ids=None)
    except Exception as exc:
        logger.warning("outbox_recovery_deferred error=%s", type(exc).__name__)
        return 0
