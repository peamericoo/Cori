"""Browser opt-in with synthetic shape-only inputs. No browser requests leave the process."""

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
import pywebpush
import requests
from patient_clients import activate_patient
from sqlalchemy import select

from app.core.config import settings
from app.models import AuthRefreshToken, NotificationDelivery, Patient
from app.services import web_push, web_push_dispatch
from app.services.activation import enroll
from app.services.notification_service import notification_service
from app.worker import web_push_reminders
from app.worker.job_handlers import JOB_SESSION_REMINDERS
from app.worker.job_queue import JobEnvelope
from app.worker.main import _run_job_once

ORIGIN = "https://app.example.invalid"
PATH = "/v1/push/subscription"
# These byte patterns are not valid browser credentials.
SHAPE_ONLY = "B" + "A" * 86


def body(provider="https://fcm.googleapis.com/fcm/send/"):
    return {
        "endpoint": provider + "synthetic-browser-00000000",
        "expirationTime": None,
        "keys": {"auth": "A" * 22, "p256dh": SHAPE_ONLY},
    }


def auth(tokens):
    return {"Authorization": "Bearer " + tokens["access_token"], "Origin": ORIGIN}


@pytest.fixture
def account(client, seed_tenant, monkeypatch):
    monkeypatch.setattr(settings, "web_origins", [ORIGIN])
    monkeypatch.delenv("CORI_WEB_PUSH_ENABLED", raising=False)
    seed = seed_tenant(
        tenant_name="Teste local",
        email=f"{uuid4()}@example.invalid",
        password=uuid4().hex,
        user_full_name="Teste local",
        psychologist_display_name="Teste local",
        patient_name="Paciente de teste",
    )

    def login():
        result = client.post("/auth/login", json={"email": seed.email, "password": seed.password})
        assert result.status_code == 200
        return result.json()

    return seed, login


@pytest.fixture
def available(monkeypatch):
    monkeypatch.setattr(web_push, "public_key", lambda: SHAPE_ONLY)


def test_web_push_unconfigured_or_unsigned(client, account):
    _, login = account
    assert client.get("/v1/push/config").status_code == 401
    headers = auth(login())
    config = client.get("/v1/push/config", headers=headers)
    assert config.json() == {"available": False, "public_key": None}
    assert "no-store" in config.headers["cache-control"]
    assert client.put(PATH, headers=headers, json=body()).status_code == 503
    assert client.get(PATH, headers=headers).json() == {"enabled": False}
    assert client.delete(PATH, headers=headers).json() == {"enabled": False}


def test_web_push_binds_to_session_then_rotates_and_revokes(client, account, available, db_session):
    _, login = account
    first, other = login(), login()
    headers = auth(first)
    assert client.get("/v1/push/config", headers=headers).json()["available"]
    for _ in range(2):
        assert client.put(PATH, headers=headers, json=body()).json() == {"enabled": True}
    assert client.get(PATH, headers=auth(other)).json() == {"enabled": False}
    rotated = client.post("/auth/refresh", json={"refresh_token": first["refresh_token"]})
    assert rotated.status_code == 200
    assert client.get(PATH, headers=headers).status_code == 401
    renewed = auth(rotated.json())
    assert client.get(PATH, headers=renewed).json() == {"enabled": True}
    sessions = client.get("/auth/sessions", headers=auth(other)).json()
    assert all("web_push_subscription" not in row for row in sessions)
    target = next(row["id"] for row in sessions if not row["current"])
    assert client.delete("/auth/sessions/" + target, headers=auth(other)).is_success
    assert client.get(PATH, headers=renewed).status_code == 401
    assert (
        db_session.scalar(
            select(AuthRefreshToken.id).where(AuthRefreshToken.web_push_subscription.is_not(None))
        )
        is None
    )


