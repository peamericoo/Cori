from __future__ import annotations

from uuid import UUID

from sqlalchemy import text
from sqlalchemy.orm import Session

from app.services.form_service import form_service
from app.services.notification_service import notification_service
from app.services.session_service import session_service
from app.worker.job_queue import JobEnvelope

JOB_SESSION_REMINDERS = "scheduler.session_reminders"
JOB_FORMS_DISPATCH = "scheduler.forms_dispatch"


def _parse_optional_tenant_id(payload: dict[str, object]) -> UUID | None:
    tenant_raw = payload.get("tenant_id")
    if tenant_raw is None:
        return None
    return UUID(str(tenant_raw))


def handle_job(*, db: Session, job: JobEnvelope) -> dict[str, object]:
    db.execute(text("SET LOCAL ROLE cori_app"))
    db.execute(text("SELECT set_config('app.rls_bypass', 'on', true)"))

    payload = job.payload
    tenant_id = _parse_optional_tenant_id(payload)
    if tenant_id is not None:
        db.execute(
            text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"),
            {"tenant_id": str(tenant_id)},
        )

    if job.job_type == JOB_SESSION_REMINDERS:
        reminder_result = session_service.run_due_reminders_job(db, tenant_id=tenant_id)
        for notification in reminder_result.notifications:
            notification_service.record_domain_notification(
                db,
                tenant_id=notification.tenant_id,
                patient_id=notification.patient_id,
                event_type=notification.event_type,
                title=notification.title,
                body=notification.body,
                metadata={
                    "session_id": str(notification.session_id),
                    "reminder_id": str(notification.reminder_id),
                },
            )
        return {
            "processed": reminder_result.processed,
            "sent": reminder_result.sent,
            "failed": reminder_result.failed,
        }

    if job.job_type == JOB_FORMS_DISPATCH:
        forms_dispatch_result = form_service.dispatch_scheduled_forms(db, tenant_id=tenant_id)
        for form in forms_dispatch_result.dispatched_forms:
            notification_service.record_domain_notification(
                db,
                tenant_id=form.tenant_id,
                patient_id=form.patient_id,
                event_type="form_assigned",
                title="Formulario agendado enviado",
                body=f"Formulario '{form.title}' ficou disponivel para resposta.",
                metadata={"form_id": str(form.id), "send_mode": "scheduled"},
            )
        return {
            "processed": forms_dispatch_result.processed,
            "dispatched": forms_dispatch_result.dispatched,
        }

    raise ValueError(f"Tipo de job nao suportado: {job.job_type}")
