import io
import json
import subprocess
from pathlib import Path
from secrets import token_hex
from uuid import uuid4

import pytest

from app.worker import approved_push


@pytest.mark.parametrize(
    ("platform", "provider_output", "expected"),
    [
        ("ios", "\n200", "accepted"),
        ("ios", "\n410", "unregistered"),
        ("android", '{"error":{"details":[{"errorCode":"UNREGISTERED"}]}}\n404', "unregistered"),
        ("android", "\n500", "rejected"),
    ],
)
def test_transport_is_discreet_and_sensitive_values_are_only_in_stdin(
    platform, provider_output, expected, monkeypatch
):
    item = uuid4()
    token = token_hex(32)
    sentinel = token_hex(32)
    monkeypatch.setenv("CORI_PUSH_MODE", "provider")
    monkeypatch.setenv("CORI_PUSH_APPROVED_ID", str(item))
    monkeypatch.setenv("CORI_APNS_TOPIC", "invalid.example")
    monkeypatch.setenv("CORI_APNS_ENV", "sandbox")
    monkeypatch.setenv("CORI_APNS_BEARER_FILE", "/fixture")
    monkeypatch.setenv("CORI_FCM_PROJECT", "synthetic-test")
    monkeypatch.setenv("CORI_FCM_BEARER_FILE", "/fixture")
    monkeypatch.setattr(Path, "open", lambda *a, **kw: io.StringIO(sentinel))

    def mock_transport(argv, **kwargs):
        config = kwargs["input"]
        assert token not in str(argv) and sentinel not in str(argv)
        assert sentinel in config and token in config
        assert kwargs["timeout"] == 10
        data = next(line for line in config.splitlines() if line.startswith("data = "))
        payload = json.loads(json.loads(data.split(" = ", 1)[1]))
        if platform == "ios":
            assert "api.sandbox.push.apple.com" in config
            assert payload == {"aps": {"alert": "Você tem uma atualização no Cori."}}
        else:
            assert "fcm.googleapis.com" in config
            assert payload["message"]["data"] == {"kind": "refresh"}
            assert "notification" not in payload["message"]
        return subprocess.CompletedProcess(argv, 0, stdout=provider_output)

    monkeypatch.setattr(subprocess, "run", mock_transport)
    assert approved_push._send(platform, token, item) == expected
