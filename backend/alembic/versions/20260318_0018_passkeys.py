"""WebAuthn keys and opt-in browser sessions on existing tenant-protected rows."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "20260318_0018"
down_revision = "20260318_0017"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("users", sa.Column("passkey_handle", sa.Uuid(), unique=True))
    op.add_column("users", sa.Column("passkeys", JSONB()))
    op.create_index(
        "ix_users_passkeys",
        "users",
        ["passkeys"],
        postgresql_using="gin",
        postgresql_where=sa.text("passkeys IS NOT NULL"),
    )
    op.add_column(
        "auth_refresh_tokens", sa.Column("password_verified_at", sa.DateTime(timezone=True))
    )
    op.add_column("auth_refresh_tokens", sa.Column("passkey_id", sa.Uuid()))
    op.add_column("auth_refresh_tokens", sa.Column("remember_origin", sa.String(512)))
    op.add_column("auth_refresh_tokens", sa.Column("remember_id", sa.Uuid()))
    op.create_check_constraint(
        "remember_pair",
        "auth_refresh_tokens",
        "(remember_origin IS NULL) = (remember_id IS NULL)",
    )


def downgrade() -> None:
    op.execute("SET LOCAL row_security = off")
    op.execute("LOCK TABLE users, auth_refresh_tokens IN ACCESS EXCLUSIVE MODE NOWAIT")
    op.execute("""
        DO $$ BEGIN
          IF EXISTS (SELECT FROM users WHERE passkeys IS NOT NULL)
            OR EXISTS (SELECT FROM auth_refresh_tokens WHERE revoked_at IS NULL
              AND expires_at > now() AND (remember_id IS NOT NULL OR passkey_id IS NOT NULL))
          THEN RAISE EXCEPTION 'Revoke passkeys and persistent sessions before downgrade';
          END IF;
        END $$;
    """)
    op.drop_constraint("remember_pair", "auth_refresh_tokens", type_="check")
    for column in ("remember_id", "remember_origin", "passkey_id", "password_verified_at"):
        op.drop_column("auth_refresh_tokens", column)
    op.drop_index("ix_users_passkeys", table_name="users")
    op.drop_column("users", "passkeys")
    op.drop_column("users", "passkey_handle")
