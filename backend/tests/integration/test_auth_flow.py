def test_login_refresh_logout_me_flow(client, seed_tenant) -> None:
    seeded = seed_tenant(
        tenant_name="Tenant Alpha",
        email="alpha@cori.dev",
        password="alpha12345",
        user_full_name="Dra. Alpha",
        psychologist_display_name="Dra. Alpha",
        patient_name="Paciente Alpha",
    )

    login_response = client.post(
        "/auth/login",
        json={
            "email": seeded.email,
            "password": seeded.password,
        },
    )
    assert login_response.status_code == 200
    assert "set-cookie" not in login_response.headers

    login_payload = login_response.json()
    assert login_payload["token_type"] == "bearer"
    assert login_payload["access_expires_in"] > 0
    assert login_payload["refresh_expires_in"] > 0

    access_token = login_payload["access_token"]
    refresh_token = login_payload["refresh_token"]

    me_response = client.get("/auth/me", headers={"Authorization": f"Bearer {access_token}"})
    assert me_response.status_code == 200

    me_payload = me_response.json()
    assert me_payload["tenant_id"] == str(seeded.tenant_id)
    assert me_payload["user_id"] == str(seeded.user_id)
    assert me_payload["psychologist_id"] == str(seeded.psychologist_id)
    assert me_payload["onboarding_completed"] is False

    refresh_response = client.post("/auth/refresh", json={"refresh_token": refresh_token})
    assert refresh_response.status_code == 200

    refreshed_payload = refresh_response.json()
    rotated_refresh_token = refreshed_payload["refresh_token"]

    logout_response = client.post("/auth/logout", json={"refresh_token": rotated_refresh_token})
    assert logout_response.status_code == 200
    assert logout_response.json() == {"success": True}

    replay_response = client.post("/auth/refresh", json={"refresh_token": rotated_refresh_token})
    assert replay_response.status_code == 401


def test_login_body_rejects_tenant_id(client, seed_tenant) -> None:
    seeded = seed_tenant(
        tenant_name="Tenant Beta",
        email="beta@cori.dev",
        password="beta12345",
        user_full_name="Dr. Beta",
        psychologist_display_name="Dr. Beta",
        patient_name="Paciente Beta",
    )

    response = client.post(
        "/auth/login",
        json={
            "email": seeded.email,
            "password": seeded.password,
            "tenant_id": str(seeded.tenant_id),
        },
    )

    assert response.status_code == 422


def test_refresh_and_logout_body_reject_tenant_id(client, seed_tenant) -> None:
    seeded = seed_tenant(
        tenant_name="Tenant Gamma",
        email="gamma@cori.dev",
        password="gamma12345",
        user_full_name="Dra. Gamma",
        psychologist_display_name="Dra. Gamma",
        patient_name="Paciente Gamma",
    )

    login_response = client.post(
        "/auth/login",
        json={
            "email": seeded.email,
            "password": seeded.password,
        },
    )
    assert login_response.status_code == 200
    refresh_token = login_response.json()["refresh_token"]

    refresh_response = client.post(
        "/auth/refresh",
        json={
            "refresh_token": refresh_token,
            "tenant_id": str(seeded.tenant_id),
        },
    )
    assert refresh_response.status_code == 422

    logout_response = client.post(
        "/auth/logout",
        json={
            "refresh_token": refresh_token,
            "tenant_id": str(seeded.tenant_id),
        },
    )
    assert logout_response.status_code == 422


def test_preview_expiration_stops_login_refresh_reads_and_live_socket(
    client, seed_tenant, monkeypatch
):
    from datetime import UTC, datetime, timedelta
    from uuid import uuid4

    import pytest
    from starlette.websockets import WebSocketDisconnect

    from app.core.config import settings

    seed = seed_tenant(
        tenant_name="Consultório de teste",
        email="preview@example.invalid",
        password=uuid4().hex,
        user_full_name="Profissional de teste",
        psychologist_display_name="Profissional de teste",
        patient_name="Paciente de teste",
    )
    monkeypatch.setattr(settings, "app_env", "preview")
    monkeypatch.setattr(settings, "preview_ends_at", datetime.now(UTC) + timedelta(minutes=5))
    login = {"email": seed.email, "password": seed.password}
    tokens = client.post("/auth/login", json=login).json()
    headers = {"Authorization": "Bearer " + tokens["access_token"]}
    assert client.get("/auth/me", headers=headers).is_success
    with client.websocket_connect("/ws", headers=headers) as opened:
        assert opened.receive_json()["type"] == "connected"
        monkeypatch.setattr(settings, "preview_ends_at", datetime.now(UTC))
        opened.send_json({"type": "ping"})
        with pytest.raises(WebSocketDisconnect) as closed:
            opened.receive_json()
        assert closed.value.code == 4401
    with (
        pytest.raises(WebSocketDisconnect) as denied,
        client.websocket_connect("/ws", headers=headers),
    ):
        pytest.fail("Expired preview accepted a WebSocket")
    assert denied.value.code == 4401
    for response in (
        client.post("/auth/login", json=login),
        client.post("/auth/refresh", json={"refresh_token": tokens["refresh_token"]}),
        client.get("/auth/me", headers=headers),
        client.get("/openapi.json"),
        client.get("/ready"),
    ):
        assert response.status_code == 410
        assert response.json() == {"detail": "Período de teste encerrado."}
        assert "no-store" in response.headers["cache-control"]
