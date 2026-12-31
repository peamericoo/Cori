from __future__ import annotations

import argparse
import json
from collections import Counter
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from pathlib import Path
from uuid import UUID

from inject_patients_frontend_load import synthetic_context
from sqlalchemy import select, text
from sqlalchemy.orm import Session
from synthetic_only import check, safe_main

from app.core.database import SessionLocal
from app.models import (
    ClinicalForm,
    Patient,
    Psychologist,
    Tenant,
    User,
)
from app.models import (
    Session as ClinicalSession,
)
from app.schemas.form import (
    ClinicalFormCreateRequest,
    ClinicalFormPatientActionRequest,
    ClinicalFormPsychologistActionRequest,
    FormQuestionRequest,
    FormSectionRequest,
)
from app.schemas.session import SessionActionRequest, SessionCreateRequest, SessionLocationMode
from app.services.form_service import form_service
from app.services.session_service import session_service

DEFAULT_SEED_TAG = "FRONTEND_LOAD_ENTITIES_V1"


@dataclass(frozen=True)
class InjectionContext:
    tenant: Tenant
    actor: User
    psychologist: Psychologist


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(
        description=("Simula sessões e formulários em pacientes de carga.")
    )
    parser.add_argument("--artifact")
    parser.add_argument(
        "--sessions-per-patient",
        type=int,
        default=6,
        help="Quantidade de sessoes por paciente.",
    )
    parser.add_argument(
        "--forms-per-patient",
        type=int,
        default=8,
        help="Quantidade de formularios por paciente.",
    )
    parser.add_argument(
        "--session-value-base-cents",
        type=int,
        default=18000,
        help="Valor base manual por sessao (centavos), usado no texto da nota.",
    )
    parser.add_argument(
        "--session-value-step-cents",
        type=int,
        default=750,
        help="Incremento por sessao para variar os valores manuais (centavos).",
    )
    return parser.parse_args()


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _build_form_sections(
    seed_tag: str, *, patient_index: int, form_index: int
) -> list[FormSectionRequest]:
    tag_suffix = f"{patient_index + 1:02d}-{form_index + 1:02d}"
    return [
        FormSectionRequest(
            section_id=f"emocional_{tag_suffix}",
            title=f"Check-in Emocional {tag_suffix}",
            description=f"[{seed_tag}] Monitoramento de estado emocional.",
            questions=[
                FormQuestionRequest(
                    question_id=f"q_mood_{tag_suffix}",
                    label="Como voce avalia seu humor hoje?",
                    field_type="scale",
                    required=True,
                    scale_min=0,
                    scale_max=10,
                ),
                FormQuestionRequest(
                    question_id=f"q_note_{tag_suffix}",
                    label="Escreva um resumo breve do seu dia.",
                    field_type="long_text",
                    required=True,
                ),
                FormQuestionRequest(
                    question_id=f"q_focus_{tag_suffix}",
                    label="Em qual area quer focar esta semana?",
                    field_type="multiple_choice",
                    required=False,
                    options=["Sono", "Ansiedade", "Rotina", "Relacionamentos"],
                ),
            ],
        ),
        FormSectionRequest(
            section_id=f"habitos_{tag_suffix}",
            title=f"Habitos Recentes {tag_suffix}",
            description="Perguntas complementares para variacao visual.",
            questions=[
                FormQuestionRequest(
                    question_id=f"q_practices_{tag_suffix}",
                    label="Quais praticas realizou desde a ultima sessao?",
                    field_type="checkbox",
                    required=False,
                    options=["Respiracao", "Meditacao", "Jornal", "Caminhada"],
                ),
                FormQuestionRequest(
                    question_id=f"q_registered_at_{tag_suffix}",
                    label="Quando registrou este formulario?",
                    field_type="date_time",
                    required=False,
                ),
            ],
        ),
    ]


def _build_partial_answers(*, patient_index: int, form_index: int) -> dict[str, object]:
    suffix = f"{patient_index + 1:02d}-{form_index + 1:02d}"
    return {
        f"q_note_{suffix}": "Registro parcial de progresso para acompanhamento.",
    }


