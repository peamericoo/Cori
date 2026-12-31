"""Check tablet/phone source expectations against FastAPI's in-process OpenAPI document.

Run with the project's Python environment and PYTHONPATH=backend from the repository root.
This test doesn't compile either native project or open a network connection.
"""

from pathlib import Path

from app.main import app

BASE = Path(__file__).resolve().parent
kotlin = "\n".join(
    p.read_text()
    for p in (BASE / "android/app/src/main").rglob("*.kt")
    if p.name != "Office.kt"
)
swift = "\n".join(p.read_text() for p in (BASE / "ios/Cori").glob("*.swift"))
spec = app.openapi()
schemas = spec["components"]["schemas"]

# Auth is shared with the web client. All other screens use the self-scoped projection.
actions = {
    "POST /auth/login": "email password",
    "POST /auth/refresh": "refresh_token",
    "POST /auth/logout": "refresh_token",
    "POST /auth/activate": "token password",
    "GET /auth/sessions": "",
    "DELETE /auth/sessions/{session_id}": "",
    "GET /v1/patient/home": "",
    "POST /v1/patient/sessions/{session_id}/actions": ("action expected_updated_at"),
    "PUT /v1/patient/preferences": "push_enabled",
    "PUT /v1/patient/devices": "platform token",
    "POST /v1/patient/notifications/{notice_id}/open": "",
    "POST /v1/patient/privacy": "kind",
}
for route, fields in actions.items():
    verb, path = route.split()
    op = spec["paths"][path][verb.lower()]
    assert "200" in op["responses"], route
    if not route.startswith("POST /auth/"):
        assert op.get("security"), route
    if route.startswith("POST /v1/patient/sessions"):
        assert any(
            p["in"] == "header"
            and p["name"] == "Idempotency-Key"
            and p["required"]
            and p["schema"]["format"] == "uuid"
            for p in op["parameters"]
        ), route
    if fields:
        request = op["requestBody"]["content"]["application/json"]["schema"]
        schema = schemas[request["$ref"].split("/")[-1]]
        assert (
            set(schema.get("required", []))
            <= set(fields.split())
            <= set(schema["properties"])
        )
        for field in fields.split():
            for source in [kotlin, swift]:
                assert f'"{field}"' in source, (route, field)
    for source in [kotlin, swift]:
        for segment in path.split("/"):
            if not segment.startswith("{"):
                assert segment in source, route

for route, expected in {
    "POST /auth/login": "TokenPairResponse",
    "POST /auth/refresh": "TokenPairResponse",
    "GET /auth/sessions": "AccessSession",
    "GET /v1/patient/home": "Home",
    "POST /v1/patient/sessions/{session_id}/actions": "Appointment",
}.items():
    verb, path = route.split()
    op = spec["paths"][path][verb.lower()]
    response = op["responses"]["200"]["content"]["application/json"]["schema"]
    if path == "/auth/sessions":
        assert response["type"] == "array"
        response = response["items"]
    assert response["$ref"] == f"#/components/schemas/{expected}", route

for model, fields in {
    "AccessSession": "id expires_at current",
    "Home": "patient_id patient_name practice_name timezone sessions notifications push_enabled",
    "Appointment": "id scheduled_start_at scheduled_end_at location_mode status updated_at",
    "Notice": "id title opened_at",
    "TokenPairResponse": "access_token refresh_token",
}.items():
    assert set(fields.split()) <= set(schemas[model]["required"])
    if model != "TokenPairResponse":
        # Require explicit review of any added field, including sensitive ones.
        # PWA-specific fields reviewed for /v1/patient/home. The frozen clients ignore them.
        added = {
            "Home": {"service_modality", "pending_materials"},
            "Appointment": {
                "patient_observation",
                "patient_response",
                "patient_responded_at",
                "absence_justified_at",
                "absence_justification",
            },
            "Notice": {"entity_type", "entity_id"},
        }.get(model, set())
        assert set(fields.split()) | added == set(schemas[model]["properties"])
        if model != "Notice":
            assert added <= set(schemas[model]["required"])
    for field in fields.split():
        first, *words = field.split("_")
        assert f'"{field}"' in kotlin, (model, field)
        assert first + "".join(w.capitalize() for w in words) in swift, (model, field)

assert set(schemas["PendingMaterials"]["properties"]) == {"forms"}
assert set(schemas["PendingMaterials"]["required"]) == {"forms"}

portal_dir = BASE.parent / "front-end/src/features/portal"
portal = "\n".join(p.read_text() for p in portal_dir.glob("*.ts*"))
for term in ["/v1/admin", "/agenda", "?token=", "/notification-links", "/auth/me"]:
    assert term not in portal, term
for term in [
    "service_modality",
    "justify_absence",
    "decline",
    "observe",
    "expected_updated_at",
    "Idempotency-Key",
]:
    assert term in portal, term
for source in [kotlin, swift]:
    for term in ["/v1/patient", "Authorization", "Bearer ", "/ws", "Idempotency-Key"]:
        assert term in source, term
    for term in [
        "/v1/admin",
        "?token=",
        "patient_token=",
        "/notification-links",
        "/agenda",
    ]:
        assert term not in source, term
assert "post" not in spec["paths"].get("/v1/patient/sessions", {})
assert set(schemas["PatientSessionAction"]["properties"]["action"]["enum"]) == {
    "confirm",
    "decline",
    "observe",
    "justify_absence",
}
assert "slots" not in schemas["Home"]["properties"]
assert any(getattr(r, "path", "") == "/ws" for r in app.routes)
print(f"{len(actions)} HTTP contracts, 5 response schemas and WebSocket route checked.")