def test_web_push_origin_data_and_device_validation(client, account, available):
    _, login = account
    headers = auth(login())
    for origin in [None, "null", "https://wrong.example.invalid"]:
        bad = {"Authorization": headers["Authorization"]}
        if origin:
            bad["Origin"] = origin
        assert client.put(PATH, headers=bad, json=body()).status_code == 403
        assert client.delete(PATH, headers=bad).status_code == 403
    for malformed in [
        {"endpoint": "http://fcm.googleapis.com/fcm/send/synthetic-browser-00000000"},
        {"endpoint": "https://other.example.invalid/unknown"},
        {"keys": {"auth": "NotAKey", "p256dh": SHAPE_ONLY}},
        {"expirationTime": 1},
        {"tenant_id": str(uuid4())},
    ]:
        response = client.put(PATH, headers=headers, json={**body(), **malformed})
        assert response.status_code == 422
        assert "synthetic-browser" not in response.text and SHAPE_ONLY not in response.text
    for origin in [
        "https://web.push.apple.com/",
        "https://updates.push.services.mozilla.com/wpush/v2/",
    ]:
        assert client.put(PATH, headers=headers, json=body(origin)).is_success
        assert client.delete(PATH, headers=headers).json() == {"enabled": False}


def test_web_push_distinct_accounts_and_global_patient_opt_out(
    client, account, available, db_session
):
    seed, login = account
    email = f"{uuid4()}@example.invalid"
    db_session.get(Patient, seed.patient_id).email = email
    db_session.flush()
    code = enroll(db_session, tenant_id=seed.tenant_id, patient_id=seed.patient_id, email=email)
    db_session.commit()
    password = uuid4().hex
    assert client.post("/auth/activate", json={"token": code, "password": password}).is_success
    patient = auth(client.post("/auth/login", json={"email": email, "password": password}).json())
    admin = auth(login())
    assert client.put(PATH, headers=patient, json=body()).is_success
    assert client.get("/v1/patient/home", headers=patient).json()["push_enabled"]
    assert client.put(PATH, headers=admin, json=body()).status_code == 409
    assert client.get(PATH, headers=admin).json() == {"enabled": False}
    assert client.get(PATH, headers=patient).json() == {"enabled": True}
    account_id = UUID(client.get("/auth/identity", headers=patient).json()["user_id"])
    other = Patient(tenant_id=seed.tenant_id, full_name="Outro cadastro de teste")
    db_session.add(other)
    db_session.flush()
    items = [
        notification_service.record_domain_notification(
            db_session,
            tenant_id=seed.tenant_id,
            patient_id=patient_id,
            event_type="session_created",
            title="Título privado",
            body="Conteúdo privado",
        ).id
        for patient_id in [seed.patient_id, other.id]
    ]
    db_session.commit()
    assert web_push_dispatch.simulate(seed.tenant_id, items[0], account_id) == 1
    assert web_push_dispatch.simulate(seed.tenant_id, items[1], account_id) == 0
    assert client.put(
        "/v1/patient/preferences", headers=patient, json={"push_enabled": False}
    ).is_success
    assert client.get(PATH, headers=patient).json() == {"enabled": False}
    assert web_push_dispatch.simulate(seed.tenant_id, items[0], account_id) == 0


def test_web_push_new_session_takes_over_same_browser_logout_wipes(
    client, account, available, db_session
):
    _, login = account
    older, newer = login(), login()
    for session in [older, newer]:
        assert client.put(PATH, headers=auth(session), json=body()).is_success
    assert client.get(PATH, headers=auth(older)).json() == {"enabled": False}
    assert client.get(PATH, headers=auth(newer)).json() == {"enabled": True}
    assert client.post("/auth/logout", json={"refresh_token": newer["refresh_token"]}).is_success
    assert (
        db_session.scalar(
            select(AuthRefreshToken.id).where(AuthRefreshToken.web_push_subscription.is_not(None))
        )
        is None
    )


