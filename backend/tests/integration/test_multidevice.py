"""ASGI contract test for independent authenticated sessions. No native UI or external pushes."""

from datetime import datetime, timedelta
from threading import Timer
from uuid import uuid4
from zoneinfo import ZoneInfo

from patient_clients import activate_patient, login

from app.models import Patient


def _event(socket, kind="notification"):
    # If an expected event is lost, a pong ends the wait with an assertion failure.
    watchdog = Timer(5, socket.send_json, args=[{"type": "ping"}])
    watchdog.start()
    try:
        result = socket.receive_json()
        assert result["type"] == kind
        return result
    finally:
        watchdog.cancel()


def test_patient_professional_and_second_patient_converge(client, seed_tenant, db_session):
    seed = seed_tenant(
        tenant_name="Consultório de teste",
        email="owner@example.invalid",
        password=uuid4().hex,
        user_full_name="Profissional de teste",
        psychologist_display_name="Profissional de teste",
        patient_name="Paciente de teste",
    )
    owner = login(client, seed.email, seed.password)
    credentials = activate_patient(
        db_session, seed.tenant_id, db_session.get(Patient, seed.patient_id), client
    )
    phone = login(client, *credentials)
    tablet = login(client, *credentials)
    other = Patient(tenant_id=seed.tenant_id, full_name="Segundo paciente de teste")
    db_session.add(other)
    outsider = login(client, *activate_patient(db_session, seed.tenant_id, other, client))
    zone = "America/Cuiaba"
    assert client.get("/auth/me", headers=owner).json()["user_id"] == str(seed.user_id)

    def home(access):
        response = client.get("/v1/patient/home", headers=access)
        assert response.status_code == 200
        return response.json()

    timeline = f"/patients/{seed.patient_id}/timeline-unified"
    notices = f"/patients/{seed.patient_id}/notifications"
    for private in (timeline, notices, "/practice-profile", "/v1/admin/availability"):
        assert client.get(private, headers=phone).status_code == 403
    assert client.get("/v1/patient/home", headers=owner).status_code == 403
    assert client.get("/practice-profile", headers=owner).status_code == 404
    profile = {
        "practice_name": "Nome público de teste",
        "clinical_approach": "marcador-privado",
        "service_modality": "online",
        "session_price_cents": 12345,
        "late_cancellation_window_hours": 24,
        "late_cancellation_fee_percent": 0,
        "no_show_fee_percent": 0,
        "notification_email_enabled": False,
        "notification_whatsapp_enabled": False,
        "notification_push_enabled": False,
        "session_reminder_hours_before": [24, 2],
        "default_triage_mode": "standard",
    }
    assert client.put("/practice-profile", headers=owner, json=profile).is_success
    saved = client.get("/practice-profile", headers=owner).json()
    assert all(saved[key] == value for key, value in profile.items())
    projected = home(phone)
    assert projected["practice_name"] == profile["practice_name"]
    assert "clinical_approach" not in projected and "session_price_cents" not in projected
    assert len(client.get("/auth/sessions", headers=phone).json()) == 2
    assert client.put(
        "/v1/admin/availability",
        headers=owner,
        json={"enabled": True, "notice_hours": 0, "timezone": zone},
    ).is_success
    assert home(phone)["timezone"] == zone
    start = (datetime.now(ZoneInfo(zone)) + timedelta(days=3)).replace(hour=10, minute=0)
    start += timedelta(days=max(0, 8 - start.isoweekday()) if start.isoweekday() > 5 else 0)
    slot = {
        "scheduled_start_at": start.isoformat(),
        "scheduled_end_at": (start + timedelta(minutes=50)).isoformat(),
    }
    local_day = datetime.fromisoformat(slot["scheduled_start_at"]).astimezone(ZoneInfo(zone)).date()
    agenda = f"/agenda?view=day&timezone={zone}&reference_date={local_day}"

    with (
        client.websocket_connect("/ws", headers=owner) as professional_ws,
        client.websocket_connect("/ws", headers=phone) as patient_ws,
        client.websocket_connect("/ws", headers=outsider) as unrelated_ws,
        client.websocket_connect("/ws", headers=outsider) as viewing_slots,
    ):
        for ws in (professional_ws, patient_ws, unrelated_ws, viewing_slots):
            assert ws.receive_json()["type"] == "connected"

        viewing_slots.send_json({"type": "watch_slots", "enabled": True})
        assert _event(viewing_slots, "error")["type"] == "error"

        private_note = "marcador-clinico-sintetico"
        payload = {**slot, "patient_id": str(seed.patient_id), "notes": private_note}
        created = client.post("/sessions", json=payload, headers=owner)
        assert created.status_code == 200
        identifier = created.json()["id"]
        event = _event(professional_ws)
        assert event == _event(patient_ws)
        assert event["entity_id"] == identifier
        assert private_note not in str(event)
        assert private_note not in str(home(phone))
        assert home(phone)["sessions"] == home(tablet)["sessions"]
        assert home(outsider)["sessions"] == []
        assert home(outsider)["notifications"] == []
        assert "slots" not in home(outsider)
        assert client.get(agenda, headers=owner).json()[0]["id"] == identifier

        read = f"/v1/patient/notifications/{event['id']}/open"
        assert client.post(read, headers=outsider).status_code == 404
        assert client.post(read, headers=tablet).is_success
        opened = _event(patient_ws)
        assert opened == _event(professional_ws)
        assert opened["id"] == event["id"] and opened["status"] == "opened"
        assert client.get(notices, headers=owner).json()[0]["opened_at"]
        assert home(phone)["notifications"][0]["opened_at"]

        action = f"/v1/patient/sessions/{identifier}/actions"
        key = {**phone, "Idempotency-Key": str(uuid4())}
        body = {
            "action": "confirm",
            "text": "Mensagem de teste",
            "expected_updated_at": created.json()["updated_at"],
        }
        confirmed = client.post(action, headers=key, json=body)
        assert confirmed.status_code == 200
        assert client.post(action, headers=key, json=body).json() == confirmed.json()
        update = _event(professional_ws)
        assert "Mensagem de teste" not in str(update)
        assert update == _event(patient_ws)
        assert update["event_type"] == "session_confirmed_by_patient"
        assert client.get(agenda, headers=owner).json()[0]["status"] == "confirmed"
        assert home(tablet)["sessions"][0]["status"] == "confirmed"
        history = client.get(timeline, headers=owner).json()
        assert sum(row["event_type"] == "session_confirmed_by_patient" for row in history) == 1

        # No hint for read/confirm, and no personal event for the observer.
        viewing_slots.send_json({"type": "ping"})
        assert viewing_slots.receive_json() == {"type": "pong"}
        # Another patient on the same tenant must receive no personal event.
        unrelated_ws.send_json({"type": "ping"})
        assert unrelated_ws.receive_json() == {"type": "pong"}

        canceled = client.post(
            f"/sessions/{identifier}/actions",
            headers=owner,
            json={"action": "cancel", "reason": "Teste de retomada"},
        )
        assert canceled.is_success
        assert _event(patient_ws)["entity_id"] == identifier
        viewing_slots.send_json({"type": "ping"})
        assert viewing_slots.receive_json() == {"type": "pong"}
    with client.websocket_connect("/ws", headers=tablet) as reconnected:
        assert reconnected.receive_json()["type"] == "connected"
        assert home(tablet)["sessions"][0]["status"] == "canceled"
        assert "slots" not in home(tablet)
        assert client.get(agenda, headers=owner).json()[0]["status"] == "canceled"


