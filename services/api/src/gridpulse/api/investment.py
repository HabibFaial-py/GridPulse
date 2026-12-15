"""Investment transport. Historical weather is provisioned offline."""

from time import monotonic

from fastapi import APIRouter, Request
from starlette.concurrency import run_in_threadpool

from gridpulse.api.errors import error_response
from gridpulse.integrations.historical_weather import DEFAULT_YEAR, from_cache, year_path
from gridpulse.integrations.open_meteo import WeatherUnavailable
from gridpulse.optimization.dispatch import SolverUnavailable
from gridpulse.simulation.benchmark import published_benchmark
from gridpulse.simulation.historical import HistoricalFailure
from gridpulse.simulation.investment import InvestmentInput, evaluate

router = APIRouter(prefix="/api/v1/investment", tags=["Solar investment"])


@router.get("/options")
async def options(request: Request):
    archive = year_path(DEFAULT_YEAR, root=request.app.state.history_cache)
    return {"historical_year": DEFAULT_YEAR if archive.is_file() else None}


@router.get("/benchmark")
def benchmark():
    try:
        return published_benchmark()
    except (OSError, ValueError):
        return error_response(503, "benchmark_unavailable", "No published historical benchmark.")


@router.post("/analyses")
async def analyze(inputs: InvestmentInput, request: Request):
    slots = request.app.state.analysis_slots
    if slots.locked():
        return error_response(
            429, "analysis_busy", "Another energy analysis is running. Try again shortly."
        )
    try:
        async with slots:

            def compute():
                path = year_path(DEFAULT_YEAR, root=request.app.state.history_cache)
                archive = from_cache(path) if inputs.weather == "era5" else None
                return evaluate(inputs, DEFAULT_YEAR, archive, deadline=monotonic() + 24)

            return await run_in_threadpool(compute)
    except WeatherUnavailable as exc:
        return error_response(503, "historical_weather_unavailable", str(exc))
    except SolverUnavailable as exc:
        return error_response(503, "simulation_timeout", str(exc))
    except HistoricalFailure as exc:
        if "Time budget exhausted" in str(exc):
            return error_response(503, "simulation_timeout", "Use fewer quotations and try again.")
        return error_response(422, "simulation_failed", str(exc))