@pytest.fixture
def scenario(client, account, available, db_session, monkeypatch):
    # Network must fail the test even if pywebpush stops using the injected session.
    def forbidden(*args, **kwargs):
        pytest.fail("External request attempted")

    monkeypatch.setattr(requests.adapters.HTTPAdapter, "send", forbidden)
    for key in [
        "CORI_WEB_PUSH_APPROVED_ID",
        "CORI_WEB_PUSH_APPROVED_ACCOUNT",
        "CORI_VAPID_SUBJECT",
        "CORI_VAPID_PRIVATE_KEY_FILE",
    ]:
        monkeypatch.delenv(key, raising=False)
    seed, login = account
    headers = auth(login())
    assert client.put(PATH, headers=headers, json=body()).is_success
    item = notification_service.record_domain_notification(
        db_session,
        tenant_id=seed.tenant_id,
        patient_id=seed.patient_id,
        event_type="session_created",
        title="Título privado",
        body="Conteúdo privado",
    )
    db_session.commit()
    return (seed.tenant_id, item.id, seed.user_id), headers


def test_web_push_preview_and_specific_authorization(scenario, monkeypatch, client):
    target, headers = scenario
    tenant, item, account = target
    monkeypatch.setattr(web_push_dispatch, "_send", lambda *_: pytest.fail("Unauthorized attempt"))
    assert web_push_dispatch.simulate(*target) == 1
    assert web_push_dispatch.simulate(uuid4(), item, account) == 0
    assert web_push_dispatch.simulate(tenant, item, uuid4()) == 0
    assert web_push_dispatch.dispatch(*target) == "disabled"
    monkeypatch.setenv("CORI_WEB_PUSH_APPROVED_ID", str(item))
    monkeypatch.setenv("CORI_WEB_PUSH_APPROVED_ACCOUNT", str(account))
    assert web_push_dispatch.dispatch(*target) == "disabled"
    monkeypatch.setenv("CORI_VAPID_PRIVATE_KEY_FILE", __file__)
    monkeypatch.setenv("CORI_VAPID_SUBJECT", "mailto:test@example.invalid")
    assert web_push_dispatch.dispatch(tenant, uuid4(), account) == "disabled"
    assert web_push_dispatch.dispatch(tenant, item, uuid4()) == "disabled"
    assert web_push_dispatch.dispatch(uuid4(), item, account) == "skipped"
    assert client.delete(PATH, headers=headers).is_success
    assert web_push_dispatch.simulate(*target) == 0
    assert web_push_dispatch.dispatch(*target) == "no_devices"


@pytest.mark.parametrize(
    ("code", "result"),
    [(201, "accepted"), (410, "unregistered"), (403, "rejected"), (0, "indeterminate")],
)
def test_web_push_library_no_network_or_signing(
    scenario, client, db_session, monkeypatch, caplog, code, result
):
    target, headers = scenario
    _, item, account = target
    monkeypatch.setenv("CORI_WEB_PUSH_APPROVED_ID", str(item))
    monkeypatch.setenv("CORI_WEB_PUSH_APPROVED_ACCOUNT", str(account))
    # Existing source path for is_file(). No key is created or read.
    monkeypatch.setenv("CORI_VAPID_PRIVATE_KEY_FILE", __file__)
    monkeypatch.setenv("CORI_VAPID_SUBJECT", "mailto:test@example.invalid")
    claims = []
    messages = []
    calls = []

    class FakeSigner:
        def sign(self, payload):
            claims.append(payload)
            return {}

    def encode(self, data, content_encoding):
        messages.append((data, content_encoding))
        return {"body": b"simulated"}

    def post(self, endpoint, timeout, data, headers):
        calls.append((endpoint, timeout, data, headers["ttl"], self.max_redirects))
        if not code:
            raise requests.Timeout("synthetic-browser-00000000")
        response = requests.Response()
        response.status_code = code
        response._content = b"synthetic-browser-00000000"
        return response

    monkeypatch.setattr(pywebpush.Vapid, "from_file", lambda **_: FakeSigner())
    monkeypatch.setattr(pywebpush.WebPusher, "encode", encode)
    monkeypatch.setattr(requests.Session, "post", post)
    assert web_push_dispatch.dispatch(*target) == result
    assert web_push_dispatch.dispatch(*target) == "skipped"
    assert web_push_dispatch.simulate(*target) == 0
    assert db_session.get(NotificationDelivery, item).push_result == result
    assert client.get(PATH, headers=headers).json() == {"enabled": code != 410}
    assert len(claims) == 1 and claims[0]["aud"] == "https://fcm.googleapis.com"
    assert claims[0]["sub"] == "mailto:test@example.invalid"
    assert messages == [
        (json.dumps({"kind": "refresh", "notice": str(item)}).encode(), "aes128gcm")
    ]
    assert calls == [(body()["endpoint"], 6, b"simulated", "0", 0)]
    assert "synthetic-browser" not in caplog.text


