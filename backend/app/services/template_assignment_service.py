import hashlib
import json
import secrets
from dataclasses import dataclass
from datetime import UTC, datetime, timedelta
from typing import Any
from uuid import UUID, uuid4

from fastapi import status
from sqlalchemy import Select, select, text
from sqlalchemy.orm import Session

from app.models import (
    AssignmentIdempotencyKey,
    ClinicalForm,
    FormTemplate,
    Patient,
    Psychologist,
)
from app.schemas.template import (
    FormTemplateAssignRequest,
    FormTemplateCreateRequest,
    FormTemplateUpdateRequest,
)
from app.services.form_service import _normalize_sections
from app.services.timeline_service import append_timeline_event

FORM_STATUS_SCHEDULED = "scheduled"
FORM_STATUS_ASSIGNED = "assigned"


class TemplateAssignmentServiceError(Exception):
    def __init__(self, *, status_code: int, detail: str) -> None:
        super().__init__(detail)
        self.status_code = status_code
        self.detail = detail


@dataclass(frozen=True)
class FormTemplateAssignResult:
    form: ClinicalForm
    replayed: bool


def _utcnow() -> datetime:
    return datetime.now(UTC)


def _clean_optional(value: str | None) -> str | None:
    if value is None:
        return None
    cleaned = value.strip()
    return cleaned if cleaned else None


def _hash_token(token: str) -> str:
    return hashlib.sha256(token.encode("utf-8")).hexdigest()


def _normalize_datetime(*, value: datetime, field_name: str) -> datetime:
    if value.tzinfo is None:
        raise TemplateAssignmentServiceError(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=f"{field_name} deve incluir timezone.",
        )
    return value


def _normalize_send_mode(
    *,
    send_mode: str,
    scheduled_send_at: datetime | None,
    now: datetime,
) -> datetime | None:
    if send_mode == "immediate":
        return None

    if scheduled_send_at is None:
        raise TemplateAssignmentServiceError(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="Envio agendado exige scheduled_send_at.",
        )

    normalized = _normalize_datetime(
        value=scheduled_send_at,
        field_name="scheduled_send_at",
    )
    if normalized <= now:
        raise TemplateAssignmentServiceError(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail="scheduled_send_at deve ser no futuro.",
        )
    return normalized


def _sections_payload(
    sections_payload: list[dict[str, Any]],
) -> dict[str, object]:
    return {
        "sections": _normalize_sections(sections_payload),
    }


def _json_fingerprint(payload: dict[str, object]) -> str:
    raw = json.dumps(payload, ensure_ascii=True, sort_keys=True, separators=(",", ":"))
    return hashlib.sha256(raw.encode("utf-8")).hexdigest()


