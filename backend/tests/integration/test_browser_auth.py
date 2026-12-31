"""Synthetic browser and virtual authenticator. All keys live in this process only."""

import json
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from uuid import uuid4

import pytest
from cryptography.hazmat.primitives import hashes
from cryptography.hazmat.primitives.asymmetric import ec
from fastapi.testclient import TestClient
from patient_clients import activate_patient
from webauthn.helpers import bytes_to_base64url as encode
from webauthn.helpers import encode_cbor

from app.core.config import settings
from app.core.redis_client import redis_client
from app.core.security import decode_token
from app.main import create_app
from app.models import AuthRefreshToken, Patient, User
from app.services.activation import issue_code

RP = "app.example.test"
ORIGIN = f"https://{RP}:8443"
OTHER = "https://other.example.test"
COOKIE = "__Host-cori-refresh"
PATH = "/auth/passkeys"


@pytest.fixture
def browser(monkeypatch):
    monkeypatch.setattr(settings, "web_origins", [ORIGIN, OTHER])
    with TestClient(
        create_app(), client=(uuid4().hex, 50000), base_url="https://api.example.test"
    ) as client:
        client.headers["Origin"] = ORIGIN
        yield client


def seed(seed_tenant):
    return seed_tenant(
        tenant_name=f"Consultório de teste {uuid4().hex}",
        email=f"{uuid4().hex}@example.invalid",
        password=uuid4().hex,
        user_full_name="Profissional de teste",
        psychologist_display_name="Profissional de teste",
        patient_name="Paciente de teste",
    )


@pytest.fixture
def account(seed_tenant):
    return seed(seed_tenant)


def password(client, account, remember=False):
    response = client.post(
        "/auth/login",
        json={"email": account.email, "password": account.password, "remember": remember},
    )
    assert response.status_code == 200
    assert ("refresh_token" not in response.json()) is remember
    assert ("set-cookie" in response.headers) is remember
    return response


def bearer(response):
    return {"Authorization": "Bearer " + response.json()["access_token"]}


def test_secure_rotation_and_explicit_forget(browser, account):
    initial = password(browser, account, True)
    cookie = initial.cookies[COOKIE]
    header = initial.headers["set-cookie"]
    for part in ("HttpOnly", "SameSite=strict", "Secure", "Path=/", "Max-Age="):
        assert part in header
    assert "Domain=" not in header
    assert initial.headers["access-control-allow-origin"] == ORIGIN
    assert initial.headers["access-control-allow-credentials"] == "true"
    assert browser.post("/auth/refresh", json={"refresh_token": cookie}).status_code == 401
    assert browser.post("/auth/resume", json={}, headers={"Origin": OTHER}).status_code == 401
    assert browser.post("/auth/resume", json={"refresh_token": cookie}).status_code == 422

    renewed = browser.post("/auth/resume", json={})
    assert renewed.status_code == 200 and "refresh_token" not in renewed.json()
    replacement = renewed.cookies[COOKIE]
    assert replacement != cookie
    assert decode_token(cookie).expires_at == decode_token(replacement).expires_at
    assert browser.get("/auth/identity", headers=bearer(initial)).status_code == 401
    assert browser.get("/auth/identity", headers=bearer(renewed)).status_code == 200

    # Stale tab cannot rotate twice, but an explicit logout wins over a simultaneous renewal.
    stale = {"Cookie": f"{COOKIE}={cookie}"}
    assert browser.post("/auth/resume", json={}, headers=stale).status_code == 401
    clear = browser.post("/auth/forget", json={}, headers=stale)
    assert clear.json() == {"success": True} and "Max-Age=0" in clear.headers["set-cookie"]
    assert browser.post("/auth/forget", json={}).status_code == 200
    assert browser.get("/auth/identity", headers=bearer(renewed)).status_code == 401
    sent = {"Cookie": f"{COOKIE}={replacement}"}
    assert browser.post("/auth/resume", json={}, headers=sent).status_code == 401