def test_web_push_public_config_does_not_need_worker_credentials(client, account, monkeypatch):
    _, login = account
    headers = auth(login())
    monkeypatch.delenv("CORI_VAPID_PRIVATE_KEY_FILE", raising=False)
    monkeypatch.delenv("CORI_VAPID_SUBJECT", raising=False)
    monkeypatch.setenv("CORI_WEB_PUSH_ENABLED", "1")
    monkeypatch.setenv("CORI_VAPID_PUBLIC_KEY", "malformed")
    assert not client.get("/v1/push/config", headers=headers).json()["available"]
    monkeypatch.setenv("CORI_VAPID_PUBLIC_KEY", SHAPE_ONLY)
    assert client.get("/v1/push/config", headers=headers).json() == {
        "available": True,
        "public_key": SHAPE_ONLY,
    }
    assert web_push_dispatch._sender_settings() is None


def test_web_push_cleanup_respects_tenants_expiry_and_limit(
    account, seed_tenant, db_session, monkeypatch
):
    from app.worker import web_push_cleanup

    seed, _ = account
    second = seed_tenant(
        tenant_name="Outro consultório de teste",
        email=f"{uuid4()}@example.invalid",
        password=uuid4().hex,
        user_full_name="Profissional de teste",
        psychologist_display_name="Profissional de teste",
        patient_name="Paciente de teste",
    )
    first, last = sorted([seed, second], key=lambda a: a.tenant_id)
    now = datetime.now(UTC)
    sessions = []
    for target, days, expiration in [
        (first, -1, None),
        (first, 1, 1),
        (first, 1, None),
        (first, 1, int((now + timedelta(hours=3)).timestamp() * 1000)),
        (last, -1, None),
    ]:
        sub = body()
        sub["endpoint"] += uuid4().hex
        sub["expirationTime"] = expiration
        row = AuthRefreshToken(
            tenant_id=target.tenant_id,
            user_id=target.user_id,
            expires_at=now + timedelta(days=days),
            web_push_subscription=sub,
        )
        db_session.add(row)
        sessions.append(row)
    db_session.commit()
    monkeypatch.setattr(web_push_cleanup, "BATCH_SIZE", 1)

    def subscribed():
        db_session.expire_all()
        return [row.web_push_subscription is not None for row in sessions]

    cursor = web_push_cleanup.sweep(None)
    assert cursor == first.tenant_id
    assert subscribed() == [False, True, True, True, True]
    cursor = web_push_cleanup.sweep(cursor)
    assert cursor == last.tenant_id
    assert subscribed() == [False, True, True, True, False]
    # A competing refresh owns this row until the transaction ends.
    db_session.get(AuthRefreshToken, sessions[1].id, with_for_update=True)
    assert web_push_cleanup.sweep(cursor) == first.tenant_id
    assert subscribed() == [False, True, True, True, False]
    db_session.commit()
    cursor = web_push_cleanup.sweep(cursor)
    assert cursor == first.tenant_id
    assert subscribed() == [False, False, True, True, False]
    assert web_push_cleanup.sweep(cursor) == last.tenant_id
    assert subscribed() == [False, False, True, True, False]
    assert all(row.revoked_at is None for row in sessions)


