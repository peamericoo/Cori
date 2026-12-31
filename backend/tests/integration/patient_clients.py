from uuid import uuid4

from app.services.activation import enroll


def login(client, email, password):
    result = client.post("/auth/login", json={"email": email, "password": password})
    assert result.status_code == 200
    return {"Authorization": "Bearer " + result.json()["access_token"]}


def activate_patient(db, tenant, patient, client):
    patient.email = f"synthetic-{uuid4().hex}@example.invalid"
    db.flush()
    code = enroll(db, tenant_id=tenant, patient_id=patient.id, email=patient.email)
    db.commit()
    password = uuid4().hex
    response = client.post("/auth/activate", json={"token": code, "password": password})
    assert response.status_code == 200
    return patient.email, password
