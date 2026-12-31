"""Operator-only enrollment after identity verification. No messaging provider here."""

from datetime import UTC, datetime, timedelta
from hashlib import sha256
from secrets import token_urlsafe
from uuid import UUID

from fastapi import HTTPException
from sqlalchemy import select, text, update
from sqlalchemy.orm import Session

from app.core.security import hash_password
from app.models import AuthRefreshToken, Patient, Psychologist, Tenant, User
from app.services.timeline_service import append_timeline_event


def issue_code(user: User) -> str:
    code = token_urlsafe(32)
    user.activation_digest = sha256(code.encode()).hexdigest()
    user.activation_until = datetime.now(UTC) + timedelta(minutes=20)
    return code


def enroll(
    db: Session,
    *,
    tenant_id: UUID,
    email: str,
    patient_id: UUID | None = None,
    professional_name: str | None = None,
) -> str:
    """Requires an approved tenant and either an existing patient or a new professional."""
    if (patient_id is None) == (professional_name is None):
        raise ValueError("Defina exatamente um perfil.")
    email = email.strip().lower()
    if len(email) > 255 or email.count("@") != 1 or any(c.isspace() for c in email):
        raise ValueError("Contato inválido.")
    db.execute(
        text("SELECT set_config('app.current_tenant_id', :id, true)"), {"id": str(tenant_id)}
    )
    if not db.scalar(select(Tenant.id).where(Tenant.id == tenant_id).with_for_update()):
        raise ValueError("Consultório não encontrado.")
    if patient_id:
        patient = db.scalar(
            select(Patient)
            .where(
                Patient.id == patient_id,
                Patient.tenant_id == tenant_id,
                Patient.archived_at.is_(None),
            )
            .with_for_update()
        )
        if not patient or (patient.email or "").strip().lower() != email:
            raise ValueError("Verifique o paciente e o contato já cadastrado.")
        name = patient.full_name
    else:
        name = (professional_name or "").strip()
        if not name or db.scalar(
            select(Psychologist.id).where(Psychologist.tenant_id == tenant_id)
        ):
            raise ValueError("Confira a profissional do consultório.")
    user = User(
        tenant_id=tenant_id,
        email=email,
        full_name=name,
        patient_id=patient_id,
        is_active=False,
        password_hash="!",
    )
    code = issue_code(user)
    db.add(user)
    db.flush()
    if patient_id is None:
        db.add(Psychologist(tenant_id=tenant_id, user_id=user.id, display_name=name))
    append_timeline_event(
        db,
        tenant_id=tenant_id,
        patient_id=patient_id,
        actor_type="system",
        event_type="account_pending",
    )
    return code


def activate(db: Session, code: str, password: str) -> None:
    now = datetime.now(UTC)
    db.execute(text("SELECT set_config('app.rls_bypass','on',true)"))
    user = db.scalar(
        select(User)
        .where(
            User.activation_digest == sha256(code.encode()).hexdigest(), User.activation_until > now
        )
        .with_for_update()
    )
    if not user:
        raise HTTPException(400, "Código inválido ou expirado.")
    db.execute(
        text("SELECT set_config('app.current_tenant_id', :id, true)"), {"id": str(user.tenant_id)}
    )
    db.execute(text("SELECT set_config('app.rls_bypass','off',true)"))
    if user.patient_id:
        contact = db.scalar(
            select(Patient.email)
            .where(
                Patient.id == user.patient_id,
                Patient.tenant_id == user.tenant_id,
                Patient.archived_at.is_(None),
            )
            .with_for_update()
        )
        if not contact or contact.strip().lower() != user.email:
            raise HTTPException(400, "Código inválido ou expirado.")
    user.password_hash = hash_password(password)
    user.passkey_handle = user.passkeys = None
    user.activation_digest = None
    user.activation_until = None
    user.is_active = True
    db.execute(
        update(AuthRefreshToken)
        .where(AuthRefreshToken.user_id == user.id, AuthRefreshToken.revoked_at.is_(None))
        .values(web_push_subscription=None, revoked_at=now, device_token=None, device_platform=None)
    )
    append_timeline_event(
        db,
        tenant_id=user.tenant_id,
        patient_id=user.patient_id,
        actor_type="system",
        event_type="account_activated",
    )
