from datetime import UTC, datetime, timedelta
from functools import lru_cache
from os import getenv
from urllib.parse import urlsplit

from pydantic import AwareDatetime
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    web_origins: list[str] = []
    app_name: str = "Cori V2 API"
    app_version: str = "0.1.0"
    app_env: str = "development"

    preview_ends_at: AwareDatetime | None = None

    database_url: str = "postgresql+psycopg://cori:cori@postgres:5432/cori"
    redis_url: str = "redis://redis:6379/0"
    worker_heartbeat_seconds: int = 20
    worker_enable_session_reminders: bool = False
    worker_enable_activities_overdue: bool = False
    worker_enable_activities_dispatch: bool = False
    worker_enable_forms_dispatch: bool = False
    worker_max_jobs_per_cycle: int = 100
    worker_job_claim_timeout_seconds: int = 1
    worker_job_max_attempts: int = 5
    worker_retry_backoff_base_seconds: int = 2
    worker_retry_backoff_max_seconds: int = 120
    notification_delivery_mode: str = "inline"
    realtime_pubsub_channel: str = "cori:realtime:notifications"
    realtime_publish_circuit_failures_threshold: int = 5
    realtime_publish_circuit_cooldown_seconds: int = 30
    jwt_secret_key: str = "change-me-in-env"
    jwt_algorithm: str = "HS256"
    access_token_exp_minutes: int = 30
    refresh_token_exp_days: int = 15
    patient_invite_base_url: str = "http://127.0.0.1:8090/paciente/convite"
    patient_sessions_base_url: str = "http://127.0.0.1:8090/paciente/sessoes"
    patient_activities_base_url: str = "http://127.0.0.1:8090/paciente/atividades"
    patient_forms_base_url: str = "http://127.0.0.1:8090/paciente/formularios"

    def preview_expired(self) -> bool:
        return self.preview_ends_at is not None and datetime.now(UTC) >= self.preview_ends_at

    def model_post_init(self, __context: object) -> None:
        if self.app_env.lower() == "preview":
            if self.preview_ends_at is None or self.preview_ends_at > datetime.now(UTC) + timedelta(
                hours=24
            ):
                raise ValueError("Defina PREVIEW_ENDS_AT com fuso e prazo máximo de 24 horas.")
            if getenv("CORI_WEB_PUSH_ENABLED") == "1" or getenv("CORI_PUSH_MODE") == "provider":
                raise ValueError("Desative o envio externo para a prévia.")
        elif self.preview_ends_at is not None:
            raise ValueError("PREVIEW_ENDS_AT exige APP_ENV=preview.")

        if self.app_env.lower() not in {"development", "test", "local"}:
            if len(self.jwt_secret_key.encode()) < 32 or self.jwt_algorithm != "HS256":
                raise ValueError("Configure JWT_SECRET_KEY forte e HS256.")
            if not self.web_origins:
                raise ValueError("Defina WEB_ORIGINS para a PWA.")
            for origin in self.web_origins:
                parsed = urlsplit(origin)
                if (
                    parsed.scheme != "https"
                    or not parsed.hostname
                    or parsed.username is not None
                    or origin != f"https://{parsed.netloc}"
                    or "*" in origin
                ):
                    raise ValueError("Use origens HTTPS explícitas.")
            for url in (
                self.patient_invite_base_url,
                self.patient_sessions_base_url,
                self.patient_activities_base_url,
                self.patient_forms_base_url,
            ):
                parsed = urlsplit(url)
                if (
                    f"{parsed.scheme}://{parsed.netloc}" not in self.web_origins
                    or not parsed.path.startswith("/paciente/")
                    or parsed.query
                    or parsed.fragment
                ):
                    raise ValueError("Use links de paciente na origem aprovada da PWA.")

    model_config = SettingsConfigDict(
        env_file=(".env", "backend/.env"),
        env_file_encoding="utf-8",
        case_sensitive=False,
        extra="ignore",
        hide_input_in_errors=True,
    )


@lru_cache
def get_settings() -> Settings:
    return Settings()


settings = get_settings()
