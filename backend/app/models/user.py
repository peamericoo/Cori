from datetime import datetime
from uuid import UUID

from sqlalchemy import Boolean, DateTime, ForeignKey, String
from sqlalchemy.dialects.postgresql import JSONB
from sqlalchemy.dialects.postgresql import UUID as PGUUID
from sqlalchemy.orm import Mapped, mapped_column, relationship

from app.models.base import Base, TimestampMixin, UUIDPrimaryKeyMixin


class User(UUIDPrimaryKeyMixin, TimestampMixin, Base):
    __tablename__ = "users"

    # Only the passkey service loads the user's bounded, row-locked public key registry.
    passkey_handle: Mapped[UUID | None] = mapped_column(PGUUID(as_uuid=True), unique=True)
    passkeys: Mapped[dict[str, dict[str, object]] | None] = mapped_column(
        JSONB(none_as_null=True), deferred=True
    )

    patient_id: Mapped[UUID | None] = mapped_column(PGUUID(as_uuid=True), unique=True)
    activation_digest: Mapped[str | None] = mapped_column(String(64), unique=True)
    activation_until: Mapped[datetime | None] = mapped_column(DateTime(timezone=True))
    push_enabled: Mapped[bool] = mapped_column(Boolean, default=False, server_default="false")

    tenant_id: Mapped[UUID] = mapped_column(
        PGUUID(as_uuid=True),
        ForeignKey("tenants.id", ondelete="CASCADE"),
        nullable=False,
        index=True,
    )
    email: Mapped[str] = mapped_column(String(255), nullable=False, unique=True, index=True)
    full_name: Mapped[str] = mapped_column(String(180), nullable=False)
    password_hash: Mapped[str] = mapped_column(String(255), nullable=False)
    is_active: Mapped[bool] = mapped_column(Boolean, nullable=False, default=True)

    tenant = relationship("Tenant", back_populates="users")
    psychologist = relationship("Psychologist", back_populates="user", uselist=False)
    dashboard_card_preferences = relationship("DashboardCardPreference", back_populates="user")
    refresh_tokens = relationship("AuthRefreshToken", back_populates="user")
