"""Rollback checks run on the isolated test database without adding any roles or grants."""

from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import uuid4

import pytest
from sqlalchemy import text
from sqlalchemy.exc import DBAPIError

from alembic import command
from alembic.config import Config
from alembic.migration import MigrationContext
from alembic.operations import Operations
from alembic.script import ScriptDirectory
from app.models import (
    AssignmentIdempotencyKey,
    AuthRefreshToken,
    Base,
    NotificationDelivery,
    Psychologist,
    Session,
    User,
)


@pytest.fixture
def config(postgres_url):
    cfg = Config(str(Path(__file__).resolve().parents[2] / "alembic.ini"))
    cfg.set_main_option("sqlalchemy.url", postgres_url)
    return cfg


@pytest.fixture
def account(seed_tenant):
    return seed_tenant(
        tenant_name="Teste de reversão",
        email="rollback@example.invalid",
        password=uuid4().hex,
        user_full_name="Profissional de teste",
        psychologist_display_name="Profissional de teste",
        patient_name="Paciente de teste",
    )


@pytest.mark.parametrize("revision", ["0011", "0012", "0013", "0014", "0015"])
def test_downgrade_requires_unfiltered_visibility(config, account, db_session, revision):
    script = ScriptDirectory.from_config(config).get_revision(f"20260318_{revision}")
    db_session.execute(text("SET LOCAL ROLE cori_app"))
    db_session.execute(text("SET LOCAL app.current_tenant_id = ''"))
    db_session.execute(text("SET LOCAL app.rls_bypass = 'off'"))
    assert db_session.scalar(text("SELECT count(*) FROM users")) == 0
    context = MigrationContext.configure(db_session.connection())
    with pytest.raises(DBAPIError) as error, db_session.begin_nested(), Operations.context(context):
        script.module.downgrade()
    assert error.value.orig.sqlstate == "42501"
    if revision == "0015":
        # The journal grant is append-only. Even the initial exclusive lock is denied.
        assert "permission denied for table journal_entries" in str(error.value.orig)
    else:
        assert "row-level security" in str(error.value.orig)
    db_session.rollback()
    assert db_session.get(User, account.user_id) is not None


def _legacy_downgrade(config, db, target):
    """Exercise each original guard in order, independently of the retirement barrier."""
    revisions = ScriptDirectory.from_config(config).iterate_revisions("20260318_0015", target)
    with db.get_bind().connect() as connection, connection.begin() as transaction:
        with Operations.context(
            MigrationContext.configure(connection, opts={"target_metadata": Base.metadata})
        ):
            for script in revisions:
                script.module.downgrade()
        transaction.rollback()


def test_retirement_requires_recovery_from_backup(config, account, db_session):
    with pytest.raises(DBAPIError, match="Restore pre-retirement backup"):
        command.downgrade(config, "20260318_0015")
    assert db_session.get(User, account.user_id) is not None


def _new_data(db, seed, field, value):
    now = datetime.now(UTC)
    if field == "availability":
        row = db.get(Psychologist, seed.psychologist_id)
    elif field in {"device_platform", "device_token", "web_push_subscription"}:
        row = AuthRefreshToken(tenant_id=seed.tenant_id, user_id=seed.user_id, expires_at=now)
    elif field in {"push_result", "push_attempted_at", "realtime_pending"}:
        row = NotificationDelivery(
            tenant_id=seed.tenant_id,
            patient_id=seed.patient_id,
            title="Exemplo",
            body="Teste local",
            category="sessions",
            event_type="session_created",
            queued_at=now,
            channel_push=False,
            channel_realtime=False,
        )
    elif field in {"status", "amount_cents"}:
        row = Session(
            tenant_id=seed.tenant_id,
            patient_id=seed.patient_id,
            psychologist_id=seed.psychologist_id,
            scheduled_start_at=now,
            scheduled_end_at=now + timedelta(hours=1),
            confirmation_token_hash="inactive",
            confirmation_token_expires_at=now,
        )
    elif field == "resource_type":
        row = AssignmentIdempotencyKey(
            tenant_id=seed.tenant_id,
            operation="test",
            idempotency_key="test",
            request_fingerprint="test",
        )
    elif field == "patient_id":
        row = User(
            tenant_id=seed.tenant_id,
            email="inactive@example.invalid",
            full_name="Perfil sintético",
            password_hash="!",
            is_active=False,
        )
        value = seed.patient_id
    else:
        row = db.get(User, seed.user_id)
    setattr(row, field, value)
    db.add(row)
    db.commit()
    return row


