from datetime import UTC, datetime, timedelta
from uuid import uuid4

import pytest


@pytest.fixture
def practice(client, seed_tenant):
    seed = seed_tenant(
        tenant_name="Teste",
        email=f"admin-{uuid4().hex}@example.test",
        password=uuid4().hex,
        user_full_name="Profissional de teste",
        psychologist_display_name="Teste",
        patient_name="Paciente teste",
    )
    tokens = client.post(
        "/auth/login", json={"email": seed.email, "password": seed.password}
    ).json()
    return seed, {"Authorization": "Bearer " + tokens["access_token"]}, tokens


def test_revoke_access_immediately(practice, client):
    _, headers, tokens = practice
    assert client.post("/auth/logout", json={"refresh_token": tokens["refresh_token"]}).is_success
    assert client.get("/auth/me", headers=headers).status_code == 401
    assert client.get("/agenda", headers=headers).status_code == 401


def test_access_inventory(practice, client):
    seed, headers, _ = practice
    sessions = client.get("/auth/sessions", headers=headers)
    assert sessions.status_code == 200
    assert len(sessions.json()) == 1
    assert sessions.json()[0]["current"]
    assert client.delete("/auth/sessions/" + str(uuid4()), headers=headers).status_code == 404
    assert client.delete("/auth/sessions/" + sessions.json()[0]["id"], headers=headers).is_success
    assert client.get("/auth/sessions", headers=headers).status_code == 401


def test_validation_does_not_echo_secrets(client):
    value = "test-" + uuid4().hex
    response = client.post("/auth/login", json={"email": "wrong", "password": value * 5})
    assert response.status_code == 422
    assert value not in response.text


@pytest.fixture
def patient_account(practice, client, db_session):
    from app.models import Patient
    from app.services.activation import enroll

    seed, _, _ = practice
    email = "patient-" + uuid4().hex + "@example.test"
    db_session.get(Patient, seed.patient_id).email = email
    db_session.flush()
    code = enroll(db_session, tenant_id=seed.tenant_id, patient_id=seed.patient_id, email=email)
    db_session.commit()
    password = uuid4().hex
    form = {"email": email, "password": password}
    assert client.post("/auth/login", json=form).status_code == 401
    payload = {"token": code, "password": password}
    assert client.post("/auth/activate", json=payload).status_code == 200
    assert client.post("/auth/activate", json=payload).status_code == 400
    tokens = client.post("/auth/login", json=form).json()
    return {"Authorization": "Bearer " + tokens["access_token"]}


def test_patient_has_no_professional_grants(patient_account, client, practice):
    for url in [
        "/auth/me",
        "/agenda",
        "/patients",
        "/panel/kpis",
        "/v1/admin/finance",
        "/v1/admin/finance.csv",
    ]:
        assert client.get(url, headers=patient_account).status_code == 403, url
    with client.websocket_connect("/ws", headers=patient_account) as ws:
        assert ws.receive_json()["type"] == "connected"
        ws.send_json({"type": "subscribe", "channel": f"tenant:{practice[0].tenant_id}"})
        assert ws.receive_json()["type"] == "error"


def _window(days=3):
    start = (datetime.now(UTC) + timedelta(days=days)).replace(hour=14, minute=0)
    return {
        "scheduled_start_at": start.isoformat(),
        "scheduled_end_at": (start + timedelta(minutes=50)).isoformat(),
    }


def _book(client, practice, days=3, **extra):
    seed, admin, _ = practice
    response = client.post(
        "/sessions",
        headers=admin,
        json={"patient_id": str(seed.patient_id), **_window(days), **extra},
    )
    assert response.is_success, response.text
    return response.json()


def _reply(client, account, visit, action, key=None, **extra):
    return client.post(
        f"/v1/patient/sessions/{visit['id']}/actions",
        headers={**account, "Idempotency-Key": str(key or uuid4())},
        json={"action": action, "expected_updated_at": visit["updated_at"], **extra},
    )


