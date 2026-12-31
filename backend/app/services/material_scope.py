"""Identical ownership and publication rules for summaries and full materials."""

from sqlalchemy import ColumnElement, and_, func, select
from sqlalchemy.orm import Session

from app.core.dependencies import AuthContext
from app.models import ClinicalForm
from app.services.form_service import FORM_ACTIVE_PATIENT_STATUSES


def active_forms(context: AuthContext) -> ColumnElement[bool]:
    return and_(
        ClinicalForm.tenant_id == context.tenant_id,
        ClinicalForm.patient_id == context.patient_id,
        ClinicalForm.status.in_(FORM_ACTIVE_PATIENT_STATUSES),
    )


def pending_forms(context: AuthContext, db: Session) -> int:
    return int(db.scalar(select(func.count()).where(active_forms(context))) or 0)
