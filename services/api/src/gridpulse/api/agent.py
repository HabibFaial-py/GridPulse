"""Versioned energy conversation and owner-only proposal actions."""

import asyncio
from collections import OrderedDict
from dataclasses import dataclass
from datetime import datetime, timedelta
from uuid import UUID, uuid4

from fastapi import APIRouter, Request
from fastapi.encoders import jsonable_encoder
from pydantic import ValidationError

from gridpulse.agents.context import Intent
from gridpulse.agents.copilot import investigate
from gridpulse.agents.gemini_provider import Gemini
from gridpulse.agents.schemas import Confirm, Turn
from gridpulse.agents.science import reference
from gridpulse.api.accounts import Account, first
from gridpulse.forecasting.planning import AnalysisInput
from gridpulse.forecasting.weather import KARACHI
from gridpulse.integrations.open_meteo import WeatherUnavailable
from gridpulse.optimization.dispatch import InfeasibleDispatch, SolverUnavailable
from gridpulse.repositories.supabase import CloudError

router = APIRouter(prefix="/api/v1", tags=["Energy Copilot"])


@dataclass
class Entry:
    owner: UUID | None
    home: UUID | None
    version: str | None
    gemini: bool
    intent: Intent
    response: dict
    expires: datetime
    reviewed: bool = False
    confirmed: str | None = None


def initialize(app, settings):
    app.state.settings = settings
    app.state.agent_slots = asyncio.Semaphore(1)
    app.state.provider_factory = Gemini
    app.state.entries = OrderedDict()
    app.state.progress = {}


def capabilities(settings, user=None):
    enabled = settings.copilot_enabled
    evaluator = user is not None and any(
        str(user) == item.strip().lower() for item in settings.copilot_evaluators.split(",")
    )
    return dict(
        enabled=enabled,
        private=enabled and settings.copilot_private_context_enabled and user is not None,
        gemini=bool(
            enabled
            and evaluator
            and settings.gemini_model == "gemini-3.1-flash-lite"
            and settings.gemini_api_key.get_secret_value()
            and settings.supabase_secret_key.get_secret_value()
        ),
    )


@router.get("/copilot/capabilities")
async def public_capabilities(request: Request):
    return capabilities(request.app.state.settings)


@router.get("/account/copilot/capabilities")
async def account_capabilities(request: Request, account: Account):
    settings = request.app.state.settings
    allowed = capabilities(settings, account[2])
    return {**allowed, "guide_gemini": allowed["gemini"] and settings.guide_gemini_enabled}


@router.get("/copilot/progress/{key}")
async def progress(request: Request, key: UUID):
    return {"completed": request.app.state.progress.get((None, key), [])}


@router.get("/account/copilot/progress/{key}")
async def private_progress(request: Request, key: UUID, account: Account):
    return {"completed": request.app.state.progress.get((account[2], key), [])}


async def household(account, home):
    repo, token, user = account
    return first(
        await repo.data(
            "household_installations",
            token=token,
            params={
                "id": f"eq.{home}",
                "owner_id": f"eq.{user}",
                "limit": 1,
                "select": "configuration,updated_at",
            },
        )
    )


def lookup(state, key, owner):
    entry = state.entries.get(key)
    if not entry or entry.owner != owner or entry.expires <= datetime.now(KARACHI):
        raise CloudError(404, "This result expired or is unavailable. Start a new conversation.")
    return entry


