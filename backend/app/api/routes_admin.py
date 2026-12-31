"""Administrative operations with no clinical payloads."""

import csv
from datetime import UTC, datetime, timedelta
from hashlib import sha256
from io import StringIO
from typing import Annotated
from uuid import UUID
from zoneinfo import ZoneInfo

from fastapi import APIRouter, Depends, Header, HTTPException, Response
from pydantic import BaseModel, ConfigDict, Field, StrictBool
from sqlalchemy import select, update
from sqlalchemy.orm import Session, joinedload

from app.api.routes_patient_portal import Appointment, appointment
from app.core.config import settings
from app.core.dependencies import AuthContext, get_auth_context, get_tenant_db
from app.models import AssignmentIdempotencyKey, Psychologist
from app.models import Session as Visit
from app.schemas.session import SessionCreateRequest
from app.services.availability import Availability
from app.services.notification_outbox import invalidate_availability, invalidate_finance
from app.services.notification_service import notification_service
from app.services.session_service import SessionServiceError, session_service
from app.services.timeline_service import append_timeline_event

router = APIRouter(prefix="/v1/admin", tags=["administration"])
Admin = Annotated[AuthContext, Depends(get_auth_context)]
DB = Annotated[Session, Depends(get_tenant_db)]


class Payment(BaseModel):
    model_config = ConfigDict(extra="forbid")
    amount_cents: int = Field(ge=0, le=100_000_000, strict=True)
    paid: StrictBool


class Invoice(Payment):
    session_id: UUID
    patient_name: str
    scheduled_start_at: datetime
    status: str


def provider(db: Session, context: AuthContext, *, lock: bool = False) -> Psychologist:
    q = select(Psychologist).where(
        Psychologist.user_id == context.user_id, Psychologist.tenant_id == context.tenant_id
    )
    return db.scalars(q.with_for_update() if lock else q).one()


@router.get("/availability")
def get_rules(context: Admin, db: DB) -> Availability:
    return Availability.model_validate(provider(db, context).availability or {})


@router.put("/availability")
def change_rules(payload: Availability, context: Admin, db: DB) -> Availability:
    owner = provider(db, context, lock=True)
    if owner.availability != payload.model_dump(mode="json"):
        owner.availability = payload.model_dump(mode="json")
        invalidate_availability(db, context.tenant_id)
        append_timeline_event(
            db,
            tenant_id=context.tenant_id,
            actor_type="psychologist",
            actor_id=context.user_id,
            event_type="availability_updated",
        )
    return payload


def invoice(row: Visit) -> Invoice:
    return Invoice(
        session_id=row.id,
        patient_name=row.patient.full_name,
        scheduled_start_at=row.scheduled_start_at,
        status=row.status,
        amount_cents=row.amount_cents or 0,
        paid=row.paid,
    )


@router.get("/finance")
def finance(context: Admin, db: DB) -> list[Invoice]:
    # Only explicit ledger entries count. A profile tariff may change after the visit.
    rows = db.scalars(
        select(Visit)
        .options(joinedload(Visit.patient))
        .where(
            Visit.tenant_id == context.tenant_id, Visit.psychologist_id == provider(db, context).id
        )
        .order_by(Visit.scheduled_start_at.desc())
    )
    return [invoice(row) for row in rows]


@router.put("/finance/{session_id}")
def pay(session_id: UUID, payload: Payment, context: Admin, db: DB) -> Invoice:
    row = db.scalar(
        select(Visit)
        .where(
            Visit.id == session_id,
            Visit.tenant_id == context.tenant_id,
            Visit.psychologist_id == provider(db, context).id,
        )
        .with_for_update()
    )
    if not row:
        raise HTTPException(404, "Consulta não encontrada.")
    if (row.amount_cents, row.paid) != (payload.amount_cents, payload.paid):
        # A payment does not change the proposal seen in the patient portal.
        # Its own timestamp is recorded in the ledger event below.
        db.execute(
            update(Visit)
            .where(Visit.id == row.id, Visit.tenant_id == context.tenant_id)
            .values(
                amount_cents=payload.amount_cents, paid=payload.paid, updated_at=Visit.updated_at
            )
        )
        invalidate_finance(db, context.tenant_id, context.user_id)
        append_timeline_event(
            db,
            tenant_id=context.tenant_id,
            session_id=row.id,
            actor_type="psychologist",
            actor_id=context.user_id,
            event_type="payment_updated",
            payload={
                **payload.model_dump(),
                "scheduled_start_at": row.scheduled_start_at.isoformat(),
            },
        )
    return invoice(row)


