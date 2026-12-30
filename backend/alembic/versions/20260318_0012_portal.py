"""Expand existing RLS-protected tables for patient access and administration."""

import sqlalchemy as sa
from alembic import op
from sqlalchemy.dialects.postgresql import JSONB

revision = "20260318_0012"
down_revision = "20260318_0011"
branch_labels = None
depends_on = None


def _resource_constraint(types: str) -> None:
    table = "assignment_idempotency_keys"
    name = op.f("ck_assignment_idempotency_keys_ck_assignment_idempotenc_9413")
    op.drop_constraint(name, table, type_="check")
    op.create_check_constraint(name, table, f"resource_type IN ({types})")


def upgrade() -> None:
    _resource_constraint("'activity', 'form', 'session'")
    op.add_column("users", sa.Column("patient_id", sa.UUID(), nullable=True))
    op.create_unique_constraint("uq_patients_identity", "patients", ["tenant_id", "id"])
    op.create_unique_constraint("uq_patient_account", "users", ["patient_id"])
    op.create_foreign_key(
        "fk_patient_account",
        "users",
        "patients",
        ["tenant_id", "patient_id"],
        ["tenant_id", "id"],
        ondelete="RESTRICT",
    )
    op.add_column("users", sa.Column("activation_digest", sa.String(64), unique=True))
    op.add_column("users", sa.Column("activation_until", sa.DateTime(timezone=True)))
    op.add_column(
        "users", sa.Column("push_enabled", sa.Boolean(), nullable=False, server_default=sa.false())
    )
    op.add_column("auth_refresh_tokens", sa.Column("device_token", sa.String(4096)))
    op.add_column("auth_refresh_tokens", sa.Column("device_platform", sa.String(12)))
    op.add_column("psychologists", sa.Column("availability", JSONB()))
    op.add_column("sessions", sa.Column("amount_cents", sa.Integer()))
    op.add_column(
        "sessions", sa.Column("paid", sa.Boolean(), nullable=False, server_default=sa.false())
    )
    op.create_check_constraint("nonnegative_amount", "sessions", "amount_cents >= 0")
    op.create_check_constraint(
        "paid_requires_amount", "sessions", "NOT paid OR amount_cents IS NOT NULL"
    )


def downgrade() -> None:
    # A filtered check must fail, even for an owner subject to FORCE ROW LEVEL SECURITY.
    # Freeze writes through the check and DDL. Active traffic calls for another window.
    op.execute("SET LOCAL row_security = off")
    op.execute(
        "LOCK TABLE users, patients, auth_refresh_tokens, psychologists, sessions, assignment_idempotency_keys IN ACCESS EXCLUSIVE MODE NOWAIT"
    )
    # Never expose a patient identity to an older API without patient RBAC.
    op.execute("""
    DO $$ BEGIN
      IF EXISTS (
           SELECT 1 FROM users WHERE patient_id IS NOT NULL OR activation_digest IS NOT NULL
                                      OR activation_until IS NOT NULL OR push_enabled
         )
         OR EXISTS (
           SELECT 1 FROM auth_refresh_tokens
            WHERE device_token IS NOT NULL OR device_platform IS NOT NULL
         )
         OR EXISTS (SELECT 1 FROM psychologists WHERE availability IS NOT NULL)
         OR EXISTS (SELECT 1 FROM sessions WHERE amount_cents IS NOT NULL OR paid)
         OR EXISTS (SELECT 1 FROM assignment_idempotency_keys WHERE resource_type = 'session')
      THEN RAISE EXCEPTION 'Restore pre-upgrade backup and reconcile portal writes first';
      END IF;
    END $$;
    """)
    _resource_constraint("'activity', 'form'")
    op.drop_constraint("paid_requires_amount", "sessions", type_="check")
    op.drop_constraint("nonnegative_amount", "sessions", type_="check")
    op.drop_constraint("fk_patient_account", "users", type_="foreignkey")
    op.drop_constraint("uq_patient_account", "users", type_="unique")
    op.drop_constraint("uq_patients_identity", "patients", type_="unique")
    for table, columns in {
        "users": ["patient_id", "activation_digest", "activation_until", "push_enabled"],
        "auth_refresh_tokens": ["device_token", "device_platform"],
        "psychologists": ["availability"],
        "sessions": ["paid", "amount_cents"],
    }.items():
        for column in columns:
            op.drop_column(table, column)
