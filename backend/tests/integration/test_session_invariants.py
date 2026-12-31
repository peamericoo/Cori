from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from secrets import token_urlsafe
from threading import Barrier

import pytest
from sqlalchemy import select

from app.models import NotificationDelivery, Patient, SessionReminder, TimelineEvent
from app.models import Session as ClinicalSession


@pytest.fixture
def appointment(client, seed_tenant):
    tenant = seed_tenant(
        tenant_name="Teste de agenda",
        email="agenda@example.invalid",
        password=token_urlsafe(),
        user_full_name="Profissional de teste",
        psychologist_display_name="Profissional de teste",
        patient_name="Paciente de teste",
    )
    login = client.post("/auth/login", json={"email": tenant.email, "password": tenant.password})
    assert login.status_code == 200
    headers = {"Authorization": "Bearer " + login.json()["access_token"]}
    return tenant, headers


def window(start):
    return {
        "scheduled_start_at": start.isoformat(),
        "scheduled_end_at": (start + timedelta(minutes=50)).isoformat(),
    }


def test_two_patients_cannot_book_one_professional_at_once(client, appointment, db_session):
    tenant, headers = appointment
    second = Patient(tenant_id=tenant.tenant_id, full_name="Segundo paciente de teste")
    db_session.add(second)
    db_session.commit()
    barrier = Barrier(2)
    start = datetime.now(UTC) + timedelta(days=2)

    def book(patient_id):
        barrier.wait(timeout=5)
        return client.post(
            "/sessions",
            headers=headers,
            json={"patient_id": str(patient_id), **window(start)},
        ).status_code

    with ThreadPoolExecutor(max_workers=2) as workers:
        assert sorted(workers.map(book, [tenant.patient_id, second.id])) == [200, 409]
    assert len(db_session.scalars(select(ClinicalSession)).all()) == 1
    assert len(db_session.scalars(select(NotificationDelivery)).all()) == 1


def test_reschedule_conflicts_preserve_prior_appointment_and_reminders(
    client, appointment, db_session
):
    tenant, headers = appointment
    start = datetime.now(UTC) + timedelta(days=3)

    def book(at):
        return client.post(
            "/sessions", headers=headers, json={"patient_id": str(tenant.patient_id), **window(at)}
        )

    a = book(start).json()
    assert book(start + timedelta(minutes=20)).status_code == 409
    assert book(start + timedelta(minutes=50)).status_code == 200
    path = f"/sessions/{a['id']}/actions"
    failed = client.post(
        path, headers=headers, json={"action": "reschedule", **window(start + timedelta(minutes=1))}
    )
    assert failed.status_code == 409
    actual = client.get(f"/sessions/{a['id']}", headers=headers).json()
    assert actual["scheduled_start_at"] == a["scheduled_start_at"]
    assert actual["status"] == "scheduled"
    assert client.post(path, headers=headers, json={"action": "confirm"}).status_code == 200
    stale = client.post(
        path,
        headers=headers,
        json={"action": "cancel", "reason": "Teste", "expected_updated_at": a["updated_at"]},
    )
    assert stale.status_code == 409
    assert (
        client.post(path, headers=headers, json={"action": "cancel", "reason": "Teste"}).status_code
        == 200
    )
    assert (
        db_session.scalar(select(SessionReminder.id).where(SessionReminder.session_id == a["id"]))
        is None
    )
    assert book(start).status_code == 200


def test_patient_confirmation_retries_have_no_duplicate_effects(client, appointment, db_session):
    tenant, headers = appointment
    created = client.post(
        "/sessions",
        headers=headers,
        json={
            "patient_id": str(tenant.patient_id),
            **window(datetime.now(UTC) + timedelta(days=2)),
        },
    ).json()
    path = f"/session-links/{created['confirmation_token']}/sessions/{created['id']}/confirm"
    first = client.post(path)
    repeated = client.post(path)
    assert first.status_code == repeated.status_code == 200
    assert first.json() == repeated.json()
    for model in (TimelineEvent, NotificationDelivery):
        matches = select(model).where(model.event_type == "session_confirmed_by_patient")
        assert len(db_session.scalars(matches).all()) == 1


def test_no_show_finalizes_session_and_uses_local_calendar_day(client, appointment):
    tenant, headers = appointment
    start = (datetime.now(UTC) - timedelta(days=2)).replace(hour=1, minute=0)
    created = client.post(
        "/sessions", headers=headers, json={"patient_id": str(tenant.patient_id), **window(start)}
    ).json()
    yesterday = start.date() - timedelta(days=1)
    agenda = client.get(
        f"/agenda?view=day&reference_date={yesterday}&timezone=America/Sao_Paulo", headers=headers
    )
    assert [item["id"] for item in agenda.json()] == [created["id"]]
    assert client.get("/agenda?timezone=Invalid", headers=headers).status_code == 422
    path = f"/sessions/{created['id']}/actions"
    marked = client.post(path, headers=headers, json={"action": "no_show"})
    assert marked.status_code == 200
    assert marked.json()["status"] == "no_show"
    for action in ("complete", "cancel", "confirm"):
        assert (
            client.post(
                path, headers=headers, json={"action": action, "reason": "Teste"}
            ).status_code
            == 409
        )


def test_reminder_catchup_and_new_window_after_reschedule(client, appointment, db_session):
    tenant, headers = appointment
    start = datetime.now(UTC) + timedelta(minutes=30)
    booked = client.post(
        "/sessions", headers=headers, json={"patient_id": str(tenant.patient_id), **window(start)}
    ).json()
    scheduler = "/scheduler/session-reminders/run"
    # The 24h and 2h marks have both passed. Only the nearest one is useful.
    assert client.post(scheduler, headers=headers).json()["sent"] == 1
    assert client.post(scheduler, headers=headers).json()["processed"] == 0
    new_start = start + timedelta(days=5)
    changed = client.post(
        f"/sessions/{booked['id']}/actions",
        headers=headers,
        json={"action": "reschedule", **window(new_start)},
    )
    assert changed.status_code == 200
    rows = db_session.scalars(select(SessionReminder)).all()
    assert len(rows) == 2
    assert all(
        r.status == "queued"
        and r.sent_at is None
        and r.scheduled_for == new_start - timedelta(hours=r.reminder_hours_before)
        for r in rows
    )
    assert client.post(scheduler, headers=headers).json()["processed"] == 0
    events = db_session.scalars(
        select(TimelineEvent).where(TimelineEvent.event_type == "session_reminders_scheduled")
    ).all()
    assert len(events) == 2
