from dataclasses import dataclass
from datetime import UTC, datetime
from uuid import UUID

from fastapi import status
from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from app.core.dependencies import AuthContext, has_active_profile
from app.core.security import (
    TokenType,
    TokenValidationError,
    create_access_token,
    create_refresh_token,
    decode_token,
    verify_password,
)
from app.models import AuthRefreshToken, PracticeProfile, Psychologist, User


class AuthServiceError(Exception):
    def __init__(self, *, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


@dataclass(frozen=True)
class TokenBundle:
    access_token: str
    refresh_token: str
    access_expires_in: int
    refresh_expires_in: int


@dataclass(frozen=True)
class ProfileBundle:
    user_id: UUID
    tenant_id: UUID
    psychologist_id: UUID | None
    email: str
    full_name: str
    onboarding_completed: bool


class AuthService:
    def login(
        self, db: Session, *, email: str, password: str, remember_origin: str | None = None
    ) -> TokenBundle:
        normalized_email = email.strip().lower()

        db.execute(text("SELECT set_config('app.rls_bypass', 'on', true)"))
        user = db.scalar(
            select(User)
            .where(User.email == normalized_email, User.is_active.is_(True))
            .with_for_update()
        )

        if user is None or not verify_password(password, user.password_hash):
            raise AuthServiceError(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="Credenciais invalidas."
            )

        db.execute(
            text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"),
            {"tenant_id": str(user.tenant_id)},
        )

        db.execute(text("SELECT set_config('app.rls_bypass','off',true)"))
        return self.issue(db, user=user, remember_origin=remember_origin, password=True)

    def issue(
        self,
        db: Session,
        *,
        user: User,
        remember_origin: str | None,
        password: bool = False,
        passkey_id: UUID | None = None,
        previous: AuthRefreshToken | None = None,
    ) -> TokenBundle:
        """Caller holds the user lock. Persistent rotation never extends the deadline."""
        if not has_active_profile(db, user):
            raise AuthServiceError(status_code=401, detail="Perfil indisponível.")
        now = datetime.now(UTC)
        refresh, expires, session_id = create_refresh_token(
            user_id=user.id,
            tenant_id=user.tenant_id,
            deadline=previous.expires_at if remember_origin and previous else None,
        )
        access, access_expires = create_access_token(
            user_id=user.id, tenant_id=user.tenant_id, session_id=session_id
        )
        session = AuthRefreshToken(
            id=session_id,
            tenant_id=user.tenant_id,
            user_id=user.id,
            expires_at=expires,
            password_verified_at=now if password else None,
            passkey_id=passkey_id,
            remember_origin=remember_origin,
            remember_id=session_id if remember_origin else None,
        )
        if previous:
            if previous.remember_id:
                session.remember_id = previous.remember_id
            session.passkey_id = previous.passkey_id
            session.web_push_subscription = previous.web_push_subscription
            session.device_token = previous.device_token
            session.device_platform = previous.device_platform
            self.revoke(previous)
            # Release the unique push endpoint before binding it to the replacement.
            db.flush()
        db.add(session)
        return TokenBundle(
            access_token=access,
            refresh_token=refresh,
            access_expires_in=max(0, int((min(expires, access_expires) - now).total_seconds())),
            refresh_expires_in=max(0, int((expires - now).total_seconds())),
        )

    @staticmethod
    def revoke(row: AuthRefreshToken) -> None:
        row.web_push_subscription = None
        row.device_token = row.device_platform = None
        row.revoked_at = datetime.now(UTC)

    @staticmethod
    def _lock_session(
        db: Session, refresh_token: str, expected: AuthContext | None = None
    ) -> tuple[User, AuthRefreshToken]:
        try:
            token = decode_token(refresh_token, expected_type=TokenType.REFRESH)
        except TokenValidationError as exc:
            raise AuthServiceError(status_code=401, detail="Sessão inválida.") from exc
        if token.jti is None or (
            expected
            and (
                expected.user_id != token.user_id
                or expected.tenant_id != token.tenant_id
                or expected.session_id != token.jti
            )
        ):
            raise AuthServiceError(status_code=401, detail="Sessão inválida.")
        db.execute(
            text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"),
            {"tenant_id": str(token.tenant_id)},
        )
        user = db.scalar(
            select(User)
            .where(
                User.id == token.user_id,
                User.tenant_id == token.tenant_id,
                User.is_active.is_(True),
            )
            .with_for_update()
        )
        row = db.scalar(
            select(AuthRefreshToken)
            .where(
                AuthRefreshToken.id == token.jti,
                AuthRefreshToken.user_id == token.user_id,
                AuthRefreshToken.tenant_id == token.tenant_id,
            )
            .with_for_update()
        )
        if user is None or row is None or row.expires_at <= datetime.now(UTC):
            raise AuthServiceError(status_code=401, detail="Sessão encerrada.")
        return user, row

    def refresh(
        self,
        db: Session,
        *,
        refresh_token: str,
        cookie_origin: str | None = None,
        upgrade: AuthContext | None = None,
    ) -> TokenBundle:
        user, row = self._lock_session(db, refresh_token, upgrade)
        # Body tokens and HttpOnly tokens cannot be interchanged, even across trusted origins.
        if row.revoked_at or row.remember_origin != (None if upgrade else cookie_origin):
            raise AuthServiceError(status_code=401, detail="Sessão encerrada.")
        return self.issue(db, user=user, remember_origin=cookie_origin, previous=row)

    def logout(self, db: Session, *, refresh_token: str, cookie_origin: str | None = None) -> None:
        _, row = self._lock_session(db, refresh_token)
        if row.remember_origin != cookie_origin:
            raise AuthServiceError(status_code=401, detail="Sessão inválida.")
        if cookie_origin:
            # A simultaneous resume may already have rotated this browser's token.
            db.execute(
                update(AuthRefreshToken)
                .where(
                    AuthRefreshToken.tenant_id == row.tenant_id,
                    AuthRefreshToken.user_id == row.user_id,
                    AuthRefreshToken.remember_id == row.remember_id,
                    AuthRefreshToken.remember_origin == cookie_origin,
                    AuthRefreshToken.revoked_at.is_(None),
                )
                .values(
                    web_push_subscription=None,
                    device_token=None,
                    device_platform=None,
                    revoked_at=datetime.now(UTC),
                )
            )
        elif row.revoked_at:
            raise AuthServiceError(status_code=401, detail="Sessão encerrada.")
        else:
            self.revoke(row)

    def profile(self, db: Session, *, context: AuthContext) -> ProfileBundle:
        user = db.scalar(
            select(User).where(
                User.id == context.user_id,
                User.tenant_id == context.tenant_id,
                User.is_active.is_(True),
            )
        )
        if user is None:
            raise AuthServiceError(
                status_code=status.HTTP_401_UNAUTHORIZED, detail="Usuario nao encontrado."
            )

        psychologist = db.scalar(
            select(Psychologist).where(
                Psychologist.user_id == context.user_id,
                Psychologist.tenant_id == context.tenant_id,
            )
        )
        practice_profile = db.scalar(
            select(PracticeProfile).where(PracticeProfile.tenant_id == context.tenant_id)
        )

        return ProfileBundle(
            user_id=user.id,
            tenant_id=user.tenant_id,
            psychologist_id=psychologist.id if psychologist is not None else None,
            email=user.email,
            full_name=user.full_name,
            onboarding_completed=(
                practice_profile.onboarding_completed if practice_profile is not None else False
            ),
        )


auth_service = AuthService()