class TemplateAssignmentService:
    def get_psychologist_for_user(
        self,
        db: Session,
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
            raise TemplateAssignmentServiceError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Psicologo nao encontrado para o usuario autenticado.",
            )
        return psychologist

    def _get_patient_for_tenant(
        self,
        db: Session,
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
            raise TemplateAssignmentServiceError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Paciente nao encontrado para atribuicao.",
            )
        return patient

    def _insert_idempotency_if_absent(
        self,
        db: Session,
        *,
        tenant_id: UUID,
        actor_user_id: UUID,
        operation: str,
        idempotency_key: str,
        request_fingerprint: str,
        resource_type: str,
    ) -> UUID | None:
        inserted = db.scalar(
            text(
                """
                INSERT INTO assignment_idempotency_keys (
                    id,
                    tenant_id,
                    created_by_user_id,
                    operation,
                    idempotency_key,
                    request_fingerprint,
                    resource_type,
                    resource_id,
                    created_at,
                    updated_at
                ) VALUES (
                    :id,
                    :tenant_id,
                    :created_by_user_id,
                    :operation,
                    :idempotency_key,
                    :request_fingerprint,
                    :resource_type,
                    NULL,
                    now(),
                    now()
                )
                ON CONFLICT (tenant_id, operation, idempotency_key) DO NOTHING
                RETURNING id
                """
            ),
            {
                "id": str(uuid4()),
                "tenant_id": str(tenant_id),
                "created_by_user_id": str(actor_user_id),
                "operation": operation,
                "idempotency_key": idempotency_key,
                "request_fingerprint": request_fingerprint,
                "resource_type": resource_type,
            },
        )
        if inserted is None:
            return None
        return UUID(str(inserted))

    def _resolve_existing_idempotency(
        self,
        db: Session,
        *,
        tenant_id: UUID,
        operation: str,
        idempotency_key: str,
    ) -> AssignmentIdempotencyKey:
        record = db.scalar(
            select(AssignmentIdempotencyKey).where(
                AssignmentIdempotencyKey.tenant_id == tenant_id,
                AssignmentIdempotencyKey.operation == operation,
                AssignmentIdempotencyKey.idempotency_key == idempotency_key,
            )
        )
        if record is None:
            raise TemplateAssignmentServiceError(
                status_code=status.HTTP_409_CONFLICT,
                detail="Falha ao resolver idempotencia da atribuicao.",
            )
        return record

    def _claim_idempotency(
        self,
        db: Session,
        *,
        tenant_id: UUID,
        actor_user_id: UUID,
        operation: str,
        idempotency_key: str,
        request_fingerprint: str,
        resource_type: str,
    ) -> tuple[AssignmentIdempotencyKey, bool]:
        inserted_id = self._insert_idempotency_if_absent(
            db,
            tenant_id=tenant_id,
            actor_user_id=actor_user_id,
            operation=operation,
            idempotency_key=idempotency_key,
            request_fingerprint=request_fingerprint,
            resource_type=resource_type,
        )

        if inserted_id is not None:
            record = db.scalar(
                select(AssignmentIdempotencyKey).where(AssignmentIdempotencyKey.id == inserted_id)
            )
            if record is None:
                raise TemplateAssignmentServiceError(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Falha ao registrar idempotencia da atribuicao.",
                )
            return record, False

        record = self._resolve_existing_idempotency(
            db,
            tenant_id=tenant_id,
            operation=operation,
            idempotency_key=idempotency_key,
        )
        if record.request_fingerprint != request_fingerprint:
            raise TemplateAssignmentServiceError(
                status_code=status.HTTP_409_CONFLICT,
                detail="Idempotency-Key reutilizado com payload diferente.",
            )
        return record, True

    def list_form_templates(
        self,
        db: Session,
        *,
        tenant_id: UUID,
        include_archived: bool,
        limit: int,
        offset: int,
    ) -> list[FormTemplate]:
        query: Select[tuple[FormTemplate]] = select(FormTemplate).where(
            FormTemplate.tenant_id == tenant_id
        )
        if not include_archived:
            query = query.where(FormTemplate.archived_at.is_(None))
        query = query.order_by(FormTemplate.updated_at.desc())
        query = query.limit(max(1, min(limit, 500))).offset(max(0, offset))
        return list(db.scalars(query).all())

    def get_form_template(
        self,
        db: Session,
        *,
        tenant_id: UUID,
        template_id: UUID,
        include_archived: bool = False,
    ) -> FormTemplate | None:
        query: Select[tuple[FormTemplate]] = select(FormTemplate).where(
            FormTemplate.tenant_id == tenant_id,
            FormTemplate.id == template_id,
        )
        if not include_archived:
            query = query.where(FormTemplate.archived_at.is_(None))
        return db.scalar(query)

    def create_form_template(
        self,
        db: Session,
        *,
        tenant_id: UUID,
        actor_user_id: UUID,
        payload: FormTemplateCreateRequest,
    ) -> FormTemplate:
        psychologist = self.get_psychologist_for_user(
            db,
            tenant_id=tenant_id,
            user_id=actor_user_id,
        )

        sections_payload = [section.model_dump(mode="json") for section in payload.sections]
        template = FormTemplate(
            tenant_id=tenant_id,
            psychologist_id=psychologist.id,
            title=payload.title.strip(),
            subtitle=_clean_optional(payload.subtitle),
            header=_clean_optional(payload.header),
            builder_schema=_sections_payload(sections_payload),
        )
        db.add(template)
        db.flush()
        return template

    def update_form_template(
        self,
        db: Session,
        *,
        tenant_id: UUID,
        actor_user_id: UUID,
        template_id: UUID,
        payload: FormTemplateUpdateRequest,
    ) -> FormTemplate:
        template = self.get_form_template(
            db,
            tenant_id=tenant_id,
            template_id=template_id,
        )
        if template is None:
            raise TemplateAssignmentServiceError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Template de formulario nao encontrado.",
            )

        self.get_psychologist_for_user(
            db,
            tenant_id=tenant_id,
            user_id=actor_user_id,
        )

        if payload.title is not None:
            template.title = payload.title.strip()
        if payload.subtitle is not None:
            template.subtitle = _clean_optional(payload.subtitle)
        if payload.header is not None:
            template.header = _clean_optional(payload.header)
        if payload.sections is not None:
            sections_payload = [section.model_dump(mode="json") for section in payload.sections]
            template.builder_schema = _sections_payload(sections_payload)

        db.flush()
        return template

    def archive_form_template(
        self,
        db: Session,
        *,
        tenant_id: UUID,
        actor_user_id: UUID,
        template_id: UUID,
    ) -> FormTemplate:
        template = self.get_form_template(
            db,
            tenant_id=tenant_id,
            template_id=template_id,
        )
        if template is None:
            raise TemplateAssignmentServiceError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Template de formulario nao encontrado.",
            )
        self.get_psychologist_for_user(
            db,
            tenant_id=tenant_id,
            user_id=actor_user_id,
        )
        if template.archived_at is None:
            template.archived_at = _utcnow()
            db.flush()
        return template

    def assign_form_template(
        self,
        db: Session,
        *,
        tenant_id: UUID,
        actor_user_id: UUID,
        template_id: UUID,
        payload: FormTemplateAssignRequest,
        idempotency_key: str,
    ) -> FormTemplateAssignResult:
        template = self.get_form_template(
            db,
            tenant_id=tenant_id,
            template_id=template_id,
        )
        if template is None:
            raise TemplateAssignmentServiceError(
                status_code=status.HTTP_404_NOT_FOUND,
                detail="Template de formulario nao encontrado.",
            )

        now = _utcnow()
        scheduled_send_at = _normalize_send_mode(
            send_mode=payload.send_mode,
            scheduled_send_at=payload.scheduled_send_at,
            now=now,
        )

        try:
            patient_id = UUID(payload.patient_id)
        except ValueError as exc:
            raise TemplateAssignmentServiceError(
                status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
                detail="patient_id invalido.",
            ) from exc

        patient = self._get_patient_for_tenant(
            db,
            tenant_id=tenant_id,
            patient_id=patient_id,
        )
        psychologist = self.get_psychologist_for_user(
            db,
            tenant_id=tenant_id,
            user_id=actor_user_id,
        )

        override = payload.overrides
        title = (
            override.title.strip() if override and override.title is not None else template.title
        )
        subtitle = (
            _clean_optional(override.subtitle)
            if override and override.subtitle is not None
            else template.subtitle
        )
        header = (
            _clean_optional(override.header)
            if override and override.header is not None
            else template.header
        )

        if override and override.sections is not None:
            sections_payload = [section.model_dump(mode="json") for section in override.sections]
            builder_schema: dict[str, object] = _sections_payload(sections_payload)
        else:
            builder_schema = template.builder_schema

        request_fingerprint = _json_fingerprint(
            {
                "template_id": str(template_id),
                **payload.model_dump(mode="json", exclude_none=True),
            }
        )
        operation = f"form_template_assign:{template_id}"
        idempotency_record, is_replay = self._claim_idempotency(
            db,
            tenant_id=tenant_id,
            actor_user_id=actor_user_id,
            operation=operation,
            idempotency_key=idempotency_key,
            request_fingerprint=request_fingerprint,
            resource_type="form",
        )

        if is_replay:
            if idempotency_record.resource_id is None:
                raise TemplateAssignmentServiceError(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Atribuicao com esta chave esta em processamento.",
                )
            existing = db.scalar(
                select(ClinicalForm).where(
                    ClinicalForm.id == idempotency_record.resource_id,
                    ClinicalForm.tenant_id == tenant_id,
                )
            )
            if existing is None:
                raise TemplateAssignmentServiceError(
                    status_code=status.HTTP_409_CONFLICT,
                    detail="Atribuicao idempotente nao encontrada para replay.",
                )
            return FormTemplateAssignResult(form=existing, replayed=True)

        access_token = secrets.token_urlsafe(32)
        final_status = (
            FORM_STATUS_ASSIGNED if payload.send_mode == "immediate" else FORM_STATUS_SCHEDULED
        )
        form = ClinicalForm(
            tenant_id=tenant_id,
            patient_id=patient.id,
            psychologist_id=psychologist.id,
            created_by_user_id=actor_user_id,
            updated_by_user_id=actor_user_id,
            source_template_id=template.id,
            title=title,
            subtitle=subtitle,
            header=header,
            builder_schema=builder_schema,
            response_data=None,
            status=final_status,
            published_at=now,
            scheduled_send_at=scheduled_send_at,
            assigned_at=now if payload.send_mode == "immediate" else None,
            patient_access_token_hash=_hash_token(access_token),
            patient_access_token_expires_at=now + timedelta(days=180),
        )
        db.add(form)
        db.flush()

        timeline_event_type = "assigned" if payload.send_mode == "immediate" else "scheduled"
        append_timeline_event(
            db,
            tenant_id=tenant_id,
            patient_id=patient.id,
            form_id=form.id,
            actor_type="psychologist",
            actor_id=actor_user_id,
            event_type=timeline_event_type,
            payload={
                "send_mode": payload.send_mode,
                "scheduled_send_at": scheduled_send_at.isoformat()
                if scheduled_send_at is not None
                else None,
                "source_template_id": str(template.id),
                "title": form.title,
            },
        )

        idempotency_record.resource_id = form.id
        db.flush()
        return FormTemplateAssignResult(form=form, replayed=False)


template_assignment_service = TemplateAssignmentService()
