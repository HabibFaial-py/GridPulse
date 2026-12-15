"""Supabase Auth validation and REST access with caller-scoped headers."""

import base64
import json
from time import time
from uuid import UUID

import httpx

from gridpulse.core.config import Settings


class CloudError(Exception):
    def __init__(self, status: int, message: str):
        self.status = status
        super().__init__(message)


class SupabaseRepository:
    def __init__(self, settings: Settings):
        self.settings = settings

    @property
    def configured(self):
        return bool(self.settings.supabase_url)

    async def user(self, token: str) -> UUID:
        # Supabase Auth validates project signature, expiry and user existence.
        if len(token) > 8192:
            raise CloudError(401, "Invalid access token.")
        headers = {
            "apikey": self.settings.supabase_publishable_key,
            "Authorization": f"Bearer {token}",
        }
        try:
            async with httpx.AsyncClient(timeout=8) as client:
                response = await client.get(
                    f"{self.settings.supabase_url}/auth/v1/user", headers=headers
                )
            if response.status_code in (400, 401, 403):
                raise CloudError(401, "Invalid or expired access token.")
            response.raise_for_status()
            subject = UUID(response.json()["id"])
            # Read claims only after the trusted project has validated this exact token.
            encoded = token.split(".")[1]
            claims = json.loads(base64.urlsafe_b64decode(encoded + "=" * (-len(encoded) % 4)))
            issuer = self.settings.supabase_jwt_issuer or f"{self.settings.supabase_url}/auth/v1"
            aud = claims.get("aud")
            if (
                claims.get("iss") != issuer
                or claims.get("sub") != str(subject)
                or claims.get("role") != "authenticated"
                or not (
                    aud == self.settings.supabase_jwt_audience
                    or isinstance(aud, list)
                    and self.settings.supabase_jwt_audience in aud
                )
                or claims.get("exp", 0) <= time()
                or claims.get("nbf", 0) > time()
            ):
                raise CloudError(401, "Invalid access token claims.")
            return subject
        except (TypeError, IndexError, AttributeError) as exc:
            raise CloudError(401, "Invalid access token claims.") from exc
        except (httpx.HTTPError, KeyError, ValueError) as exc:
            raise CloudError(503, "Account verification is temporarily unavailable.") from exc

    async def data(
        self, table, *, token=None, method="GET", params=None, body=None, privileged=False
    ):
        trusted_ops = {
            ("POST", "digital_twin_analyses"),
            ("GET", "household_installations"),
            ("GET", "energy_analyses"),
            ("POST", "energy_analyses"),
            ("GET", "notification_deliveries"),
        }
        trusted_ops.update(
            ("POST", f"rpc/gp_{rpc}")
            for rpc in (
                "scheduler_lock",
                "reserve_copilot",
                "confirm_copilot",
                "enqueue_jobs",
                "claim_job",
                "begin_email_delivery",
                "finish_email_job",
            )
        )
        if privileged and (token or (method, table) not in trusted_ops):
            raise RuntimeError("Unapproved privileged database operation")
        key = (
            self.settings.supabase_secret_key.get_secret_value()
            if privileged
            else self.settings.supabase_publishable_key
        )
        headers = {"apikey": key, "Prefer": "return=representation"}
        if token:
            headers["Authorization"] = f"Bearer {token}"
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                response = await client.request(
                    method,
                    f"{self.settings.supabase_url}/rest/v1/{table}",
                    headers=headers,
                    params=params,
                    json=body,
                )
            if response.status_code == 409 and table == "electricity_bills":
                if response.json().get("code") == "23505":
                    raise CloudError(409, "A bill already exists for this billing month.")
            if response.status_code in (400, 409, 422):
                raise CloudError(422, "The database rejected this configuration or relationship.")
            if response.status_code in (401, 403) and token:
                raise CloudError(403, "Access to this record was denied.")
            response.raise_for_status()
            return response.json() if response.content else []
        except (httpx.HTTPError, ValueError) as exc:
            raise CloudError(503, "Cloud storage is temporarily unavailable.") from exc

    async def rpc(self, name, body, *, token=None):
        return await self.data(
            f"rpc/gp_{name}", method="POST", body=body, token=token, privileged=token is None
        )

    async def delete_user(self, user: UUID):
        secret = self.settings.supabase_secret_key.get_secret_value()
        if not secret:
            raise CloudError(
                503, "Account deletion is unavailable until server storage is configured."
            )
        try:
            async with httpx.AsyncClient(timeout=10) as client:
                response = await client.delete(
                    f"{self.settings.supabase_url}/auth/v1/admin/users/{user}",
                    headers={"apikey": secret},
                )
                response.raise_for_status()
        except httpx.HTTPError:
            raise CloudError(503, "Account deletion could not be confirmed.") from None