def test_professional_booking_payment_and_cancellation(patient_account, practice, client):
    seed, admin, _ = practice
    patient_headers = {**patient_account, "Idempotency-Key": str(uuid4())}
    body = {"patient_id": str(seed.patient_id), **_window()}
    assert client.post("/sessions", headers=patient_headers, json=body).status_code == 403
    assert (
        client.post(
            "/v1/admin/series", headers=patient_headers, json={**body, "count": 2}
        ).status_code
        == 403
    )
    assert (
        client.post("/v1/patient/sessions", headers=patient_headers, json=_window()).status_code
        == 404
    )
    visit = _book(client, practice, notes="Privado")
    identifier = visit["id"]
    home = client.get("/v1/patient/home", headers=patient_account).json()
    assert "slots" not in home and "notice_hours" not in home and "Privado" not in str(home)
    for action in ("cancel", "complete", "reschedule", "no_show"):
        assert _reply(client, patient_account, visit, action).status_code == 422
    assert _reply(client, patient_account, visit, "confirm", **_window()).status_code == 422
    assert (
        _reply(client, patient_account, visit, "confirm", expected_updated_at=None).status_code
        == 422
    )
    assert (
        _reply(client, patient_account, visit, "confirm").json()["patient_response"] == "confirmed"
    )
    payment = client.put(
        "/v1/admin/finance/" + identifier, json={"paid": True, "amount_cents": 12500}, headers=admin
    )
    assert payment.json()["paid"]
    export = client.get("/v1/admin/finance.csv", headers=admin)
    assert "12500" in export.text and "notes" not in export.text
    path = f"/sessions/{identifier}/actions"
    response = client.post(path, headers=admin, json={"action": "cancel", "reason": "Teste"})
    assert response.json()["status"] == "canceled"
    assert client.get("/v1/patient/home", headers=patient_account).json()["notifications"]


def test_recovery_revokes_all_sessions(practice, db_session, client):
    from app.models import User
    from app.services.activation import issue_code

    seed, headers, tokens = practice
    code = issue_code(db_session.get(User, seed.user_id))
    db_session.commit()
    assert client.post("/auth/activate", json={"token": code, "password": uuid4().hex}).is_success
    assert client.get("/agenda", headers=headers).status_code == 401
    assert (
        client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]}).status_code
        == 401
    )
    assert (
        client.post(
            "/auth/login", json={"email": seed.email, "password": seed.password}
        ).status_code
        == 401
    )


def test_archiving_stops_patient_access(patient_account, practice, client, db_session):
    from sqlalchemy import select

    from app.models import User

    seed, admin, _ = practice
    assert client.delete(f"/patients/{seed.patient_id}", headers=admin).is_success
    assert client.get("/v1/patient/home", headers=patient_account).status_code == 401
    assert (
        db_session.scalar(select(User.is_active).where(User.patient_id == seed.patient_id)) is False
    )


def test_rotation_does_not_report_stale_revocation_as_success(practice, client):
    _, headers, tokens = practice
    old = client.get("/auth/sessions", headers=headers).json()[0]["id"]
    new = client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]}).json()
    assert (
        client.delete(
            f"/auth/sessions/{old}", headers={"Authorization": "Bearer " + new["access_token"]}
        ).status_code
        == 409
    )
    assert client.get("/agenda", headers=headers).status_code == 401


def test_communication_and_privacy_requests(practice, patient_account, client, db_session):
    from sqlalchemy import select

    from app.models import AuthRefreshToken, TimelineEvent

    url = "/v1/patient/"
    device = {"platform": "android", "token": uuid4().hex}
    assert client.put(url + "devices", json=device, headers=patient_account).status_code == 409
    for enabled in [True, False]:
        assert client.put(
            url + "preferences", json={"push_enabled": enabled}, headers=patient_account
        ).is_success
        if enabled:
            assert client.put(url + "devices", json=device, headers=patient_account).is_success
        assert (
            bool(
                db_session.scalar(
                    select(AuthRefreshToken.id).where(
                        AuthRefreshToken.device_token == device["token"]
                    )
                )
            )
            == enabled
        )
    assert client.post(url + "privacy", json={"kind": "access"}, headers=patient_account).is_success
    assert db_session.scalar(
        select(TimelineEvent.id).where(
            TimelineEvent.event_type == "privacy_requested",
            TimelineEvent.patient_id == practice[0].patient_id,
        )
    )


