"""Email preferences, advisory previews and authenticated scheduling."""

import secrets
from dataclasses import asdict
from datetime import time
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Request, Response
from pydantic import Field, field_validator

from gridpulse.api.accounts import Account
from gridpulse.domain.energy import EnergyModel
from gridpulse.jobs.copilot import MessageInput
from gridpulse.jobs.email import plan_email
from gridpulse.jobs.runner import run_jobs
from gridpulse.repositories.supabase import CloudError

router = APIRouter(prefix="/api/v1", tags=["Energy Copilot"])


class NotificationSettings(EnergyModel):
    enabled: bool
    installation_id: Annotated[UUID, Field(strict=False)] | None
    timezone: Annotated[str, Field(min_length=1, max_length=64)]
    delivery_time: Annotated[time, Field(strict=False)]
    plan_day: Literal[0, 1]

    @field_validator("timezone")
    @classmethod
    def valid_timezone(cls, value):
        try:
            ZoneInfo(value)
        except (ZoneInfoNotFoundError, ValueError):
            raise ValueError("Choose a valid IANA timezone.") from None
        return value

    @field_validator("delivery_time")
    @classmethod
    def wall_clock(cls, value):
        if value.tzinfo is not None:
            raise ValueError("Enter a delivery time without an offset.")
        return value


class Deletion(EnergyModel):
    confirmation: Literal["DELETE"]


async def account_operation(account, action, config=None):
    repo, token, _ = account
    settings = repo.settings
    options = {
        "available": settings.brevo_configured and settings.scheduler_configured,
        "delivery_enabled": settings.notifications_enabled,
    }
    if action == "test" and not options["delivery_enabled"]:
        raise CloudError(503, "Test email delivery is disabled on this server.")
    result = await repo.rpc(
        "email_account", {"action": action, "config": config or {}}, token=token
    )
    if result.get("error"):
        raise CloudError(429 if result.get("rate_limited") else 422, result["error"])
    return result | options


@router.post("/copilot/preview")
async def preview(inputs: MessageInput, request: Request):
    return asdict(plan_email(inputs, request.app.state.cloud.settings.app_public_url))


@router.get("/account/notifications")
async def notification_status(account: Account):
    return await account_operation(account, "status")


@router.put("/account/notifications")
async def update_notifications(settings: NotificationSettings, account: Account):
    return await account_operation(account, "configure", settings.model_dump(mode="json"))


@router.post("/account/notifications/test")
async def test_notification(request: Request, account: Account):
    if await request.body():
        raise CloudError(422, "A test email uses your verified account email.")
    return await account_operation(account, "test")


@router.delete("/account/notifications")
async def unsubscribe(account: Account):
    return await account_operation(account, "unsubscribe")


@router.post("/account/delete", status_code=204)
async def delete_account(_confirmation: Deletion, account: Account):
    repo, _, user = account
    await repo.delete_user(user)
    return Response(status_code=204)


@router.post("/internal/scheduler", include_in_schema=False)
async def scheduler(request: Request):
    settings = request.app.state.cloud.settings
    provided = request.headers.get("X-GridPulse-Scheduler-Secret", "")
    expected = settings.scheduler_secret.get_secret_value()
    if not expected or not secrets.compare_digest(provided.encode(), expected.encode()):
        raise CloudError(401, "Unauthorized automation request.")
    if not settings.scheduler_configured:
        raise CloudError(503, "The durable scheduler has yet to be configured.")
    return await run_jobs(request)