def test_upgrade_must_match_active_session_then_can_be_revoked(browser, account, seed_tenant):
    normal = password(browser, account)
    assert COOKIE not in browser.cookies
    token = {"refresh_token": normal.json()["refresh_token"]}
    for mismatch in (password(browser, account), password(browser, seed(seed_tenant))):
        assert (
            browser.post("/auth/remember", headers=bearer(mismatch), json=token).status_code == 401
        )
    assert browser.post("/auth/remember", json=token).status_code == 401
    persisted = browser.post("/auth/remember", headers=bearer(normal), json=token)
    assert persisted.status_code == 200 and "refresh_token" not in persisted.json()
    assert browser.post("/auth/refresh", json=token).status_code == 401
    assert browser.get("/auth/identity", headers=bearer(normal)).status_code == 401
    session = decode_token(persisted.cookies[COOKIE]).jti
    assert browser.delete(f"/auth/sessions/{session}", headers=bearer(persisted)).is_success
    assert browser.post("/auth/resume", json={}).status_code == 401


def test_cookie_expiry_and_loopback_only(browser, account, db_session, monkeypatch):
    initial = password(browser, account, True)
    db_session.get(AuthRefreshToken, decode_token(initial.cookies[COOKIE]).jti).expires_at = (
        datetime.now(UTC) - timedelta(seconds=1)
    )
    db_session.commit()
    assert browser.post("/auth/resume", json={}).status_code == 401
    assert browser.get("/auth/identity", headers=bearer(initial)).status_code == 401
    local = "http://localhost:8090"
    monkeypatch.setattr(settings, "web_origins", [local])
    browser.headers["Origin"] = local
    assert browser.post("/auth/resume", json={}).status_code == 403
    browser.base_url = "http://localhost:8100"
    result = password(browser, account, True)
    assert "Secure" not in result.headers["set-cookie"]
    assert browser.post("/auth/resume", json={}).status_code == 200


def test_strict_origins_and_throttling(browser, account):
    login = {"remember": True, "email": account.email, "password": account.password}
    del browser.headers["Origin"]
    for origin in (
        {},
        {"Origin": "null"},
        {"Origin": ORIGIN + ".invalid"},
        [("Origin", ORIGIN), ("Origin", OTHER)],
    ):
        for path in ("/auth/login", "/auth/resume", "/auth/forget", PATH + "/login/options"):
            response = browser.post(
                path, json=login if path == "/auth/login" else {}, headers=origin
            )
            assert response.status_code == 403
            assert "set-cookie" not in response.headers
    denied = browser.options(
        "/auth/resume",
        headers={"Origin": "https://unknown.invalid", "Access-Control-Request-Method": "POST"},
    )
    assert denied.status_code == 400 and "access-control-allow-origin" not in denied.headers
    browser.headers["Origin"] = ORIGIN
    for _ in range(30):
        assert browser.post(PATH + "/login/options", json={}).is_success
    limited = browser.post(PATH + "/login/options", json={})
    assert limited.status_code == 429 and limited.headers["Retry-After"] == "60"


class VirtualKey:
    def __init__(self):
        self.private = ec.generate_private_key(ec.SECP256R1())
        self.credential = uuid4().bytes
        self.handle = None

    def reply(
        self,
        options,
        *,
        uv=True,
        count=0,
        origin=ORIGIN,
        rp=RP,
        cross=False,
        wrong_key=False,
    ):
        public = options["publicKey"]
        creating = "user" in public
        client_data = json.dumps(
            {
                "type": "webauthn.create" if creating else "webauthn.get",
                "challenge": public["challenge"],
                "origin": origin,
                "crossOrigin": cross,
            }
        ).encode()
        flags = 1 | (4 if uv else 0) | (64 if creating else 0)
        auth = sha256(rp.encode()).digest() + bytes([flags]) + count.to_bytes(4, "big")
        response = {"clientDataJSON": encode(client_data)}
        if creating:
            self.handle = public["user"]["id"]
            numbers = self.private.public_key().public_numbers()
            cose = encode_cbor(
                {
                    1: 2,
                    3: -7,
                    -1: 1,
                    -2: numbers.x.to_bytes(32, "big"),
                    -3: numbers.y.to_bytes(32, "big"),
                }
            )
            auth += bytes(16) + len(self.credential).to_bytes(2, "big") + self.credential + cose
            response["attestationObject"] = encode(
                encode_cbor({"fmt": "none", "attStmt": {}, "authData": auth})
            )
        else:
            private = ec.generate_private_key(ec.SECP256R1()) if wrong_key else self.private
            signature = private.sign(auth + sha256(client_data).digest(), ec.ECDSA(hashes.SHA256()))
            response.update(
                {
                    "signature": encode(signature),
                    "authenticatorData": encode(auth),
                    "userHandle": self.handle,
                }
            )
        return {
            "challenge_id": options["challenge_id"],
            "credential": {
                "type": "public-key",
                "id": encode(self.credential),
                "rawId": encode(self.credential),
                "response": response,
            },
        }


