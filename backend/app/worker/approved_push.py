"""Single-delivery, opt-in push. No scheduler enables this command automatically."""

import json
import os
import re
import subprocess
from collections import Counter
from datetime import UTC, datetime
from pathlib import Path
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.database import SessionLocal
from app.models import AuthRefreshToken, NotificationDelivery, Patient, User
from app.services.notification_service import _is_in_quiet_window, notification_service

MESSAGE = "Você tem uma atualização no Cori."


def _approved(delivery_id: UUID) -> bool:
    return os.getenv("CORI_PUSH_MODE") == "provider" and os.getenv("CORI_PUSH_APPROVED_ID") == str(
        delivery_id
    )


def _request(platform: str, token: str, delivery_id: UUID) -> str:
    """A curl config read only from stdin. Never put credentials on argv."""
    headers = ["Content-Type: application/json"]
    payload: dict[str, object]
    if platform == "ios":
        topic = os.environ["CORI_APNS_TOPIC"]
        environment = os.environ["CORI_APNS_ENV"]
        host = {
            "sandbox": "api.sandbox.push.apple.com",
            "production": "api.push.apple.com",
        }[environment]
        if not re.fullmatch(r"[A-Za-z0-9.-]{1,255}", topic) or not re.fullmatch(
            r"[A-Fa-f0-9]{32,512}", token
        ):
            raise ValueError("Invalid APNs configuration")
        url = f"https://{host}/3/device/{token}"
        headers += [
            "apns-push-type: alert",
            "apns-priority: 5",
            "apns-expiration: 0",
            f"apns-topic: {topic}",
            f"apns-id: {delivery_id}",
        ]
        payload = {"aps": {"alert": MESSAGE}}
        secret_path = os.environ["CORI_APNS_BEARER_FILE"]
    elif platform == "android":
        project = os.environ["CORI_FCM_PROJECT"]
        if not re.fullmatch(r"[A-Za-z0-9-]{1,100}", project) or not re.fullmatch(
            r"[A-Za-z0-9._:-]{16,4096}", token
        ):
            raise ValueError("Invalid FCM configuration")
        url = f"https://fcm.googleapis.com/v1/projects/{project}/messages:send"
        payload = {
            "message": {
                "token": token,
                "data": {"kind": "refresh"},
                "android": {"priority": "NORMAL", "ttl": "0s"},
            }
        }
        secret_path = os.environ["CORI_FCM_BEARER_FILE"]
    else:
        raise ValueError("Unsupported device")

    with Path(secret_path).open(encoding="ascii") as stream:
        bearer = stream.read(8193).strip()
    if not re.fullmatch(r"[A-Za-z0-9._~+/=-]{16,8192}", bearer):
        raise ValueError("Invalid bearer")
    headers.append(f"Authorization: Bearer {bearer}")
    return (
        "\n".join(
            [
                "url = " + json.dumps(url),
                *["header = " + json.dumps(value) for value in headers],
                "data = " + json.dumps(json.dumps(payload)),
            ]
        )
        + "\n"
    )


def _send(platform: str, token: str, delivery_id: UUID) -> str:
    if not _approved(delivery_id):
        return "disabled"
    try:
        config = _request(platform, token, delivery_id)
    except (OSError, ValueError, KeyError):
        return "misconfigured"
    try:
        completed = subprocess.run(
            [
                "/usr/bin/curl",
                "--disable",
                "--silent",
                "--http2",
                "--proto",
                "=https",
                "--max-time",
                "8",
                "--write-out",
                "\n%{response_code}",
                "--config",
                "-",
            ],
            input=config,
            capture_output=True,
            text=True,
            timeout=10,
            check=False,
        )
        if completed.returncode:
            return "indeterminate"
        body, _, status = completed.stdout.rpartition("\n")
        if status == "200":
            return "accepted"
        if platform == "ios" and status == "410":
            return "unregistered"
        if platform == "android" and status == "404":
            details = json.loads(body).get("error", {}).get("details", [])
            if any(d.get("errorCode") == "UNREGISTERED" for d in details):
                return "unregistered"
        return "rejected"
    except (OSError, ValueError, subprocess.TimeoutExpired, TypeError, AttributeError):
        return "indeterminate"