REMINDERS = "/v1/push/reminders"
MODE = "CORI_WEB_PUSH_REMINDER_MODE"
SCOPE = "CORI_WEB_PUSH_REMINDER_SCOPE"


@pytest.fixture
def reminder_access(client, db_session, account, available, monkeypatch):
    def forbidden(*args, **kwargs):
        pytest.fail("Unexpected Web Push transmission")

    monkeypatch.setattr(requests.adapters.HTTPAdapter, "send", forbidden)
    monkeypatch.setattr(web_push_dispatch, "_send", forbidden)
    monkeypatch.setattr(web_push_dispatch, "_sender_settings", lambda: None)
    monkeypatch.setattr(settings, "worker_enable_session_reminders", True)
    monkeypatch.delenv(MODE, raising=False)
    monkeypatch.delenv(SCOPE, raising=False)
    seed, login = account
    email, password = activate_patient(
        db_session, seed.tenant_id, db_session.get(Patient, seed.patient_id), client
    )
    admin = auth(login())

    def signin():
        return client.post("/auth/login", json={"email": email, "password": password}).json()

    return seed, admin, signin


def queue_reminder(client, seed, admin, *, delayed=False):
    # The default first reminder is due 24 h before the visit.
    at = datetime.now(UTC) + timedelta(hours=24, minutes=-1 if delayed else 0)
    created = client.post(
        "/sessions",
        headers=admin,
        json={
            "patient_id": str(seed.patient_id),
            "scheduled_start_at": at.isoformat(),
            "scheduled_end_at": (at + timedelta(minutes=30)).isoformat(),
        },
    )
    assert created.status_code == 200
    job = JobEnvelope(
        job_id=uuid4().hex,
        job_type=JOB_SESSION_REMINDERS,
        payload={},
        attempt=0,
        max_attempts=1,
        enqueued_at=datetime.now(UTC).isoformat(),
        trace_id=uuid4().hex,
    )
    assert _run_job_once(job=job)["sent"] == 1
    assert _run_job_once(job=job)["sent"] == 0
    return created.json()["id"]


def synthetic_scope(client, seed, headers):
    return {
        "account_id": client.get("/auth/identity", headers=headers).json()["user_id"],
        "tenant_id": str(seed.tenant_id),
        "starts_at": (datetime.now(UTC) - timedelta(minutes=2)).isoformat(),
        "expires_at": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
        "purpose": "session_reminder_sent",
    }


def test_web_push_reminder_requires_distinct_consent(client, reminder_access):
    seed, admin, signin = reminder_access
    tokens = signin()
    patient = auth(tokens)
    on, off = {"enabled": True}, {"enabled": False}
    assert client.get(REMINDERS, headers=admin).status_code == 403
    assert client.put(REMINDERS, headers=admin, json=on).status_code == 403
    assert client.put(REMINDERS, headers=patient, json=on).status_code == 409
    assert client.put(REMINDERS, headers=patient, json=off).json() == off
    assert (
        client.put(PATH, headers=patient, json={**body(), "reminders_since_us": 1}).status_code
        == 422
    )
    assert client.put(PATH, headers=patient, json=body()).is_success
    assert client.get(REMINDERS, headers=patient).json() == off
    assert client.put(REMINDERS, headers=patient, json={"enabled": "yes"}).status_code == 422
    assert client.put(REMINDERS, headers={**patient, "Origin": "null"}, json=on).status_code == 403
    assert client.put(REMINDERS, headers=patient, json=on).json() == on
    assert client.put(PATH, headers=patient, json=body()).is_success
    rotated = client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]})
    next_session = auth(rotated.json())
    assert client.get(REMINDERS, headers=next_session).json() == on
    assert client.put(REMINDERS, headers=next_session, json=off).json() == off
    assert client.get(PATH, headers=next_session).json() == on
    assert client.get(REMINDERS, headers=next_session).json() == off


