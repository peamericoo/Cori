"""WebAuthn ceremonies. The authenticator retains private keys and user verification data."""

import hmac
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from typing import NoReturn
from urllib.parse import urlsplit
from uuid import UUID, uuid4

from fastapi import HTTPException
from redis.exceptions import RedisError
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from webauthn import (
    base64url_to_bytes,
    generate_authentication_options,
    generate_registration_options,
    verify_authentication_response,
    verify_registration_response,
)
from webauthn.helpers import (
    bytes_to_base64url,
    options_to_json_dict,
    parse_authentication_credential_json,
    parse_client_data_json,
    parse_registration_credential_json,
)
from webauthn.helpers.structs import (
    AuthenticatorSelectionCriteria,
    PublicKeyCredentialDescriptor,
    ResidentKeyRequirement,
    UserVerificationRequirement,
)

from app.core.config import settings
from app.core.dependencies import AuthContext
from app.core.redis_client import redis_client
from app.models import AuthRefreshToken, User
from app.schemas.auth import PasskeyChallenge, PasskeySummary, VerifyPasskey
from app.services.auth_service import TokenBundle, auth_service

CHALLENGE_SECONDS = 120
MAX_KEYS = 10


class StoredKey(PasskeySummary):
    rp_id: str
    credential_id: str
    public_key: str
    sign_count: int

    def summary(self) -> PasskeySummary:
        return PasskeySummary(
            id=self.id, created_at=self.created_at, last_used_at=self.last_used_at
        )


def _invalid() -> NoReturn:
    raise HTTPException(401, "Não foi possível validar a chave de acesso.") from None


def _rp(origin: str) -> str:
    host = urlsplit(origin).hostname
    if not host:
        _invalid()
    return host


def _binding(origin: str, context: AuthContext | None, handle: UUID | None) -> str:
    scope = f"login:{origin}"
    if context:
        scope = (
            f"register:{origin}:{context.tenant_id}:{context.user_id}:{context.session_id}:{handle}"
        )
    return hmac.digest(settings.jwt_secret_key.encode(), scope.encode(), "sha256").hex()


def _challenge(
    options: dict[str, object],
    origin: str,
    ctx: AuthContext | None = None,
    handle: UUID | None = None,
) -> PasskeyChallenge:
    challenge_id = uuid4()
    value = f"{_binding(origin, ctx, handle)}:{options['challenge']}"
    try:
        stored = redis_client.set(
            f"cori:passkey:{challenge_id}", value, ex=CHALLENGE_SECONDS, nx=True
        )
    except RedisError as exc:
        raise HTTPException(503, "Chaves de acesso indisponíveis.") from exc
    if not stored:
        raise HTTPException(503, "Chaves de acesso indisponíveis.")
    return PasskeyChallenge(challenge_id=challenge_id, publicKey=options)


def _consume(
    challenge_id: UUID, origin: str, ctx: AuthContext | None = None, handle: UUID | None = None
) -> bytes:
    # GETDEL is atomic across workers and is independent of a subsequent DB rollback.
    try:
        raw = redis_client.getdel(f"cori:passkey:{challenge_id}")
    except RedisError as exc:
        raise HTTPException(503, "Chaves de acesso indisponíveis.") from exc
    if not isinstance(raw, str):
        _invalid()
    binding, _, challenge = raw.partition(":")
    if not challenge or not hmac.compare_digest(binding, _binding(origin, ctx, handle)):
        _invalid()
    return base64url_to_bytes(challenge)


