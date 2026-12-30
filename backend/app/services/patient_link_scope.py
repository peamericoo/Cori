"""Narrow a legacy capability lookup to an active patient and its RLS tenant."""

from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.models import Patient

# The legacy hash columns are unique and non-null. This prefix cannot be a hex digest.
ACCOUNT_ONLY_PREFIX = "private-"


def bind_active_patient(db: Session, tenant_id: UUID, patient_id: UUID) -> Patient | None:
    db.execute(
        text(
            "SELECT set_config('app.rls_bypass', 'off', true), "
            "set_config('app.current_tenant_id', :tenant_id, true)"
        ),
        {"tenant_id": str(tenant_id)},
    )
    return db.scalar(
        select(Patient).where(
            Patient.tenant_id == tenant_id,
            Patient.id == patient_id,
            Patient.archived_at.is_(None),
        )
    )