def test_two_accounts_are_isolated_in_same_tenant(patient_account, practice, client, db_session):
    from app.models import Patient
    from app.services.activation import enroll

    seed, admin, _ = practice
    email = "other@example.test"
    person = Patient(tenant_id=seed.tenant_id, full_name="Outro teste", email=email)
    db_session.add(person)
    db_session.flush()
    code = enroll(db_session, tenant_id=seed.tenant_id, email=email, patient_id=person.id)
    db_session.commit()
    password = uuid4().hex
    assert client.post("/auth/activate", json={"token": code, "password": password}).is_success
    login = client.post("/auth/login", json={"email": email, "password": password})
    other = {"Authorization": "Bearer " + login.json()["access_token"]}
    url = "/v1/patient/"
    booking = _book(client, practice)
    own = client.get(url + "home", headers=patient_account).json()
    foreign = client.get(url + "home", headers=other).json()
    assert not foreign["sessions"] and not foreign["notifications"]
    from app.services.notification_service import notification_service

    for reference in (booking["id"], "https://example.invalid/"):
        notification_service.record_domain_notification(
            db_session,
            tenant_id=seed.tenant_id,
            patient_id=person.id,
            event_type="session_created",
            title="Aviso sintético",
            body="Aviso sintético",
            metadata={"session_id": reference, "url": "https://example.invalid/"},
        )
    db_session.commit()
    projected = client.get(url + "home", headers=other).json()["notifications"]
    assert len(projected) == 2
    assert all(n["entity_id"] is None and n["entity_type"] is None for n in projected)
    assert all("url" not in n and "metadata" not in n for n in projected)
    assert any(
        n["entity_id"] == booking["id"] and n["entity_type"] == "session"
        for n in own["notifications"]
    )
    for action in ("observe", "justify_absence", "confirm", "decline"):
        assert _reply(client, other, booking, action, text="Teste").status_code == 404
    assert (
        _reply(client, patient_account, booking, "justify_absence", text="Teste").status_code == 409
    )
    notice = url + "notifications/" + own["notifications"][0]["id"] + "/open"
    assert client.post(notice, headers=other).status_code == 404
    assert client.post(notice, headers=patient_account).is_success
    assert client.get(url + "home", headers=patient_account).json()["notifications"][0]["opened_at"]


def test_weekly_series_is_atomic_and_replay_safe(practice, client):
    from datetime import UTC, datetime, timedelta

    seed, headers, _ = practice
    start = datetime.now(UTC) + timedelta(days=14)

    def weekly(at):
        return {
            "scheduled_start_at": at.isoformat(),
            "scheduled_end_at": (at + timedelta(minutes=50)).isoformat(),
            "count": 3,
            "patient_id": str(seed.patient_id),
        }

    def post(at, key):
        return client.post(
            "/v1/admin/series", json=weekly(at), headers={**headers, "Idempotency-Key": key}
        )

    key = str(uuid4())
    initial = post(start, key)
    assert initial.status_code == 200
    assert len(initial.json()) == 3
    assert post(start, key).json() == initial.json()
    assert post(start + timedelta(hours=2), key).status_code == 409
    assert post(start - timedelta(days=7), str(uuid4())).status_code == 409
    assert len(client.get("/v1/admin/finance", headers=headers).json()) == 3


def test_mobile_role_is_resolved_server_side(client, patient_account, practice):
    for headers, expected in ((patient_account, "patient"), (practice[1], "professional")):
        response = client.get("/auth/identity", headers=headers)
        assert response.status_code == 200
        assert response.json()["role"] == expected
        assert "no-store" in response.headers["Cache-Control"]
        assert set(response.json()) == {"role", "user_id"}
    assert client.get("/auth/identity").status_code == 401


