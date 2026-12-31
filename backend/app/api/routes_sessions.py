from datetime import date, datetime
from typing import cast
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, HTTPException, Query
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.dependencies import AuthContext, get_auth_context, get_db, get_tenant_db
from app.core.link_code import LinkHeader, resolve_link
from app.models import Session as ClinicalSession
from app.models import TimelineEvent
from app.schemas.session import (
    AgendaView,
    SessionActionRequest,
    SessionAgendaItemResponse,
    SessionCreateRequest,
    SessionCreateResponse,
    SessionDetailResponse,
    SessionLocationMode,
    SessionPublicConfirmResponse,
    SessionPublicItem,
    SessionPublicListResponse,
    SessionReminderRunResponse,
    SessionStatus,
)
from app.schemas.triage import TimelineEventResponse
from app.services.notification_service import notification_service
from app.services.session_service import SessionServiceError, session_service

router = APIRouter(tags=["sessions"])


def _public_item(visit: ClinicalSession) -> SessionPublicItem:
    return SessionPublicItem(
        id=str(visit.id),
        updated_at=visit.updated_at,
        patient_id=str(visit.patient_id),
        patient_name=visit.patient.full_name if visit.patient else "Paciente",
        psychologist_id=str(visit.psychologist_id),
        status=cast(SessionStatus, visit.status),
        location_mode=cast(SessionLocationMode, visit.location_mode),
        scheduled_start_at=visit.scheduled_start_at,
        scheduled_end_at=visit.scheduled_end_at,
        confirmation_token_expires_at=visit.confirmation_token_expires_at,
    )


def _to_agenda_item(visit: ClinicalSession) -> SessionAgendaItemResponse:
    return SessionAgendaItemResponse(
        **_public_item(visit).model_dump(),
        patient_response=visit.patient_response,
        patient_responded_at=visit.patient_responded_at,
        has_patient_observation=bool(visit.patient_observation),
        absence_justified_at=visit.absence_justified_at,
    )


def _to_detail(visit: ClinicalSession) -> SessionDetailResponse:
    return SessionDetailResponse(
        **_to_agenda_item(visit).model_dump(),
        tenant_id=str(visit.tenant_id),
        patient_observation=visit.patient_observation,
        absence_justification=visit.absence_justification,
        meeting_link=visit.meeting_link,
        notes=visit.notes,
        cancellation_reason=visit.cancellation_reason,
        canceled_at=visit.canceled_at,
        confirmed_at=visit.confirmed_at,
        confirmed_by=visit.confirmed_by,
        rescheduled_at=visit.rescheduled_at,
        created_at=visit.created_at,
    )


def _to_timeline_event(event: TimelineEvent) -> TimelineEventResponse:
    return TimelineEventResponse(
        id=str(event.id),
        intake_id=str(event.intake_id) if event.intake_id is not None else None,
        patient_id=str(event.patient_id) if event.patient_id is not None else None,
        event_type=event.event_type,
        actor_type=event.actor_type,
        actor_id=str(event.actor_id) if event.actor_id is not None else None,
        payload=event.payload,
        created_at=event.created_at,
    )


@router.post("/sessions", response_model=SessionCreateResponse)
def create_session(
    payload: SessionCreateRequest,
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_tenant_db),
) -> SessionCreateResponse:
    try:
        created = session_service.create_session(
            db,
            tenant_id=context.tenant_id,
            actor_user_id=context.user_id,
            payload=payload,
            patient_sessions_base_url=settings.patient_sessions_base_url,
        )
    except SessionServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    notification_service.record_domain_notification(
        db,
        tenant_id=context.tenant_id,
        patient_id=created.session.patient_id,
        event_type="session_created",
        title="Nova consulta para confirmar",
        body="Você tem uma atualização no Cori.",
        metadata={"session_id": str(created.session.id)},
    )

    detail = _to_detail(created.session)
    return SessionCreateResponse(
        **detail.model_dump(),
        confirmation_token=created.confirmation_token,
        confirmation_link=created.confirmation_link,
    )


@router.get("/agenda", response_model=list[SessionAgendaItemResponse])
def list_agenda(
    view: AgendaView = Query(default="week"),
    reference_date: date | None = Query(default=None),
    timezone: str = Query(default="UTC", min_length=1, max_length=100),
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_tenant_db),
) -> list[SessionAgendaItemResponse]:
    try:
        tz = ZoneInfo(timezone)
    except (ZoneInfoNotFoundError, ValueError) as exc:
        raise HTTPException(status_code=422, detail="Fuso horário inválido.") from exc
    sessions = session_service.list_agenda(
        db,
        tenant_id=context.tenant_id,
        actor_user_id=context.user_id,
        view=view,
        reference_date=reference_date or datetime.now(tz).date(),
        tz=tz,
    )
    return [_to_agenda_item(item) for item in sessions]


