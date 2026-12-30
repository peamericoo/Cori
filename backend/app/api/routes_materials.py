"""Materiais pendentes do titular. Os links públicos têm rotas separadas."""

from datetime import datetime
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import AwareDatetime, BaseModel
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.core.dependencies import AuthContext, get_db, get_patient
from app.models import Activity, ClinicalForm
from app.schemas.activity import ActivityPatientActionRequest, ActivityStatus, ActivityType
from app.schemas.form import (
    ClinicalFormPatientActionRequest,
    FormSectionResponse,
    FormStatus,
)
from app.services.activity_service import (
    ActivityServiceError,
    activity_service,
)
from app.services.form_service import FormServiceError, form_service
from app.services.material_scope import active_activities, active_forms
from app.services.notification_service import notification_service

router = APIRouter(prefix="/v1/patient/materials", tags=["patient"])
Self = Annotated[AuthContext, Depends(get_patient)]
DB = Annotated[Session, Depends(get_db)]


class PendingActivity(BaseModel):
    id: UUID
    title: str
    activity_type: ActivityType
    status: ActivityStatus
    due_at: datetime
    description: str | None
    instructions: str | None


class PendingForm(BaseModel):
    id: UUID
    title: str
    status: FormStatus
    updated_at: AwareDatetime
    subtitle: str | None
    header: str | None
    sections: list[FormSectionResponse]
    response_data: dict[str, str | int | list[str]] | None


class FormAction(ClinicalFormPatientActionRequest):
    expected_updated_at: AwareDatetime


class Materials(BaseModel):
    activities: list[PendingActivity]
    forms: list[PendingForm]


class Progress(BaseModel):
    id: UUID
    status: str


@router.get("")
def pending(context: Self, db: DB) -> Materials:
    activities = db.execute(
        select(
            Activity.id,
            Activity.title,
            Activity.activity_type,
            Activity.status,
            Activity.due_at,
            Activity.description,
            Activity.instructions,
        )
        .where(active_activities(context))
        .order_by(Activity.due_at, Activity.id)
    ).mappings()
    forms = db.execute(
        select(
            ClinicalForm.id,
            ClinicalForm.title,
            ClinicalForm.status,
            ClinicalForm.updated_at,
            ClinicalForm.subtitle,
            ClinicalForm.header,
            ClinicalForm.builder_schema["sections"].label("sections"),
            ClinicalForm.response_data,
        )
        .where(active_forms(context))
        .order_by(ClinicalForm.assigned_at, ClinicalForm.id)
    ).mappings()
    return Materials(
        activities=[PendingActivity.model_validate(row) for row in activities],
        forms=[PendingForm.model_validate(row) for row in forms],
    )


@router.post("/activities/{activity_id}/actions")
def activity_action(
    activity_id: UUID, payload: ActivityPatientActionRequest, context: Self, db: DB
) -> Progress:
    assert context.patient_id is not None  # get_patient
    try:
        result = activity_service.apply_patient_action(
            db,
            tenant_id=context.tenant_id,
            patient_id=context.patient_id,
            actor_id=context.patient_id,
            activity_id=activity_id,
            payload=payload,
        )
    except ActivityServiceError as exc:
        raise HTTPException(exc.status_code, exc.detail) from exc

    notification_service.record_domain_notification(
        db,
        tenant_id=context.tenant_id,
        patient_id=context.patient_id,
        event_type=f"activity_{payload.action}",
        title="Atividade atualizada",
        body="Seu progresso foi registrado.",
        metadata={"activity_id": str(activity_id)},
    )
    if result.recurring_assignment:
        notification_service.record_domain_notification(
            db,
            tenant_id=context.tenant_id,
            patient_id=context.patient_id,
            event_type="activity_assigned",
            title="Nova atividade recorrente",
            body="Uma nova atividade está disponível.",
            metadata={"activity_id": str(result.recurring_assignment.activity.id)},
        )
    return Progress(id=activity_id, status=result.activity.status)


@router.post("/forms/{form_id}/actions")
def form_action(form_id: UUID, payload: FormAction, context: Self, db: DB) -> Progress:
    assert context.patient_id is not None  # get_patient
    try:
        form = form_service.apply_patient_action(
            db,
            tenant_id=context.tenant_id,
            patient_id=context.patient_id,
            actor_id=context.patient_id,
            form_id=form_id,
            expected_updated_at=payload.expected_updated_at,
            payload=payload,
        )
    except FormServiceError as exc:
        raise HTTPException(exc.status_code, exc.detail) from exc

    if payload.action == "submit":
        notification_service.record_domain_notification(
            db,
            tenant_id=context.tenant_id,
            patient_id=context.patient_id,
            event_type="form_submitted",
            title="Formulário respondido",
            body="Suas respostas foram registradas.",
            metadata={"form_id": str(form_id)},
        )
    return Progress(id=form_id, status=form.status)
