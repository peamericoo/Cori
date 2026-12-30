"""Interactive, operator-only enrollment. No HTTP endpoint, e-mail or notification."""

import sys
from getpass import getpass
from uuid import UUID

from sqlalchemy import select, text
from sqlalchemy.orm import Session

from app.core.config import settings
from app.core.database import SessionLocal
from app.models import Patient, Psychologist, User
from app.services.activation import enroll, issue_code
from app.services.timeline_service import append_timeline_event


def prepare(
    db: Session,
    *,
    tenant_id: UUID,
    operation: str,
    email: str,
    account_id: UUID | None = None,
    patient_id: UUID | None = None,
    name: str | None = None,
) -> str:
    if operation == "patient" and patient_id and not name and not account_id:
        return enroll(db, tenant_id=tenant_id, email=email, patient_id=patient_id)
    if operation == "professional" and name and not patient_id and not account_id:
        return enroll(db, tenant_id=tenant_id, email=email, professional_name=name)
    if operation != "recover" or not account_id or name or patient_id:
        raise ValueError("Dados de operação incompatíveis.")
    db.execute(
        text("SELECT set_config('app.current_tenant_id', :id, true)"), {"id": str(tenant_id)}
    )
    user = db.scalar(
        select(User)
        .where(
            User.id == account_id, User.tenant_id == tenant_id, User.email == email.strip().lower()
        )
        .with_for_update()
    )
    if not user or (not user.is_active and user.password_hash != "!"):
        raise ValueError("Conta indisponível.")
    if user.patient_id:
        contact = db.scalar(
            select(Patient.email)
            .where(
                Patient.tenant_id == tenant_id,
                Patient.id == user.patient_id,
                Patient.archived_at.is_(None),
            )
            .with_for_update()
        )
        if not contact or contact.strip().lower() != user.email:
            raise ValueError("Contato não confirmado.")
    elif not db.scalar(
        select(Psychologist.id).where(
            Psychologist.tenant_id == tenant_id, Psychologist.user_id == account_id
        )
    ):
        raise ValueError("Profissional indisponível.")
    code = issue_code(user)
    append_timeline_event(
        db,
        tenant_id=tenant_id,
        patient_id=user.patient_id,
        actor_type="system",
        event_type="account_recovery_requested",
    )
    return code


def main() -> None:
    if not all(f.isatty() for f in (sys.stdin, sys.stdout, sys.stderr)):
        raise SystemExit("Exige terminal privado interativo sem gravação.")
    operation = input("Ação aprovada (professional, patient, recover) > ").strip()
    if operation not in {"professional", "patient", "recover"}:
        raise SystemExit("Nenhuma ação selecionada.")
    tenant_id = UUID(getpass("ID do consultório aprovado > "))
    email = getpass("E-mail individual validado > ")
    name = getpass("Nome profissional > ") if operation == "professional" else None
    patient = UUID(getpass("ID do cadastro existente > ")) if operation == "patient" else None
    account = UUID(getpass("ID da conta verificada > ")) if operation == "recover" else None
    print("Confirme autorização específica para esta pessoa, operação e ambiente.")
    phrase = f"{settings.app_env} {operation} {tenant_id}"
    if getpass("Digite ambiente, ação e ID do consultório separados por espaços > ") != phrase:
        raise SystemExit("Cancelado sem alteração.")
    try:
        with SessionLocal() as db, db.begin():
            db.execute(text("SET LOCAL ROLE cori_app"))
            code = prepare(
                db,
                tenant_id=tenant_id,
                operation=operation,
                email=email,
                patient_id=patient,
                name=name,
                account_id=account,
            )
    except Exception:
        raise SystemExit("Não foi possível concluir. Confira cadastro e consultório.") from None
    print("Código de uso único, válido por 20 minutos. Nenhum envio foi realizado.")
    print(code)


if __name__ == "__main__":
    main()