@pytest.mark.parametrize(
    ("field", "value", "message"),
    [
        ("status", "no_show", "Review absences"),
        ("realtime_pending", True, "Review absences"),
        ("patient_id", None, "reconcile portal writes"),
        ("activation_digest", "unused", "reconcile portal writes"),
        ("activation_until", datetime(2026, 1, 1, tzinfo=UTC), "reconcile portal writes"),
        ("push_enabled", True, "reconcile portal writes"),
        ("availability", {"enabled": False}, "reconcile portal writes"),
        ("device_platform", "ios", "reconcile portal writes"),
        ("device_token", "synthetic", "reconcile portal writes"),
        ("amount_cents", 0, "reconcile portal writes"),
        ("resource_type", "session", "reconcile portal writes"),
        ("push_attempted_at", datetime(2026, 1, 1, tzinfo=UTC), "Reconcile provider attempts"),
        ("push_result", "skipped", "Reconcile provider attempts"),
        (
            "web_push_subscription",
            {"endpoint": "https://example.invalid/", "keys": {}},
            "Deactivate browser subscriptions",
        ),
    ],
)
def test_downgrade_refuses_data_loss(config, db_session, account, field, value, message):
    row = _new_data(db_session, account, field, value)
    expected = getattr(row, field)
    with pytest.raises(DBAPIError) as error:
        _legacy_downgrade(config, db_session, "20260318_0010")
    assert error.value.orig.sqlstate == "P0001", str(error.value.orig)
    assert message in str(error.value.orig)
    db_session.refresh(row)
    assert getattr(row, field) == expected
    assert db_session.scalar(text("SELECT version_num FROM alembic_version")) == (
        ScriptDirectory.from_config(config).get_current_head()
    )


def test_downgrade_blocks_concurrent_readers(config, db_session, account, monkeypatch):
    monkeypatch.setenv("PGOPTIONS", "-c lock_timeout=2000")
    assert db_session.get(User, account.user_id)
    with pytest.raises(DBAPIError) as error:
        _legacy_downgrade(config, db_session, "20260318_0010")
    assert error.value.orig.sqlstate == "55P03"
    assert "could not obtain lock" in str(error.value.orig)
    assert db_session.scalar(text("SELECT version_num FROM alembic_version")) == (
        ScriptDirectory.from_config(config).get_current_head()
    )


def test_journal_guard_preserves_data(config, db_session, account):
    db_session.execute(
        text("""
      INSERT INTO journal_entries(id,tenant_id,owner_id,patient_id,entry_id,revision,envelope)
      VALUES (gen_random_uuid(),:tid,:uid,:pid,gen_random_uuid(),1,decode(repeat('a1',60),'hex'))
    """),
        {"tid": account.tenant_id, "uid": account.user_id, "pid": account.patient_id},
    )
    db_session.commit()
    with pytest.raises(DBAPIError, match="Journal data present"):
        _legacy_downgrade(config, db_session, "20260318_0014")
    assert db_session.scalar(text("SELECT count(*) FROM journal_entries")) == 1


@pytest.mark.parametrize("field", ["passkeys", "remember_id", "passkey_id"])
def test_browser_auth_guard_preserves_active_access(config, account, db_session, field):
    if field == "passkeys":
        row = db_session.get(User, account.user_id)
        row.passkeys = {"synthetic": {"id": str(uuid4())}}
    else:
        row = AuthRefreshToken(
            user_id=account.user_id,
            tenant_id=account.tenant_id,
            expires_at=datetime.now(UTC) + timedelta(minutes=10),
            remember_origin="https://app.example.test" if field == "remember_id" else None,
        )
        setattr(row, field, uuid4())
        db_session.add(row)
    db_session.commit()
    expected = getattr(row, field)
    with pytest.raises(DBAPIError, match="Revoke passkeys and persistent sessions"):
        command.downgrade(config, "20260318_0017")
    db_session.refresh(row)
    assert getattr(row, field) == expected
