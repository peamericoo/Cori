from datetime import UTC, datetime, timedelta
from secrets import token_hex, token_urlsafe
from uuid import uuid4

import pytest
from sqlalchemy import select

from app.models import AuthRefreshToken, NotificationDelivery, User
from app.services.notification_service import notification_service
from app.worker import approved_push


@pytest.fixture
def push_scenario(seed_tenant, db_session):
    account = seed_tenant(
        tenant_name="Ensaio de dispositivos",
        email="push@example.invalid",
        password=token_urlsafe(),
        user_full_name="Profissional de teste",
        psychologist_display_name="Profissional de teste",
        patient_name="Paciente de teste",
    )
    user = User(
        patient_id=account.patient_id,
        tenant_id=account.tenant_id,
        full_name="Paciente de teste",
        email="device@example.invalid",
        password_hash="disabled",
        push_enabled=True,
    )
    db_session.add(user)
    db_session.flush()
    for platform, revoked in [("android", False), ("ios", False), ("ios", True)]:
        db_session.add(
            AuthRefreshToken(
                tenant_id=account.tenant_id,
                user_id=user.id,
                expires_at=datetime.now(UTC) + timedelta(hours=1),
                device_platform=platform,
                device_token=token_hex(32),
                revoked_at=datetime.now(UTC) if revoked else None,
            )
        )
    item = notification_service.record_domain_notification(
        db_session,
        tenant_id=account.tenant_id,
        patient_id=account.patient_id,
        event_type="session_created",
        title="titulo privado",
        body="texto privado",
    )
    db_session.commit()
    return item.tenant_id, item.id


def test_push_disabled_and_wrong_target_fail_closed(push_scenario, monkeypatch):
    tenant, item = push_scenario
    monkeypatch.setattr(approved_push, "_send", lambda *_: pytest.fail("unexpected send"))
    monkeypatch.delenv("CORI_PUSH_MODE", raising=False)
    assert approved_push.dispatch(tenant, item) == "disabled"
    monkeypatch.setenv("CORI_PUSH_MODE", "provider")
    monkeypatch.setenv("CORI_PUSH_APPROVED_ID", str(uuid4()))
    assert approved_push.dispatch(tenant, item) == "disabled"


def test_push_simulation_no_network_and_opt_out(push_scenario, monkeypatch, db_session):
    tenant, item = push_scenario
    monkeypatch.setattr(approved_push, "_send", lambda *_: pytest.fail("unexpected send"))
    assert approved_push.simulate(tenant, item) == {"ios": 1, "android": 1}
    assert approved_push.simulate(uuid4(), item) == {}
    user = db_session.scalar(select(User).where(User.patient_id.is_not(None)))
    user.push_enabled = False
    db_session.commit()
    assert approved_push.simulate(tenant, item) == {}


def test_mock_provider_invalidates_device_and_deduplicates_dispatch(
    push_scenario, monkeypatch, session_factory
):
    tenant, item = push_scenario
    seen = []

    def fake(platform, token, delivery_id):
        seen.append(platform)
        return "unregistered" if platform == "ios" else "accepted"

    monkeypatch.setattr(approved_push, "_send", fake)
    monkeypatch.setenv("CORI_PUSH_MODE", "provider")
    monkeypatch.setenv("CORI_PUSH_APPROVED_ID", str(item))
    assert approved_push.dispatch(tenant, item) == "partial"
    assert approved_push.dispatch(tenant, item) == "skipped"
    assert sorted(seen) == ["android", "ios"]
    with session_factory() as db:
        assert db.get(NotificationDelivery, item).push_result == "partial"
        devices = db.scalars(
            select(AuthRefreshToken).where(AuthRefreshToken.revoked_at.is_(None))
        ).all()
        assert len(devices) == 2
        assert {dev.device_platform for dev in devices} == {"android", None}
