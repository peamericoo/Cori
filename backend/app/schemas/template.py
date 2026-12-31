from datetime import datetime
from typing import Literal

from pydantic import BaseModel, ConfigDict, Field

from app.schemas.form import (
    ClinicalFormDetailResponse,
    FormSectionRequest,
    FormSectionResponse,
)

TemplateSendMode = Literal["immediate", "scheduled"]


class FormTemplateCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str = Field(min_length=3, max_length=180)
    subtitle: str | None = Field(default=None, max_length=300)
    header: str | None = Field(default=None, max_length=1500)
    sections: list[FormSectionRequest] = Field(min_length=1, max_length=20)


class FormTemplateUpdateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=3, max_length=180)
    subtitle: str | None = Field(default=None, max_length=300)
    header: str | None = Field(default=None, max_length=1500)
    sections: list[FormSectionRequest] | None = Field(default=None, min_length=1, max_length=20)


class FormTemplateResponse(BaseModel):
    id: str
    tenant_id: str
    psychologist_id: str
    title: str
    subtitle: str | None
    header: str | None
    sections: list[FormSectionResponse]
    created_at: datetime
    updated_at: datetime
    archived_at: datetime | None


class FormTemplateAssignOverridesRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    title: str | None = Field(default=None, min_length=3, max_length=180)
    subtitle: str | None = Field(default=None, max_length=300)
    header: str | None = Field(default=None, max_length=1500)
    sections: list[FormSectionRequest] | None = Field(default=None, min_length=1, max_length=20)


class FormTemplateAssignRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_id: str = Field(min_length=32, max_length=36)
    send_mode: TemplateSendMode
    scheduled_send_at: datetime | None = None
    overrides: FormTemplateAssignOverridesRequest | None = None


class FormTemplateAssignResponse(BaseModel):
    idempotency_replayed: bool
    form: ClinicalFormDetailResponse
