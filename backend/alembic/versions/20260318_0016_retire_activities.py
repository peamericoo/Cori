"""Retire exclusive assignments and their delivery channels, keeping the audit trail.

Restoring the verified pre-upgrade backup is the only lossless path back.
"""

from alembic import context, op

revision = "20260318_0016"
down_revision = "20260318_0015"
branch_labels = None
depends_on = None


def upgrade() -> None:
    # Fail closed if RLS would hide rows, or another writer is still using these tables.
    op.execute("SET LOCAL row_security = off")
    op.execute("""
        LOCK TABLE activities, activity_templates, timeline_events, notification_deliveries,
          notification_rules, assignment_idempotency_keys IN ACCESS EXCLUSIVE MODE NOWAIT
    """)
    if context.get_x_argument(as_dictionary=True).get("retire_assignments") != "backup-approved":
        op.execute("""
        DO $$ BEGIN
            IF EXISTS (SELECT FROM activities)
              OR EXISTS (SELECT FROM activity_templates)
              OR EXISTS (SELECT FROM notification_deliveries WHERE category='activities')
              OR EXISTS (SELECT FROM notification_rules WHERE event_category='activities')
              OR EXISTS (SELECT FROM assignment_idempotency_keys WHERE resource_type='activity')
            THEN RAISE EXCEPTION 'Verify a restorable backup and obtain specific approval before retiring assignments';
            END IF;
        END $$;
        """)

    # Keep shared history (including actors, timestamps and payloads). The delivery FK
    # uses ON DELETE SET NULL. Never cascade a drop into another product's tables.
    op.execute("DELETE FROM notification_deliveries WHERE category='activities'")
    op.execute("DELETE FROM notification_rules WHERE event_category='activities'")
    op.execute("DELETE FROM assignment_idempotency_keys WHERE resource_type='activity'")
    op.drop_column("timeline_events", "activity_id")
    op.drop_table("activities")
    op.drop_table("activity_templates")

    for table, name, predicate in (
        (
            "assignment_idempotency_keys",
            "ck_assignment_idempotency_keys_ck_assignment_idempotenc_9413",
            "resource_type IN ('form', 'session')",
        ),
        (
            "notification_rules",
            "ck_notification_rules_ck_notification_rules_event_category",
            "event_category IN ('all','sessions','forms','documents','notifications','app_usage')",
        ),
        (
            "notification_deliveries",
            "ck_notification_deliveries_ck_notification_deliveries_category",
            "category IN ('sessions','forms','documents','notifications','app_usage')",
        ),
    ):
        op.drop_constraint(op.f(name), table, type_="check")
        op.create_check_constraint(op.f(name), table, predicate)


def downgrade() -> None:
    op.execute("""
        DO $$ BEGIN
            RAISE EXCEPTION 'Restore pre-retirement backup and reconcile newer writes first';
        END $$;
    """)
