"""Keep patient replies on the existing tenant-protected appointment."""

from alembic import op
import sqlalchemy as sa

revision = "20260318_0017"
down_revision = "20260318_0016"
branch_labels = None
depends_on = None


def upgrade() -> None:
    op.add_column("sessions", sa.Column("patient_response", sa.String(12)))
    op.add_column("sessions", sa.Column("patient_responded_at", sa.DateTime(timezone=True)))
    op.add_column("sessions", sa.Column("patient_observation", sa.Text()))
    op.add_column("sessions", sa.Column("absence_justification", sa.String(1000)))
    op.add_column("sessions", sa.Column("absence_justified_at", sa.DateTime(timezone=True)))
    op.execute("SET LOCAL row_security = off")
    op.execute("""
        UPDATE sessions SET patient_response='confirmed', patient_responded_at=confirmed_at
        WHERE confirmed_by='patient' AND confirmed_at IS NOT NULL
    """)
    op.create_check_constraint(
        "reply_state",
        "sessions",
        "(patient_response IS NULL) = (patient_responded_at IS NULL) "
        "AND patient_response IN ('confirmed','declined')",
    )
    op.create_check_constraint(
        "absence_pair",
        "sessions",
        "(absence_justification IS NULL) = (absence_justified_at IS NULL)",
    )
    op.create_index(
        "ix_sessions_next",
        "sessions",
        ["tenant_id", "psychologist_id", "patient_id", "scheduled_start_at"],
        postgresql_where=sa.text("status IN ('scheduled','rescheduled','confirmed')"),
    )


def downgrade() -> None:
    op.execute("SET LOCAL row_security = off")
    op.execute("LOCK TABLE sessions IN ACCESS EXCLUSIVE MODE NOWAIT")
    op.execute("""
        DO $$ BEGIN
          IF EXISTS (SELECT FROM sessions WHERE patient_observation IS NOT NULL
              OR absence_justification IS NOT NULL OR patient_response='declined')
          THEN RAISE EXCEPTION 'Reconcile private patient replies before downgrade';
          END IF;
        END $$;
    """)
    op.drop_index("ix_sessions_next", table_name="sessions")
    op.drop_constraint("reply_state", "sessions", type_="check")
    op.drop_constraint("absence_pair", "sessions", type_="check")
    for column in (
        "patient_response",
        "patient_responded_at",
        "patient_observation",
        "absence_justification",
        "absence_justified_at",
    ):
        op.drop_column("sessions", column)
