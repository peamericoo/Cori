from uuid import UUID

from sqlalchemy import CheckConstraint, ForeignKey, UniqueConstraint
from sqlalchemy.orm import Mapped, mapped_column

from app.models.base import Base, UUIDPrimaryKeyMixin


class JournalEntry(UUIDPrimaryKeyMixin, Base):
    __tablename__ = "journal_entries"
    __table_args__ = (
        UniqueConstraint(
            "tenant_id",
            "owner_id",
            "patient_id",
            "entry_id",
            "revision",
            name="uq_journal_revision",
        ),
        CheckConstraint("revision > 0", name="journal_revision"),
        CheckConstraint("octet_length(envelope) BETWEEN 45 AND 2097152", name="journal_size"),
    )
    tenant_id: Mapped[UUID] = mapped_column(ForeignKey("tenants.id"))
    owner_id: Mapped[UUID] = mapped_column(ForeignKey("users.id"))
    patient_id: Mapped[UUID] = mapped_column(ForeignKey("patients.id"))
    entry_id: Mapped[UUID]
    revision: Mapped[int]
    envelope: Mapped[bytes]
