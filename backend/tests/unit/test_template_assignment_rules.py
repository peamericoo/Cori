from datetime import UTC, datetime, timedelta

import pytest

from app.services.template_assignment_service import (
    TemplateAssignmentServiceError,
    _normalize_send_mode,
)


def test_normalize_send_mode_immediate_ignores_schedule() -> None:
    resolved = _normalize_send_mode(
        send_mode="immediate",
        scheduled_send_at=datetime.now(UTC) + timedelta(hours=1),
        now=datetime.now(UTC),
    )
    assert resolved is None


def test_normalize_send_mode_requires_future_schedule() -> None:
    now = datetime.now(UTC)
    with pytest.raises(TemplateAssignmentServiceError) as exc:
        _normalize_send_mode(
            send_mode="scheduled",
            scheduled_send_at=now - timedelta(seconds=1),
            now=now,
        )

    assert exc.value.status_code == 422
    assert "futuro" in exc.value.detail
