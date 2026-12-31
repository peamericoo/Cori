"""Authenticated materials use the legacy domain and the patient's own identity only."""

from datetime import UTC, datetime, timedelta
from uuid import UUID, uuid4

import pytest
from patient_clients import activate_patient, login
from sqlalchemy import select

from app.models import ClinicalForm, Patient

ROOT = "/v1/patient/materials"


def _practice(seed_tenant):
    return seed_tenant(
        tenant_name=f"Clínica de teste {uuid4().hex}",
        email=f"{uuid4().hex}@example.invalid",
        password=uuid4().hex,
        user_full_name="Profissional de teste",
        psychologist_display_name="Profissional de teste",
        patient_name="Paciente de teste",
    )


def _access(client, db, patient):
    return login(client, *activate_patient(db, patient.tenant_id, patient, client))


@pytest.fixture
def assigned(client, seed_tenant, db_session):
    seed = _practice(seed_tenant)
    owner = login(client, seed.email, seed.password)
    patient = _access(client, db_session, db_session.get(Patient, seed.patient_id))
    common = {"patient_id": str(seed.patient_id), "title": "Formulário de teste"}
    section = {
        "title": "Perguntas",
        "questions": [
            {"label": "Uma palavra", "field_type": "short_text"},
            {"label": "Uma frase", "field_type": "long_text", "required": False},
            {"label": "Uma opção", "field_type": "multiple_choice", "options": ["A", "B"]},
            {"label": "Várias opções", "field_type": "checkbox", "options": ["X", "Y"]},
            {"label": "Escala", "field_type": "scale", "scale_min": 1, "scale_max": 5},
            {"label": "Data e hora", "field_type": "date_time"},
        ],
    }
    draft = client.post("/forms", headers=owner, json={**common, "sections": [section]})
    assert draft.status_code == 200
    return seed, owner, patient, draft.json()


def _send(client, owner, form_id):
    sent = client.post(f"/forms/{form_id}/actions", headers=owner, json={"action": "send"})
    assert sent.status_code == 200 and sent.json()["status"] == "assigned"


def test_materials_ownership_projection_and_archive(client, seed_tenant, db_session, assigned):
    seed, owner, patient, form = assigned
    _send(client, owner, form["id"])
    assert client.get(ROOT).status_code == 401
    assert client.get(ROOT, headers=owner).status_code == 403
    listing = client.get(ROOT, headers=patient)
    assert listing.status_code == 200
    assert "no-store" in listing.headers["Cache-Control"]
    assert set(listing.json()) == {"forms"}
    assert listing.json()["forms"] == [
        {
            **{
                key: form[key]
                for key in ("id", "title", "subtitle", "header", "sections", "response_data")
            },
            "status": "assigned",
            "updated_at": client.get(f"/forms/{form['id']}", headers=owner).json()["updated_at"],
        }
    ]

    same_clinic = Patient(tenant_id=seed.tenant_id, full_name="Outro paciente de teste")
    db_session.add(same_clinic)
    neighbor = _access(client, db_session, same_clinic)
    foreign_seed = _practice(seed_tenant)
    foreign = _access(client, db_session, db_session.get(Patient, foreign_seed.patient_id))
    for headers in (neighbor, foreign):
        wrong_scope = {"patient_id": str(seed.patient_id), "tenant_id": str(seed.tenant_id)}
        assert client.get(ROOT, headers=headers, params=wrong_scope).json() == {
            "forms": [],
        }

    path = f"{ROOT}/forms/{form['id']}/actions"
    body = {"action": "open", "expected_updated_at": listing.json()["forms"][0]["updated_at"]}
    for headers, expected in ((owner, 403), (neighbor, 404), (foreign, 404)):
        assert client.post(path, headers=headers, json=body).status_code == expected
    spoof = {**body, "patient_id": str(same_clinic.id)}
    assert client.post(path, headers=patient, json=spoof).status_code == 422
    assert client.get(ROOT, headers=patient).json() == listing.json()
    db_session.get(Patient, seed.patient_id).archived_at = datetime.now(UTC)
    db_session.commit()
    assert client.get(ROOT, headers=patient).status_code == 401
    assert client.post(path, headers=patient, json=body).status_code == 401