def test_changed_contact_invalidates_pending_activation(client, practice, db_session):
    from app.models import Patient
    from app.services.activation import enroll

    seed = practice[0]
    patient = db_session.get(Patient, seed.patient_id)
    patient.email = "account@example.test"
    db_session.flush()
    code = enroll(
        db_session, tenant_id=seed.tenant_id, patient_id=seed.patient_id, email=patient.email
    )
    patient.email = "changed@example.test"
    db_session.commit()
    assert (
        client.post("/auth/activate", json={"token": code, "password": uuid4().hex}).status_code
        == 400
    )


def test_patient_modality_and_unposted_charges(client, patient_account, practice, db_session):
    from app.models import PracticeProfile

    seed, admin, _ = practice
    profile = PracticeProfile(
        tenant_id=seed.tenant_id,
        practice_name="Teste",
        clinical_approach="Teste",
        service_modality="presential",
        session_price_cents=10000,
        late_cancellation_window_hours=24,
        late_cancellation_fee_percent=50,
        no_show_fee_percent=50,
        session_reminder_hours_before=[24],
        default_triage_mode="standard",
    )
    db_session.add(profile)
    db_session.commit()
    home = client.get("/v1/patient/home", headers=patient_account).json()
    assert home["service_modality"] == "presential"
    _book(client, practice, location_mode=home["service_modality"])
    assert (
        client.get("/v1/patient/home", headers=patient_account).json()["sessions"][0][
            "location_mode"
        ]
        == "presential"
    )
    finance = "/v1/admin/finance"
    assert client.get(finance, headers=admin).json()[0]["amount_cents"] == 0
    csv = client.get(finance + ".csv", headers=admin).text
    profile.session_price_cents = 18000
    db_session.commit()
    assert csv == client.get(finance + ".csv", headers=admin).text


def test_login_limits_each_account_and_source(client):
    contact = f"limit-{uuid4().hex}@example.test"
    body = {"email": contact, "password": uuid4().hex}
    for _ in range(12):
        assert client.post("/auth/login", json=body).status_code == 401
    limited = client.post("/auth/login", json=body)
    assert limited.status_code == 429
    assert limited.headers["Retry-After"] == "60"
    assert (
        client.post("/auth/login", json={**body, "email": "different-" + contact}).status_code
        == 401
    )


def test_operator_recovery_is_bound_to_tenant_and_approved_contact(practice, client, db_session):
    from app.operator_access import prepare

    seed, admin, _ = practice
    code = prepare(
        db_session,
        tenant_id=seed.tenant_id,
        operation="recover",
        email=seed.email,
        account_id=seed.user_id,
    )
    db_session.commit()
    assert client.get("/auth/identity", headers=admin).is_success
    with pytest.raises(ValueError):
        prepare(
            db_session,
            tenant_id=seed.tenant_id,
            operation="recover",
            email="other@example.test",
            account_id=seed.user_id,
        )
    assert client.post("/auth/activate", json={"token": code, "password": uuid4().hex}).is_success
    assert client.get("/auth/identity", headers=admin).status_code == 401


def test_operator_cannot_grant_duplicate_professional(practice, db_session):
    from app.operator_access import prepare

    with pytest.raises(ValueError):
        prepare(
            db_session,
            tenant_id=practice[0].tenant_id,
            operation="professional",
            email="a@example.test",
            name="Exemplo",
        )


def test_head_is_ready(client, monkeypatch):
    assert client.get("/ready").status_code == 200
    monkeypatch.setattr("app.api.routes_health.check_redis", lambda: False)
    assert client.get("/ready").status_code == 503


def test_patient_response_races_office_cancellation(practice, patient_account, client, db_session):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from sqlalchemy import select

    from app.models import NotificationDelivery

    _, admin, _ = practice
    home = "/v1/patient/home"
    url = "/v1/patient/sessions"
    visit = _book(client, practice)
    barrier = Barrier(2)
    path = f"/{visit['id']}/actions"

    def update(professional):
        barrier.wait(timeout=10)
        headers = admin if professional else {**patient_account, "Idempotency-Key": str(uuid4())}
        payload = {"action": "cancel", "reason": "Teste"} if professional else {"action": "confirm"}
        return client.post(
            ("/sessions" if professional else url) + path,
            headers=headers,
            json={**payload, "expected_updated_at": visit["updated_at"]},
        )

    with ThreadPoolExecutor(2) as pool:
        changes = list(pool.map(update, [True, False]))
    assert sorted(r.status_code for r in changes) == [200, 409]
    final = client.get(home, headers=patient_account).json()["sessions"][0]
    assert final["status"] == next(r.json()["status"] for r in changes if r.is_success)
    assert len(db_session.scalars(select(NotificationDelivery)).all()) == 2


