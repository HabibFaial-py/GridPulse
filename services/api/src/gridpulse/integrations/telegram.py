"""Send plain-text Telegram messages with explicit uncertainty at the delivery boundary."""

import logging
from dataclasses import dataclass

import httpx

logger = logging.getLogger("uvicorn.error.gridpulse.telegram")


@dataclass(frozen=True)
class Delivery:
    outcome: str
    category: str | None = None
    delay: int = 0


class TelegramClient:
    def __init__(self, token: str, transport=None):
        self.token = token
        self.transport = transport
        # The Bot API places its credential in the URL. Suppress HTTP client request logs.
        logging.getLogger("httpx").setLevel(logging.WARNING)
        logging.getLogger("httpcore").setLevel(logging.WARNING)

    async def send(self, chat: int, text: str) -> Delivery:
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(8, connect=4), transport=self.transport, trust_env=False
            ) as client:
                response = await client.post(
                    f"https://api.telegram.org/bot{self.token}/sendMessage",
                    json={
                        "chat_id": chat,
                        "text": text[:3900],
                        "link_preview_options": {"is_disabled": True},
                    },
                )
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
            return Delivery("retry", "connection_failed", 60)
        except httpx.HTTPError:
            return Delivery("unknown", "transport_uncertain")
        try:
            body = response.json()
        except ValueError:
            if response.status_code == 429:
                return Delivery("retry", "telegram_rate_limit", 60)
            return Delivery("unknown", "unreadable_response")
        if not isinstance(body, dict):
            return Delivery("unknown", "unreadable_response")
        if response.is_success and body.get("ok") is True and isinstance(body.get("result"), dict):
            if type(body["result"].get("message_id")) is int:
                return Delivery("sent")
        if response.status_code == 429 or body.get("error_code") == 429:
            parameters = body.get("parameters")
            delay = parameters.get("retry_after") if isinstance(parameters, dict) else None
            return Delivery(
                "retry", "telegram_rate_limit", max(30, delay) if type(delay) is int else 60
            )
        if response.status_code in (400, 401, 403, 404) or body.get("error_code") in (
            400,
            401,
            403,
            404,
        ):
            return Delivery("failed", "telegram_rejected")
        return Delivery("unknown", "telegram_uncertain")
