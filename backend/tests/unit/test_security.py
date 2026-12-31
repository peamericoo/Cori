from uuid import uuid4

import pytest

from app.core.security import (
    TokenType,
    TokenValidationError,
    create_access_token,
    create_refresh_token,
    decode_token,
)


def test_access_token_preserves_tenant_id() -> None:
    user_id = uuid4()
    tenant_id = uuid4()

    token, _ = create_access_token(user_id=user_id, tenant_id=tenant_id)
    decoded = decode_token(token, expected_type=TokenType.ACCESS)

    assert decoded.user_id == user_id
    assert decoded.tenant_id == tenant_id
    assert decoded.token_type == TokenType.ACCESS


def test_refresh_token_rejects_wrong_expected_type() -> None:
    token, _, _ = create_refresh_token(user_id=uuid4(), tenant_id=uuid4())

    with pytest.raises(TokenValidationError):
        decode_token(token, expected_type=TokenType.ACCESS)


def test_release_configuration_restricts_origins_and_legacy_destinations():
    from app.core.config import Settings

    origin = "https://pwa.example.test"
    inputs = dict(
        app_env="staging",
        jwt_secret_key=uuid4().hex,
        web_origins=[origin],
        patient_invite_base_url=origin + "/paciente/convite",
        patient_sessions_base_url=origin + "/paciente/sessoes",
        patient_forms_base_url=origin + "/paciente/formularios",
    )
    assert Settings(**inputs).web_origins == [origin]
    for changes in [
        {"web_origins": []},
        {"web_origins": ["https://*"]},
        {"web_origins": [origin + "/"]},
        {"jwt_secret_key": "not-for-release"},
        {"patient_invite_base_url": "https://other.example.test/paciente/convite"},
        {"patient_sessions_base_url": origin + "/paciente/sessoes?x=1"},
        {"patient_forms_base_url": "http://localhost:8090/paciente/formularios"},
    ]:
        with pytest.raises(ValueError) as exc:
            Settings(**(inputs | changes))
        assert inputs["jwt_secret_key"] not in str(exc.value)


def test_preview_requires_fixed_short_deadline_and_disables_delivery(monkeypatch):
    from datetime import UTC, datetime, timedelta

    from app.core.config import Settings

    origin = "https://pwa.example.test"
    inputs = dict(
        app_env="preview",
        jwt_secret_key=uuid4().hex,
        web_origins=[origin],
        patient_invite_base_url=origin + "/paciente/convite",
        patient_sessions_base_url=origin + "/paciente/sessoes",
        patient_forms_base_url=origin + "/paciente/formularios",
    )
    now = datetime.now(UTC)
    end = now + timedelta(hours=23)
    for invalid in (None, end.replace(tzinfo=None), now + timedelta(hours=25)):
        with pytest.raises(ValueError):
            Settings(**inputs, preview_ends_at=invalid)
    for variable, value in (("CORI_WEB_PUSH_ENABLED", "1"), ("CORI_PUSH_MODE", "provider")):
        with monkeypatch.context() as patch:
            patch.setenv(variable, value)
            with pytest.raises(ValueError):
                Settings(**inputs, preview_ends_at=end)
    current = Settings(**inputs, preview_ends_at=end.isoformat())
    assert not current.preview_expired()
    assert current.preview_ends_at == end
    assert Settings(**inputs, preview_ends_at=now.isoformat()).preview_expired()
    with pytest.raises(ValueError):
        Settings(**(inputs | {"app_env": "production"}), preview_ends_at=end)
