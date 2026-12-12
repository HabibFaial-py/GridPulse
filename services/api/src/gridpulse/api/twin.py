"""One curated public installation, with a single in-flight refresh per process."""

import asyncio
from datetime import UTC, datetime, timedelta

from fastapi import APIRouter, Request

from gridpulse.api.analysis import calculate
from gridpulse.forecasting.planning import AnalysisInput
from gridpulse.forecasting.weather import KARACHI
from gridpulse.integrations.open_meteo import WeatherUnavailable
from gridpulse.jobs.copilot import compact_analysis
from gridpulse.optimization.dispatch import InfeasibleDispatch, SolverUnavailable
from gridpulse.repositories.supabase import CloudError
from gridpulse.simulation.reference import create_reference_household

router = APIRouter(prefix="/api/v1", tags=["Public Digital Twin"])


class TwinCache:
    def __init__(self):
        self.lock = asyncio.Lock()
        self.latest = None
        self.retry_after = datetime.min.replace(tzinfo=UTC)
        self.read_after = datetime.min.replace(tzinfo=UTC)
        self.history = []

    async def latest_analysis(self, request, refresh=False, *, scheduled=False):
        current_day = datetime.now(KARACHI).date().isoformat()
        async with self.lock:
            now = datetime.now(UTC)
            repo = request.app.state.cloud
            automated = repo.settings.scheduler_configured
            if automated and not scheduled:
                if now >= self.read_after:
                    self.read_after = now + timedelta(seconds=30)
                    try:
                        records = await repo.data(
                            "digital_twin_analyses",
                            params={
                                "reference_id": "eq.karachi",
                                "order": "generated_at.desc",
                                "limit": 1,
                            },
                        )
                        if records:
                            self.latest = records[0]
                        self.history = await repo.data(
                            "digital_twin_analyses",
                            params={
                                "reference_id": "eq.karachi",
                                "order": "generated_at.desc",
                                "limit": 24,
                                "select": "generated_at,analysis_date,freshness,summary",
                            },
                        )
                    except CloudError:
                        self.read_after = now + timedelta(seconds=15)
                if self.latest is None:
                    raise CloudError(503, "The scheduler has yet to publish a Karachi analysis.")
                age = now - datetime.fromisoformat(self.latest["generated_at"])
                stale = (
                    age > timedelta(hours=2)
                    or self.latest["analysis_date"] != current_day
                    or self.latest["freshness"] == "stale"
                )
                return self.latest | {
                    "cache_status": "stale" if stale else "cached",
                    "automatic": True,
                    "history": self.history,
                }
            if (self.latest is None or scheduled) and repo.configured:
                try:
                    records = await repo.data(
                        "digital_twin_analyses",
                        params={
                            "reference_id": "eq.karachi",
                            "order": "generated_at.desc",
                            "limit": 1,
                        },
                    )
                    if records:
                        self.latest = records[0]
                except CloudError:
                    if scheduled:
                        raise
            if scheduled and self.latest:
                generated_at = datetime.fromisoformat(self.latest["generated_at"])
                if (
                    generated_at >= now.replace(minute=0, second=0, microsecond=0)
                    and self.latest["analysis_date"] == current_day
                    and self.latest["freshness"] in ("live", "cached")
                ):
                    return self.latest | {"cache_status": "cached"}
            if self.latest and self.latest["analysis_date"] == current_day:
                age = now - datetime.fromisoformat(self.latest["generated_at"])
                max_age = timedelta(minutes=2 if refresh else 30)
                if self.latest["freshness"] in ("stale", "synthetic"):
                    max_age = min(max_age, timedelta(minutes=5))
                if not scheduled and age < max_age:
                    return self.latest | {"cache_status": "cached"}
            if not scheduled and self.latest and now < self.retry_after:
                return self.latest | {"cache_status": "stale"}

            configuration = {}
            if repo.configured:
                try:
                    records = await repo.data(
                        "digital_twin_reference", params={"id": "eq.karachi", "limit": 1}
                    )
                    if records:
                        configuration = records[0]["configuration"]
                except CloudError:
                    if scheduled:
                        raise
            inputs = AnalysisInput.model_validate(configuration).model_copy(
                update={"mode": "live", "day_offset": 0, "solar_multiplier": 1, "refresh": refresh}
            )
            try:
                try:
                    result = await calculate(inputs, request)
                except WeatherUnavailable:
                    if scheduled:
                        raise
                    if (
                        self.latest
                        and self.latest["freshness"] != "synthetic"
                        and now - datetime.fromisoformat(self.latest["generated_at"])
                        < timedelta(hours=6)
                    ):
                        self.retry_after = now + timedelta(minutes=2)
                        return self.latest | {"cache_status": "stale"}
                    result = await calculate(
                        inputs.model_copy(update={"mode": "synthetic"}), request
                    )
            except (SolverUnavailable, InfeasibleDispatch) as exc:
                if scheduled:
                    raise
                if self.latest and now - datetime.fromisoformat(
                    self.latest["generated_at"]
                ) < timedelta(hours=6):
                    self.retry_after = now + timedelta(minutes=2)
                    return self.latest | {"cache_status": "stale"}
                raise CloudError(503, "The public analysis is temporarily unavailable.") from exc
            result = compact_analysis(result)
            forecast = result["forecast"]
            reference = create_reference_household()
            solar = inputs.solar or reference.solar
            result["reference_system"] = {
                "solar_kw": solar.rated_dc_kw,
                "inverter_kw": solar.inverter_ac_kw,
                "battery_kwh": (inputs.battery or reference.battery).capacity_kwh,
            }
            if scheduled and forecast["status"] == "stale":
                raise WeatherUnavailable("A fresh public forecast is currently unavailable.")
            generated = datetime.now(UTC).isoformat()
            entry = {
                "reference_id": "karachi",
                "analysis_date": forecast["valid_from"][:10],
                "forecast_retrieved_at": forecast["retrieved_at"],
                "generated_at": generated,
                "freshness": forecast["status"],
                "analysis": result,
                "summary": {
                    "solar_kwh": forecast["daily_kwh"],
                    "cost": result["plan"]["net_grid_cost"],
                    "reliability": result["optimized"]["reliability"],
                },
            }
            if repo.settings.supabase_secret_key.get_secret_value():
                try:
                    await repo.data(
                        "digital_twin_analyses", method="POST", body=entry, privileged=True
                    )
                except CloudError:
                    if scheduled:
                        raise
            self.latest = entry
            self.read_after = now
            return self.latest | {"cache_status": "generated"}


@router.get("/twin")
async def twin(request: Request, refresh: bool = False):
    result = await request.app.state.twin.latest_analysis(request, refresh)
    return result | {"system": result.get("analysis", {}).get("reference_system")}