def test_materials_forms_save_validate_submit_and_review(client, db_session, assigned):
    _, owner, patient, form = assigned
    form_id = form["id"]
    path = f"{ROOT}/forms/{form_id}/actions"

    def forms():
        return client.get(ROOT, headers=patient).json()["forms"]

    version = form["updated_at"]

    def apply(action, answers=None):
        return client.post(
            path,
            headers=patient,
            json={"action": action, "answers": answers, "expected_updated_at": version},
        )

    assert forms() == []
    assert apply("partial_save", {}).status_code == 404
    schedule = {
        "action": "schedule",
        "scheduled_send_at": (datetime.now(UTC) + timedelta(days=1)).isoformat(),
    }
    assert client.post(f"/forms/{form_id}/actions", headers=owner, json=schedule).is_success
    assert forms() == []
    assert apply("submit", {}).status_code == 404
    _send(client, owner, form_id)
    version = forms()[0]["updated_at"]
    db_session.scalar(
        select(ClinicalForm).where(ClinicalForm.id == UUID(form_id)).with_for_update()
    )
    assert apply("open").status_code == 409
    db_session.rollback()
    assert apply("open").json() == {"id": form_id, "status": "opened"}
    draft = {"q1": "Resposta sintética"}
    version = forms()[0]["updated_at"]
    assert apply("partial_save", draft).json() == {"id": form_id, "status": "partial_saved"}
    assert forms()[0]["response_data"] == draft
    version = forms()[0]["updated_at"]
    answers = {
        **draft,
        "q2": "Outra resposta",
        "q3": "B",
        "q4": ["X", "Y"],
        "q5": 5,
        "q6": "2026-02-02T10:00:00-03:00",
    }
    for bad in (
        draft,
        {"desconhecida": "inválida"},
        {**answers, "q3": "Z"},
        {**answers, "q4": ["X", "Z"]},
        {**answers, "q5": "fora-da-escala"},
        {**answers, "q5": 2.7},
        {**answers, "q5": 6},
        {**answers, "q6": "amanhã"},
    ):
        assert apply("submit", bad).status_code == 422
    assert forms()[0]["response_data"] == draft
    assert apply("submit", answers).json() == {"id": form_id, "status": "submitted"}
    assert forms() == []
    assert apply("submit", answers).status_code == 409
    assert apply("partial_save", draft).status_code == 409
    received = client.get(f"/forms/{form_id}", headers=owner).json()
    assert received["response_data"] == answers
    review = {"action": "review", "review_note": "Nota privada de teste"}
    assert client.post(f"/forms/{form_id}/actions", headers=owner, json=review).is_success
    assert forms() == []
    private = client.get(f"/forms/{form_id}", headers=owner).json()
    assert private["review_note"] == review["review_note"] and private["reviewed_by_user_id"]
    public = client.get(f"/form-links/{form['patient_access_token']}/forms").json()["forms"][0]
    assert public["status"] == "reviewed" and public["response_data"] == answers
    assert public["review_note"] is None and public["reviewed_by_user_id"] is None
    history = client.get(f"/forms/{form_id}/timeline-events", headers=owner).json()
    submitted = [event for event in history if event["event_type"] == "submitted"]
    assert len(submitted) == 1 and submitted[0]["actor_id"] == form["patient_id"]
    assert answers["q1"] not in str(history)


def test_materials_synthetic_seed_aurora_twice(client, db_session, monkeypatch):
    from seed_dev_data import seed_data

    password = uuid4().hex
    monkeypatch.setenv("CORI_SEED_PASSWORD", password)
    seed_data()
    seed_data()
    first = login(client, "paciente1@example.test", password)
    second = login(client, "paciente2@example.test", password)
    assert client.get(ROOT, headers=second).json() == {"forms": []}
    materials = client.get(ROOT, headers=first).json()
    (form,) = materials["forms"]
    assert form["title"] == "Como foi seu dia?"
    q1, q2 = form["sections"][0]["questions"]
    assert q1["question_id"] == "q1" and q1["scale_min"] == 1 and q1["scale_max"] == 5
    assert form["status"] == "assigned"
    assert db_session.get(
        ClinicalForm, UUID(form["id"])
    ).patient_access_token_expires_at <= datetime.now(UTC)
    assert q2["question_id"] == "q2" and q2["field_type"] == "short_text"
    assert client.post(
        f"{ROOT}/forms/{form['id']}/actions",
        headers=first,
        json={
            "action": "submit",
            "answers": {"q1": 4, "q2": "Dia tranquilo"},
            "expected_updated_at": form["updated_at"],
        },
    ).is_success
    assert client.get(ROOT, headers=first).json() == {"forms": []}


