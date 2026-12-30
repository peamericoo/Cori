"""Erase expired subscriptions only, one tenant per heartbeat with RLS enforced."""

import logging
from datetime import UTC, datetime
from uuid import UUID

from sqlalchemy import BigInteger, case, or_, select, text, update

from app.core.database import SessionLocal
from app.models import AuthRefreshToken, Tenant

logger = logging.getLogger("cori-worker")
BATCH_SIZE = 100


def sweep(after: UUID | None) -> UUID | None:
    cursor = after
    try:
        with SessionLocal() as db, db.begin():
            db.execute(text("SET LOCAL ROLE cori_app"))
            tenants = select(Tenant.id).order_by(Tenant.id).limit(1)
            cursor = db.scalar(tenants.where(Tenant.id > after)) if after else None
            if cursor is None:
                cursor = db.scalar(tenants)
            if cursor is None:
                return None
            db.execute(
                text("SELECT set_config('app.current_tenant_id', :id, true)"),
                {"id": str(cursor)},
            )
            now = datetime.now(UTC)
            expiry = AuthRefreshToken.web_push_subscription["expirationTime"].astext
            expiry_ms = case((expiry.op("~")("^[0-9]{1,16}$"), expiry.cast(BigInteger)))
            # Keep the session record, native preferences and tokens unchanged.
            # A concurrent rotation/revocation wins. Revisit locked rows next pass.
            batch = (
                select(AuthRefreshToken.id)
                .where(
                    AuthRefreshToken.tenant_id == cursor,
                    AuthRefreshToken.web_push_subscription.is_not(None),
                    or_(
                        AuthRefreshToken.expires_at <= now,
                        expiry_ms <= int(now.timestamp() * 1000),
                    ),
                )
                .order_by(AuthRefreshToken.expires_at, AuthRefreshToken.id)
                .limit(BATCH_SIZE)
                .with_for_update(skip_locked=True)
            )
            # Materialize the selected IDs once to guarantee the per-cycle limit.
            ids = list(db.scalars(batch))
            if not ids:
                return cursor
            db.execute(
                update(AuthRefreshToken)
                .where(
                    AuthRefreshToken.tenant_id == cursor,
                    AuthRefreshToken.id.in_(ids),
                )
                .values(web_push_subscription=None)
                .execution_options(synchronize_session=False)
            )
    except Exception as exc:
        logger.warning("web_push_cleanup_deferred error=%s", type(exc).__name__)
    return cursor