def test_declined_proposal_stays_reserved_and_invalidates_old_keys(
    client, patient_account, practice, db_session
):
    from sqlalchemy import select

    from app.models import NotificationDelivery, TimelineEvent

    seed, admin, _ = practice
    visit = _book(client, practice)
    key = uuid4()
    private = "Observação privada de teste"
    response = _reply(client, patient_account, visit, "decline", key, text=private)
    assert response.status_code == 200
    result = response.json()
    assert result["status"] == "scheduled" and result["patient_response"] == "declined"
    assert result["patient_responded_at"] and result["patient_observation"] == private
    assert _reply(client, patient_account, visit, "decline", key, text=private).json() == result
    assert (
        _reply(client, patient_account, visit, "decline", key, text="diferente").status_code == 409
    )
    assert _reply(client, patient_account, result, "confirm").status_code == 409
    path = f"/sessions/{visit['id']}"
    legacy = f"/session-links/{visit['confirmation_token']}/sessions"
    assert client.post(f"{legacy}/{visit['id']}/confirm").status_code == 409
    assert private not in client.get(legacy).text
    assert (
        client.post(path + "/actions", headers=admin, json={"action": "confirm"}).status_code == 409
    )
    booking = {k: visit[k] for k in ("scheduled_start_at", "scheduled_end_at", "patient_id")}
    assert client.post("/sessions", headers=admin, json=booking).status_code == 409
    second = _reply(client, patient_account, result, "observe", text="Complemento")
    assert second.json()["patient_observation"] == private + "\nComplemento"
    assert (
        client.get(path, headers=admin).json()["patient_observation"] == private + "\nComplemento"
    )
    agenda = client.get(
        "/agenda?view=day&reference_date=" + visit["scheduled_start_at"][:10], headers=admin
    )
    assert private not in agenda.text and agenda.json()[0]["has_patient_observation"]
    assert (
        client.get(f"/patients/{seed.patient_id}", headers=admin).json()["next_session"][
            "patient_response"
        ]
        == "declined"
    )
    for model in (TimelineEvent, NotificationDelivery):
        records = db_session.scalars(select(model)).all()
        assert sum(r.event_type == "session_declined_by_patient" for r in records) == 1
        assert private not in str([vars(r) for r in records])
    assert client.post("/scheduler/session-reminders/run", headers=admin).json()["sent"] == 0
    changed = client.post(
        path + "/actions", headers=admin, json={"action": "reschedule", **_window(6)}
    ).json()
    assert changed["status"] == "rescheduled"
    assert changed["patient_response"] is None and changed["patient_responded_at"] is None
    assert _reply(client, patient_account, visit, "confirm").status_code == 409
    assert _reply(client, patient_account, visit, "decline", key, text=private).status_code == 409
    assert client.post(f"{legacy}/{visit['id']}/confirm").status_code == 404
    assert _reply(client, patient_account, changed, "confirm").is_success


