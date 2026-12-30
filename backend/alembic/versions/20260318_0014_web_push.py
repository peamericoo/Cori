"""Keep an optional browser subscription inside the existing RLS session boundary."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "20260318_0014"
down_revision = "20260318_0013"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column(
        "auth_refresh_tokens",
        sa.Column("web_push_subscription", JSONB(none_as_null=True), nullable=True),
    )
    op.create_check_constraint(
        "web_push_active_only",
        "auth_refresh_tokens",
        "web_push_subscription IS NULL OR "
        "(revoked_at IS NULL AND jsonb_typeof(web_push_subscription) = 'object' "
        "AND web_push_subscription ? 'endpoint' AND web_push_subscription ? 'keys')",
    )
    op.execute("""
        CREATE UNIQUE INDEX uq_active_browser_endpoint ON auth_refresh_tokens
        ((sha256((web_push_subscription ->> 'endpoint')::bytea)))
        WHERE web_push_subscription IS NOT NULL
    """)


def downgrade() -> None:
    # A filtered check must fail, even for an owner subject to FORCE ROW LEVEL SECURITY.
    # Freeze writes through the check and DDL. Active traffic calls for another window.
    op.execute("SET LOCAL row_security = off")
    op.execute("LOCK TABLE auth_refresh_tokens IN ACCESS EXCLUSIVE MODE NOWAIT")
    op.execute("""
    DO $$ BEGIN
        IF EXISTS (SELECT 1 FROM auth_refresh_tokens WHERE web_push_subscription IS NOT NULL)
        THEN RAISE EXCEPTION 'Deactivate browser subscriptions before downgrading';
        END IF;
    END $$;
    """)
    op.drop_index("uq_active_browser_endpoint", table_name="auth_refresh_tokens")
    op.drop_constraint("web_push_active_only", "auth_refresh_tokens", type_="check")
    op.drop_column("auth_refresh_tokens", "web_push_subscription")
