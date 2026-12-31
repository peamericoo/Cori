from secrets import token_urlsafe

import pytest
from redis.exceptions import ConnectionError as BrokerUnavailable
from sqlalchemy import select

from app.models import NotificationDelivery
from app.services.notification_outbox import (
    flush_realtime,
    invalidate_availability,
    publisher,
    recover_realtime,
)
from app.services.notification_service import notification_service


@pytest.fixture
def notification_account(seed_tenant):
    return seed_tenant(
        tenant_name="Teste de sincronização",
        email="outbox@example.invalid",
        password=token_urlsafe(),
        user_full_name="Profissional de teste",
        psychologist_display_name="Profissional de teste",
        patient_name="Paciente de teste",
    )


def record(db, account):
    return notification_service.record_domain_notification(
        db,
        tenant_id=account.tenant_id,
        patient_id=account.patient_id,
        title="titulo-privado",
        body="texto-privado",
        event_type="session_created",
        metadata={"notes": "observacao-privada"},
    )


def test_outbox_never_publishes_a_rollback(notification_account, db_session):
    record(db_session, notification_account)
    assert recover_realtime() == 0
    db_session.rollback()
    flush_realtime(db_session)
    assert recover_realtime() == 0
    assert db_session.scalar(select(NotificationDelivery.id)) is None


def test_outbox_recovers_after_broker_failure_on_two_devices(
    client, notification_account, session_factory, monkeypatch
):
    account = notification_account
    auth = client.post(
        "/auth/login", json={"email": account.email, "password": account.password}
    ).json()
    headers = {"Authorization": "Bearer " + auth["access_token"]}

    def unavailable(**kwargs):
        raise BrokerUnavailable("offline")

    with (
        client.websocket_connect("/ws", headers=headers) as first,
        client.websocket_connect("/ws", headers=headers) as second,
    ):
        assert first.receive_json()["type"] == second.receive_json()["type"] == "connected"
        with session_factory() as db:
            delivery = record(db, account)
            db.commit()
        with monkeypatch.context() as patch:
            patch.setattr(publisher, "pipeline", unavailable)
            flush_realtime(db)
            assert recover_realtime() == 0
        with session_factory() as db:
            assert db.get(NotificationDelivery, delivery.id).realtime_pending

        assert recover_realtime() == 1
        assert recover_realtime() == 0
        for connection in (first, second):
            event = connection.receive_json()
            assert event["id"] == str(delivery.id)
            assert event["status"] == "delivered"
            assert event["updated_at"]
            assert "titulo-privado" not in str(event)
            assert "texto-privado" not in str(event)
            assert "observacao-privada" not in str(event)

        with session_factory() as db:
            assert not db.get(NotificationDelivery, delivery.id).realtime_pending


def test_availability_change_sends_only_invalidation(client, notification_account):
    account = notification_account
    auth = client.post(
        "/auth/login", json={"email": account.email, "password": account.password}
    ).json()
    headers = {"Authorization": "Bearer " + auth["access_token"]}
    with client.websocket_connect("/ws", headers=headers) as ws:
        assert ws.receive_json()["type"] == "connected"
        response = client.put("/v1/admin/availability", headers=headers, json={"enabled": True})
        assert response.status_code == 200
        assert ws.receive_json() == {"type": "availability_changed"}


def test_availability_hints_coalesce_and_discard_rollback(
    notification_account, db_session, monkeypatch
):
    messages = []
    monkeypatch.setattr(publisher, "publish", lambda channel, msg: messages.append(msg))
    db_session.begin()
    invalidate_availability(db_session, notification_account.tenant_id)
    db_session.rollback()
    flush_realtime(db_session)
    assert not messages
    with db_session.begin():
        invalidate_availability(db_session, notification_account.tenant_id)
        invalidate_availability(db_session, notification_account.tenant_id)
        assert not messages
    flush_realtime(db_session)
    flush_realtime(db_session)
    assert len(messages) == 1


def test_appointments_never_broadcast_private_slot_changes(
    client, notification_account, monkeypatch
):
    from datetime import UTC, datetime, timedelta

    from patient_clients import login

    account = notification_account
    headers = login(client, account.email, account.password)
    updates = []
    monkeypatch.setattr(publisher, "publish", lambda channel, msg: updates.append(msg))

    def configure(enabled):
        rules = {"enabled": enabled, "weekdays": list(range(1, 8)), "timezone": "UTC"}
        assert client.put("/v1/admin/availability", headers=headers, json=rules).is_success
        updates.clear()

    def book(days, hour=10):
        start = (datetime.now(UTC) + timedelta(days=days)).replace(
            hour=hour, minute=0, second=0, microsecond=0
        )
        body = {
            "patient_id": str(account.patient_id),
            "scheduled_start_at": start.isoformat(),
            "scheduled_end_at": (start + timedelta(minutes=50)).isoformat(),
        }
        response = client.post("/sessions", json=body, headers=headers)
        assert response.is_success
        return response.json()["id"]

    configure(False)
    book(3)
    assert not updates
    configure(True)
    book(-1)
    book(31)
    assert not updates
    visit = book(30)
    assert not updates
    updates.clear()
    move = f"/sessions/{visit}/actions"
    future = (datetime.now(UTC) + timedelta(days=45)).replace(hour=10, minute=0)
    assert client.post(
        move,
        headers=headers,
        json={
            "action": "reschedule",
            "scheduled_start_at": future.isoformat(),
            "scheduled_end_at": (future + timedelta(minutes=50)).isoformat(),
        },
    ).is_success
    assert not updates
    updates.clear()
    assert client.post(
        move, headers=headers, json={"action": "cancel", "reason": "Teste"}
    ).is_success
    assert not updates
