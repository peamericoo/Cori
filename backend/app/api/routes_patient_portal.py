"""Authenticated, self-only projection. Never accept a patient or tenant id from the client."""

from datetime import UTC, datetime
from hashlib import sha256
from typing import Annotated, Literal
from uuid import UUID

from fastapi import APIRouter, Depends, Header, HTTPException
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy import Select, select, update
from sqlalchemy.orm import Session

from app.core.dependencies import AuthContext, get_db, get_patient
from app.models import (
    AssignmentIdempotencyKey,
    AuthRefreshToken,
    ClinicalForm,
    NotificationDelivery,
    Patient,
    PracticeProfile,
    Tenant,
    User,
)
from app.models import Session as Visit
from app.schemas.session import PatientSessionAction, SessionLocationMode
from app.services.availability import patient_timezone
from app.services.material_scope import active_forms, pending_forms
from app.services.notification_outbox import enqueue_realtime
from app.services.notification_service import notification_service, resolve_entity_reference
from app.services.session_service import SessionServiceError, session_service
from app.services.timeline_service import append_timeline_event

router = APIRouter(prefix="/v1/patient", tags=["patient"])
Self = Annotated[AuthContext, Depends(get_patient)]
DB = Annotated[Session, Depends(get_db)]
Key = Annotated[UUID, Header(alias="Idempotency-Key")]


def checked_mode(value: str) -> SessionLocationMode:
    if value == "online":
        return "online"
    if value == "presential":
        return "presential"
    if value == "hybrid":
        return "hybrid"
    raise HTTPException(409, "Confira a modalidade do consultório.")


class Strict(BaseModel):
    model_config = ConfigDict(extra="forbid")


class Appointment(Strict):
    scheduled_start_at: AwareDatetime
    scheduled_end_at: AwareDatetime
    id: UUID
    location_mode: str
    status: str
    updated_at: AwareDatetime

    patient_response: Literal["confirmed", "declined"] | None
    patient_responded_at: datetime | None
    patient_observation: str | None
    absence_justification: str | None
    absence_justified_at: datetime | None


class Notice(Strict):
    id: UUID
    title: str
    opened_at: datetime | None
    entity_type: Literal["session", "form"] | None = None
    entity_id: UUID | None = None


class PendingMaterials(Strict):
    forms: int


class Home(Strict):
    pending_materials: PendingMaterials
    patient_id: UUID
    patient_name: str
    practice_name: str
    timezone: str
    service_modality: SessionLocationMode
    sessions: list[Appointment]
    notifications: list[Notice]
    push_enabled: bool


class Communication(Strict):
    push_enabled: StrictBool


class Device(Strict):
    platform: Literal["ios", "android"]
    token: str = Field(min_length=16, max_length=4096, pattern=r"^[A-Za-z0-9_:.\-]+$")


class RequestKind(Strict):
    kind: Literal["access", "correction", "deletion"]


def appointment(row: Visit) -> Appointment:
    return Appointment.model_validate(row, from_attributes=True)


def inbox(context: AuthContext) -> Select[tuple[NotificationDelivery]]:
    return select(NotificationDelivery).where(
        NotificationDelivery.tenant_id == context.tenant_id,
        NotificationDelivery.patient_id == context.patient_id,
        NotificationDelivery.channel_inbox.is_(True),
        NotificationDelivery.status.not_in(("queued", "failed")),
    )


def project_notices(context: AuthContext, db: Session, visits: list[Appointment]) -> list[Notice]:
    """Project only navigable targets in this patient's current view, never raw metadata."""
    notices = db.scalars(inbox(context).order_by(NotificationDelivery.created_at.desc()).limit(100))
    result: list[Notice] = []
    candidates: dict[UUID, tuple[str, UUID]] = {}
    for row in notices:
        result.append(Notice.model_validate(row, from_attributes=True))
        kind, identifier = resolve_entity_reference(
            event_type=row.event_type, metadata=row.metadata_payload
        )
        if kind not in ("session", "form") or not identifier:
            continue
        try:
            candidates[row.id] = (kind, UUID(identifier))
        except ValueError:
            continue
    allowed = {"session": {visit.id for visit in visits}}
    ids = {key for target, key in candidates.values() if target == "form"}
    if ids:
        allowed["form"] = set(
            db.scalars(
                select(ClinicalForm.id).where(ClinicalForm.id.in_(ids), active_forms(context))
            )
        )
    for item in result:
        if item.id in candidates:
            kind, key = candidates[item.id]
            if key in allowed.get(kind, set()):
                item.entity_id = key
                if kind == "session":
                    item.entity_type = "session"
                elif kind == "form":
                    item.entity_type = "form"
    return result


@router.get("/home")
def home(context: Self, db: DB) -> Home:
    patient = db.scalars(select(Patient).where(Patient.id == context.patient_id)).one()
    profile = db.scalar(
        select(PracticeProfile).where(PracticeProfile.tenant_id == context.tenant_id)
    )
    practice = (
        profile.practice_name
        if profile
        else db.scalars(select(Tenant.name).where(Tenant.id == context.tenant_id)).one()
    )
    visits = db.scalars(
        select(Visit)
        .where(Visit.patient_id == patient.id, Visit.tenant_id == context.tenant_id)
        .order_by(Visit.scheduled_start_at)
    )
    appointments = [appointment(v) for v in visits]
    return Home(
        pending_materials=PendingMaterials(forms=pending_forms(context, db)),
        patient_id=patient.id,
        patient_name=patient.preferred_name or patient.full_name,
        practice_name=practice,
        service_modality=checked_mode(profile.service_modality if profile else "online"),
        timezone=patient_timezone(db, context.tenant_id, patient.id),
        sessions=appointments,
        notifications=project_notices(context, db, appointments),
        push_enabled=bool(db.scalar(select(User.push_enabled).where(User.id == context.user_id))),
    )


