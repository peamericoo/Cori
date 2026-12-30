"""Enforce appointment windows and keep a transactional realtime outbox.

No legacy data is deleted. Existing overlaps abort the migration for review.
"""

from alembic import op
import sqlalchemy as sa

revision = "20260318_0011"
down_revision = "20260318_0010"
branch_labels = None
depends_on = None

# Alembic rendered the constraint in 0005 with Base's naming convention.
STATUS_CHECK = "ck_sessions_ck_sessions_status"
ORIGINAL = "'scheduled', 'confirmed', 'rescheduled', 'canceled', 'completed'"


def upgrade() -> None:
    op.execute("CREATE EXTENSION IF NOT EXISTS btree_gist")
    op.drop_constraint(op.f(STATUS_CHECK), "sessions", type_="check")
    op.create_check_constraint(
        op.f(STATUS_CHECK), "sessions", f"status IN ({ORIGINAL}, 'no_show')"
    )
    op.create_check_constraint("positive_window", "sessions", "scheduled_start_at < scheduled_end_at")
    op.execute(
        """
        ALTER TABLE sessions ADD CONSTRAINT sessions_professional_no_overlap
        EXCLUDE USING gist (
            psychologist_id WITH =,
            tstzrange(scheduled_start_at, scheduled_end_at, '[)') WITH &&
        ) WHERE (status <> 'canceled')
        """
    )
    op.add_column(
        "notification_deliveries",
        sa.Column("realtime_pending", sa.Boolean(), nullable=False, server_default=sa.false()),
    )
    op.create_index(
        "ix_notification_realtime_pending",
        "notification_deliveries",
        ["updated_at", "id"],
        postgresql_where=sa.text("realtime_pending"),
    )


def downgrade() -> None:
    # A filtered check must fail, even for an owner subject to FORCE ROW LEVEL SECURITY.
    # Freeze writes through the check and DDL. Active traffic calls for another window.
    op.execute("SET LOCAL row_security = off")
    op.execute("LOCK TABLE sessions, notification_deliveries IN ACCESS EXCLUSIVE MODE NOWAIT")
    # Fail closed: an old deployment cannot represent absences. Do not silently
    # classify them as attended or discard unpublished messages.
    op.execute(
        """
        DO $$ BEGIN
            IF EXISTS (SELECT 1 FROM sessions WHERE status = 'no_show')
               OR EXISTS (SELECT 1 FROM notification_deliveries WHERE realtime_pending)
            THEN RAISE EXCEPTION 'Review absences and drain the realtime outbox before downgrade';
            END IF;
        END $$;
        """
    )
    op.drop_index("ix_notification_realtime_pending", table_name="notification_deliveries")
    op.drop_column("notification_deliveries", "realtime_pending")
    op.drop_constraint("sessions_professional_no_overlap", "sessions")
    op.drop_constraint("positive_window", "sessions", type_="check")
    op.drop_constraint(op.f(STATUS_CHECK), "sessions", type_="check")
    op.create_check_constraint(op.f(STATUS_CHECK), "sessions", f"status IN ({ORIGINAL})")
    # btree_gist may already have other users in this database.
