"""Brevo transactional email transport and attempt outcomes."""

from dataclasses import dataclass
from datetime import UTC, datetime
from email.utils import parsedate_to_datetime
from math import ceil

import httpx


@dataclass(frozen=True)
class Delivery:
    outcome: str
    category: str | None = None
    delay: int = 0
    provider_id: str | None = None


class BrevoClient:
    def __init__(self, key, sender_email, sender_name, reply_to="", *, transport=None):
        self.key = key
        self.sender = {"email": sender_email, "name": sender_name}
        self.reply_to = reply_to
        self.transport = transport

    async def send(self, recipient, message):
        payload = {
            "sender": self.sender,
            "to": [{"email": recipient}],
            "subject": message.subject,
            "textContent": message.text,
            "htmlContent": message.html,
            "tags": ["gridpulse"],
        }
        if self.reply_to:
            payload["replyTo"] = {"email": self.reply_to}
        try:
            async with httpx.AsyncClient(
                timeout=httpx.Timeout(8, connect=4), transport=self.transport, trust_env=False
            ) as client:
                response = await client.post(
                    "https://api.brevo.com/v3/smtp/email",
                    headers={"api-key": self.key},
                    json=payload,
                )
        except (httpx.ConnectError, httpx.ConnectTimeout, httpx.PoolTimeout):
            return Delivery("retry", "connection_failed", 60)
        except httpx.HTTPError:
            return Delivery("unknown", "transport_uncertain")
        if response.status_code == 429:
            return Delivery("retry", "brevo_rate_limit", retry_delay(response.headers))
        if 400 <= response.status_code < 500 and response.status_code not in (408, 409):
            return Delivery("failed", "brevo_rejected")
        if response.status_code == 201:
            try:
                provider_id = response.json()["messageId"]
                if isinstance(provider_id, str) and 0 < len(provider_id.strip()) <= 500:
                    return Delivery("sent", provider_id=provider_id.strip())
            except (TypeError, KeyError, ValueError):
                pass
        # These responses do not establish whether Brevo accepted the message.
        return Delivery("unknown", "brevo_uncertain")


def retry_delay(headers):
    delays = [30]
    for name in ("retry-after", "x-sib-ratelimit-reset"):
        value = headers.get(name)
        if not value:
            continue
        try:
            delay = int(value)
        except ValueError:
            if name != "retry-after":
                continue
            try:
                delay = ceil((parsedate_to_datetime(value) - datetime.now(UTC)).total_seconds())
            except (TypeError, ValueError, OverflowError):
                continue
        # A longer delay cannot fit any notification window. The runner expires it.
        delays.append(min(delay, 86400))
    return max(delays) if len(delays) > 1 else 60