def _target(db: Session, tenant_id: UUID, delivery_id: UUID) -> NotificationDelivery | None:
    db.execute(text("SET LOCAL ROLE cori_app"))
    db.execute(
        text("SELECT set_config('app.current_tenant_id', :tenant, true)"),
        {"tenant": str(tenant_id)},
    )
    item = db.scalar(
        select(NotificationDelivery)
        .where(
            NotificationDelivery.id == delivery_id,
            NotificationDelivery.tenant_id == tenant_id,
            NotificationDelivery.status == "delivered",
            NotificationDelivery.channel_push.is_(True),
        )
        .with_for_update()
    )
    if item is None:
        return None
    rule = notification_service._resolve_effective_rule(
        db, tenant_id=tenant_id, patient_id=item.patient_id, event_category=item.category
    )
    if (
        not rule.enabled
        or not rule.push_enabled
        or _is_in_quiet_window(
            reference=datetime.now(UTC),
            quiet_hours_start=rule.quiet_hours_start,
            quiet_hours_end=rule.quiet_hours_end,
        )
    ):
        return None
    return item


def _devices(db: Session, item: NotificationDelivery) -> list[AuthRefreshToken]:
    return list(
        db.scalars(
            select(AuthRefreshToken)
            .join(User, User.id == AuthRefreshToken.user_id)
            .join(Patient, Patient.id == User.patient_id)
            .where(
                AuthRefreshToken.tenant_id == item.tenant_id,
                User.tenant_id == item.tenant_id,
                User.patient_id == item.patient_id,
                Patient.tenant_id == item.tenant_id,
                Patient.archived_at.is_(None),
                User.is_active.is_(True),
                User.push_enabled.is_(True),
                AuthRefreshToken.revoked_at.is_(None),
                AuthRefreshToken.expires_at > datetime.now(UTC),
                AuthRefreshToken.device_platform.in_(["ios", "android"]),
                AuthRefreshToken.device_token.is_not(None),
            )
            .order_by(AuthRefreshToken.id)
            .with_for_update(of=AuthRefreshToken)
        )
    )


def simulate(tenant_id: UUID, delivery_id: UUID) -> dict[str, int]:
    """Count eligible distinct devices without provider calls or writes."""
    with SessionLocal() as db:
        item = _target(db, tenant_id, delivery_id)
        if item is None or item.push_attempted_at is not None:
            return {}
        targets = {(row.device_platform, row.device_token) for row in _devices(db, item)}
        return dict(Counter(platform for platform, _ in targets if platform))


def dispatch(tenant_id: UUID, delivery_id: UUID) -> str:
    if not _approved(delivery_id):
        return "disabled"

    # Commit the reservation *before* any network operation. A process crash
    # leaves a detectable ambiguous attempt, never an automatic second send.
    with SessionLocal() as db, db.begin():
        item = _target(db, tenant_id, delivery_id)
        if item is None or item.push_attempted_at is not None:
            return "skipped"
        item.push_attempted_at = datetime.now(UTC)
        item.push_result = "indeterminate"

    with SessionLocal() as db, db.begin():
        item = _target(db, tenant_id, delivery_id)
        if item is None:
            return "skipped"
        results: dict[tuple[str, str], str] = {}
        for device in _devices(db, item):
            platform, token = device.device_platform, device.device_token
            if not platform or not token:
                continue
            key = (platform, token)
            if key not in results:
                results[key] = _send(platform, token, delivery_id)
            if results[key] == "unregistered":
                device.device_token = device.device_platform = None
        states = set(results.values())
        result = "partial" if len(states) > 1 else next(iter(states), "no_devices")
        item.push_result = result
        return result


if __name__ == "__main__":
    # Explicit operation, never called by the periodic reminder scheduler.
    import argparse

    parser = argparse.ArgumentParser()
    parser.add_argument("--tenant", type=UUID, required=True)
    parser.add_argument("--delivery", type=UUID, required=True)
    parser.add_argument("--dispatch", action="store_true")
    args = parser.parse_args()
    try:
        operation = dispatch if args.dispatch else simulate
        print(operation(args.tenant, args.delivery))
    except Exception:
        raise SystemExit("Falha na operação. Confira o estado antes de repetir.") from None