def test_absence_is_private_once_and_does_not_decide_attendance(
    client, patient_account, practice, db_session, caplog
):
    from sqlalchemy import select

    from app.models import NotificationDelivery, TimelineEvent

    seed, admin, _ = practice
    private = "Explicação reservada de teste"
    visit = _book(client, practice, -2)
    for action in ("confirm", "decline", "observe"):
        assert _reply(client, patient_account, visit, action, text=private).status_code == 409
    legacy = f"/session-links/{visit['confirmation_token']}/sessions"
    assert client.post(f"{legacy}/{visit['id']}/confirm").status_code == 409
    for bad in ("   ", private * 100, private + "\x00"):
        error = _reply(client, patient_account, visit, "justify_absence", text=bad)
        assert error.status_code == 422 and private not in error.text
    result = _reply(client, patient_account, visit, "justify_absence", text=private)
    assert result.is_success and result.json()["status"] == "scheduled"
    assert result.json()["absence_justified_at"]
    assert (
        _reply(client, patient_account, result.json(), "justify_absence", text=private).status_code
        == 409
    )
    path = f"/sessions/{visit['id']}"
    assert client.get(path, headers=admin).json()["absence_justification"] == private
    assert (
        client.get("/v1/patient/home", headers=patient_account).json()["sessions"][0][
            "absence_justification"
        ]
        == private
    )
    for url in (
        path + "/timeline-events",
        f"/patients/{seed.patient_id}/timeline-events",
        f"/patients/{seed.patient_id}/timeline-unified",
        "/notifications/office",
        legacy,
    ):
        data = client.get(url, headers=admin)
        assert data.is_success and private not in data.text
    assert private not in caplog.text
    for model in (TimelineEvent, NotificationDelivery):
        row = db_session.scalars(
            select(model).where(model.event_type == "session_absence_justified")
        ).one()
        assert private not in str(vars(row))
    assert not row.channel_push
    assert (
        client.post(path + "/actions", headers=admin, json={"action": "no_show"}).json()[
            "absence_justification"
        ]
        == private
    )
    missed = _book(client, practice, -3)
    marked = client.post(
        f"/sessions/{missed['id']}/actions", headers=admin, json={"action": "no_show"}
    ).json()
    assert (
        _reply(client, patient_account, marked, "justify_absence", text=private).json()["status"]
        == "no_show"
    )
    completed = _book(client, practice, -4)
    done = client.post(
        f"/sessions/{completed['id']}/actions", headers=admin, json={"action": "complete"}
    ).json()
    assert _reply(client, patient_account, done, "justify_absence", text=private).status_code == 409


def test_series_has_independent_proposals_and_public_scope(client, patient_account, practice):
    seed, admin, _ = practice
    visit = _book(client, practice, 1)
    legacy = f"/session-links/{visit['confirmation_token']}/sessions"
    series = client.post(
        "/v1/admin/series",
        headers={**admin, "Idempotency-Key": str(uuid4())},
        json={"patient_id": str(seed.patient_id), **_window(4), "count": 2},
    ).json()
    assert len(client.get(legacy).json()["sessions"]) == 1
    assert client.post(f"{legacy}/{series[0]['id']}/confirm").status_code == 404
    assert _reply(client, patient_account, series[0], "confirm").is_success
    assert _reply(client, patient_account, series[1], "decline").is_success
    home = client.get("/v1/patient/home", headers=patient_account).json()
    assert [row["patient_response"] for row in home["sessions"]] == [None, "confirmed", "declined"]
    assert (
        client.post(
            f"/sessions/{visit['id']}/actions", headers=admin, json={"action": "complete"}
        ).status_code
        == 409
    )


def test_appointment_change_is_inbox_only_during_quiet_hours(
    client, patient_account, practice, db_session
):
    from sqlalchemy import select

    from app.models import NotificationDelivery

    seed, admin, _ = practice
    preferences = {
        "event_category": "sessions",
        "enabled": True,
        "inbox_enabled": True,
        "push_enabled": True,
        "realtime_enabled": True,
        "quiet_hours_start": 1,
        "quiet_hours_end": 1,
        "max_notifications_per_hour": 1,
    }
    assert client.put(
        f"/patients/{seed.patient_id}/notification-preferences", headers=admin, json=preferences
    ).is_success
    visit = _book(client, practice)
    assert client.post(
        f"/sessions/{visit['id']}/actions",
        headers=admin,
        json={"action": "reschedule", **_window(7)},
    ).is_success
    home = client.get("/v1/patient/home", headers=patient_account).json()
    assert len(home["notifications"]) == 2
    assert all(n["entity_id"] == visit["id"] for n in home["notifications"])
    assert all(not d.channel_push for d in db_session.scalars(select(NotificationDelivery)))


