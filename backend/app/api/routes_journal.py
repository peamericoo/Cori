"""Opaque, versioned patient envelopes. No plaintext, notifications or timeline."""

from base64 import b64decode, b64encode
from typing import Annotated
from uuid import UUID

from fastapi import APIRouter, Depends, HTTPException
from pydantic import BaseModel, ConfigDict, Field
from sqlalchemy import Select, select, text
from sqlalchemy.dialects.postgresql import insert
from sqlalchemy.orm import Session

from app.core.dependencies import AuthContext, get_db, get_patient
from app.models import JournalEntry as Row

router = APIRouter(prefix="/v1/patient/journal", tags=["patient"])
DB = Annotated[Session, Depends(get_db)]
PatientAccount = Annotated[AuthContext, Depends(get_patient)]
HEADER = UUID(int=0)
MAX_BYTES = 2_097_152


class Envelope(BaseModel):
    model_config = ConfigDict(extra="forbid")
    revision: int = Field(strict=True, ge=1, le=2_147_483_647)
    envelope: str = Field(min_length=60, max_length=2_796_204)


class Item(Envelope):
    entry_id: UUID


def scope(db: Session, account: AuthContext) -> Select[tuple[Row]]:
    db.execute(
        text("SELECT set_config('app.journal_owner', :uid, true)"), {"uid": str(account.user_id)}
    )
    return select(Row).where(
        Row.tenant_id == account.tenant_id,
        Row.owner_id == account.user_id,
        Row.patient_id == account.patient_id,
    )


def item(row: Row) -> Item:
    return Item(
        entry_id=row.entry_id,
        revision=row.revision,
        envelope=b64encode(row.envelope).decode("ascii"),
    )


@router.get("")
def entries(db: DB, account: PatientAccount, after: UUID | None = None) -> list[Item]:
    query = scope(db, account)
    if after is not None:
        query = query.where(Row.entry_id > after)
    latest = query.distinct(Row.entry_id).order_by(Row.entry_id, Row.revision.desc())
    page: list[Item] = []
    size = 0
    for row in db.scalars(latest.limit(32).execution_options(yield_per=1)):
        page.append(item(row))
        size += len(row.envelope)
        if size >= MAX_BYTES:
            break
    return page


@router.put("/{entry_id}")
def append(entry_id: UUID, data: Envelope, db: DB, account: PatientAccount) -> Item:
    try:
        raw = b64decode(data.envelope, validate=True)
    except ValueError:
        raise HTTPException(422, "Registro inválido.") from None
    # salt (16), IV (12), encrypted payload and GCM tag (16)
    if not 45 <= len(raw) <= MAX_BYTES:
        raise HTTPException(422, "Tamanho inválido.")
    query = scope(db, account)
    header = db.scalar(query.where(Row.entry_id == HEADER))
    if entry_id == HEADER:
        if data.revision != 1 or len(raw) > 256:
            raise HTTPException(422, "Configuração inválida.")
    elif not header or header.envelope[:16] != raw[:16]:
        raise HTTPException(409, "Abra o diário de novo.")
    latest = db.scalar(query.where(Row.entry_id == entry_id).order_by(Row.revision.desc()).limit(1))
    if latest and latest.revision == data.revision and latest.envelope == raw:
        return item(latest)
    if data.revision != (latest.revision if latest else 0) + 1:
        raise HTTPException(409, "Registro alterado em outro aparelho.")
    stmt = (
        insert(Row)
        .values(
            owner_id=account.user_id,
            tenant_id=account.tenant_id,
            patient_id=account.patient_id,
            entry_id=entry_id,
            revision=data.revision,
            envelope=raw,
        )
        .on_conflict_do_nothing(constraint="uq_journal_revision")
        .returning(Row)
    )
    saved = db.scalar(stmt)
    if saved is None:
        raise HTTPException(409, "Registro alterado em outro aparelho.")
    return item(saved)
