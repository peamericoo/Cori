"""Identical ownership and publication rules for summaries and full materials."""

from sqlalchemy import ColumnElement, and_, func, select
from sqlalchemy.orm import Session

from app.core.dependencies import AuthContext
from app.models import Activity, ClinicalForm
from app.services.activity_service import ACTIVE_ACTIVITY_STATUSES, ACTIVITY_STATUS_OVERDUE
from app.services.form_service import FORM_ACTIVE_PATIENT_STATUSES


def active_activities(context: AuthContext) -> ColumnElement[bool]:
    return and_(
        Activity.tenant_id == context.tenant_id,
        Activity.patient_id == context.patient_id,
        Activity.status.in_(ACTIVE_ACTIVITY_STATUSES | {ACTIVITY_STATUS_OVERDUE}),
    )


def active_forms(context: AuthContext) -> ColumnElement[bool]:
    return and_(
        ClinicalForm.tenant_id == context.tenant_id,
        ClinicalForm.patient_id == context.patient_id,
        ClinicalForm.status.in_(FORM_ACTIVE_PATIENT_STATUSES),
    )


def pending_counts(context: AuthContext, db: Session) -> tuple[int, int]:
    activities, forms = db.execute(
        select(
            select(func.count()).where(active_activities(context)).scalar_subquery(),
            select(func.count()).where(active_forms(context)).scalar_subquery(),
        )
    ).one()
    return activities, forms