def test_session_detail_and_finance_updates_only_reach_owner(client, seed_tenant, db_session):
    from datetime import UTC

    from app.core.security import hash_password
    from app.models import Psychologist, User

    seed = seed_tenant(
        tenant_name="Consultório de teste",
        email="owner@example.invalid",
        password=uuid4().hex,
        user_full_name="Profissional de teste",
        psychologist_display_name="Profissional de teste",
        patient_name="Paciente de teste",
    )
    owner = login(client, seed.email, seed.password)
    phone = login(
        client,
        *activate_patient(
            db_session, seed.tenant_id, db_session.get(Patient, seed.patient_id), client
        ),
    )
    password = uuid4().hex
    account = User(
        tenant_id=seed.tenant_id,
        email="colega@example.invalid",
        full_name="Colega de teste",
        password_hash=hash_password(password),
    )
    db_session.add(account)
    db_session.flush()
    db_session.add(Psychologist(tenant_id=seed.tenant_id, user_id=account.id, display_name="Teste"))
    db_session.commit()
    colleague = login(client, account.email, password)
    start = datetime.now(UTC) + timedelta(days=1)
    visit = client.post(
        "/sessions",
        headers=owner,
        json={
            "patient_id": str(seed.patient_id),
            "scheduled_start_at": start.isoformat(),
            "scheduled_end_at": (start + timedelta(hours=1)).isoformat(),
        },
    ).json()
    path = "/sessions/" + visit["id"]
    note = "Observação reservada"
    assert client.post(
        "/v1/patient" + path + "/actions",
        headers={**phone, "Idempotency-Key": str(uuid4())},
        json={"action": "observe", "text": note, "expected_updated_at": visit["updated_at"]},
    ).is_success
    assert note in client.get(path, headers=owner).text
    assert note in client.get("/v1/patient/home", headers=phone).text
    assert client.get(path, headers=colleague).status_code == 404
    assert client.get(path + "/timeline-events", headers=colleague).status_code == 404
    assert (
        client.post(path + "/actions", headers=colleague, json={"action": "confirm"}).status_code
        == 404
    )
    assert (
        client.get(
            "/agenda?view=day&reference_date=" + start.date().isoformat(), headers=colleague
        ).json()
        == []
    )
    assert (
        client.get(f"/patients/{seed.patient_id}/timeline-events", headers=colleague).json() == []
    )
    with (
        client.websocket_connect("/ws", headers=owner) as office,
        client.websocket_connect("/ws", headers=colleague) as other,
        client.websocket_connect("/ws", headers=phone) as portal,
    ):
        for socket in (office, other, portal):
            assert socket.receive_json()["type"] == "connected"
        ledger = "/v1/admin/finance/" + visit["id"]
        body = {"paid": True, "amount_cents": 17000}
        assert client.put(ledger, headers=owner, json=body).is_success
        assert _event(office, "finance_changed") == {"type": "finance_changed"}
        assert client.put(ledger, headers=owner, json=body).is_success
        for socket in (office, other, portal):
            socket.send_json({"type": "ping"})
            assert socket.receive_json() == {"type": "pong"}
