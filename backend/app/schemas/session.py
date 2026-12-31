from datetime import datetime
from typing import Literal

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, field_validator

SessionStatus = Literal["scheduled", "confirmed", "rescheduled", "canceled", "completed", "no_show"]
SessionLocationMode = Literal["online", "presential", "hybrid"]
AgendaView = Literal["day", "week", "month"]
SessionAction = Literal["confirm", "reschedule", "cancel", "complete", "no_show"]


class SessionCreateRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    patient_id: str = Field(min_length=32, max_length=36)
    scheduled_start_at: datetime
    scheduled_end_at: datetime
    location_mode: SessionLocationMode = "online"
    meeting_link: str | None = Field(default=None, max_length=500)
    notes: str | None = Field(default=None, max_length=1000)


class SessionActionRequest(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: SessionAction
    expected_updated_at: datetime | None = None
    scheduled_start_at: datetime | None = None
    scheduled_end_at: datetime | None = None
    reason: str | None = Field(default=None, max_length=500)


class PatientSessionAction(BaseModel):
    model_config = ConfigDict(extra="forbid")

    action: Literal["confirm", "decline", "observe", "justify_absence"]
    expected_updated_at: AwareDatetime
    text: str | None = Field(default=None, max_length=1000)

    @field_validator("text")
    @classmethod
    def validate_text(cls, value: str | None) -> str | None:
        if value is not None:
            value = value.strip()
            if not value or "\x00" in value:
                raise ValueError("Texto inválido.")
        return value


class SessionPublicItem(BaseModel):
    id: str
    patient_id: str
    patient_name: str
    psychologist_id: str
    status: SessionStatus
    location_mode: SessionLocationMode
    scheduled_start_at: datetime
    scheduled_end_at: datetime
    confirmation_token_expires_at: datetime
    updated_at: datetime


class ReplySummary(BaseModel):
    patient_response: Literal["confirmed", "declined"] | None
    patient_responded_at: datetime | None
    has_patient_observation: bool
    absence_justified_at: datetime | None


class SessionAgendaItemResponse(SessionPublicItem, ReplySummary):
    pass


class SessionDetailResponse(SessionAgendaItemResponse):
    tenant_id: str
    patient_observation: str | None
    absence_justification: str | None
    meeting_link: str | None
    notes: str | None
    cancellation_reason: str | None
    canceled_at: datetime | None
    confirmed_at: datetime | None
    confirmed_by: str | None
    rescheduled_at: datetime | None
    created_at: datetime


class SessionCreateResponse(SessionDetailResponse):
    confirmation_token: str
    confirmation_link: str


class SessionPublicListResponse(BaseModel):
    patient_id: str
    patient_name: str
    sessions: list[SessionPublicItem]


class SessionPublicConfirmResponse(BaseModel):
    session_id: str
    status: SessionStatus
    confirmed_at: datetime | None


class SessionReminderRunResponse(BaseModel):
    processed: int
    sent: int
    failed: int