def _build_complete_answers(*, patient_index: int, form_index: int) -> dict[str, object]:
    suffix = f"{patient_index + 1:02d}-{form_index + 1:02d}"
    return {
        f"q_mood_{suffix}": int((patient_index + form_index) % 11),
        f"q_note_{suffix}": "Registro completo enviado para revisao do psicologo.",
        f"q_focus_{suffix}": "Rotina",
        f"q_practices_{suffix}": ["Respiracao", "Jornal"],
        f"q_registered_at_{suffix}": _utcnow().isoformat(),
    }


def _inject_sessions_for_patient(
    db: Session,
    *,
    patient: Patient,
    patient_index: int,
    context: InjectionContext,
    args: argparse.Namespace,
    seed_tag: str,
) -> list[UUID]:
    created_ids: list[UUID] = []
    now = _utcnow()
    scenarios = [
        "scheduled",
        "confirmed_psychologist",
        "confirmed_patient",
        "rescheduled",
        "canceled",
        "completed",
    ]

    for i in range(args.sessions_per_patient):
        scenario = scenarios[i % len(scenarios)]
        sequence = patient_index * args.sessions_per_patient + i
        offset = timedelta(days=3, hours=2 * sequence)
        start_base = now - offset if scenario == "completed" else now + offset
        end_base = start_base + timedelta(minutes=50)
        session_value_cents = (
            args.session_value_base_cents
            + ((patient_index + i) % 11) * args.session_value_step_cents
        )
        session_value_brl = session_value_cents / 100

        modes: list[SessionLocationMode] = ["online", "presential", "hybrid"]
        payload = SessionCreateRequest(
            patient_id=str(patient.id),
            scheduled_start_at=start_base,
            scheduled_end_at=end_base,
            location_mode=modes[i % 3],
            meeting_link="https://example.invalid/meeting",
            notes=(
                f"[{seed_tag}] Sessao {i + 1:02d} - {scenario} "
                f"para carga visual frontend. "
                f"Valor manual: R$ {session_value_brl:,.2f}".replace(",", "X")
                .replace(".", ",")
                .replace("X", ".")
            ),
        )
        created = session_service.create_session(
            db,
            tenant_id=context.tenant.id,
            actor_user_id=context.actor.id,
            payload=payload,
            patient_sessions_base_url="https://example.invalid/sessions",
        )
        session = created.session
        created_ids.append(session.id)

        if scenario == "confirmed_psychologist":
            session_service.apply_action(
                db,
                tenant_id=context.tenant.id,
                actor_user_id=context.actor.id,
                session_id=session.id,
                payload=SessionActionRequest(action="confirm"),
            )
            continue

        if scenario == "confirmed_patient":
            session_service.confirm_public_session(
                db,
                confirmation_token=created.confirmation_token,
                session_id=session.id,
            )
            continue

        if scenario == "rescheduled":
            session_service.apply_action(
                db,
                tenant_id=context.tenant.id,
                actor_user_id=context.actor.id,
                session_id=session.id,
                payload=SessionActionRequest(
                    action="reschedule",
                    scheduled_start_at=start_base + timedelta(hours=1),
                    scheduled_end_at=end_base + timedelta(hours=1),
                    reason=f"[{seed_tag}] Ajuste de agenda para carga visual.",
                ),
            )
            continue

        if scenario == "canceled":
            session_service.apply_action(
                db,
                tenant_id=context.tenant.id,
                actor_user_id=context.actor.id,
                session_id=session.id,
                payload=SessionActionRequest(
                    action="cancel",
                    reason=f"[{seed_tag}] Cancelamento simulado para variacao de estado.",
                ),
            )
            continue

        if scenario == "completed":
            session_service.apply_action(
                db,
                tenant_id=context.tenant.id,
                actor_user_id=context.actor.id,
                session_id=session.id,
                payload=SessionActionRequest(action="complete"),
            )

    return created_ids


