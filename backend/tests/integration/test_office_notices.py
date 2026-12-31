from datetime import UTC, datetime, timedelta
from uuid import uuid4

from patient_clients import activate_patient, login

from app.core.security import hash_password
from app.models import Patient, PatientIntake, Psychologist, User


def test_office_notices_require_owner_and_return_only_links(client, db_session, seed_tenant):
    def seed():
        return seed_tenant(
            tenant_name=f"Teste de avisos {uuid4().hex}",
            email=f"{uuid4().hex}@example.invalid",
            password=uuid4().hex,
            user_full_name="Teste",
            psychologist_display_name="Teste",
            patient_name="Paciente de teste",
        )

    office = seed()
    different = seed()
    owner = login(client, office.email, office.password)
    unrelated = login(client, different.email, different.password)
    patient = db_session.get(Patient, office.patient_id)
    portal = login(client, *activate_patient(db_session, office.tenant_id, patient, client))
    colleague_password = uuid4().hex
    colleague = User(
        tenant_id=office.tenant_id,
        email=f"{uuid4().hex}@example.invalid",
        full_name="Colega de teste",
        password_hash=hash_password(colleague_password),
    )
    db_session.add(colleague)
    db_session.flush()
    db_session.add(
        Psychologist(user_id=colleague.id, tenant_id=office.tenant_id, display_name="Teste")
    )
    now = datetime.now(UTC)
    intake = PatientIntake(
        tenant_id=office.tenant_id,
        created_by_user_id=office.user_id,
        mode="simple_invite",
        status="submitted",
        submitted_at=now,
        invite_token_hash=uuid4().hex,
        invite_token_expires_at=now + timedelta(days=1),
        patient_full_name="privado",
        triage_answers={"q": "privado"},
    )
    db_session.add(intake)
    db_session.commit()
    same_office = login(client, colleague.email, colleague_password)
    path = "/notifications/office"
    assert client.get(path).status_code == 401
    assert client.get(path, headers=portal).status_code == 403
    visit = client.post(
        "/sessions",
        headers=owner,
        json={
            "patient_id": str(office.patient_id),
            "notes": "privado",
            "scheduled_start_at": (now + timedelta(days=1)).isoformat(),
            "scheduled_end_at": (now + timedelta(days=1, hours=1)).isoformat(),
        },
    )
    assert visit.is_success
    shared = client.post(
        f"/patients/{office.patient_id}/documents/test-doc/share",
        headers=owner,
        json={"document_title": "privado", "action": "shared", "note": "privado"},
    )
    assert shared.is_success
    result = client.get(path, headers=owner)
    assert result.status_code == 200 and "privado" not in result.text
    assert {(item["entity_type"], item["entity_id"]) for item in result.json()} == {
        ("session", visit.json()["id"]),
        ("intake", str(intake.id)),
        ("document", "test-doc"),
    }
    assert client.get(path + "?limit=1", headers=owner).json() == result.json()[:1]
    for other in (same_office, unrelated):
        assert client.get(path, headers=other).json() == []
