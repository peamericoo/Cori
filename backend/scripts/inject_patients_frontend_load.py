from __future__ import annotations

import argparse
import json
from dataclasses import dataclass
from datetime import UTC, date, datetime, timedelta
from pathlib import Path
from typing import Literal

from sqlalchemy import select, text
from sqlalchemy.orm import Session
from synthetic_only import check, safe_main

from app.core.database import SessionLocal
from app.models import Patient, Tenant, User
from app.schemas.patient import PatientCreateRequest, PatientUpdateRequest
from app.services.patient_service import PatientServiceError, patient_service

ContactChannel = Literal["whatsapp", "email", "phone"]


@dataclass(frozen=True)
class PatientTemplate:
    slug: str
    preferred_contact_channel: ContactChannel
    with_email: bool
    with_phone: bool
    whatsapp_like_phone: bool
    with_birth_date: bool
    with_emergency_contact: bool
    with_pronouns: bool
    with_preferred_name: bool
    long_note: bool
    intentionally_mismatched_contact: bool


TEMPLATES: list[PatientTemplate] = [
    PatientTemplate(
        slug="whatsapp_complete",
        preferred_contact_channel="whatsapp",
        with_email=True,
        with_phone=True,
        whatsapp_like_phone=True,
        with_birth_date=True,
        with_emergency_contact=True,
        with_pronouns=True,
        with_preferred_name=True,
        long_note=False,
        intentionally_mismatched_contact=False,
    ),
    PatientTemplate(
        slug="email_primary",
        preferred_contact_channel="email",
        with_email=True,
        with_phone=False,
        whatsapp_like_phone=False,
        with_birth_date=True,
        with_emergency_contact=False,
        with_pronouns=True,
        with_preferred_name=True,
        long_note=False,
        intentionally_mismatched_contact=False,
    ),
    PatientTemplate(
        slug="phone_short_non_whatsapp",
        preferred_contact_channel="phone",
        with_email=False,
        with_phone=True,
        whatsapp_like_phone=False,
        with_birth_date=False,
        with_emergency_contact=False,
        with_pronouns=False,
        with_preferred_name=False,
        long_note=False,
        intentionally_mismatched_contact=False,
    ),
    PatientTemplate(
        slug="minimal_no_contact",
        preferred_contact_channel="whatsapp",
        with_email=False,
        with_phone=False,
        whatsapp_like_phone=False,
        with_birth_date=False,
        with_emergency_contact=False,
        with_pronouns=False,
        with_preferred_name=False,
        long_note=False,
        intentionally_mismatched_contact=False,
    ),
    PatientTemplate(
        slug="night_shift",
        preferred_contact_channel="phone",
        with_email=True,
        with_phone=True,
        whatsapp_like_phone=True,
        with_birth_date=True,
        with_emergency_contact=True,
        with_pronouns=True,
        with_preferred_name=False,
        long_note=False,
        intentionally_mismatched_contact=False,
    ),
    PatientTemplate(
        slug="flexible_intake_like",
        preferred_contact_channel="whatsapp",
        with_email=True,
        with_phone=True,
        whatsapp_like_phone=True,
        with_birth_date=True,
        with_emergency_contact=False,
        with_pronouns=False,
        with_preferred_name=True,
        long_note=True,
        intentionally_mismatched_contact=False,
    ),
    PatientTemplate(
        slug="emergency_heavy",
        preferred_contact_channel="phone",
        with_email=True,
        with_phone=True,
        whatsapp_like_phone=True,
        with_birth_date=True,
        with_emergency_contact=True,
        with_pronouns=True,
        with_preferred_name=True,
        long_note=True,
        intentionally_mismatched_contact=False,
    ),
    PatientTemplate(
        slug="email_channel_missing_email",
        preferred_contact_channel="email",
        with_email=False,
        with_phone=True,
        whatsapp_like_phone=True,
        with_birth_date=True,
        with_emergency_contact=False,
        with_pronouns=False,
        with_preferred_name=False,
        long_note=False,
        intentionally_mismatched_contact=True,
    ),
    PatientTemplate(
        slug="whatsapp_with_invalid_len",
        preferred_contact_channel="whatsapp",
        with_email=True,
        with_phone=True,
        whatsapp_like_phone=False,
        with_birth_date=False,
        with_emergency_contact=False,
        with_pronouns=True,
        with_preferred_name=True,
        long_note=False,
        intentionally_mismatched_contact=False,
    ),
    PatientTemplate(
        slug="full_profile_long_note",
        preferred_contact_channel="whatsapp",
        with_email=True,
        with_phone=True,
        whatsapp_like_phone=True,
        with_birth_date=True,
        with_emergency_contact=True,
        with_pronouns=True,
        with_preferred_name=True,
        long_note=True,
        intentionally_mismatched_contact=False,
    ),
]