def test_materials_account_only_items_are_outside_legacy_link_scope(client, assigned, db_session):
    from app.models import Psychologist
    from seed_dev_data import materials

    seed, owner, patient, form = assigned
    _send(client, owner, form["id"])
    materials(
        db_session,
        db_session.get(Psychologist, seed.psychologist_id),
        db_session.get(Patient, seed.patient_id),
    )
    db_session.commit()
    all_items = client.get(ROOT, headers=patient).json()
    (private,) = [item for item in all_items["forms"] if item["id"] != form["id"]]
    url = f"/form-links/{form['patient_access_token']}/forms"
    response = client.get(url)
    assert response.status_code == 200
    assert [item["id"] for item in response.json()["forms"]] == [form["id"]]
    action = {"action": "open"}
    assert client.post(f"{url}/{private['id']}/actions", json=action).status_code == 404
    assert client.post(f"{url}/{form['id']}/actions", json=action).is_success
    action["expected_updated_at"] = private["updated_at"]
    assert client.post(
        f"{ROOT}/forms/{private['id']}/actions", headers=patient, json=action
    ).is_success


def test_materials_form_version_rejects_stale_draft_and_stale_submission(client, assigned):
    _, owner, patient, form = assigned
    _send(client, owner, form["id"])
    path = f"{ROOT}/forms/{form['id']}/actions"

    def read():
        return client.get(ROOT, headers=patient).json()["forms"][0]

    original = read()["updated_at"]
    first = {"action": "partial_save", "answers": {"q1": "Rascunho atual"}}
    assert client.post(path, headers=patient, json=first).status_code == 422
    naive = {**first, "expected_updated_at": "2026-02-02T12:00:00"}
    assert client.post(path, headers=patient, json=naive).status_code == 422
    assert client.post(
        path, headers=patient, json={**first, "expected_updated_at": original}
    ).is_success
    saved = read()
    assert saved["updated_at"] != original
    replacement = {
        "q1": "Outra resposta",
        "q3": "A",
        "q4": ["X"],
        "q5": 3,
        "q6": "2026-02-03T18:00:00Z",
    }
    stale = {"answers": replacement, "expected_updated_at": original}
    for action in ("open", "partial_save", "submit"):
        result = client.post(path, headers=patient, json={**stale, "action": action})
        assert result.status_code == 409
    assert read() == saved
    fresh = {**stale, "action": "submit", "expected_updated_at": saved["updated_at"]}
    assert client.post(path, headers=patient, json=fresh).is_success


def test_between_visits_counts_exclude_drafts_and_other_patients(client, db_session, assigned):
    seed, owner, patient, form = assigned
    home = "/v1/patient/home"
    neighbor = Patient(tenant_id=seed.tenant_id, full_name="Outro paciente de teste")
    db_session.add(neighbor)
    other = _access(client, db_session, neighbor)

    def counts(headers):
        response = client.get(home, headers=headers)
        assert response.status_code == 200
        assert "no-store" in response.headers["Cache-Control"]
        assert "response_data" not in response.text
        data = response.json()
        notices = data.pop("notifications")
        # Only actionable inbox links may identify a material. Summaries remain anonymous.
        assert form["id"] not in str(data)
        allowed = set()
        if headers == patient:
            if data["pending_materials"]["forms"]:
                allowed.add(("form", form["id"]))
        for notice in notices:
            target = (notice.pop("entity_type"), notice.pop("entity_id"))
            assert target == (None, None) or target in allowed
            assert form["id"] not in str(notice)
        return data["pending_materials"]

    assert counts(patient) == {"forms": 0}
    _send(client, owner, form["id"])
    assert counts(patient) == {"forms": 1}
    assert counts(other) == {"forms": 0}
