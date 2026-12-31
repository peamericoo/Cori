"""Self-only journal. The server never sees diary fields or a decryption key."""

from base64 import b64encode
from uuid import UUID, uuid4

import pytest
from sqlalchemy import text

from app.models import Patient
from app.services.activation import enroll

URL = "/v1/patient/journal"
HEADER = URL + "/" + str(UUID(int=0))


def envelope(version=1):
    return {"revision": version, "envelope": b64encode(b"x" * 16 + uuid4().bytes * 3).decode()}


def patient(db, client, tenant):
    email = f"{uuid4()}@example.test"
    person = Patient(tenant_id=tenant, full_name="Paciente de teste", email=email)
    db.add(person)
    db.flush()
    code = enroll(db, tenant_id=tenant, email=email, patient_id=person.id)
    db.commit()
    password = uuid4().hex
    assert client.post("/auth/activate", json={"token": code, "password": password}).is_success
    token = client.post("/auth/login", json={"email": email, "password": password}).json()
    return {"Authorization": "Bearer " + token["access_token"]}


@pytest.fixture
def accounts(client, db_session, seed_tenant):
    def practice():
        uid = uuid4().hex
        return seed_tenant(
            tenant_name=uid,
            email=uid + "@example.test",
            password=uuid4().hex,
            user_full_name="Profissional de teste",
            psychologist_display_name="Teste",
            patient_name="Paciente de teste",
        )

    seed = practice()
    token = client.post("/auth/login", json={"email": seed.email, "password": seed.password}).json()
    return (
        seed,
        {"Authorization": "Bearer " + token["access_token"]},
        patient(db_session, client, seed.tenant_id),
        practice(),
    )


def test_only_owner_can_open_journal(client, accounts, db_session):
    seed, professional, owner, foreign = accounts
    other = patient(db_session, client, seed.tenant_id)
    outside = patient(db_session, client, foreign.tenant_id)
    entry = URL + "/" + str(uuid4())
    secret = envelope()
    assert client.get(URL).status_code == 401
    assert client.put(HEADER, headers=owner, json=envelope()).is_success
    assert client.put(entry, headers=owner, json=secret).is_success
    assert client.get(URL, headers=professional).status_code == 403
    assert client.put(entry, headers=professional, json=secret).status_code == 403
    for account in (outside, other):
        assert client.get(URL, headers=account).json() == []
        assert client.put(entry, headers=account, json=envelope(2)).status_code == 409
    response = client.get(URL, headers=owner)
    assert response.headers["cache-control"] == "private, no-store"
    assert len(response.json()) == 2
    assert secret["envelope"] in response.text
    assert secret["envelope"] not in client.get("/v1/patient/home", headers=owner).text
    assert secret["envelope"] not in client.get("/patients", headers=professional).text
    db_session.execute(text("SET LOCAL ROLE cori_app"))
    db_session.execute(
        text("SELECT set_config('app.current_tenant_id',:tid,true)"), {"tid": str(seed.tenant_id)}
    )
    assert db_session.scalar(text("SELECT count(*) FROM journal_entries")) == 0
    db_session.execute(
        text("SELECT set_config('app.journal_owner',:uid,true)"), {"uid": str(seed.user_id)}
    )
    assert db_session.scalar(text("SELECT count(*) FROM journal_entries")) == 0
    assert not db_session.scalar(
        text("SELECT has_table_privilege('journal_entries','DELETE,UPDATE')")
    )


def test_journal_retries_conflicts_and_no_plaintext(client, accounts):
    _, _, owner, _ = accounts
    header = envelope()
    entry = URL + "/" + str(uuid4())

    def put(url, data):
        return client.put(url, json=data, headers=owner)

    assert put(entry, envelope()).status_code == 409
    assert put(HEADER, header).is_success
    assert put(HEADER, envelope()).status_code == 409
    assert put(HEADER, envelope(2)).status_code == 422
    for bad in (
        {"text": "conteúdo sintético"},
        {"envelope": "segredo" * 14},
        {"owner_id": str(uuid4())},
    ):
        response = put(entry, {**envelope(), **bad})
        assert response.status_code == 422
        assert "sintético" not in response.text and "segredo" not in response.text
    first = envelope()
    assert put(entry, first).is_success
    assert put(entry, first).is_success
    assert put(entry, envelope()).status_code == 409
    assert put(entry, envelope(3)).status_code == 409
    second = envelope(2)
    assert put(entry, second).is_success
    assert put(entry, first).status_code == 409
    page = client.get(URL + "?after=" + str(UUID(int=0)), headers=owner).json()
    assert page == [dict(second, entry_id=entry.split("/")[-1])]
    assert client.get(URL + "?after=" + page[0]["entry_id"], headers=owner).json() == []