def options(browser, headers=None):
    path = "register" if headers else "login"
    reply = browser.post(f"{PATH}/{path}/options", json={}, headers=headers or {})
    assert reply.status_code == 200
    data = reply.json()
    assert 0 < redis_client.ttl(f"cori:passkey:{data['challenge_id']}") <= 120
    return data


def register(browser, headers):
    key = VirtualKey()
    config = options(browser, headers)
    data = config["publicKey"]
    assert data["rp"]["id"] == RP
    assert data["authenticatorSelection"]["residentKey"] == "required"
    assert data["authenticatorSelection"]["userVerification"] == "required"
    assert "@" not in data["user"]["name"]
    result = browser.post(PATH + "/register/verify", json=key.reply(config), headers=headers)
    assert result.status_code == 200
    assert set(result.json()) == {"id", "created_at", "last_used_at"}
    return key, result.json()["id"]


def test_passkey_login_uses_real_signatures_and_one_time_challenge(browser, account):
    headers = bearer(password(browser, account, True))
    key, key_id = register(browser, headers)
    config = options(browser)
    assert config["publicKey"]["rpId"] == RP
    assert config["publicKey"]["userVerification"] == "required"
    assert not config["publicKey"].get("allowCredentials")
    payload = key.reply(config, count=1)
    login = PATH + "/login/verify"
    with ThreadPoolExecutor(max_workers=2) as pool:
        responses = list(pool.map(lambda _: browser.post(login, json=payload), range(2)))
    assert sorted(response.status_code for response in responses) == [200, 401]
    valid = next(response for response in responses if response.is_success)
    assert valid.json()["refresh_token"]
    assert browser.get("/auth/identity", headers=bearer(valid)).json() == {
        "role": "professional",
        "user_id": str(account.user_id),
    }
    items = browser.get(PATH, headers=bearer(valid)).json()
    assert len(items) == 1 and items[0]["id"] == key_id and items[0]["last_used_at"]
    assert set(items[0]) == {"id", "created_at", "last_used_at"}
    assert browser.post(login, json=key.reply(options(browser), count=1)).status_code == 401
    for invalid in (
        {"uv": False},
        {"origin": OTHER},
        {"rp": "other.example.test"},
        {"cross": True},
        {"wrong_key": True},
    ):
        assert (
            browser.post(login, json=key.reply(options(browser), count=2, **invalid)).status_code
            == 401
        )
    assert browser.post(login, json=key.reply(options(browser), count=2)).status_code == 200


def test_registration_bound_to_fresh_password_session(browser, account, db_session):
    register_path = PATH + "/register/"
    initial = password(browser, account)
    first = bearer(initial)
    config = options(browser, first)
    second = bearer(password(browser, account))
    payload = VirtualKey().reply(config)
    for headers in (second, first):
        assert (
            browser.post(register_path + "verify", json=payload, headers=headers).status_code == 401
        )

    for invalid in ({"uv": False}, {"cross": True}, {"origin": OTHER}, {"rp": "wrong.invalid"}):
        reply = VirtualKey().reply(options(browser, first), **invalid)
        assert browser.post(register_path + "verify", json=reply, headers=first).status_code == 401
    reply = VirtualKey().reply(options(browser, first))
    reply["credential"]["clientExtensionResults"] = {"credProps": {"rk": False}}
    assert browser.post(register_path + "verify", json=reply, headers=first).status_code == 401

    reply = VirtualKey().reply(options(browser, first))
    session = db_session.get(AuthRefreshToken, decode_token(initial.json()["access_token"]).jti)
    session.password_verified_at = datetime.now(UTC) - timedelta(minutes=6)
    db_session.commit()
    assert browser.post(register_path + "verify", json=reply, headers=first).status_code == 403
    assert browser.post(register_path + "options", json={}, headers=first).status_code == 403

    rotated = browser.post("/auth/refresh", json={"refresh_token": initial.json()["refresh_token"]})
    password(browser, account, True)
    resumed = browser.post("/auth/resume", json={})
    key, _ = register(browser, second)
    via_key = browser.post(PATH + "/login/verify", json=key.reply(options(browser)))
    for session in (rotated, resumed, via_key):
        assert session.status_code == 200
        status = browser.post(register_path + "options", json={}, headers=bearer(session))
        assert status.status_code == 403


