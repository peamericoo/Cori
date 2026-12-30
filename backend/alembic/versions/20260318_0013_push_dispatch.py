"""Record one authorized provider attempt without storing device tokens in payloads."""

from alembic import op
import sqlalchemy as sa

revision = "20260318_0013"
down_revision = "20260318_0012"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("notification_deliveries", sa.Column("push_attempted_at", sa.DateTime(timezone=True)))
    op.add_column("notification_deliveries", sa.Column("push_result", sa.String(length=20)))


def downgrade() -> None:
    # A filtered check must fail, even for an owner subject to FORCE ROW LEVEL SECURITY.
    # Freeze writes through the check and DDL. Active traffic calls for another window.
    op.execute("SET LOCAL row_security = off")
    op.execute("LOCK TABLE notification_deliveries IN ACCESS EXCLUSIVE MODE NOWAIT")
    op.execute("""
    DO $$ BEGIN
        IF EXISTS (
            SELECT 1 FROM notification_deliveries
             WHERE push_attempted_at IS NOT NULL OR push_result IS NOT NULL
        )
        THEN RAISE EXCEPTION 'Reconcile provider attempts and restore the pre-release backup first';
        END IF;
    END $$;
    """)
    op.drop_column("notification_deliveries", "push_result")
    op.drop_column("notification_deliveries", "push_attempted_at")