def _inject_forms_for_patient(
    db: Session,
    *,
    patient: Patient,
    patient_index: int,
    context: InjectionContext,
    args: argparse.Namespace,
    seed_tag: str,
) -> list[UUID]:
    created_ids: list[UUID] = []
    now = _utcnow()
    scenarios = [
        "draft",
        "published",
        "scheduled",
        "assigned",
        "opened",
        "partial_saved",
        "submitted",
        "reviewed",
    ]

    for i in range(args.forms_per_patient):
        scenario = scenarios[i % len(scenarios)]
        sections = _build_form_sections(seed_tag, patient_index=patient_index, form_index=i)
        form_payload = ClinicalFormCreateRequest(
            patient_id=str(patient.id),
            title=f"[{seed_tag}] Formulario {patient_index + 1:02d}-{i + 1:02d} ({scenario})",
            subtitle="Formulario de carga visual para front-end",
            header="Resposta clinica simulada para validacao de listas, detalhes e timeline.",
            sections=sections,
        )
        created = form_service.create_form(
            db,
            tenant_id=context.tenant.id,
            actor_user_id=context.actor.id,
            payload=form_payload,
            patient_forms_base_url=None,
        )
        form = created.form
        created_ids.append(form.id)

        if scenario == "draft":
            continue

        form_service.apply_psychologist_action(
            db,
            tenant_id=context.tenant.id,
            actor_user_id=context.actor.id,
            form_id=form.id,
            payload=ClinicalFormPsychologistActionRequest(action="publish"),
        )

        if scenario == "published":
            continue

        if scenario == "scheduled":
            form_service.apply_psychologist_action(
                db,
                tenant_id=context.tenant.id,
                actor_user_id=context.actor.id,
                form_id=form.id,
                payload=ClinicalFormPsychologistActionRequest(
                    action="schedule",
                    scheduled_send_at=now + timedelta(days=3 + (i % 3)),
                ),
            )
            continue

        form_service.apply_psychologist_action(
            db,
            tenant_id=context.tenant.id,
            actor_user_id=context.actor.id,
            form_id=form.id,
            payload=ClinicalFormPsychologistActionRequest(action="send"),
        )

        if scenario == "assigned":
            continue

        if scenario == "opened":
            form_service.apply_patient_action(
                db,
                tenant_id=context.tenant.id,
                patient_id=patient.id,
                actor_id=patient.id,
                form_id=form.id,
                expected_updated_at=form.updated_at,
                payload=ClinicalFormPatientActionRequest(action="open"),
            )
            continue

        if scenario == "partial_saved":
            form_service.apply_patient_action(
                db,
                tenant_id=context.tenant.id,
                patient_id=patient.id,
                actor_id=patient.id,
                form_id=form.id,
                expected_updated_at=form.updated_at,
                payload=ClinicalFormPatientActionRequest(
                    action="partial_save",
                    answers=_build_partial_answers(
                        patient_index=patient_index,
                        form_index=i,
                    ),
                ),
            )
            continue

        form_service.apply_patient_action(
            db,
            tenant_id=context.tenant.id,
            patient_id=patient.id,
            actor_id=patient.id,
            form_id=form.id,
            expected_updated_at=form.updated_at,
            payload=ClinicalFormPatientActionRequest(
                action="submit",
                answers=_build_complete_answers(
                    patient_index=patient_index,
                    form_index=i,
                ),
            ),
        )

        if scenario == "reviewed":
            form_service.apply_psychologist_action(
                db,
                tenant_id=context.tenant.id,
                actor_user_id=context.actor.id,
                form_id=form.id,
                payload=ClinicalFormPsychologistActionRequest(
                    action="review",
                    review_note=f"[{seed_tag}] Revisao automatica de formulario.",
                ),
            )

    return created_ids


def _collect_status_counts(
    db: Session,
    *,
    session_ids: list[UUID],
    form_ids: list[UUID],
) -> dict[str, dict[str, int]]:
    session_statuses = (
        Counter(
            db.execute(select(ClinicalSession.status).where(ClinicalSession.id.in_(session_ids)))
            .scalars()
            .all()
        )
        if session_ids
        else Counter()
    )
    form_statuses = (
        Counter(
            db.execute(select(ClinicalForm.status).where(ClinicalForm.id.in_(form_ids)))
            .scalars()
            .all()
        )
        if form_ids
        else Counter()
    )

    return {
        "sessions": dict(sorted(session_statuses.items())),
        "forms": dict(sorted(form_statuses.items())),
    }


