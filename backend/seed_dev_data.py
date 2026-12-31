"""Deterministic local fixtures. Do not reuse real contacts, credentials or external channels."""

import os
from datetime import UTC, datetime, timedelta
from urllib.parse import urlsplit
from zoneinfo import ZoneInfo

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.core.security import hash_password
from app.models import Patient, PracticeProfile, Psychologist, Tenant, User
from app.schemas.form import (
    ClinicalFormCreateRequest,
    ClinicalFormPsychologistActionRequest,
    FormQuestionRequest,
    FormSectionRequest,
)
from app.schemas.session import SessionActionRequest, SessionCreateRequest
from app.services.availability import Availability, Block
from app.services.form_service import form_service
from app.services.notification_service import notification_service
from app.services.session_service import session_service
from app.services.timeline_service import append_timeline_event


def appointments(
    db: Session, tenant: Tenant, provider: Psychologist, persons: list[Patient]
) -> None:
    zone = ZoneInfo("America/Sao_Paulo")
    today = datetime.now(zone).replace(hour=9, minute=0, second=0, microsecond=0)
    blocked = today + timedelta(days=2)
    provider.availability = Availability(
        enabled=True,
        weekdays=list(range(1, 8)),
        blocks=[Block(start_at=blocked, end_at=blocked + timedelta(hours=2))],
    ).model_dump(mode="json")
    db.add(
        PracticeProfile(
            tenant_id=tenant.id,
            practice_name=tenant.name,
            clinical_approach="Exemplo sintético",
            service_modality="online",
            session_price_cents=18000,
            late_cancellation_window_hours=24,
            late_cancellation_fee_percent=0,
            no_show_fee_percent=0,
            notification_email_enabled=False,
            notification_whatsapp_enabled=False,
            notification_push_enabled=False,
            session_reminder_hours_before=[24, 2],
            default_triage_mode="standard",
            onboarding_completed=True,
        )
    )
    db.flush()
    for i, (days, hour, action) in enumerate(
        [
            (-4, 10, "complete"),
            (-1, 14, "no_show"),
            (0, 9, "confirm"),
            (0, 13, None),
            (0, 16, "cancel"),
            (1, 9, "reschedule"),
            (1, 14, "confirm"),
            (3, 11, None),
        ]
    ):
        start = (today + timedelta(days=days)).replace(hour=hour).astimezone(UTC)
        end = start + timedelta(minutes=50)
        patient = persons[0] if i in (1, 5, 6) else persons[i % len(persons)]
        visit = session_service.create_session(
            db,
            tenant_id=tenant.id,
            actor_user_id=provider.user_id,
            payload=SessionCreateRequest(
                patient_id=str(patient.id), scheduled_start_at=start, scheduled_end_at=end
            ),
            patient_sessions_base_url=settings.patient_sessions_base_url,
        ).session
        if action:
            change = SessionActionRequest.model_validate(
                {
                    "action": action,
                    "reason": "Exemplo sintético",
                    "scheduled_start_at": start + timedelta(hours=2),
                    "scheduled_end_at": end + timedelta(hours=2),
                }
            )
            session_service.apply_action(
                db,
                tenant_id=tenant.id,
                actor_user_id=provider.user_id,
                session_id=visit.id,
                payload=change,
            )
        visit.amount_cents = 0 if action in {"no_show", "cancel"} else 18000
        if i == 5:
            demo_id = visit.id
        visit.paid = action == "complete"
        if visit.paid:
            append_timeline_event(
                db,
                tenant_id=tenant.id,
                session_id=visit.id,
                actor_type="psychologist",
                actor_id=provider.user_id,
                event_type="payment_updated",
                payload={
                    "paid": True,
                    "amount_cents": visit.amount_cents,
                    "scheduled_start_at": start.isoformat(),
                },
            )
        db.flush()
    notification_service.record_domain_notification(
        db,
        tenant_id=tenant.id,
        patient_id=persons[0].id,
        event_type="session_created",
        entity_type="session",
        entity_id=str(demo_id),
        title="Novo horário para confirmar",
        body="Confira sua agenda no Cori.",
    )


def materials(db: Session, provider: Psychologist, patient: Patient) -> None:
    """Assign directly, without a public link or delivery."""
    created = form_service.create_form(
        db,
        tenant_id=provider.tenant_id,
        actor_user_id=provider.user_id,
        patient_forms_base_url=None,
        payload=ClinicalFormCreateRequest(
            patient_id=str(patient.id),
            title="Como foi seu dia?",
            sections=[
                FormSectionRequest(
                    title="Check-in diário",
                    questions=[
                        FormQuestionRequest(
                            question_id="q1",
                            label="Como você se sente hoje?",
                            field_type="scale",
                            scale_min=1,
                            scale_max=5,
                        ),
                        FormQuestionRequest(
                            question_id="q2",
                            label="Descreva seu dia em uma frase.",
                            field_type="short_text",
                        ),
                    ],
                )
            ],
        ),
    )
    form_service.apply_psychologist_action(
        db,
        tenant_id=provider.tenant_id,
        actor_user_id=provider.user_id,
        form_id=created.form.id,
        payload=ClinicalFormPsychologistActionRequest(action="send"),
    )


def seed_data() -> None:
    if settings.app_env not in {"development", "test", "local"} or urlsplit(
        settings.database_url
    ).hostname not in {"localhost", "127.0.0.1", "::1"}:
        raise RuntimeError("Seed reservado ao PostgreSQL local de desenvolvimento ou teste.")
    password = os.environ.get("CORI_SEED_PASSWORD", "")
    if not 12 <= len(password) <= 128:
        raise ValueError("Defina CORI_SEED_PASSWORD local de teste, 12 a 128 caracteres.")
    with SessionLocal() as db, db.begin():
        db.execute(text("SET LOCAL ROLE cori_app"))
        for key in ("aurora", "boreal"):
            label = "Consultório de teste " + key.title()
            if db.scalar(select(Tenant.id).where(Tenant.name == label)):
                continue
            tenant = Tenant(name=label)
            db.add(tenant)
            db.flush()
            db.execute(
                text("SELECT set_config('app.current_tenant_id',:tenant,true)"),
                {"tenant": str(tenant.id)},
            )
            user = User(
                tenant_id=tenant.id,
                email=f"dr.{key}@example.test",
                full_name="Profissional " + key.title(),
                password_hash=hash_password(password),
            )
            db.add(user)
            db.flush()
            provider = Psychologist(
                tenant_id=tenant.id, user_id=user.id, display_name=user.full_name
            )
            db.add(provider)
            if key == "boreal":
                continue
            people = []
            for index in range(1, 5):
                person = Patient(
                    tenant_id=tenant.id,
                    full_name=f"Paciente de teste {index}",
                    email=f"paciente{index}@example.test",
                )
                db.add(person)
                db.flush()
                append_timeline_event(
                    db,
                    tenant_id=tenant.id,
                    patient_id=person.id,
                    actor_type="psychologist",
                    actor_id=user.id,
                    event_type="patient_profile_created",
                    payload={"profile_source": "manual"},
                )
                people.append(person)
                if index <= 2:
                    db.add(
                        User(
                            tenant_id=tenant.id,
                            email=person.email,
                            full_name=person.full_name,
                            patient_id=person.id,
                            password_hash=hash_password(password),
                        )
                    )
            db.flush()
            appointments(db, tenant, provider, people)
            materials(db, provider, people[0])


if __name__ == "__main__":
    seed_data()
    print("Base sintética local pronta. Nenhum contato externo.")