def test_web_push_reminder_standing_scope_and_race(
    client, db_session, reminder_access, monkeypatch
):
    seed, admin, signin = reminder_access
    patient = auth(signin())
    assert client.put(PATH, headers=patient, json=body()).is_success
    assert client.put(REMINDERS, headers=patient, json={"enabled": True}).is_success
    # A second device accepts ordinary notices only.
    second = auth(signin())
    assert client.put(PATH, headers=second, json=body("https://web.push.apple.com/")).is_success
    queue_reminder(client, seed, admin)
    scope = synthetic_scope(client, seed, patient)
    monkeypatch.setenv(SCOPE, json.dumps(scope))
    assert web_push_reminders.tick() == 0
    monkeypatch.setenv(MODE, "simulate")
    assert web_push_reminders.tick() == 1
    assert web_push_reminders.tick() == 1
    for invalid in [
        {"account_id": str(uuid4())},
        {"tenant_id": str(uuid4())},
        {"purpose": "session_created"},
        {"expires_at": scope["starts_at"]},
        {"starts_at": scope["expires_at"]},
        {"unexpected": True},
    ]:
        monkeypatch.setenv(SCOPE, json.dumps({**scope, **invalid}))
        assert web_push_reminders.tick() == 0
    monkeypatch.setenv(SCOPE, json.dumps(scope))
    monkeypatch.setenv(MODE, "provider")
    assert web_push_reminders.tick() == 0
    recorded = []

    def capture(sub, delivery, account, authorization):
        recorded.append((sub.endpoint, str(account), authorization.purpose))
        return "accepted"

    monkeypatch.setattr(web_push_dispatch, "_sender_settings", lambda: ("synthetic", "unused"))
    monkeypatch.setattr(web_push_dispatch, "_send", capture)
    with ThreadPoolExecutor(max_workers=2) as workers:
        assert sum(workers.map(lambda _: web_push_reminders.tick(), range(2))) == 1
    assert web_push_reminders.tick() == 0
    assert recorded == [(body()["endpoint"], scope["account_id"], scope["purpose"])]
    deliveries = db_session.scalars(
        select(NotificationDelivery).where(NotificationDelivery.push_attempted_at.is_not(None))
    ).all()
    assert len(deliveries) == 1 and deliveries[0].event_type == "session_reminder_sent"


@pytest.mark.parametrize("action", ["cancel", "reschedule", "late_consent", "opt_out", "delayed"])
def test_web_push_reminder_rechecks_eligibility(client, reminder_access, monkeypatch, action):
    seed, admin, signin = reminder_access
    patient = auth(signin())
    assert client.put(PATH, headers=patient, json=body()).is_success
    on = {"enabled": True}
    if action != "late_consent":
        assert client.put(REMINDERS, headers=patient, json=on).is_success
    item = queue_reminder(client, seed, admin, delayed=action == "delayed")
    monkeypatch.setenv(SCOPE, json.dumps(synthetic_scope(client, seed, patient)))
    monkeypatch.setenv(MODE, "simulate")
    if action == "delayed":
        assert web_push_reminders.tick() == 0
    elif action == "late_consent":
        assert web_push_reminders.tick() == 0
        assert client.put(REMINDERS, headers=patient, json=on).is_success
    else:
        assert web_push_reminders.tick() == 1
        if action == "opt_out":
            assert client.put(REMINDERS, headers=patient, json={"enabled": False}).is_success
        else:
            payload = {"action": action, "reason": "Teste"}
            if action == "reschedule":
                start = datetime.now(UTC) + timedelta(days=7)
                payload.update(
                    scheduled_start_at=start.isoformat(),
                    scheduled_end_at=(start + timedelta(minutes=50)).isoformat(),
                )
            assert client.post(
                "/sessions/" + item + "/actions", headers=admin, json=payload
            ).is_success
    assert web_push_reminders.tick() == 0