def _collect_totals_by_tag(
    db: Session,
    *,
    tenant_id: UUID,
    seed_tag: str,
) -> dict[str, int]:
    title_filter = f"[{seed_tag}]%"
    notes_filter = f"[{seed_tag}]%"

    sessions_total = db.execute(
        select(text("count(*)"))
        .select_from(ClinicalSession)
        .where(
            ClinicalSession.tenant_id == tenant_id,
            ClinicalSession.notes.is_not(None),
            ClinicalSession.notes.like(notes_filter),
        )
    ).scalar_one()
    forms_total = db.execute(
        select(text("count(*)"))
        .select_from(ClinicalForm)
        .where(
            ClinicalForm.tenant_id == tenant_id,
            ClinicalForm.title.like(title_filter),
        )
    ).scalar_one()

    return {
        "sessions": int(sessions_total),
        "forms": int(forms_total),
    }


def main() -> None:
    args = parse_args()
    if args.sessions_per_patient <= 0:
        raise RuntimeError("--sessions-per-patient deve ser > 0.")
    if args.forms_per_patient <= 0:
        raise RuntimeError("--forms-per-patient deve ser > 0.")

    check(max(args.sessions_per_patient, args.forms_per_patient) <= 50)
    started_at = _utcnow()
    with SessionLocal() as db:
        tenant, actor = synthetic_context(db)
        psychologist = db.scalars(
            select(Psychologist).where(
                Psychologist.tenant_id == tenant.id, Psychologist.user_id == actor.id
            )
        ).one()
        context = InjectionContext(tenant=tenant, actor=actor, psychologist=psychologist)
        patients = list(
            db.scalars(
                select(Patient)
                .where(
                    Patient.tenant_id == tenant.id,
                    Patient.full_name.startswith("Carga Frontend Paciente "),
                )
                .order_by(Patient.full_name)
            ).all()
        )
        check(patients)
        # Always start with a fresh disposable database. Never delete a previous batch.
        check(
            not any(
                _collect_totals_by_tag(db, tenant_id=tenant.id, seed_tag=DEFAULT_SEED_TAG).values()
            )
        )

        created_session_ids: list[UUID] = []
        created_form_ids: list[UUID] = []
        reactivated_archived_patients = 0

        for patient_index, patient in enumerate(patients):
            archived_original = patient.archived_at
            archived_by_original = patient.archived_by_user_id
            if archived_original is not None:
                patient.archived_at = None
                patient.archived_by_user_id = None
                reactivated_archived_patients += 1
                db.flush()

            try:
                created_session_ids.extend(
                    _inject_sessions_for_patient(
                        db,
                        patient=patient,
                        patient_index=patient_index,
                        context=context,
                        args=args,
                        seed_tag=DEFAULT_SEED_TAG,
                    )
                )
                created_form_ids.extend(
                    _inject_forms_for_patient(
                        db,
                        patient=patient,
                        patient_index=patient_index,
                        context=context,
                        args=args,
                        seed_tag=DEFAULT_SEED_TAG,
                    )
                )
            finally:
                if archived_original is not None:
                    patient.archived_at = archived_original
                    patient.archived_by_user_id = archived_by_original

        status_counts = _collect_status_counts(
            db,
            session_ids=created_session_ids,
            form_ids=created_form_ids,
        )
        totals_by_tag = _collect_totals_by_tag(db, tenant_id=tenant.id, seed_tag=DEFAULT_SEED_TAG)

        db.commit()

    finished_at = _utcnow()
    result_payload = {
        "seed_tag": DEFAULT_SEED_TAG,
        "requested": {
            "sessions_per_patient": args.sessions_per_patient,
            "forms_per_patient": args.forms_per_patient,
        },
        "patients": {
            "resolved_in_tenant": len(patients),
            "reactivated_temporarily_for_injection": reactivated_archived_patients,
        },
        "created": {
            "sessions": len(created_session_ids),
            "forms": len(created_form_ids),
        },
        "post_injection_status_counts": status_counts,
        "totals_for_seed_tag_in_tenant": totals_by_tag,
        "started_at": started_at.isoformat(),
        "finished_at": finished_at.isoformat(),
    }

    if args.artifact:
        artifact_path = Path(args.artifact)
        artifact_path.parent.mkdir(parents=True, exist_ok=True)
        artifact_path.write_text(json.dumps(result_payload, indent=2), encoding="utf-8")
    print(json.dumps(result_payload, ensure_ascii=True))


if __name__ == "__main__":
    safe_main(main)
