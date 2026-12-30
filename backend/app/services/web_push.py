"""Session-scoped Web Push opt-in. Never log endpoints, auth secrets or browser keys."""

import base64
import os
import re
import time
from importlib.util import find_spec

from pydantic import BaseModel, ConfigDict, Field, field_validator

# Match a whole provider route. Ports, redirects, arbitrary origins and URL parameters
# are not valid browser subscriptions for the providers supported by this deployment.
ENDPOINT = re.compile(
    r"https://(?:fcm\.googleapis\.com/(?:fcm/send|wp)/"
    r"|updates\.push\.services\.mozilla\.com/wpush/v[12]/"
    r"|web\.push\.apple\.com/)[a-zA-Z0-9_:\-]{16,1900}"
)


def validate_public(value: str) -> str:
    if not re.fullmatch(r"[a-zA-Z0-9_-]{87}", value):
        raise ValueError("Chave pública inválida.")
    raw = base64.urlsafe_b64decode(value + "=")
    if len(raw) != 65 or raw[0] != 4:
        raise ValueError("Chave pública inválida.")
    return value


class BrowserKeys(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    p256dh: str
    auth: str = Field(pattern=r"^[a-zA-Z0-9_-]{22}$")

    @field_validator("p256dh")
    @classmethod
    def public_format(cls, value: str) -> str:
        return validate_public(value)


class BrowserSubscription(BaseModel):
    model_config = ConfigDict(extra="forbid", strict=True)
    endpoint: str = Field(max_length=2048)
    keys: BrowserKeys
    expirationTime: int | None = Field(default=None, gt=0, le=2**53 - 1)

    @field_validator("endpoint")
    @classmethod
    def safe_endpoint(cls, value: str) -> str:
        if not ENDPOINT.fullmatch(value):
            raise ValueError("Provedor não habilitado.")
        return value

    def expired(self) -> bool:
        return self.expirationTime is not None and self.expirationTime <= int(time.time() * 1000)


def public_key() -> str | None:
    if os.environ.get("CORI_WEB_PUSH_ENABLED") != "1" or find_spec("pywebpush") is None:
        return None
    try:
        return validate_public(os.environ["CORI_VAPID_PUBLIC_KEY"])
    except (KeyError, ValueError):
        return None


class StoredSubscription(BrowserSubscription):
    # Written only by authenticated consent endpoint. Never trust a client-supplied timestamp.
    reminders_since_us: int | None = Field(default=None, gt=0, le=2**53 - 1)


def stored(data: object) -> StoredSubscription | None:
    if not data:
        return None
    try:
        sub = StoredSubscription.model_validate(data)
    except ValueError:
        return None
    return None if sub.expired() else sub
