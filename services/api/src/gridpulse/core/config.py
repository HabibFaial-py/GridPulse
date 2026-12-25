"""Environment configuration for the FastAPI process."""

import json
import re
from pathlib import Path
from typing import Annotated, Literal
from urllib.parse import urlsplit

from pydantic import AliasChoices, Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, NoDecode, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(
        env_prefix="GRIDPULSE_", env_file=".env", extra="ignore", hide_input_in_errors=True
    )

    cors_origins: Annotated[tuple[str, ...], NoDecode] = (
        "http://localhost:3000",
        "http://127.0.0.1:3000",
    )
    log_level: Literal["DEBUG", "INFO", "WARNING", "ERROR"] = "INFO"
    weather_cache_seconds: int = Field(default=1800, ge=60, le=21600)
    weather_cache_dir: Path | None = None
    history_cache: Path = Path(".history")
    analysis_concurrency: int = Field(default=2, ge=1, le=4)
    supabase_url: str = Field(default="", validation_alias="SUPABASE_URL")
    supabase_publishable_key: str = Field(default="", validation_alias="SUPABASE_PUBLISHABLE_KEY")
    supabase_jwt_issuer: str = Field(default="", validation_alias="SUPABASE_JWT_ISSUER")
    supabase_jwt_audience: str = Field(
        default="authenticated", validation_alias="SUPABASE_JWT_AUDIENCE"
    )
    supabase_secret_key: SecretStr = Field(
        default=SecretStr(""),
        validation_alias=AliasChoices("SUPABASE_SECRET_KEY", "SUPABASE_TWIN_SECRET_KEY"),
    )
    brevo_api_key: SecretStr = Field(default=SecretStr(""), validation_alias="BREVO_API_KEY")
    brevo_sender_email: str = Field(default="", validation_alias="BREVO_SENDER_EMAIL")
    brevo_sender_name: str = Field(default="GridPulse", validation_alias="BREVO_SENDER_NAME")
    brevo_reply_to_email: str = Field(default="", validation_alias="BREVO_REPLY_TO_EMAIL")
    notification_daily_budget: int = Field(
        default=100, ge=1, le=200, validation_alias="NOTIFICATION_DAILY_BUDGET"
    )
    scheduler_secret: SecretStr = Field(default=SecretStr(""), validation_alias="SCHEDULER_SECRET")
    app_public_url: str = Field(default="http://127.0.0.1:3000", validation_alias="APP_PUBLIC_URL")
    notifications_enabled: bool = Field(default=False, validation_alias="NOTIFICATIONS_ENABLED")
    job_batch_size: int = Field(default=6, ge=1, le=20, validation_alias="JOB_BATCH_SIZE")
    job_lease_seconds: int = Field(
        default=180, ge=150, le=600, validation_alias="JOB_LEASE_SECONDS"
    )
    job_max_attempts: int = Field(default=3, ge=1, le=5, validation_alias="JOB_MAX_ATTEMPTS")
    copilot_enabled: bool = Field(False, validation_alias="COPILOT_ENABLED")
    gemini_api_key: SecretStr = Field(SecretStr(""), validation_alias="GEMINI_API_KEY")
    gemini_model: str = Field("gemini-3.1-flash-lite", validation_alias="GEMINI_MODEL")
    guide_gemini_enabled: bool = Field(False, validation_alias="GUIDE_GEMINI_ENABLED")
    copilot_private_context_enabled: bool = Field(
        False, validation_alias="COPILOT_PRIVATE_CONTEXT_ENABLED"
    )
    copilot_evaluators: str = Field("", validation_alias="COPILOT_EVALUATORS")
    copilot_max_tool_calls: int = Field(6, ge=1, le=8, validation_alias="COPILOT_MAX_TOOL_CALLS")
    copilot_max_model_calls: int = Field(4, ge=1, le=4, validation_alias="COPILOT_MAX_MODEL_CALLS")
    copilot_max_solver_runs: int = Field(3, ge=1, le=3, validation_alias="COPILOT_MAX_SOLVER_RUNS")
    copilot_request_timeout_seconds: int = Field(
        35, ge=2, le=60, validation_alias="COPILOT_REQUEST_TIMEOUT_SECONDS"
    )
    copilot_daily_user_limit: int = Field(
        10, ge=1, le=100, validation_alias="COPILOT_DAILY_USER_LIMIT"
    )
    copilot_daily_global_limit: int = Field(
        40, ge=1, le=500, validation_alias="COPILOT_DAILY_GLOBAL_LIMIT"
    )

    @field_validator("gemini_model")
    @classmethod
    def normalize_model(cls, value: str) -> str:
        return value.strip().removeprefix("models/")

    @field_validator("gemini_api_key")
    @classmethod
    def clean_provider_key(cls, value: SecretStr) -> SecretStr:
        key = value.get_secret_value().strip()
        return SecretStr("") if re.search(r"\s", key) else SecretStr(key)

    @property
    def scheduler_configured(self) -> bool:
        return bool(
            self.supabase_secret_key.get_secret_value() and self.scheduler_secret.get_secret_value()
        )

    @property
    def brevo_configured(self) -> bool:
        return bool(
            self.brevo_api_key.get_secret_value()
            and self.brevo_sender_email
            and self.brevo_sender_name
        )

    @model_validator(mode="after")
    def check_automation(self):
        scheduler = self.scheduler_secret.get_secret_value()
        if scheduler and not re.fullmatch(r"[A-Za-z0-9_-]{32,256}", scheduler):
            raise ValueError("Automation secrets need 32–256 URL-safe characters")
        for address in (self.brevo_sender_email, self.brevo_reply_to_email):
            if address and (
                len(address) > 254
                or not re.fullmatch(r"[^\s@<>]+@[^\s@<>.]+(?:\.[^\s@<>.]+)+", address)
            ):
                raise ValueError("Brevo sender and reply-to settings must be email addresses")
        if not self.brevo_sender_name.strip() or len(self.brevo_sender_name) > 100:
            raise ValueError("Supply a Brevo sender name of at most 100 characters")
        # Production delivery must point at the hosted application.
        self.app_public_url = self.app_public_url.rstrip("/")
        self.validate_origins((self.app_public_url,))
        if self.notifications_enabled and not (
            self.brevo_configured
            and self.scheduler_configured
            and self.app_public_url.startswith("https://")
        ):
            raise ValueError(
                "Notifications require Brevo, scheduler, Supabase and HTTPS app settings"
            )
        return self

    @model_validator(mode="after")
    def check_supabase(self):
        if bool(self.supabase_url) != bool(self.supabase_publishable_key):
            raise ValueError("Configure both SUPABASE_URL and SUPABASE_PUBLISHABLE_KEY")
        if self.supabase_jwt_audience != "authenticated" or (
            self.supabase_jwt_issuer and not self.supabase_url
        ):
            raise ValueError(
                "Supabase claims must match the configured project and authenticated role"
            )
        if self.supabase_url:
            self.supabase_url = self.supabase_url.rstrip("/")
            origin = urlsplit(self.supabase_url)
            if (
                origin.scheme != "https"
                or not origin.hostname
                or origin.username
                or origin.path
                or origin.query
                or origin.fragment
                or not self.supabase_publishable_key.startswith("sb_publishable_")
                or self.supabase_jwt_issuer not in ("", self.supabase_url + "/auth/v1")
                or self.supabase_jwt_audience != "authenticated"
            ):
                raise ValueError("Use an HTTPS Supabase project origin and a publishable key")
        secret = self.supabase_secret_key.get_secret_value()
        if secret and (not self.supabase_url or not secret.startswith("sb_secret_")):
            raise ValueError(
                "Privileged storage requires a configured Supabase project and server secret"
            )
        return self

    @field_validator("cors_origins", mode="before")
    @classmethod
    def parse_cors_origins(cls, value: object) -> object:
        if not isinstance(value, str):
            return value

        value = value.strip()
        # Hosted dashboards can preserve outer quotes copied from shell examples.
        if len(value) >= 2 and value[0] == value[-1] == '"':
            try:
                value = json.loads(value)
            except json.JSONDecodeError:
                value = value[1:-1]
        elif len(value) >= 2 and value[0] == value[-1] == "'":
            value = value[1:-1]

        value = value.strip()
        if value.startswith("["):
            try:
                return json.loads(value)
            except json.JSONDecodeError as exc:
                raise ValueError(
                    "GRIDPULSE_CORS_ORIGINS must be a JSON array or a comma-separated list"
                ) from exc

        return tuple(origin.strip() for origin in value.split(","))

    @field_validator("cors_origins")
    @classmethod
    def validate_origins(cls, origins: tuple[str, ...]) -> tuple[str, ...]:
        for origin in origins:
            parts = urlsplit(origin)
            if (
                parts.scheme not in {"http", "https"}
                or not parts.hostname
                or parts.username is not None
                or parts.password is not None
                or origin != f"{parts.scheme}://{parts.netloc}"
                or any(character.isspace() for character in origin)
                or "*" in origin
            ):
                raise ValueError("GRIDPULSE_CORS_ORIGINS entries must be exact HTTP(S) origins")
            # Accessing port also rejects malformed or out-of-range values.
            if parts.port is not None and parts.port == 0:
                raise ValueError("CORS origin ports must be non-zero")
        return origins
