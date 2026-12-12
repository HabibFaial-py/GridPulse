"""Forecast and risk-analysis routes sharing weather data and bounded CPU execution."""

from datetime import datetime, timedelta

from fastapi import APIRouter, Request
from fastapi.responses import Response
from pydantic import ValidationError
from starlette.concurrency import run_in_threadpool

from gridpulse.api.analysis_models import AnalysisResult, ForecastResult
from gridpulse.api.errors import error_response
from gridpulse.forecasting.planning import AnalysisInput, build_day, get_weather
from gridpulse.forecasting.replanning import ReplanInput, ReplanResult, replan
from gridpulse.forecasting.weather import KARACHI
from gridpulse.integrations.open_meteo import WeatherUnavailable
from gridpulse.optimization.dispatch import InfeasibleDispatch, SolverUnavailable
from gridpulse.simulation.analysis import compare
from gridpulse.simulation.reference import create_reference_household

router = APIRouter(prefix="/api/v1", tags=["Energy intelligence"])


async def execute(inputs, request, with_risk):
    try:
        result = await calculate(inputs, request, with_risk)
        return Response(result.model_dump_json(), media_type="application/json")
    except WeatherUnavailable as exc:
        return error_response(503, "weather_unavailable", str(exc))
    except InfeasibleDispatch as exc:
        return error_response(422, "infeasible_dispatch", str(exc))
    except SolverUnavailable as exc:
        return error_response(503, "solver_unavailable", str(exc))


async def calculate(inputs, request, with_risk=True, *, target_day=None):
    day = target_day or (datetime.now(KARACHI).date() + timedelta(days=inputs.day_offset))
    weather, status = await get_weather(
        request.app.state.weather, inputs, day, inputs.solar or create_reference_household().solar
    )
    slots = request.app.state.analysis_slots
    if slots.locked():
        raise SolverUnavailable("Analysis capacity is in use. Retry shortly.")
    async with slots:

        def compute():
            home, forecast = build_day(inputs, day, weather, status)
            result = (
                AnalysisResult.model_validate(compare(home, forecast, inputs))
                if with_risk
                else ForecastResult.model_validate(forecast)
            )
            return result

        return await run_in_threadpool(compute)


@router.post("/forecast", response_model=ForecastResult)
async def forecast(inputs: AnalysisInput, request: Request):
    """Physical solar forecast, aligned weather, provenance and estimated demand."""
    return await execute(inputs, request, False)


@router.post("/configuration/validate", status_code=204)
async def validate_configuration(_inputs: AnalysisInput):
    return Response(status_code=204)


@router.post("/analysis", response_model=AnalysisResult)
async def analysis(inputs: AnalysisInput, request: Request):
    """Compare deterministic dispatch and stochastic risk on the selected day."""
    return await execute(inputs, request, True)


@router.post("/replan", response_model=ReplanResult)
async def remaining_day(inputs: ReplanInput, request: Request):
    """Recalculate a plan using a charge reported for the next interval boundary."""
    requested_day = datetime.now(KARACHI).date()
    config = inputs.configuration
    battery = config.battery or create_reference_household().battery
    if not battery.min_soc <= inputs.reported_soc <= battery.max_soc:
        return error_response(422, "invalid_charge", "Use a charge within your battery limits.")
    try:
        weather, status = await get_weather(
            request.app.state.weather,
            config,
            requested_day,
            config.solar or create_reference_household().solar,
        )
        slots = request.app.state.analysis_slots
        if slots.locked():
            raise SolverUnavailable("Analysis capacity is in use. Retry shortly.")
        async with slots:
            now = datetime.now(KARACHI)
            if now.date() != requested_day:
                return error_response(
                    409, "day_ended", "The day changed. Confirm your charge and try again."
                )
            result = await run_in_threadpool(replan, inputs, now, weather, status)
            if result.starts_at <= datetime.now(KARACHI):
                return error_response(
                    409,
                    "boundary_elapsed",
                    "The next interval started during calculation. Confirm your charge and retry.",
                )
            return result
    except ValidationError:
        return error_response(
            422, "invalid_replan", "Check the remaining appliance windows and equipment limits."
        )
    except WeatherUnavailable as exc:
        return error_response(503, "weather_unavailable", str(exc))
    except InfeasibleDispatch as exc:
        return error_response(422, "infeasible_dispatch", str(exc))
    except SolverUnavailable as exc:
        return error_response(503, "solver_unavailable", str(exc))