def test_challenges_expire_and_cannot_change_origin_or_purpose(browser, account):
    headers = bearer(password(browser, account))
    key, _ = register(browser, headers)
    verify = PATH + "/login/verify"
    expired = options(browser)
    redis_client.expire(f"cori:passkey:{expired['challenge_id']}", 0)
    assert browser.post(verify, json=key.reply(expired)).status_code == 401
    switched = key.reply(options(browser))
    assert browser.post(verify, json=switched, headers={"Origin": OTHER}).status_code == 401
    assert browser.post(verify, json=switched).status_code == 401
    wrong_purpose = key.reply(options(browser, headers))
    assert browser.post(verify, json=wrong_purpose).status_code == 401
    wrong_purpose = key.reply(options(browser))
    reply = browser.post(PATH + "/register/verify", json=wrong_purpose, headers=headers)
    assert reply.status_code == 401
    assert browser.post(verify, json=wrong_purpose).status_code == 401
    invalid = key.reply(options(browser))
    invalid["credential"]["response"]["userHandle"] = None
    assert browser.post(verify, json=invalid).status_code == 401
    invalid = key.reply(options(browser))
    invalid["credential"]["response"]["clientDataJSON"] = "sensitive-synthetic-invalid"
    rejected = browser.post(verify, json=invalid)
    assert rejected.status_code == 401 and "synthetic" not in rejected.text


def test_tenant_isolation_and_key_revocation(browser, account, seed_tenant):
    owner = bearer(password(browser, account))
    other = bearer(password(browser, seed(seed_tenant)))
    first, key_id = register(browser, owner)
    second, _ = register(browser, other)
    assert encode(first.credential) not in browser.get(PATH, headers=other).text
    assert browser.delete(f"{PATH}/{key_id}", headers=other).status_code == 404
    duplicate = VirtualKey()
    duplicate.credential = first.credential
    result = browser.post(
        PATH + "/register/verify", headers=other, json=duplicate.reply(options(browser, other))
    )
    assert result.status_code == 401

    verify = PATH + "/login/verify"
    mismatch = first.reply(options(browser))
    mismatch["credential"]["response"]["userHandle"] = second.handle
    assert browser.post(verify, json=mismatch).status_code == 401
    persistent = browser.post(verify, json={**first.reply(options(browser)), "remember": True})
    assert persistent.status_code == 200 and "refresh_token" not in persistent.json()
    resumed = browser.post("/auth/resume", json={})
    assert resumed.status_code == 200
    normal = browser.post(verify, json=first.reply(options(browser)))
    revoke = browser.delete(f"{PATH}/{key_id}", headers=bearer(resumed))
    assert revoke.json() == {"success": True, "current_revoked": True}
    assert browser.post("/auth/resume", json={}).status_code == 401
    assert browser.get("/auth/identity", headers=bearer(normal)).status_code == 401
    assert browser.get(PATH, headers=owner).json() == []
    assert browser.post(verify, json=first.reply(options(browser))).status_code == 401
    assert browser.post(verify, json=second.reply(options(browser))).status_code == 200


def test_patient_passkey_and_recovery(browser, account, db_session):
    patient = db_session.get(Patient, account.patient_id)
    email, secret = activate_patient(db_session, account.tenant_id, patient, browser)
    login = browser.post("/auth/login", json={"email": email, "password": secret})
    key, _ = register(browser, bearer(login))
    verify = PATH + "/login/verify"
    result = browser.post(verify, json={**key.reply(options(browser)), "remember": True})
    assert browser.get("/auth/identity", headers=bearer(result)).json()["role"] == "patient"
    assert browser.get("/auth/me", headers=bearer(result)).status_code == 403
    pending = key.reply(options(browser))
    user_id = decode_token(result.json()["access_token"]).user_id
    code = issue_code(db_session.get(User, user_id))
    db_session.commit()
    assert browser.post("/auth/activate", json={"token": code, "password": uuid4().hex}).is_success
    assert browser.get("/auth/identity", headers=bearer(result)).status_code == 401
    assert browser.post("/auth/resume", json={}).status_code == 401
    assert browser.post(verify, json=pending).status_code == 401
    assert db_session.get(User, user_id).passkeys is None