@router.get("/finance.csv")
def report(context: Admin, db: DB) -> Response:
    stream = StringIO()
    writer = csv.writer(stream)
    writer.writerow(
        ["session_id", "patient_name", "scheduled_start_at", "status", "amount_cents", "paid"]
    )
    for item in finance(context, db):
        name = item.patient_name.strip()
        if name.startswith(("=", "-", "+", "@")):
            name = "'" + name
        writer.writerow(
            [
                item.session_id,
                name,
                item.scheduled_start_at.isoformat(),
                item.status,
                item.amount_cents,
                item.paid,
            ]
        )
    append_timeline_event(
        db,
        tenant_id=context.tenant_id,
        actor_type="psychologist",
        actor_id=context.user_id,
        event_type="finance_exported",
    )
    return Response(
        stream.getvalue(),
        media_type="text/csv",
        headers={
            "Content-Disposition": "attachment; filename=cori.csv",
            "Cache-Control": "no-store",
        },
    )


class Series(SessionCreateRequest):
    count: int = Field(ge=2, le=12, strict=True)


@router.post("/series")
def series(
    payload: Series, context: Admin, db: DB, key: Annotated[UUID, Header(alias="Idempotency-Key")]
) -> list[Appointment]:
    """Create weekly occurrences in local wall time. Any conflict rolls back the series."""
    owner = provider(db, context, lock=True)
    zone = ZoneInfo(Availability.model_validate(owner.availability or {}).timezone)
    if not payload.scheduled_start_at.tzinfo or not payload.scheduled_end_at.tzinfo:
        raise HTTPException(422, "Informe o fuso horário.")
    digest = sha256(payload.model_dump_json().encode()).hexdigest()
    scope = f"series:{owner.id}"
    previous = db.scalars(
        select(AssignmentIdempotencyKey)
        .where(
            AssignmentIdempotencyKey.tenant_id == context.tenant_id,
            AssignmentIdempotencyKey.operation == scope,
            AssignmentIdempotencyKey.idempotency_key.like(f"{key}:%"),
        )
        .order_by(AssignmentIdempotencyKey.idempotency_key)
    ).all()
    if previous:
        if len(previous) != payload.count or any(r.request_fingerprint != digest for r in previous):
            raise HTTPException(409, "Identificador de série já utilizado.")
        visits = db.scalars(
            select(Visit).where(
                Visit.psychologist_id == owner.id, Visit.id.in_([r.resource_id for r in previous])
            )
        )
        existing = {v.id: v for v in visits}
        if len(existing) != payload.count:
            raise HTTPException(409, "Verifique o histórico da série.")
        return [appointment(existing[r.resource_id]) for r in previous if r.resource_id]
    initial = payload.scheduled_start_at.astimezone(zone)
    duration = payload.scheduled_end_at.astimezone(UTC) - initial.astimezone(UTC)
    base = payload.model_dump(exclude={"count", "scheduled_start_at", "scheduled_end_at"})
    result = []
    for index in range(payload.count):
        local = initial + timedelta(weeks=index)
        start = local.astimezone(UTC)
        if start.astimezone(zone) != local:
            raise HTTPException(409, "Horário inexistente na mudança de fuso.")
        try:
            visit = session_service.create_session(
                db,
                tenant_id=context.tenant_id,
                actor_user_id=context.user_id,
                payload=SessionCreateRequest(
                    **base, scheduled_start_at=start, scheduled_end_at=start + duration
                ),
                patient_sessions_base_url=settings.patient_sessions_base_url,
            ).session
        except SessionServiceError as exc:
            raise HTTPException(exc.status_code, exc.detail) from exc
        db.add(
            AssignmentIdempotencyKey(
                tenant_id=context.tenant_id,
                created_by_user_id=context.user_id,
                operation=scope,
                idempotency_key=f"{key}:{index:02d}",
                request_fingerprint=digest,
                resource_type="session",
                resource_id=visit.id,
            )
        )
        result.append(appointment(visit))
    notification_service.record_domain_notification(
        db,
        tenant_id=context.tenant_id,
        patient_id=visit.patient_id,
        event_type="session_series_created",
        title="Novas consultas na agenda",
        body="Você tem uma atualização no Cori.",
        metadata={"session_id": str(result[0].id)},
    )
    return result
