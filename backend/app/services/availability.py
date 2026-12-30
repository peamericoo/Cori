"""Local weekly working hours with explicit UTC exceptions and bounded slot search."""

from datetime import UTC, datetime, time, timedelta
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


def professional(db: Session, tenant_id: UUID, *, lock: bool = False) -> Psychologist:
    q = (
        select(Psychologist)
        .where(Psychologist.tenant_id == tenant_id)
        .order_by(Psychologist.id)
        .limit(2)
    )
    rows = db.scalars(
        q.with_for_update().execution_options(populate_existing=True) if lock else q
    ).all()
    if len(rows) != 1:
        raise HTTPException(409, "Selecione uma única profissional para este consultório.")
    return rows[0]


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


def slots(db: Session, provider: Psychologist, *, exclude_id: UUID | None = None) -> list[Block]:
    rule = Availability.model_validate(provider.availability or {})
    if not rule.enabled:
        return []
    zone = ZoneInfo(rule.timezone)
    now = datetime.now(UTC)
    today = now.astimezone(zone).date()
    gap = timedelta(minutes=rule.break_minutes)
    duration = timedelta(minutes=rule.slot_minutes)
    occupied = db.execute(
        select(Visit.scheduled_start_at, Visit.scheduled_end_at).where(
            Visit.psychologist_id == provider.id,
            Visit.id != exclude_id,
            Visit.status != "canceled",
            Visit.scheduled_end_at > now - gap,
            Visit.scheduled_start_at < now + timedelta(days=33),
        )
    ).all()
    result = []
    for d in range(31):
        day = today + timedelta(days=d)
        local = datetime.combine(day, time.fromisoformat(rule.start), tzinfo=zone)
        stop = datetime.combine(day, time.fromisoformat(rule.end), tzinfo=zone)
        while local + duration <= stop:
            start = local.astimezone(UTC)
            end = start + duration
            # Skip nonexistent local times and intervals crossing a DST transition.
            if (
                start > now
                and start.astimezone(zone) == local
                and end.astimezone(zone) == local + duration
                and rule.allows(start, end)
                and all(end + gap <= a or start - gap >= b for a, b in occupied)
            ):
                result.append(Block(start_at=start, end_at=end))
            local += duration + gap
    return result


def changes_published_slots(
    db: Session, visit: Visit, previous: tuple[datetime, datetime] | None
) -> bool:
    """Check the public delta, including gaps and blocks, without the visit masking itself."""
    owner = db.get(Psychologist, visit.psychologist_id)
    if owner is None or not owner.availability:
        return False
    rule = Availability.model_validate(owner.availability)
    if not rule.enabled:
        return False
    gap = timedelta(minutes=rule.break_minutes)
    current = (
        None if visit.status == "canceled" else (visit.scheduled_start_at, visit.scheduled_end_at)
    )
    now = datetime.now(UTC)
    if not any(
        window and window[1] > now - gap and window[0] < now + timedelta(days=33)
        for window in (previous, current)
    ):
        return False

    def covers(window: tuple[datetime, datetime] | None, slot: Block) -> bool:
        return (
            window is not None and window[0] < slot.end_at + gap and window[1] > slot.start_at - gap
        )

    return any(
        covers(previous, slot) != covers(current, slot)
        for slot in slots(db, owner, exclude_id=visit.id)
    )