@router.get("/sessions/{session_id}", response_model=SessionDetailResponse)
def get_session_detail(
    session_id: UUID,
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_tenant_db),
) -> SessionDetailResponse:
    clinical_session = session_service.get_session_for_tenant(
        db,
        tenant_id=context.tenant_id,
        session_id=session_id,
        actor_user_id=context.user_id,
    )
    if clinical_session is None:
        raise HTTPException(status_code=404, detail="Sessao nao encontrada.")
    return _to_detail(clinical_session)


@router.post("/sessions/{session_id}/actions", response_model=SessionDetailResponse)
def apply_session_action(
    session_id: UUID,
    payload: SessionActionRequest,
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_tenant_db),
) -> SessionDetailResponse:
    try:
        clinical_session = session_service.apply_action(
            db,
            tenant_id=context.tenant_id,
            actor_user_id=context.user_id,
            session_id=session_id,
            payload=payload,
        )
    except SessionServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    notification_service.record_domain_notification(
        db,
        tenant_id=context.tenant_id,
        patient_id=clinical_session.patient_id,
        event_type=f"session_{payload.action}",
        title={
            "confirm": "Consulta confirmada",
            "reschedule": "Novo horário para confirmar",
            "cancel": "Consulta cancelada",
            "no_show": "Falta registrada",
            "complete": "Consulta realizada",
        }[payload.action],
        body="Você tem uma atualização no Cori.",
        metadata={"session_id": str(clinical_session.id), "status": clinical_session.status},
    )
    return _to_detail(clinical_session)


@router.get("/sessions/{session_id}/timeline-events", response_model=list[TimelineEventResponse])
def list_session_timeline_events(
    session_id: UUID,
    limit: int = Query(default=200, ge=1, le=500),
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_tenant_db),
) -> list[TimelineEventResponse]:
    clinical_session = session_service.get_session_for_tenant(
        db,
        tenant_id=context.tenant_id,
        session_id=session_id,
        actor_user_id=context.user_id,
    )
    if clinical_session is None:
        raise HTTPException(status_code=404, detail="Sessao nao encontrada.")

    events = session_service.list_session_timeline_events(
        db,
        tenant_id=context.tenant_id,
        session_id=session_id,
        limit=limit,
    )
    return [_to_timeline_event(event) for event in events]


@router.get(
    "/session-links/{confirmation_token}/sessions",
    response_model=SessionPublicListResponse,
)
def public_list_sessions(
    confirmation_token: str,
    db: Session = Depends(get_db),
    link_code: LinkHeader = None,
) -> SessionPublicListResponse:
    try:
        patient, sessions = session_service.list_public_sessions_by_token(
            db,
            confirmation_token=resolve_link(confirmation_token, link_code),
        )
    except SessionServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    return SessionPublicListResponse(
        patient_id=str(patient.id),
        patient_name=patient.full_name,
        sessions=[_public_item(item) for item in sessions],
    )


@router.post(
    "/session-links/{confirmation_token}/sessions/{session_id}/confirm",
    response_model=SessionPublicConfirmResponse,
)
def public_confirm_session(
    confirmation_token: str,
    session_id: UUID,
    db: Session = Depends(get_db),
    link_code: LinkHeader = None,
) -> SessionPublicConfirmResponse:
    try:
        clinical_session, changed = session_service.confirm_public_session(
            db,
            confirmation_token=resolve_link(confirmation_token, link_code),
            session_id=session_id,
        )
    except SessionServiceError as exc:
        raise HTTPException(status_code=exc.status_code, detail=exc.detail) from exc

    if changed:
        notification_service.record_domain_notification(
            db,
            tenant_id=clinical_session.tenant_id,
            patient_id=clinical_session.patient_id,
            event_type="session_confirmed_by_patient",
            title="Paciente confirmou presenca",
            body="Você tem uma atualização no Cori.",
            metadata={"session_id": str(clinical_session.id)},
        )
    return SessionPublicConfirmResponse(
        session_id=str(clinical_session.id),
        status=cast(SessionStatus, clinical_session.status),
        confirmed_at=clinical_session.confirmed_at,
    )


@router.post("/scheduler/session-reminders/run", response_model=SessionReminderRunResponse)
def run_session_reminders(
    context: AuthContext = Depends(get_auth_context),
    db: Session = Depends(get_tenant_db),
) -> SessionReminderRunResponse:
    result = session_service.run_due_reminders_job(
        db,
        tenant_id=context.tenant_id,
    )
    for notification in result.notifications:
        notification_service.record_domain_notification(
            db,
            tenant_id=notification.tenant_id,
            patient_id=notification.patient_id,
            event_type=notification.event_type,
            title=notification.title,
            body=notification.body,
            metadata={"session_id": str(notification.session_id)},
        )
    return SessionReminderRunResponse(
        processed=result.processed,
        sent=result.sent,
        failed=result.failed,
    )
