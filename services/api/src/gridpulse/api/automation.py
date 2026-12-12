"""Account controls, signed Telegram webhook and authenticated scheduler."""

import hashlib
import re
import secrets
from datetime import time
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Request, Response
from pydantic import Field, field_validator

from gridpulse.api.accounts import Account
from gridpulse.domain.energy import EnergyModel
from gridpulse.jobs.copilot import MessageInput, digest, saved_message
from gridpulse.jobs.runner import run_jobs
from gridpulse.repositories.supabase import CloudError

router = APIRouter(prefix="/api/v1", tags=["Energy Copilot"])


def check_secret(provided: str, expected: str):
    if not expected or not secrets.compare_digest(provided.encode(), expected.encode()):
        raise CloudError(401, "Unauthorized automation request.")


def fingerprint(value: str):
    return hashlib.sha256(value.encode()).hexdigest()


def confirm_digest(code: str, secret: str):
    # The low-entropy human confirmation is peppered separately from the deep link.
    return fingerprint(secret + ":" + code)


class ConnectionCode(EnergyModel):
    code: Annotated[str, Field(pattern=r"^[0-9]{6}$")]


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


def availability(settings):
    return {
        "available": settings.telegram_configured,
        "delivery_enabled": settings.notifications_enabled,
    }


async def account_operation(account, action, **arguments):
    repo, token, _ = account
    options = availability(repo.settings)
    if not options["available"] and action == "status":
        return options | {"connected": False}
    if action != "disconnect" and not options["available"]:
        raise CloudError(503, "Telegram has yet to be configured.")
    result = await repo.rpc("telegram_account", {"action": action, **arguments}, token=token)
    if result.get("error"):
        raise CloudError(422, result["error"])
    return result | options


@router.post("/copilot/preview")
async def preview(inputs: MessageInput, request: Request):
    return {"text": digest(inputs, request.app.state.cloud.settings.app_public_url)}


@router.get("/account/notifications")
async def notification_status(account: Account):
    return await account_operation(account, "status")


@router.post("/account/notifications/link")
async def link_telegram(account: Account):
    token = secrets.token_urlsafe(32)
    response = await account_operation(account, "issue", value=fingerprint(token))
    username = account[0].settings.telegram_bot_username
    return response | {"link": f"https://t.me/{username}?start={token}"}


@router.post("/account/notifications/confirm")
async def confirm_telegram(code: ConnectionCode, account: Account):
    secret = account[0].settings.telegram_webhook_secret.get_secret_value()
    return await account_operation(account, "confirm", value=confirm_digest(code.code, secret))


@router.put("/account/notifications")
async def update_notifications(settings: NotificationSettings, account: Account):
    return await account_operation(account, "configure", config=settings.model_dump(mode="json"))


@router.post("/account/notifications/test")
async def test_notification(account: Account):
    if not account[0].settings.notifications_enabled:
        raise CloudError(503, "Telegram delivery is disabled on this server.")
    return await account_operation(account, "test")


@router.delete("/account/notifications")
async def disconnect(account: Account):
    return await account_operation(account, "disconnect")


@router.post("/account/delete", status_code=204)
async def delete_account(_confirmation: Deletion, account: Account):
    repo, _, user = account
    await repo.delete_user(user)
    return Response(status_code=204)


HELP = (
    "GridPulse provides advisory household plans. /today and /tomorrow show available "
    "plans, /status checks the connection, and /stop turns off automatic messages."
)


def bot_reply(result, code, settings, command):
    state = result["state"]
    if state == "confirm":
        return (
            f"Enter {code} in your signed-in GridPulse notification settings to confirm this chat."
        )
    if state in ("conflict", "expired"):
        return (
            "This link is expired or the chat is connected. Open GridPulse settings for a new link."
        )
    if state == "stopped":
        return "Daily messages are off. You can turn them back on in GridPulse settings."
    if command == "help":
        return HELP
    if state == "unlinked":
        return (
            f"Create a private chat link in GridPulse settings.\n{settings.app_public_url}/settings"
        )
    if state == "no_plan":
        return (
            f"No current saved plan for this day. Generate it at {settings.app_public_url}/copilot"
        )
    if state == "plan":
        return digest(saved_message(result["analysis"]), settings.app_public_url)
    state_text = "enabled" if result.get("enabled") and settings.notifications_enabled else "off"
    return (
        f"Telegram connected. Daily messages are {state_text}.\n{settings.app_public_url}/settings"
    )


@router.post("/telegram/webhook", include_in_schema=False)
async def telegram_webhook(request: Request):
    repo = request.app.state.cloud
    settings = repo.settings
    expected = settings.telegram_webhook_secret.get_secret_value()
    check_secret(request.headers.get("X-Telegram-Bot-Api-Secret-Token", ""), expected)
    if not settings.telegram_configured:
        raise CloudError(503, "Telegram has yet to be configured.")
    try:
        update = await request.json()
    except ValueError:
        raise CloudError(400, "Invalid Telegram update.") from None
    if not isinstance(update, dict):
        return {"ok": True}
    msg = update.get("message")
    update_id = update.get("update_id")
    if not isinstance(msg, dict) or type(update_id) is not int or not 0 <= update_id < 2**63:
        return {"ok": True}
    chat, sender, text = msg.get("chat"), msg.get("from"), msg.get("text")
    if not isinstance(chat, dict) or not isinstance(sender, dict) or not isinstance(text, str):
        return {"ok": True}
    chat_id = chat.get("id")
    if (
        chat.get("type") != "private"
        or type(chat_id) is not int
        or not 0 < chat_id < 2**63
        or sender.get("id") != chat_id
        or sender.get("is_bot")
        or len(text) > 256
    ):
        return {"ok": True}
    command_match = re.fullmatch(
        r"/(start|today|tomorrow|stop|help|status)(?:@(\w+))?(?: (\S+))?", text
    )
    if not command_match:
        return {"ok": True}
    command, username, token = command_match.groups()
    if username and username.lower() != settings.telegram_bot_username.lower():
        return {"ok": True}
    token_hash, code_hash, code = None, None, ""
    if token and command == "start" and re.fullmatch(r"[A-Za-z0-9_-]{43}", token):
        command = "link"
        token_hash = fingerprint(token)
        code = f"{secrets.randbelow(1_000_000):06d}"
        code_hash = confirm_digest(code, expected)
    result = await repo.rpc(
        "telegram_update",
        {
            "incoming_id": update_id,
            "incoming_chat": chat_id,
            "command": command,
            "token_hash": token_hash,
            "code_hash": code_hash,
        },
    )
    if result["state"] == "ignored":
        return {"ok": True}
    try:
        reply = bot_reply(result, code, settings, command)
    except (KeyError, ValueError, TypeError):
        reply = f"Generate a fresh plan at {settings.app_public_url}/copilot"
    # Telegram sends this direct command response. An inline reply has no delivery receipt.
    return {
        "method": "sendMessage",
        "chat_id": chat_id,
        "text": reply[:3900],
        "link_preview_options": {"is_disabled": True},
    }


@router.post("/internal/scheduler", include_in_schema=False)
async def scheduler(request: Request):
    settings = request.app.state.cloud.settings
    check_secret(
        request.headers.get("X-GridPulse-Scheduler-Secret", ""),
        settings.scheduler_secret.get_secret_value(),
    )
    if not settings.scheduler_configured:
        raise CloudError(503, "The durable scheduler has yet to be configured.")
    return await run_jobs(request)