@router.post("/sessions/{session_id}/actions")
def change(
    session_id: UUID, payload: PatientSessionAction, key: Key, context: Self, db: DB
) -> Appointment:
    # Serialize retries across appointments for this patient. Recheck the active link
    # under lock before claiming a key or reading a private reply.
    patient_id = db.scalar(
        select(Patient.id)
        .where(
            Patient.id == context.patient_id,
            Patient.tenant_id == context.tenant_id,
            Patient.archived_at.is_(None),
        )
        # FOR NO KEY UPDATE allows the professional's simultaneous audit inserts
        # to take their FK locks while still serializing patient operations.
        .with_for_update(key_share=True)
    )
    if patient_id is None:
        raise HTTPException(404, "Paciente não encontrado.")
    visit = db.scalar(
        select(Visit)
        .where(
            Visit.id == session_id,
            Visit.patient_id == patient_id,
            Visit.tenant_id == context.tenant_id,
        )
        .with_for_update()
        .execution_options(populate_existing=True)
    )
    if visit is None:
        raise HTTPException(404, "Consulta não encontrada.")
    operation = f"portal:{context.user_id}"
    fingerprint = sha256(f"{session_id}|{payload.model_dump_json()}".encode()).hexdigest()
    previous = db.scalar(
        select(AssignmentIdempotencyKey).where(
            AssignmentIdempotencyKey.tenant_id == context.tenant_id,
            AssignmentIdempotencyKey.operation == operation,
            AssignmentIdempotencyKey.idempotency_key == str(key),
        )
    )
    if previous:
        if previous.request_fingerprint != fingerprint:
            raise HTTPException(409, "Identificador já utilizado para outra operação.")
        if visit.rescheduled_at and previous.created_at < visit.rescheduled_at:
            raise HTTPException(409, "O horário foi alterado. Atualize a agenda.")
        return appointment(visit)
    try:
        event = session_service.reply_to_session(db, visit=visit, payload=payload)
    except SessionServiceError as exc:
        raise HTTPException(exc.status_code, exc.detail) from exc
    db.add(
        AssignmentIdempotencyKey(
            tenant_id=context.tenant_id,
            created_by_user_id=context.user_id,
            operation=operation,
            idempotency_key=str(key),
            request_fingerprint=fingerprint,
            resource_type="session",
            resource_id=visit.id,
        )
    )
    notification_service.record_domain_notification(
        db,
        tenant_id=context.tenant_id,
        patient_id=visit.patient_id,
        event_type=event,
        title={
            "session_confirmed_by_patient": "Consulta confirmada",
            "session_declined_by_patient": "Recusa registrada",
            "session_observation_added": "Observação recebida",
            "session_absence_justified": "Justificativa de falta recebida",
        }[event],
        body="Você tem uma atualização no Cori.",
        metadata={"session_id": str(visit.id)},
    )
    return appointment(visit)


@router.put("/preferences")
def preferences(payload: Communication, context: Self, db: DB) -> Communication:
    db.execute(
        update(User).where(User.id == context.user_id).values(push_enabled=payload.push_enabled)
    )
    if not payload.push_enabled:
        db.execute(
            update(AuthRefreshToken)
            .where(AuthRefreshToken.user_id == context.user_id)
            .values(device_token=None, device_platform=None, web_push_subscription=None)
        )
    return payload


@router.put("/devices")
def device(payload: Device, context: Self, db: DB) -> dict[str, bool]:
    if not db.scalar(select(User.push_enabled).where(User.id == context.user_id).with_for_update()):
        raise HTTPException(409, "Notificações desativadas.")
    db.execute(
        update(AuthRefreshToken)
        .where(AuthRefreshToken.device_token == payload.token)
        .values(device_token=None, device_platform=None)
    )
    row = db.scalar(
        select(AuthRefreshToken)
        .where(
            AuthRefreshToken.id == context.session_id,
            AuthRefreshToken.user_id == context.user_id,
            AuthRefreshToken.revoked_at.is_(None),
        )
        .with_for_update()
    )
    if not row:
        raise HTTPException(401, "Sessão encerrada.")
    row.device_platform = payload.platform
    row.device_token = payload.token
    return {"success": True}


@router.post("/notifications/{notice_id}/open")
def open_notice(notice_id: UUID, context: Self, db: DB) -> dict[str, bool]:
    row = db.scalar(inbox(context).where(NotificationDelivery.id == notice_id).with_for_update())
    if not row:
        raise HTTPException(404, "Notificação não encontrada.")
    if row.opened_at is None:
        row.opened_at = datetime.now(UTC)
        if row.status != "action_taken":
            row.status = "opened"
        enqueue_realtime(db, row)
        append_timeline_event(
            db,
            tenant_id=context.tenant_id,
            patient_id=context.patient_id,
            actor_type="patient",
            actor_id=context.patient_id,
            event_type="notification_opened",
            notification_delivery_id=row.id,
        )
    return {"success": True}


@router.post("/privacy")
def privacy(payload: RequestKind, context: Self, db: DB) -> dict[str, bool]:
    append_timeline_event(
        db,
        tenant_id=context.tenant_id,
        patient_id=context.patient_id,
        actor_type="patient",
        actor_id=context.patient_id,
        event_type="privacy_requested",
        payload={"kind": payload.kind},
    )
    return {"success": True}