def test_administrative_history_keeps_ledger_and_excludes_clinical_text(
    client, practice, patient_account
):
    seed, admin, _ = practice
    visit = _book(client, practice, notes="Cuidado particular")
    assert _reply(client, patient_account, visit, "confirm", text="Cuidado particular").is_success
    assert client.put(
        f"/v1/admin/finance/{visit['id']}",
        headers=admin,
        json={"paid": True, "amount_cents": 12500},
    ).is_success
    path = f"/patients/{seed.patient_id}/timeline-events"
    history = client.get(path, headers=admin)
    assert "Cuidado particular" not in history.text
    events = history.json()
    assert [e["event_type"] for e in events] == [
        "payment_updated",
        "session_confirmed_by_patient",
        "session_created",
    ]
    assert all(
        e["session_id"] == visit["id"] and "scheduled_start_at" in e["payload"] for e in events
    )
    assert events[0]["payload"]["amount_cents"] == 12500
    assert client.get(path + "?limit=1&offset=1", headers=admin).json() == events[1:2]
    assert client.get(path, headers=patient_account).status_code == 403
    assert client.get("/patients", headers=admin).json()[0]["next_session"]["status"] == "confirmed"


def test_financial_entry_preserves_current_proposal(client, practice, patient_account):
    _, admin, _ = practice
    visit = _book(client, practice)
    assert client.put(
        "/v1/admin/finance/" + visit["id"],
        headers=admin,
        json={"paid": False, "amount_cents": 9500},
    ).is_success
    assert _reply(client, patient_account, visit, "decline").is_success


@pytest.mark.parametrize("same_key", [True, False])
def test_simultaneous_decisions_only_emit_one_reply(
    client, practice, patient_account, db_session, same_key
):
    from concurrent.futures import ThreadPoolExecutor
    from threading import Barrier

    from sqlalchemy import select

    from app.models import NotificationDelivery, TimelineEvent

    visit = _book(client, practice)
    barrier = Barrier(2)
    key = uuid4()

    def respond(index):
        barrier.wait(timeout=10)
        return _reply(
            client,
            patient_account,
            visit,
            "decline" if index or same_key else "confirm",
            key if same_key else uuid4(),
        )

    with ThreadPoolExecutor(2) as pool:
        results = list(pool.map(respond, [0, 1]))
    if same_key:
        assert all(r.is_success for r in results)
        assert results[0].json() == results[1].json()
    else:
        assert sorted(r.status_code for r in results) == [200, 409]
    for model in (NotificationDelivery, TimelineEvent):
        events = db_session.scalars(
            select(model).where(
                model.event_type.in_(
                    ("session_declined_by_patient", "session_confirmed_by_patient")
                )
            )
        ).all()
        assert len(events) == 1


def test_public_link_only_offers_a_live_unanswered_proposal(client, practice, patient_account):
    visit = _book(client, practice)
    path = f"/session-links/{visit['confirmation_token']}/sessions"
    assert client.get(path).json()["sessions"][0]["id"] == visit["id"]
    assert _reply(client, patient_account, visit, "decline").is_success
    assert client.get(path).json()["sessions"] == []
    earlier = _book(client, practice, -2)
    assert (
        client.get(f"/session-links/{earlier['confirmation_token']}/sessions").json()["sessions"]
        == []
    )


def test_seed_preserves_administrative_journey(client, db_session, monkeypatch):
    from patient_clients import login

    from seed_dev_data import seed_data

    password = uuid4().hex
    monkeypatch.setenv("CORI_SEED_PASSWORD", password)
    seed_data()
    seed_data()
    owner = login(client, "dr.aurora@example.test", password)
    patient = login(client, "paciente1@example.test", password)
    home = client.get("/v1/patient/home", headers=patient).json()
    assert {v["status"] for v in home["sessions"]} == {
        "completed",
        "no_show",
        "canceled",
        "rescheduled",
        "confirmed",
    }
    history = client.get(f"/patients/{home['patient_id']}/timeline-events", headers=owner).json()
    types = [e["event_type"] for e in history]
    assert types.count("patient_profile_created") == 1
    assert "payment_updated" in types