def _owner(db: Session, ctx: AuthContext, *, recent_password: bool = False) -> User:
    # Same user -> session lock order as reset and rotation. Recheck after waiting.
    user = db.scalar(
        select(User)
        .where(User.id == ctx.user_id, User.tenant_id == ctx.tenant_id, User.is_active.is_(True))
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    session = db.scalar(
        select(AuthRefreshToken)
        .where(
            AuthRefreshToken.id == ctx.session_id,
            AuthRefreshToken.tenant_id == ctx.tenant_id,
            AuthRefreshToken.user_id == ctx.user_id,
            AuthRefreshToken.revoked_at.is_(None),
        )
        .with_for_update()
    )
    now = datetime.now(UTC)
    if not user or not session or session.expires_at <= now:
        _invalid()
    if recent_password and (
        not session.password_verified_at
        or session.password_verified_at <= now - timedelta(minutes=5)
    ):
        raise HTTPException(403, "Entre novamente com sua senha para cadastrar uma chave.")
    return user


def _records(user: User) -> list[StoredKey]:
    return [StoredKey.model_validate(record) for record in (user.passkeys or {}).values()]


def list_keys(db: Session, ctx: AuthContext) -> list[PasskeySummary]:
    user = db.scalar(select(User).where(User.id == ctx.user_id, User.tenant_id == ctx.tenant_id))
    if not user:
        _invalid()
    return [
        key.summary() for key in sorted(_records(user), key=lambda k: k.created_at, reverse=True)
    ]


def remove_key(db: Session, ctx: AuthContext, key_id: UUID) -> bool:
    user = _owner(db, ctx)
    registry = user.passkeys or {}
    kept = {index: value for index, value in registry.items() if value["id"] != str(key_id)}
    if len(kept) == len(registry):
        raise HTTPException(404, "Chave de acesso não encontrada.")
    user.passkeys = kept or None
    if not kept:
        user.passkey_handle = None
    revoked_current = False
    for session in db.scalars(
        select(AuthRefreshToken)
        .where(
            AuthRefreshToken.tenant_id == ctx.tenant_id,
            AuthRefreshToken.user_id == ctx.user_id,
            AuthRefreshToken.passkey_id == key_id,
            AuthRefreshToken.revoked_at.is_(None),
        )
        .with_for_update()
    ):
        auth_service.revoke(session)
        if session.id == ctx.session_id:
            revoked_current = True
    return revoked_current


def register_options(db: Session, ctx: AuthContext, origin: str) -> PasskeyChallenge:
    user = _owner(db, ctx, recent_password=True)
    if len(user.passkeys or {}) >= MAX_KEYS:
        raise HTTPException(409, "Remova uma chave antes de cadastrar outra.")
    if not user.passkey_handle:
        user.passkey_handle = uuid4()
    rp_id = _rp(origin)
    options = generate_registration_options(
        rp_id=rp_id,
        rp_name="Cori",
        user_id=user.passkey_handle.bytes,
        user_name=f"Cori · {user.passkey_handle.hex[:8]}",
        timeout=CHALLENGE_SECONDS * 1000,
        authenticator_selection=AuthenticatorSelectionCriteria(
            resident_key=ResidentKeyRequirement.REQUIRED,
            user_verification=UserVerificationRequirement.REQUIRED,
        ),
        exclude_credentials=[
            PublicKeyCredentialDescriptor(id=base64url_to_bytes(key.credential_id))
            for key in _records(user)
            if key.rp_id == rp_id
        ],
    )
    public_key = options_to_json_dict(options)
    public_key["extensions"] = {"credProps": True}
    return _challenge(public_key, origin, ctx, user.passkey_handle)


def _index(rp_id: str, credential_id: bytes) -> str:
    return sha256(rp_id.encode() + b"\x00" + credential_id).hexdigest()


def _check_unique(db: Session, index: str) -> None:
    # Serialize duplicate attempts across accounts. The sole cross-tenant result is a boolean.
    db.execute(text("SELECT pg_advisory_xact_lock(hashtextextended(:key, 0))"), {"key": index})
    db.execute(text("SELECT set_config('app.rls_bypass','on',true)"))
    duplicate = db.scalar(
        text("SELECT EXISTS(SELECT FROM users WHERE passkeys IS NOT NULL AND passkeys ? :key)"),
        {"key": index},
    )
    db.execute(text("SELECT set_config('app.rls_bypass','off',true)"))
    if duplicate:
        _invalid()


def register(db: Session, ctx: AuthContext, origin: str, payload: VerifyPasskey) -> PasskeySummary:
    user = _owner(db, ctx, recent_password=True)
    challenge = _consume(payload.challenge_id, origin, ctx, user.passkey_handle)
    if not user.passkey_handle or len(user.passkeys or {}) >= MAX_KEYS:
        _invalid()
    rp_id = _rp(origin)
    try:
        credential = parse_registration_credential_json(payload.credential)
        if parse_client_data_json(credential.response.client_data_json).cross_origin:
            raise ValueError
        # Some clients omit extension results. Explicitly non-discoverable keys cannot work.
        extensions = payload.credential.get("clientExtensionResults", {})
        if isinstance(extensions, dict) and extensions.get("credProps", {}).get("rk") is False:
            raise ValueError
        verified = verify_registration_response(
            credential=credential,
            expected_challenge=challenge,
            expected_origin=origin,
            expected_rp_id=rp_id,
            require_user_verification=True,
        )
    except Exception:
        # Untrusted CBOR, client data and verifier errors never appear in the response or logs.
        _invalid()
    if verified.credential_id != credential.raw_id or not 1 <= len(verified.credential_id) <= 1023:
        _invalid()
    index = _index(rp_id, verified.credential_id)
    _check_unique(db, index)
    key = StoredKey(
        id=uuid4(),
        rp_id=rp_id,
        credential_id=bytes_to_base64url(verified.credential_id),
        public_key=bytes_to_base64url(verified.credential_public_key),
        sign_count=verified.sign_count,
        created_at=datetime.now(UTC),
        last_used_at=None,
    )
    user.passkeys = {**(user.passkeys or {}), index: key.model_dump(mode="json")}
    return key.summary()


def login_options(origin: str) -> PasskeyChallenge:
    options = generate_authentication_options(
        rp_id=_rp(origin),
        timeout=CHALLENGE_SECONDS * 1000,
        user_verification=UserVerificationRequirement.REQUIRED,
    )
    return _challenge(options_to_json_dict(options), origin)


def _discover(db: Session, handle: UUID) -> User:
    # Resolve only the opaque handle. Re-enter RLS before reading any public keys or profiles.
    db.execute(text("SELECT set_config('app.rls_bypass','on',true)"))
    tenant_id = db.scalar(select(User.tenant_id).where(User.passkey_handle == handle))
    db.execute(text("SELECT set_config('app.rls_bypass','off',true)"))
    if not tenant_id:
        _invalid()
    db.execute(
        text("SELECT set_config('app.current_tenant_id', :id, true)"), {"id": str(tenant_id)}
    )
    user = db.scalar(
        select(User)
        .where(User.tenant_id == tenant_id, User.passkey_handle == handle, User.is_active.is_(True))
        .with_for_update()
    )
    if not user:
        _invalid()
    return user


def login(db: Session, origin: str, payload: VerifyPasskey, *, remember: bool) -> TokenBundle:
    challenge = _consume(payload.challenge_id, origin)
    rp_id = _rp(origin)
    try:
        credential = parse_authentication_credential_json(payload.credential)
        if parse_client_data_json(credential.response.client_data_json).cross_origin:
            raise ValueError
        handle = UUID(bytes=credential.response.user_handle or b"")
    except Exception:
        _invalid()
    user = _discover(db, handle)
    index = _index(rp_id, credential.raw_id)
    registry = user.passkeys or {}
    if index not in registry:
        _invalid()
    key = StoredKey.model_validate(registry[index])
    if key.rp_id != rp_id or key.credential_id != credential.id:
        _invalid()
    try:
        verified = verify_authentication_response(
            credential=credential,
            expected_challenge=challenge,
            expected_origin=origin,
            expected_rp_id=rp_id,
            credential_public_key=base64url_to_bytes(key.public_key),
            credential_current_sign_count=key.sign_count,
            require_user_verification=True,
        )
    except Exception:
        _invalid()
    key.sign_count = verified.new_sign_count
    key.last_used_at = datetime.now(UTC)
    user.passkeys = {**registry, index: key.model_dump(mode="json")}
    return auth_service.issue(
        db, user=user, remember_origin=origin if remember else None, passkey_id=key.id
    )