async def run(request, turn, account=None):
    state = request.app.state
    owner = account[2] if account else None
    allowed = capabilities(state.settings, owner)
    if not allowed["enabled"]:
        raise CloudError(503, "Energy Copilot is disabled.")
    if turn.installation_id and not allowed["private"]:
        raise CloudError(403, "Private context is disabled.")
    if turn.gemini and (not allowed["gemini"] or not turn.eligible or turn.installation_id):
        raise CloudError(403, "Gemini requires eligible reference-only evaluator access.")
    if state.agent_slots.locked():
        raise CloudError(429, "Copilot is busy. Retry shortly.")
    async with state.agent_slots:
        progress = []
        state.progress[owner, turn.request_id] = progress
        try:
            async with asyncio.timeout(state.settings.copilot_request_timeout_seconds):
                version = None
                config = reference()
                if turn.installation_id:
                    record = await household(account, turn.installation_id)
                    config = AnalysisInput.model_validate(record["configuration"])
                    version = record["updated_at"]
                previous = None
                if turn.previous:
                    entry = lookup(state, turn.previous, owner)
                    if (entry.home, entry.version, entry.gemini) != (
                        turn.installation_id,
                        version,
                        turn.gemini,
                    ):
                        raise CloudError(409, "Context changed. Reset this conversation.")
                    previous = entry.intent
                intent, response = await investigate(
                    state, turn, config, account, previous, request.is_disconnected, progress
                )
                key = uuid4()
                expires = datetime.now(KARACHI) + timedelta(minutes=15)
                if row := response["results"].get("replan_energy"):
                    expires = min(expires, row["starts_at"])
                response.update(
                    id=key,
                    expires_at=expires,
                    reference=not bool(turn.installation_id),
                    provider="gemini" if turn.gemini else "local",
                )
                entries = state.entries
                for stale in [k for k, e in entries.items() if e.expires <= datetime.now(KARACHI)]:
                    del entries[stale]
                if len(entries) >= 128:
                    entries.popitem(last=False)
                entries[key] = Entry(
                    owner, turn.installation_id, version, turn.gemini, intent, response, expires
                )
                return response
        except TimeoutError:
            raise CloudError(504, "Calculation timed out. Try a smaller question.") from None
        except (ValidationError, ValueError, ArithmeticError, InfeasibleDispatch):
            raise CloudError(
                422, "Check charge, appliance windows, scenario values or tool arguments."
            ) from None
        except WeatherUnavailable:
            raise CloudError(503, "Weather unavailable. Retry or choose simulated solar.") from None
        except SolverUnavailable:
            raise CloudError(503, "Solver unavailable. Retry shortly.") from None
        finally:
            state.progress.pop((owner, turn.request_id), None)


@router.post("/copilot/turns")
async def public_turn(request: Request, turn: Turn):
    return await run(request, turn)


@router.post("/account/copilot/turns")
async def account_turn(request: Request, turn: Turn, account: Account):
    return await run(request, turn, account)


@router.get("/account/copilot/proposals/{key}")
async def review(key: UUID, request: Request, account: Account):
    state = request.app.state
    entry = lookup(state, key, account[2])
    if not entry.home or not capabilities(state.settings, account[2])["private"]:
        raise CloudError(403, "Only private local plans can be saved.")
    if "propose_plan" not in entry.response["results"]:
        raise CloudError(404, "Request a plan proposal first.")
    current = await household(account, entry.home)
    if current["updated_at"] != entry.version:
        raise CloudError(409, "Household changed. Recalculate.")
    entry.reviewed = True
    return entry.response


@router.post("/account/copilot/proposals/{key}/confirm")
async def confirm(key: UUID, request: Request, body: Confirm, account: Account):
    state = request.app.state
    repo, _, user = account
    entry = lookup(state, key, user)
    if not (
        entry.reviewed
        and entry.home
        and body.confirmed
        and capabilities(state.settings, user)["private"]
    ):
        raise CloudError(403, "Review the proposal and confirm explicitly.")
    if entry.confirmed:
        if entry.confirmed != body.action:
            raise CloudError(409, "Already confirmed.")
        return {"saved": True}
    if not state.settings.supabase_secret_key.get_secret_value():
        raise CloudError(503, "Plan storage is unavailable.")
    results = entry.response["results"]
    proposal = results["propose_plan"]
    if body.action == "update_capacity" and not proposal["can_update"]:
        raise CloudError(422, "No capacity change proposed.")
    snapshot = results[proposal["result"]]
    ok = await repo.rpc(
        "confirm_copilot",
        jsonable_encoder(
            dict(
                p_user=user,
                p_home=entry.home,
                p_id=key,
                p_version=entry.version,
                p_expires=entry.expires,
                p_action=body.action,
                p_snapshot={**snapshot, "original_kwh": proposal["original_kwh"]},
            )
        ),
    )
    if ok is not True:
        raise CloudError(409, "Proposal expired or household changed. Recalculate.")
    entry.confirmed = body.action
    return {"saved": True}


@router.get("/account/copilot/plans/{home}")
async def saved(home: UUID, account: Account):
    repo, token, user = account
    return await repo.data(
        "copilot_plans",
        token=token,
        params={
            "installation_id": f"eq.{home}",
            "owner_id": f"eq.{user}",
            "select": "created_at,action,snapshot",
            "order": "created_at.desc",
            "limit": 3,
        },
    )
