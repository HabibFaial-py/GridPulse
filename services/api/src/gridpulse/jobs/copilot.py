"""Produce a reusable advisory digest from the existing analysis pipeline."""

from datetime import UTC, date, datetime, timedelta

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field

from gridpulse.api.analysis import calculate
from gridpulse.forecasting.planning import AnalysisInput
from gridpulse.forecasting.weather import KARACHI
from gridpulse.repositories.supabase import CloudError


class MessageRun(BaseModel):
    name: str = Field(max_length=120)
    start: AwareDatetime
    end: AwareDatetime


class SupplyInterval(BaseModel):
    start: AwareDatetime
    grid_available: bool
    battery_charge_kw: float = Field(ge=0, le=100)


class MessagePlan(BaseModel):
    net_grid_cost: float
    import_cost: float
    currency: str = Field(pattern=r"^[A-Z]{3}$")
    intervals: list[SupplyInterval] = Field(min_length=48, max_length=48)
    appliance_runs: list[MessageRun] = Field(max_length=6)


class MessageForecast(BaseModel):
    valid_from: AwareDatetime
    retrieved_at: AwareDatetime | None = None
    status: str = Field(max_length=20)
    daily_kwh: float = Field(ge=0)
    essential_kw: list[float] = Field(min_length=48, max_length=48)
    fixed_kw: list[float] = Field(min_length=48, max_length=48)


class MessageRisk(BaseModel):
    reliability: float = Field(ge=0, le=1)


class MessageRecommendation(BaseModel):
    reserve_soc: float = Field(ge=0, le=1)
    target_met: bool


class MessageComparison(BaseModel):
    deterministic_comparable: bool
    deterministic_cost_difference: float


class MessageInput(BaseModel):
    model_config = ConfigDict(allow_inf_nan=False)
    forecast: MessageForecast
    plan: MessagePlan
    optimized: MessageRisk
    recommendation: MessageRecommendation
    comparison: MessageComparison
    created_at: AwareDatetime | None = None


def snapshot_parts(record, configuration, result):
    forecast, plan = result["forecast"], result["plan"]
    return {
        "installation_id": record["id"],
        "analysis_date": forecast["valid_from"][:10],
        "configuration_snapshot": {
            "name": record["name"],
            "household_size": record["household_size"],
            "configuration": configuration,
            "schema_version": record["schema_version"],
            "updated_at": record.get("updated_at"),
        },
        "forecast_metadata": forecast,
        "optimization_result": plan,
        "baseline_result": result["baseline"],
        "risk_result": result["optimized"],
        "recommendations": {
            key: result[key]
            for key in (
                "recommendation",
                "candidate_failures",
                "comparison",
                "risk_inputs",
                "simulation_ms",
            )
        },
        "summary_metrics": {
            "cost": plan["net_grid_cost"],
            "reliability": result["optimized"]["reliability"],
            "solar_kwh": forecast["daily_kwh"],
        },
        "solver_status": plan["status"],
    }


def compact_analysis(analysis):
    result = analysis.model_dump(mode="json")
    for strategy in ("baseline", "optimized"):
        result[strategy].pop("scenarios", None)
    return result


def saved_message(record):
    return MessageInput.model_validate(
        {
            "forecast": record["forecast_metadata"],
            "plan": record["optimization_result"],
            "optimized": record["risk_result"],
            "created_at": record["created_at"],
            **record["recommendations"],
        }
    )


async def prepare_household(request, record, day: date):
    """Always plan from that installation's current validated saved settings."""
    offset = (day - datetime.now(KARACHI).date()).days
    if offset not in (0, 1):
        raise CloudError(422, "The daily planning window has ended.")
    config = dict(record["configuration"]) | {"day_offset": offset, "refresh": False}
    inputs = AnalysisInput.model_validate(config)
    result = compact_analysis(await calculate(inputs, request, target_day=day))
    return snapshot_parts(record, config, result)


def digest(data: MessageInput, base_url: str, now: datetime | None = None):
    current = (now or datetime.now(UTC)).astimezone(KARACHI)
    start = data.forecast.valid_from.astimezone(KARACHI)
    finish = start + timedelta(days=1)
    title = f"GridPulse daily plan · {start:%d %b %Y} (Karachi)"
    link = f"{base_url}/copilot"
    if current >= finish:
        return f"{title}\nThis planning day has ended. Open GridPulse for a current plan.\n{link}"
    f, plan = data.forecast, data.plan
    if f.status == "stale" or (f.retrieved_at and current - f.retrieved_at > timedelta(hours=6)):
        return f"{title}\nWeather inputs are stale. Refresh the analysis before acting.\n{link}"

    load = (sum(f.essential_kw) + sum(f.fixed_kw)) * 0.5
    elapsed = current > start
    lines = [
        title,
        f"Full-day estimate: {f.daily_kwh:.1f} kWh solar · {load:.1f} kWh fixed demand.",
        f"Estimated import cost: {plan.currency} {plan.import_cost:.0f}.",
    ]
    if f.status == "synthetic":
        lines.append("Solar uses the selected synthetic scenario.")
    if f.retrieved_at:
        lines.append(f"Weather retrieved {f.retrieved_at.astimezone(KARACHI):%d %b %H:%M} PKT.")
    if data.created_at:
        lines.append(f"Plan generated {data.created_at.astimezone(KARACHI):%d %b %H:%M} PKT.")
    if (
        data.comparison.deterministic_comparable
        and data.comparison.deterministic_cost_difference > 0
    ):
        lines.append(
            f"Modeled savings vs comparable baseline: {plan.currency} "
            f"{data.comparison.deterministic_cost_difference:.0f}."
        )
    lines.append(
        f"All essential demand served in {data.optimized.reliability:.1%} of simulated days."
    )
    lines.append(f"Modeled reserve preference: {data.recommendation.reserve_soc:.0%}.")
    if not data.recommendation.target_met:
        lines.append("The tested reserve settings fell short of the reliability target.")
    if elapsed:
        lines.append(
            "Only upcoming actions are shown. The plan assumes charge at midnight and "
            "cannot verify the battery's current charge."
        )
    else:
        lines.append("The plan assumes the starting charge saved for midnight.")

    upcoming_outages = []
    for i, slot in enumerate(plan.intervals):
        if not slot.grid_available and (i == 0 or plan.intervals[i - 1].grid_available):
            if slot.start >= current:
                upcoming_outages.append(slot.start.astimezone(KARACHI).strftime("%H:%M"))
    if upcoming_outages:
        lines.append(f"Scheduled outages start at {', '.join(upcoming_outages[:5])} PKT.")
    next_charge = next(
        (s.start for s in plan.intervals if s.start >= current and s.battery_charge_kw > 0.01), None
    )
    if next_charge:
        lines.append(f"Next planned charging slot: {next_charge.astimezone(KARACHI):%H:%M} PKT.")
    pending = sorted(
        (run for run in plan.appliance_runs if run.start >= current), key=lambda run: run.start
    )
    for run in pending:
        lines.append(
            f"{run.name}: {run.start.astimezone(KARACHI):%H:%M}–"
            f"{run.end.astimezone(KARACHI):%H:%M} PKT."
        )
    lines.append("Advisory plan · estimated demand and simulated reliability.")
    return "\n".join([*lines, link])