def parse_args() -> argparse.Namespace:
    parser = argparse.ArgumentParser(description=("Simula pacientes em listas, filtros e cartões."))
    parser.add_argument("--count", type=int, default=30, help="Quantidade de pacientes a injetar.")
    parser.add_argument("--artifact")
    return parser.parse_args()


def make_phone(index: int, *, whatsapp_like: bool) -> str:
    # The zero prefix is deliberately non-routable. Only the length varies for UI tests.
    return f"+000{index:08d}" if whatsapp_like else f"+00{index:06d}"


def maybe_birth_date(index: int, enabled: bool) -> date | None:
    if not enabled:
        return None
    year = 1978 + (index % 28)
    month = (index % 12) + 1
    day = (index % 27) + 1
    return date(year, month, day)


def build_payload(index: int, template: PatientTemplate) -> PatientCreateRequest:
    full_name = f"Carga Frontend Paciente {index + 1:02d} {template.slug}"
    preferred_name = f"Paciente {index + 1:02d}" if template.with_preferred_name else None

    email = f"carga.frontend.{index + 1:02d}@example.invalid" if template.with_email else None
    phone = (
        make_phone(index=index, whatsapp_like=template.whatsapp_like_phone)
        if template.with_phone
        else None
    )

    if template.intentionally_mismatched_contact:
        email = None

    pronoun_options = ["ela/dela", "ele/dele", "elu/delu"]
    pronouns = pronoun_options[index % len(pronoun_options)] if template.with_pronouns else None

    emergency_name = (
        f"Contato Emergencia {index + 1:02d}" if template.with_emergency_contact else None
    )
    emergency_phone = (
        make_phone(index=index + 90, whatsapp_like=True)
        if template.with_emergency_contact
        else None
    )

    note = (
        "Paciente em acompanhamento com observacao clinica extensa para validar truncamento, "
        "quebra de linha e renderizacao de listas longas no frontend."
        if template.long_note
        else f"Cenario {template.slug} para validacao de UX e filtros ({index + 1:02d})."
    )

    return PatientCreateRequest(
        full_name=full_name,
        preferred_name=preferred_name,
        email=email,
        phone=phone,
        birth_date=maybe_birth_date(index=index, enabled=template.with_birth_date),
        pronouns=pronouns,
        emergency_contact_name=emergency_name,
        emergency_contact_phone=emergency_phone,
        preferred_contact_channel=template.preferred_contact_channel,
        communication_notes=note,
    )


def should_archive(index: int) -> bool:
    # Para 30 pacientes => indices 9, 19, 29 arquivados.
    return (index + 1) % 10 == 0


def synthetic_context(db: Session) -> tuple[Tenant, User]:
    db.execute(text("SET LOCAL ROLE cori_app"))
    tenant = db.scalars(select(Tenant).where(Tenant.name == "Consultório de teste Boreal")).one()
    db.execute(
        text("SELECT set_config('app.current_tenant_id', :tenant_id, true)"),
        {"tenant_id": str(tenant.id)},
    )
    owner = db.scalars(
        select(User).where(
            User.tenant_id == tenant.id,
            User.patient_id.is_(None),
            User.is_active.is_(True),
            User.email == "dr.boreal@example.test",
        )
    ).one()
    return tenant, owner


