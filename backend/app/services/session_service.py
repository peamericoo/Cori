import hashlib
import secrets
from dataclasses import dataclass
from datetime import UTC, date, datetime, time, timedelta, tzinfo
from uuid import UUID

from fastapi import status
from sqlalchemy import Select, delete, select, text
from sqlalchemy.exc import IntegrityError
from sqlalchemy.orm import Session as DBSession
from sqlalchemy.orm import aliased, joinedload

from app.models import (
    Patient,
    PracticeProfile,
    Psychologist,
    SessionReminder,
    TimelineEvent,
)
from app.models import (
    Session as ClinicalSession,
)
from app.schemas.session import (
    AgendaView,
    PatientSessionAction,
    SessionActionRequest,
    SessionCreateRequest,
)
from app.services.availability import check_availability
from app.services.patient_link_scope import bind_active_patient
from app.services.timeline_service import append_timeline_event

DEFAULT_REMINDER_HOURS = [24, 2]
TERMINAL_STATUSES = {"canceled", "completed", "no_show"}


class SessionServiceError(Exception):
    def __init__(self, *, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


@dataclass(frozen=True)
class SessionCreationResult:
    session: ClinicalSession
    confirmation_token: str
    confirmation_link: str


@dataclass(frozen=True)
class ReminderRealtimeNotification:
    reminder_id: UUID
    tenant_id: UUID
    patient_id: UUID
    session_id: UUID
    event_type: str
    title: str
    body: str


@dataclass(frozen=True)
class ReminderRunResult:
    processed: int
    sent: int
    failed: int
    notifications: list[ReminderRealtimeNotification]


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _clean_optional(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned if cleaned else None


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _set_rls_bypass(db: DBSession) -> None:
    db.execute(text("SELECT set_config('app.rls_bypass', 'on', true)"))


def _normalize_session_window(start: datetime, end: datetime) -> tuple[datetime, datetime]:
    if start.tzinfo is None or end.tzinfo is None:
        raise SessionServiceError(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Horario de sessao deve incluir timezone.",
        )
    if end <= start:
        raise SessionServiceError(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Horario final deve ser maior que o horario inicial.",
        )
    return start.astimezone(UTC), end.astimezone(UTC)


def _range_from_view(
    view: AgendaView,
    reference_date: date,
    tz: tzinfo = UTC,
) -> tuple[datetime, datetime]:
    if view == "day":
        start_date = reference_date
        end_date = reference_date + timedelta(days=1)
    elif view == "week":
        start_date = reference_date - timedelta(days=reference_date.weekday())
        end_date = start_date + timedelta(days=7)
    else:
        start_date = reference_date.replace(day=1)
        if start_date.month == 12:
            end_date = date(start_date.year + 1, 1, 1)
        else:
            end_date = date(start_date.year, start_date.month + 1, 1)

    start_at = datetime.combine(start_date, time.min, tzinfo=tz).astimezone(UTC)
    end_at = datetime.combine(end_date, time.min, tzinfo=tz).astimezone(UTC)
    return start_at, end_at


def _resolve_reminder_hours(db: DBSession, *, tenant_id: UUID) -> list[int]:
    profile = db.scalar(select(PracticeProfile).where(PracticeProfile.tenant_id == tenant_id))
    if profile is None or len(profile.session_reminder_hours_before) == 0:
        return DEFAULT_REMINDER_HOURS
    return sorted(set(int(value) for value in profile.session_reminder_hours_before), reverse=True)


def _flush_appointment(db: DBSession) -> None:
    # The exclusion constraint arbitrates concurrent writes even across API instances.
    try:
        db.flush()
    except IntegrityError as exc:
        constraint = getattr(getattr(exc.orig, "diag", None), "constraint_name", None)
        if constraint != "sessions_professional_no_overlap":
            raise
        raise SessionServiceError(
            status_code=status.HTTP_409_CONFLICT,
            detail="A profissional já possui uma consulta neste intervalo.",
        ) from exc


class SessionService:
    def get_psychologist_for_user(
        self,
        db: DBSession,
        *,
        tenant_id: UUID,
        user_id: UUID,
    ) -> Psychologist:
        psychologist = db.scalar(
            select(Psychologist).where(
                Psychologist.tenant_id == tenant_id,
                Psychologist.user_id == user_id,
            )
        )
        if psychologist is None:
            raise SessionServiceError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Psicologo nao encontrado para o usuario autenticado.",
            )
        return psychologist

    def _get_patient_for_tenant(
        self,
        db: DBSession,
        *,
        tenant_id: UUID,
        patient_id: UUID,
    ) -> Patient:
        patient = db.scalar(
            select(Patient).where(
                Patient.tenant_id == tenant_id,
                Patient.id == patient_id,
                Patient.archived_at.is_(None),
            )
        )
        if patient is None:
            raise SessionServiceError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Paciente nao encontrado para criar sessao.",
            )
        return patient

    def get_session_for_tenant(
        self,
        db: DBSession,
        *,
        tenant_id: UUID,
        session_id: UUID,
        actor_user_id: UUID,
    ) -> ClinicalSession | None:
        return db.scalar(
            select(ClinicalSession).where(
                ClinicalSession.tenant_id == tenant_id,
                ClinicalSession.id == session_id,
                ClinicalSession.psychologist.has(Psychologist.user_id == actor_user_id),
            )
        )

    def create_session(
        self,
        db: DBSession,
        *,
        tenant_id: UUID,
        actor_user_id: UUID,
        payload: SessionCreateRequest,
        patient_sessions_base_url: str,
    ) -> SessionCreationResult:
        try:
            patient_uuid = UUID(payload.patient_id)
        except ValueError as exc:
            raise SessionServiceError(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="patient_id invalido.",
            ) from exc

        start_at, end_at = _normalize_session_window(
            payload.scheduled_start_at,
            payload.scheduled_end_at,
        )
        patient = self._get_patient_for_tenant(db, tenant_id=tenant_id, patient_id=patient_uuid)
        psychologist = self.get_psychologist_for_user(
            db,
            tenant_id=tenant_id,
            user_id=actor_user_id,
        )

        check_availability(db, tenant_id, start_at, end_at, psychologist_id=psychologist.id)
        confirmation_token = secrets.token_urlsafe(32)
        confirmation_expires = max(end_at + timedelta(days=30), _utcnow() + timedelta(days=2))

        clinical_session = ClinicalSession(
            tenant_id=tenant_id,
            patient_id=patient.id,
            psychologist_id=psychologist.id,
            created_by_user_id=actor_user_id,
            updated_by_user_id=actor_user_id,
            scheduled_start_at=start_at,
            scheduled_end_at=end_at,
            status="scheduled",
            location_mode=payload.location_mode,
            meeting_link=_clean_optional(payload.meeting_link),
            notes=_clean_optional(payload.notes),
            confirmation_token_hash=_hash_token(confirmation_token),
            confirmation_token_expires_at=confirmation_expires,
        )
        db.add(clinical_session)
        _flush_appointment(db)

        append_timeline_event(
            db,
            tenant_id=tenant_id,
            patient_id=patient.id,
            session_id=clinical_session.id,
            actor_type="psychologist",
            actor_id=actor_user_id,
            event_type="session_created",
            payload={
                "scheduled_start_at": start_at.isoformat(),
                "scheduled_end_at": end_at.isoformat(),
                "location_mode": clinical_session.location_mode,
            },
        )

        self.schedule_reminders_for_session(db, session=clinical_session)
        confirmation_link = f"{patient_sessions_base_url.rstrip('/')}#token={confirmation_token}"
        return SessionCreationResult(
            session=clinical_session,
            confirmation_token=confirmation_token,
            confirmation_link=confirmation_link,
        )

    def list_agenda(
        self,
        db: DBSession,
        *,
        tenant_id: UUID,
        actor_user_id: UUID,
        view: AgendaView,
        reference_date: date,
        tz: tzinfo = UTC,
    ) -> list[ClinicalSession]:
        start_at, end_at = _range_from_view(view, reference_date, tz)
        query: Select[tuple[ClinicalSession]] = select(ClinicalSession).where(
            ClinicalSession.tenant_id == tenant_id,
            ClinicalSession.psychologist.has(Psychologist.user_id == actor_user_id),
            ClinicalSession.scheduled_start_at >= start_at,
            ClinicalSession.scheduled_start_at < end_at,
        )
        query = query.options(joinedload(ClinicalSession.patient).load_only(Patient.full_name))
        query = query.order_by(ClinicalSession.scheduled_start_at.asc())
        return list(db.scalars(query).all())

    def apply_action(
        self,
        db: DBSession,
        *,
        tenant_id: UUID,
        actor_user_id: UUID,
        session_id: UUID,
        payload: SessionActionRequest,
    ) -> ClinicalSession:
        query = select(ClinicalSession).where(
            ClinicalSession.tenant_id == tenant_id,
            ClinicalSession.id == session_id,
        )
        query = query.where(ClinicalSession.psychologist.has(Psychologist.user_id == actor_user_id))
        if payload.action == "reschedule":
            if payload.scheduled_start_at is None or payload.scheduled_end_at is None:
                raise SessionServiceError(
                    status_code=422, detail="Remarcação exige novo horário de início e fim."
                )
            start_at, end_at = _normalize_session_window(
                payload.scheduled_start_at, payload.scheduled_end_at
            )
            provider_id = db.scalar(query.with_only_columns(ClinicalSession.psychologist_id))
            if provider_id is None:
                raise SessionServiceError(status_code=404, detail="Sessão não encontrada.")
            # All booking paths lock the professional before the appointment.
            check_availability(
                db,
                tenant_id,
                start_at,
                end_at,
                psychologist_id=provider_id,
                exclude_id=session_id,
            )
        clinical_session = db.scalar(
            query.with_for_update().execution_options(populate_existing=True)
        )
        if clinical_session is None:
            raise SessionServiceError(status_code=404, detail="Sessão não encontrada.")
        if (
            payload.expected_updated_at is not None
            and payload.expected_updated_at != clinical_session.updated_at
        ):
            raise SessionServiceError(
                status_code=409, detail="A consulta foi alterada. Atualize a agenda."
            )
        if clinical_session.status in TERMINAL_STATUSES:
            raise SessionServiceError(status_code=409, detail="A consulta já foi encerrada.")

        event_payload: dict[str, object] = {}
        if payload.action == "confirm":
            if clinical_session.patient_response == "declined":
                raise SessionServiceError(
                    status_code=409,
                    detail="O paciente recusou este horário. Reagende ou cancele a consulta.",
                )
            if clinical_session.status == "confirmed":
                raise SessionServiceError(status_code=409, detail="Consulta já confirmada.")
            clinical_session.status = "confirmed"
            clinical_session.confirmed_at = _utcnow()
            clinical_session.confirmed_by = "psychologist"
            event_type = "session_confirmed_by_psychologist"
        elif payload.action == "reschedule":
            if start_at <= _utcnow() or clinical_session.scheduled_start_at <= _utcnow():
                raise SessionServiceError(
                    status_code=409, detail="Reagende apenas consultas futuras."
                )
            old_start_at = clinical_session.scheduled_start_at
            old_end_at = clinical_session.scheduled_end_at
            if old_start_at == start_at and old_end_at == end_at:
                raise SessionServiceError(status_code=409, detail="Horário já reservado.")
            clinical_session.scheduled_start_at = start_at
            clinical_session.scheduled_end_at = end_at
            clinical_session.status = "rescheduled"
            clinical_session.rescheduled_at = _utcnow()
            clinical_session.confirmed_by = None
            clinical_session.confirmed_at = None
            clinical_session.patient_response = None
            clinical_session.patient_responded_at = None
            clinical_session.patient_observation = None
            # Old links refer to the previous proposal, even when the window later repeats.
            clinical_session.confirmation_token_hash = _hash_token(secrets.token_urlsafe(32))
            clinical_session.confirmation_token_expires_at = max(
                end_at + timedelta(days=30), _utcnow() + timedelta(days=2)
            )
            event_type = "session_rescheduled"
            event_payload = {
                "old_start_at": old_start_at.isoformat(),
                "old_end_at": old_end_at.isoformat(),
                "new_start_at": start_at.isoformat(),
                "new_end_at": end_at.isoformat(),
                "reason": _clean_optional(payload.reason),
            }
        elif payload.action == "cancel":
            reason = _clean_optional(payload.reason)
            if reason is None:
                raise SessionServiceError(
                    status_code=422, detail="Cancelamento exige justificativa."
                )
            clinical_session.status = "canceled"
            clinical_session.canceled_at = _utcnow()
            clinical_session.cancellation_reason = reason
            event_type = "session_canceled"
            event_payload = {"reason": reason}
        else:
            if clinical_session.scheduled_start_at > _utcnow():
                raise SessionServiceError(status_code=409, detail="Consulta ainda não iniciada.")
            clinical_session.status = "no_show" if payload.action == "no_show" else "completed"
            event_type = f"session_{clinical_session.status}"

        event_payload["scheduled_start_at"] = clinical_session.scheduled_start_at.isoformat()
        clinical_session.updated_by_user_id = actor_user_id
        _flush_appointment(db)
        append_timeline_event(
            db,
            tenant_id=tenant_id,
            patient_id=clinical_session.patient_id,
            session_id=clinical_session.id,
            actor_type="psychologist",
            actor_id=actor_user_id,
            event_type=event_type,
            payload=event_payload,
        )
        if payload.action != "confirm":
            self.schedule_reminders_for_session(db, session=clinical_session)
        return clinical_session

    def _get_public_anchor_session(
        self,
        db: DBSession,
        *,
        confirmation_token: str,
    ) -> ClinicalSession:
        _set_rls_bypass(db)
        clinical_session = db.scalar(
            select(ClinicalSession).where(
                ClinicalSession.confirmation_token_hash == _hash_token(confirmation_token)
            )
        )
        if clinical_session is None:
            raise SessionServiceError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Link de confirmacao invalido.",
            )
        if clinical_session.confirmation_token_expires_at <= _utcnow():
            raise SessionServiceError(
                status_code=status.HTTP_410_GONE,
                detail="Link de confirmacao expirado.",
            )
        if bind_active_patient(db, clinical_session.tenant_id, clinical_session.patient_id) is None:
            raise SessionServiceError(status_code=404, detail="Link inválido.")
        return clinical_session

    def list_public_sessions_by_token(
        self,
        db: DBSession,
        *,
        confirmation_token: str,
    ) -> tuple[Patient, list[ClinicalSession]]:
        anchor = self._get_public_anchor_session(db, confirmation_token=confirmation_token)
        patient = db.scalar(
            select(Patient).where(
                Patient.id == anchor.patient_id,
                Patient.tenant_id == anchor.tenant_id,
            )
        )
        if patient is None:
            raise SessionServiceError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Paciente da sessao nao encontrado.",
            )

        if (
            anchor.status in TERMINAL_STATUSES
            or anchor.patient_response == "declined"
            or anchor.scheduled_start_at <= _utcnow()
        ):
            return patient, []
        return patient, [anchor]

    def reply_to_session(
        self,
        db: DBSession,
        *,
        visit: ClinicalSession,
        payload: PatientSessionAction,
    ) -> str:
        """Apply one reply under a visit lock. Only the account endpoint accepts private text."""
        now = _utcnow()
        if payload.expected_updated_at != visit.updated_at:
            raise SessionServiceError(
                status_code=409, detail="A consulta mudou. Atualize a agenda."
            )
        if payload.action in {"observe", "justify_absence"} and not payload.text:
            raise SessionServiceError(status_code=422, detail="Escreva uma mensagem.")
        if payload.action == "justify_absence":
            if (
                visit.status not in {"scheduled", "rescheduled", "confirmed", "no_show"}
                or visit.scheduled_end_at > now
                or visit.absence_justified_at is not None
            ):
                raise SessionServiceError(
                    status_code=409, detail="Não é possível justificar esta consulta."
                )
            visit.absence_justification = payload.text
            visit.absence_justified_at = now
            event_type = "session_absence_justified"
        else:
            if visit.status in TERMINAL_STATUSES or visit.scheduled_start_at <= now:
                raise SessionServiceError(status_code=409, detail="Prazo para resposta encerrado.")
            if payload.action == "observe":
                event_type = "session_observation_added"
            else:
                if visit.patient_response is not None or visit.status not in {
                    "scheduled",
                    "rescheduled",
                }:
                    raise SessionServiceError(
                        status_code=409, detail="Esta proposta já foi respondida."
                    )
                visit.patient_responded_at = now
                if payload.action == "confirm":
                    visit.patient_response = "confirmed"
                    visit.status = "confirmed"
                    visit.confirmed_at = now
                    visit.confirmed_by = "patient"
                    event_type = "session_confirmed_by_patient"
                else:
                    # A refusal never changes the reserved window or its lifecycle state.
                    visit.patient_response = "declined"
                    event_type = "session_declined_by_patient"
                    db.execute(
                        delete(SessionReminder).where(
                            SessionReminder.session_id == visit.id,
                            SessionReminder.status == "queued",
                        )
                    )
            if payload.text:
                visit.patient_observation = "\n".join(
                    filter(None, [visit.patient_observation, payload.text])
                )
        visit.updated_by_user_id = None
        _flush_appointment(db)
        append_timeline_event(
            db,
            tenant_id=visit.tenant_id,
            patient_id=visit.patient_id,
            session_id=visit.id,
            actor_type="patient",
            actor_id=visit.patient_id,
            event_type=event_type,
            payload={"scheduled_start_at": visit.scheduled_start_at.isoformat()},
        )
        return event_type

    def confirm_public_session(
        self,
        db: DBSession,
        *,
        confirmation_token: str,
        session_id: UUID,
    ) -> tuple[ClinicalSession, bool]:
        anchor = self._get_public_anchor_session(db, confirmation_token=confirmation_token)
        clinical_session = db.scalar(
            select(ClinicalSession)
            .where(
                ClinicalSession.id == session_id,
                ClinicalSession.id == anchor.id,
                ClinicalSession.confirmation_token_hash == _hash_token(confirmation_token),
                ClinicalSession.tenant_id == anchor.tenant_id,
                ClinicalSession.patient_id == anchor.patient_id,
            )
            .with_for_update()
            .execution_options(populate_existing=True)
        )
        if clinical_session is None:
            raise SessionServiceError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Sessao nao encontrada para este paciente.",
            )
        if (
            clinical_session.status == "confirmed"
            and clinical_session.patient_response == "confirmed"
        ):
            return clinical_session, False
        self.reply_to_session(
            db,
            visit=clinical_session,
            payload=PatientSessionAction(
                action="confirm", expected_updated_at=clinical_session.updated_at
            ),
        )
        return clinical_session, True

    def list_session_timeline_events(
        self,
        db: DBSession,
        *,
        tenant_id: UUID,
        session_id: UUID,
        limit: int = 200,
    ) -> list[TimelineEvent]:
        query: Select[tuple[TimelineEvent]] = select(TimelineEvent).where(
            TimelineEvent.tenant_id == tenant_id,
            TimelineEvent.session_id == session_id,
        )
        query = query.order_by(TimelineEvent.created_at.desc()).limit(max(1, min(limit, 500)))
        return list(db.scalars(query).all())

    def schedule_reminders_for_session(
        self,
        db: DBSession,
        *,
        session: ClinicalSession,
    ) -> list[SessionReminder]:
        reminder_hours = _resolve_reminder_hours(db, tenant_id=session.tenant_id)

        if session.status in TERMINAL_STATUSES:
            db.execute(
                delete(SessionReminder).where(
                    SessionReminder.session_id == session.id,
                    SessionReminder.status == "queued",
                )
            )
            return []

        existing_reminders = list(
            db.scalars(
                select(SessionReminder).where(
                    SessionReminder.session_id == session.id,
                )
            ).all()
        )
        reminder_by_hour = {
            reminder.reminder_hours_before: reminder for reminder in existing_reminders
        }

        tracked_ids: set[UUID] = set()
        changed = False
        created_or_updated: list[SessionReminder] = []
        for hours_before in reminder_hours:
            scheduled_for = session.scheduled_start_at - timedelta(hours=hours_before)
            reminder = reminder_by_hour.get(hours_before)
            if reminder is None:
                reminder = SessionReminder(
                    tenant_id=session.tenant_id,
                    session_id=session.id,
                    patient_id=session.patient_id,
                    reminder_hours_before=hours_before,
                    scheduled_for=scheduled_for,
                    status="queued",
                )
                db.add(reminder)
                db.flush()
                changed = True
            elif reminder.scheduled_for != scheduled_for or reminder.status == "failed":
                changed = True
                reminder.scheduled_for = scheduled_for
                reminder.status = "queued"
                reminder.sent_at = None
                reminder.failure_reason = None
            tracked_ids.add(reminder.id)
            created_or_updated.append(reminder)

        for reminder in existing_reminders:
            if reminder.id in tracked_ids:
                continue
            if reminder.status == "queued":
                db.delete(reminder)

        if changed:
            append_timeline_event(
                db,
                tenant_id=session.tenant_id,
                patient_id=session.patient_id,
                session_id=session.id,
                actor_type="system",
                event_type="session_reminders_scheduled",
                payload={"hours_before": reminder_hours},
            )
        return created_or_updated

    def run_due_reminders_job(
        self,
        db: DBSession,
        *,
        now: datetime | None = None,
        tenant_id: UUID | None = None,
    ) -> ReminderRunResult:
        reference = now or _utcnow()
        # After downtime only the latest elapsed threshold is still useful.
        # Check beyond the current batch, including already processed thresholds.
        newer = aliased(SessionReminder)
        superseded = (
            select(newer.id)
            .where(
                newer.session_id == SessionReminder.session_id,
                newer.scheduled_for > SessionReminder.scheduled_for,
                newer.scheduled_for <= reference,
                newer.status.in_(["queued", "sent"]),
            )
            .exists()
        )
        query = select(SessionReminder, ClinicalSession, superseded).where(
            SessionReminder.status == "queued",
            SessionReminder.scheduled_for <= reference,
        )
        if tenant_id is not None:
            query = query.where(SessionReminder.tenant_id == tenant_id)
        # Lock both rows, so a simultaneous cancellation or reschedule is
        # either observed here or wins and is picked up by a later cycle.
        query = (
            query.join(ClinicalSession, ClinicalSession.id == SessionReminder.session_id)
            .order_by(SessionReminder.scheduled_for, SessionReminder.id)
            .limit(100)
            .with_for_update(skip_locked=True)
        )
        due_reminders = db.execute(query).all()

        processed = 0
        sent = 0
        failed = 0
        notifications: list[ReminderRealtimeNotification] = []

        for reminder, clinical_session, obsolete in due_reminders:
            processed += 1
            if obsolete:
                reminder.status = "failed"
                reminder.failure_reason = "Prazo substituído por um lembrete mais recente."
                failed += 1
                continue
            if (
                clinical_session.status in TERMINAL_STATUSES
                or clinical_session.patient_response == "declined"
                or clinical_session.scheduled_start_at <= reference
            ):
                reminder.status = "failed"
                reminder.failure_reason = "Sessao inativa para envio de lembrete."
                failed += 1
                continue

            reminder.status = "sent"
            reminder.sent_at = reference
            reminder.failure_reason = None
            sent += 1

            append_timeline_event(
                db,
                tenant_id=reminder.tenant_id,
                patient_id=reminder.patient_id,
                session_id=reminder.session_id,
                actor_type="system",
                event_type="session_reminder_sent",
                payload={
                    "reminder_hours_before": reminder.reminder_hours_before,
                    "scheduled_for": reminder.scheduled_for.isoformat(),
                },
            )
            notifications.append(
                ReminderRealtimeNotification(
                    reminder_id=reminder.id,
                    tenant_id=reminder.tenant_id,
                    patient_id=reminder.patient_id,
                    session_id=reminder.session_id,
                    event_type="session_reminder_sent",
                    title="Lembrete de consulta",
                    body="Confira sua próxima consulta no Cori.",
                )
            )

        return ReminderRunResult(
            processed=processed,
            sent=sent,
            failed=failed,
            notifications=notifications,
        )


session_service = SessionService()
