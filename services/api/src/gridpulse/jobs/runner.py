"""Process a bounded batch under a durable scheduler lease."""

import json
import logging
from datetime import date
from time import monotonic
from uuid import uuid4

from pydantic import ValidationError

from gridpulse.api.analysis import calculate
from gridpulse.forecasting.planning import AnalysisInput
from gridpulse.integrations.open_meteo import WeatherUnavailable
from gridpulse.integrations.telegram import Delivery
from gridpulse.jobs.copilot import digest, prepare_household, saved_message
from gridpulse.optimization.dispatch import InfeasibleDispatch, SolverUnavailable
from gridpulse.repositories.supabase import CloudError

logger = logging.getLogger("uvicorn.error.gridpulse.jobs")


async def row(repo, table, **filters):
    rows = await repo.data(table, privileged=True, params={"limit": 1, **filters})
    return rows[0] if rows else None


async def process(job, request, run_id):
    state = request.app.state
    repo = state.cloud
    settings = repo.settings
    if job["kind"] == "weather":
        await calculate(AnalysisInput(refresh=True), request, with_risk=False)
        return Delivery("completed"), None
    if job["kind"] == "twin":
        await state.twin.latest_analysis(request, refresh=True, scheduled=True)
        return Delivery("completed"), None

    notice = await row(repo, "notification_deliveries", id=f"eq.{job['notification_id']}")
    if not notice or notice["status"] != "pending":
        return Delivery("cancelled", "notification_cancelled"), None
    if not settings.notifications_enabled:
        return Delivery("cancelled", "notifications_disabled"), None
    installation = None
    if notice["installation_id"]:
        installation = await row(
            repo,
            "household_installations",
            id=f"eq.{notice['installation_id']}",
            owner_id=f"eq.{notice['owner_id']}",
        )
    if job["kind"] == "analysis":
        if installation is None:
            return Delivery("cancelled", "household_missing"), None
        key = f"daily:{notice['id']}:{installation['updated_at']}"
        saved = await row(repo, "energy_analyses", automation_key=f"eq.{key}")
        if saved is None:
            try:
                snapshot = await prepare_household(
                    request, installation, date.fromisoformat(notice["target_date"])
                )
            except InfeasibleDispatch:
                # The sender gives a truthful unavailable message for this window.
                return Delivery("ready", "infeasible"), None
            snapshot.update(owner_id=notice["owner_id"], automation_key=key)
            try:
                records = await repo.data(
                    "energy_analyses", method="POST", body=snapshot, privileged=True
                )
                saved = records[0]
            except CloudError as exc:
                if exc.status != 422:
                    raise
                saved = await row(repo, "energy_analyses", automation_key=f"eq.{key}")
                if saved is None:
                    raise
        return Delivery("ready"), saved["id"]

    if notice["notification_type"] == "test":
        message = "GridPulse test notification. Telegram is connected to your account."
    else:
        saved = None
        if notice["analysis_id"] and installation:
            saved = await row(
                repo,
                "energy_analyses",
                id=f"eq.{notice['analysis_id']}",
                owner_id=f"eq.{notice['owner_id']}",
                installation_id=f"eq.{installation['id']}",
            )
        if (
            saved
            and saved["configuration_snapshot"].get("updated_at") == installation["updated_at"]
        ):
            message = digest(saved_message(saved), settings.app_public_url)
        else:
            message = (
                "GridPulse could not prepare a current household plan for this delivery window. "
                f"Review your household and rerun the plan at {settings.app_public_url}/copilot"
            )

    recipient = await repo.rpc("begin_delivery", {"job_id": job["id"], "run_id": run_id})
    if not recipient:
        return Delivery("cancelled", "subscription_changed"), None
    return await state.telegram.send(recipient["chat_id"], message), None


async def run_jobs(request):
    repo = request.app.state.cloud
    settings = repo.settings
    run_id = str(uuid4())
    if not await repo.rpc("scheduler_lock", {"run_id": run_id, "seconds": 360}):
        return {"status": "busy", "jobs": []}
    deadline = monotonic() + 110
    outcomes = []
    try:
        await repo.rpc("enqueue_jobs", {"daily_enabled": settings.notifications_enabled})
        for _ in range(settings.job_batch_size):
            if monotonic() >= deadline:
                break
            claimed = await repo.rpc(
                "claim_job",
                {
                    "run_id": run_id,
                    "seconds": settings.job_lease_seconds,
                    "max_attempts": settings.job_max_attempts,
                },
            )
            if not claimed:
                break
            job = claimed[0]
            saved_id = None
            try:
                outcome, saved_id = await process(job, request, run_id)
            except (WeatherUnavailable, SolverUnavailable):
                if job["kind"] == "analysis" and job["attempts"] >= settings.job_max_attempts:
                    outcome = Delivery("ready", "analysis_unavailable")
                else:
                    outcome = Delivery("retry", "analysis_unavailable")
            except CloudError as exc:
                outcome = Delivery(
                    "retry" if exc.status >= 500 else "failed", "storage_or_configuration"
                )
            except (ValidationError, InfeasibleDispatch, KeyError, ValueError):
                outcome = Delivery("failed", "invalid_plan")
            if outcome.outcome == "retry" and job["attempts"] >= settings.job_max_attempts:
                outcome = Delivery("failed", outcome.category)
            delay = outcome.delay or min(900, 60 * 2 ** (job["attempts"] - 1))
            await repo.rpc(
                "finish_job",
                {
                    "job_id": job["id"],
                    "run_id": run_id,
                    "outcome": outcome.outcome,
                    "category": outcome.category,
                    "retry_seconds": delay,
                    "saved_analysis": saved_id,
                },
            )
            summary = {"kind": job["kind"], "status": outcome.outcome, "category": outcome.category}
            logger.info(json.dumps({"event": "automation_job", **summary}))
            outcomes.append(summary)
    finally:
        await repo.rpc("scheduler_lock", {"run_id": run_id, "seconds": 0})
    return {"status": "completed", "jobs": outcomes}
