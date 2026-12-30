"""Append-only encrypted envelopes. Only a patient request binds an owner."""

import sqlalchemy as sa
from alembic import op

revision = "20260318_0015"
down_revision = "20260318_0014"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.create_table(
        "journal_entries",
        sa.Column("id", sa.Uuid(), primary_key=True),
        sa.Column("tenant_id", sa.Uuid(), sa.ForeignKey("tenants.id"), nullable=False),
        sa.Column("owner_id", sa.Uuid(), sa.ForeignKey("users.id"), nullable=False),
        sa.Column("patient_id", sa.Uuid(), sa.ForeignKey("patients.id"), nullable=False),
        sa.Column("entry_id", sa.Uuid(), nullable=False),
        sa.Column("revision", sa.Integer(), nullable=False),
        sa.Column("envelope", sa.LargeBinary(), nullable=False),
        sa.CheckConstraint("revision > 0", name="journal_revision"),
        sa.CheckConstraint("octet_length(envelope) BETWEEN 45 AND 2097152", name="journal_size"),
        sa.UniqueConstraint(
            "tenant_id",
            "owner_id",
            "patient_id",
            "entry_id",
            "revision",
            name="uq_journal_revision",
        ),
    )
    op.execute("ALTER TABLE journal_entries ENABLE ROW LEVEL SECURITY")
    op.execute("ALTER TABLE journal_entries FORCE ROW LEVEL SECURITY")
    # Without a separate WITH CHECK, PostgreSQL also applies USING to inserts.
    op.execute("""
        CREATE POLICY journal_self ON journal_entries FOR ALL TO cori_app
        USING (
          tenant_id = app.current_tenant_uuid()
          AND owner_id = NULLIF(current_setting('app.journal_owner', true), '')::uuid
          AND EXISTS (
            SELECT 1 FROM users u JOIN patients p ON p.id=u.patient_id AND p.tenant_id=u.tenant_id
            WHERE u.id=journal_entries.owner_id AND u.tenant_id=journal_entries.tenant_id
            AND u.patient_id=journal_entries.patient_id AND u.is_active AND p.archived_at IS NULL
          )
        )
    """)
    op.execute("GRANT SELECT, INSERT ON TABLE journal_entries TO cori_app")


def downgrade() -> None:
    op.execute("SET LOCAL row_security = off")
    op.execute("LOCK TABLE journal_entries, users, patients, tenants IN ACCESS EXCLUSIVE MODE NOWAIT")
    op.execute("""
        DO $$ BEGIN
          IF EXISTS (SELECT FROM journal_entries)
          THEN RAISE EXCEPTION 'Journal data present. Refusing destructive downgrade.';
          END IF;
        END $$;
    """)
    op.drop_table("journal_entries")
