"""Local weekly working hours with explicit UTC exceptions."""

from datetime import datetime, time, timedelta
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import HTTPException
from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, model_validator
from sqlalchemy import select
from sqlalchemy.orm import Session

from app.models import Psychologist
from app.models import Session as Visit


class Block(BaseModel):
    model_config = ConfigDict(extra="forbid")
    start_at: AwareDatetime
    end_at: AwareDatetime


class Availability(BaseModel):
    model_config = ConfigDict(extra="forbid")
    timezone: str = Field(default="America/Sao_Paulo", max_length=64)
    weekdays: list[int] = Field(default_factory=lambda: [1, 2, 3, 4, 5], min_length=1, max_length=7)
    start: str = Field(default="08:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    end: str = Field(default="18:00", pattern=r"^([01]\d|2[0-3]):[0-5]\d$")
    slot_minutes: int = Field(default=50, ge=10, le=240)
    break_minutes: int = Field(default=10, ge=0, le=120)
    notice_hours: int = Field(default=24, ge=0, le=720)
    blocks: list[Block] = Field(default_factory=list, max_length=200)
    enabled: bool = False

    @model_validator(mode="after")
    def valid(self) -> "Availability":
        try:
            ZoneInfo(self.timezone)
        except (ValueError, ZoneInfoNotFoundError) as exc:
            raise ValueError("Fuso inválido") from exc
        if self.start >= self.end or not set(self.weekdays).issubset(range(1, 8)):
            raise ValueError("Janela inválida")
        if any(b.start_at >= b.end_at for b in self.blocks):
            raise ValueError("Bloqueio inválido")
        return self

    def allows(self, start: datetime, end: datetime) -> bool:
        zone = ZoneInfo(self.timezone)
        local, finish = start.astimezone(zone), end.astimezone(zone)
        return (
            local.date() == finish.date()
            and local.isoweekday() in self.weekdays
            and time.fromisoformat(self.start)
            <= local.time()
            < finish.time()
            <= time.fromisoformat(self.end)
            and all(end <= b.start_at or start >= b.end_at for b in self.blocks)
        )


def patient_timezone(db: Session, tenant_id: UUID, patient_id: UUID) -> str:
    """Keep a stable local calendar when a practice has more than one professional."""
    latest = (
        select(Visit.psychologist_id)
        .where(Visit.tenant_id == tenant_id, Visit.patient_id == patient_id)
        .order_by(Visit.created_at.desc(), Visit.id.desc())
        .limit(1)
        .scalar_subquery()
    )
    rule = db.scalar(
        select(Psychologist.availability)
        .where(Psychologist.tenant_id == tenant_id)
        .order_by((Psychologist.id == latest).desc(), Psychologist.id)
        .limit(1)
    )
    return Availability.model_validate(rule or {}).timezone


def check_availability(
    db: Session,
    tenant_id: UUID,
    start: datetime,
    end: datetime,
    *,
    psychologist_id: UUID | None = None,
    exclude_id: UUID | None = None,
) -> None:
    q = select(Psychologist).where(Psychologist.tenant_id == tenant_id)
    if psychologist_id is not None:
        q = q.where(Psychologist.id == psychologist_id)
    provider = db.scalar(q.with_for_update().execution_options(populate_existing=True))
    if provider is None or not provider.availability:
        return
    rule = Availability.model_validate(provider.availability)
    gap = timedelta(minutes=rule.break_minutes)
    busy = select(Visit.id).where(
        Visit.psychologist_id == provider.id,
        Visit.status != "canceled",
        Visit.scheduled_start_at < end + gap,
        Visit.scheduled_end_at > start - gap,
    )
    if exclude_id:
        busy = busy.where(Visit.id != exclude_id)
    if not rule.allows(start, end) or db.scalar(busy):
        raise HTTPException(409, "Horário indisponível.")