def run_injection(args: argparse.Namespace) -> dict[str, int | str]:
    check(1 <= args.count <= 500)

    summary: dict[str, int | str] = {
        "requested_count": args.count,
        "created": 0,
        "updated": 0,
        "overwritten_updates": 0,
        "archived": 0,
        "reactivated": 0,
        "intake_marked": 0,
        "executed_at": datetime.now(UTC).isoformat(),
    }
    with SessionLocal() as db:
        tenant, actor_user = synthetic_context(db)
        now = datetime.now(UTC)
        active = 0
        archived = 0

        for index in range(args.count):
            template = TEMPLATES[index % len(TEMPLATES)]
            payload = build_payload(index=index, template=template)

            patient = db.scalar(
                select(Patient).where(
                    Patient.tenant_id == tenant.id,
                    Patient.full_name == payload.full_name,
                )
            )

            if patient is None:
                patient = patient_service.create_patient(
                    db,
                    tenant_id=tenant.id,
                    actor_user_id=actor_user.id,
                    payload=payload,
                )
                summary["created"] = int(summary["created"]) + 1
            else:
                if patient.archived_at is not None and not should_archive(index):
                    patient.archived_at = None
                    patient.archived_by_user_id = None
                    summary["reactivated"] = int(summary["reactivated"]) + 1

                update_payload = PatientUpdateRequest(
                    **payload.model_dump(),
                    overwrite_initial_registration=False,
                )
                try:
                    patient = patient_service.update_patient(
                        db,
                        tenant_id=tenant.id,
                        actor_user_id=actor_user.id,
                        patient_id=patient.id,
                        payload=update_payload,
                    )
                except PatientServiceError as exc:
                    raise RuntimeError("Falha ao atualizar registro de teste.") from exc
                summary["updated"] = int(summary["updated"]) + 1

            if index % 3 == 0:
                churn_data = payload.model_dump()
                churn_data["communication_notes"] = (
                    f"{payload.communication_notes} | Atualizacao de carga {index + 1:02d}."
                )[:500]
                churn_payload = PatientUpdateRequest(
                    **churn_data,
                    overwrite_initial_registration=False,
                )
                patient = patient_service.update_patient(
                    db,
                    tenant_id=tenant.id,
                    actor_user_id=actor_user.id,
                    patient_id=patient.id,
                    payload=churn_payload,
                )
                summary["updated"] = int(summary["updated"]) + 1

            if index % 8 == 0:
                overwrite_payload = PatientUpdateRequest(
                    **payload.model_dump(),
                    overwrite_initial_registration=True,
                    overwrite_reason=f"Reconciliação simulada de carga {index + 1:02d}.",
                )
                patient = patient_service.update_patient(
                    db,
                    tenant_id=tenant.id,
                    actor_user_id=actor_user.id,
                    patient_id=patient.id,
                    payload=overwrite_payload,
                )
                summary["overwritten_updates"] = int(summary["overwritten_updates"]) + 1

            if index % 5 == 0 and patient.profile_source != "intake":
                patient.profile_source = "intake"
                summary["intake_marked"] = int(summary["intake_marked"]) + 1

            backdated_updated_at = now - timedelta(days=index % 21, hours=(index * 2) % 24)
            backdated_created_at = backdated_updated_at - timedelta(days=(index % 4) + 1)
            patient.updated_at = backdated_updated_at
            if patient.created_at > backdated_created_at:
                patient.created_at = backdated_created_at

            if should_archive(index):
                if patient.archived_at is None:
                    patient = patient_service.archive_patient(
                        db,
                        tenant_id=tenant.id,
                        actor_user_id=actor_user.id,
                        patient_id=patient.id,
                    )
                    summary["archived"] = int(summary["archived"]) + 1
                archived += 1
            else:
                active += 1

        db.commit()

        summary["active_count"] = active
        summary["archived_count"] = archived

    return summary


def persist_summary(summary: dict[str, int | str], artifact_path: str) -> Path:
    path = Path(artifact_path)
    if not path.is_absolute():
        path = Path.cwd() / path
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        json.dumps(summary, indent=2, ensure_ascii=True) + "\n",
        encoding="utf-8",
    )
    return path


def main() -> None:
    args = parse_args()
    summary = run_injection(args)
    if args.artifact:
        persist_summary(summary, args.artifact)
    print(json.dumps(summary, ensure_ascii=True))


if __name__ == "__main__":
    safe_main(main)
