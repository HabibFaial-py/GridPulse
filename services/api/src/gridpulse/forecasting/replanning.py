"""Remaining-day advisory dispatch on Karachi half-hour boundaries."""

from datetime import datetime, timedelta
from typing import Annotated, Literal

from pydantic import AwareDatetime, Field

from gridpulse.domain.energy import EnergyModel, Fraction
from gridpulse.forecasting.planning import AnalysisInput, ApplianceInput, build_day
from gridpulse.forecasting.weather import KARACHI
from gridpulse.optimization.dispatch import InfeasibleDispatch, optimize_dispatch
from gridpulse.optimization.models import DispatchPlan


class RunningAppliance(EnergyModel):
    index: Annotated[int, Field(ge=0, le=5)]
    slots_left: Annotated[int, Field(ge=1, le=48)]


class ReplanInput(EnergyModel):
    configuration: AnalysisInput
    reported_soc: Fraction
    grid: Literal["as_planned", "outage", "available"] = "as_planned"
    grid_slots: Annotated[int, Field(ge=1, le=48)] = 4
    completed: Annotated[list[int], Field(max_length=6)] = []
    running: Annotated[list[RunningAppliance], Field(max_length=6)] = []


class ReplanResult(EnergyModel):
    demand_warning: str | None = None
    starts_at: AwareDatetime
    start_slot: int
    plan: DispatchPlan
    forecast_status: Literal["live", "cached", "stale", "synthetic"]
    forecast_retrieved_at: AwareDatetime | None
    essential_kw: list[float]
    fixed_kw: list[float]
    import_prices: list[float]
    export_prices: list[float]
    applied_grid_slots: int


def replan(inputs: ReplanInput, now: datetime, weather, status) -> ReplanResult:
    local = now.astimezone(KARACHI)
    midnight = local.replace(hour=0, minute=0, second=0, microsecond=0)
    # Even an exact boundary must leave time to apply the resulting advisory.
    start = int((local - midnight) // timedelta(minutes=30)) + 1
    if start >= 48:
        raise InfeasibleDispatch("Today's last interval has started. Make a plan for tomorrow.")

    config = inputs.configuration
    outages = set(config.scheduled_outage_slots)
    affected = set(range(start, min(48, start + inputs.grid_slots)))
    if inputs.grid == "outage":
        outages.update(affected)
    elif inputs.grid == "available":
        outages.difference_update(affected)

    appliances = config.load.appliances
    running = {item.index: item.slots_left for item in inputs.running}
    if len(running) != len(inputs.running):
        raise InfeasibleDispatch("List a running appliance only once.")
    if inputs.completed or running:
        if appliances is None or any(
            not 0 <= index < len(appliances) for index in [*inputs.completed, *running]
        ):
            raise InfeasibleDispatch("Check the appliance updates against the household list.")
        if set(inputs.completed).intersection(running):
            raise InfeasibleDispatch("An appliance cannot be both finished and running.")
        updated = []
        for index, appliance in enumerate(appliances):
            if index in inputs.completed:
                continue
            if index in running:
                remaining = running[index]
                if not 1 <= remaining <= min(appliance.slots, 48 - start):
                    raise InfeasibleDispatch(f"Check the remaining runtime for {appliance.name}.")
                appliance = ApplianceInput(
                    name=appliance.name,
                    power_kw=appliance.power_kw,
                    slots=remaining,
                    first_slot=start,
                    end_slot=start + remaining,
                )
            updated.append(appliance)
        appliances = updated

    revised = AnalysisInput.model_validate(
        {
            **config.model_dump(),
            "day_offset": 0,
            "midnight_soc": inputs.reported_soc,
            "scheduled_outage_slots": sorted(outages),
            "load": {**config.load.model_dump(), "appliances": appliances},
        }
    )
    home, forecast = build_day(revised, midnight.date(), weather, status, original_load=config.load)
    # A default daily refill target derives from the saved midnight assumption,
    # rather than requiring a mid-day report to become the new end-of-day target.
    policy = revised.policy
    if policy.terminal_soc is None:
        policy = policy.model_copy(update={"terminal_soc": config.midnight_soc})
    plan = optimize_dispatch(home, policy, start_slot=start)
    return ReplanResult(
        demand_warning=forecast["demand"]["assumption"] if forecast["demand"]["fallback"] else None,
        starts_at=home.intervals[start].start,
        start_slot=start,
        plan=plan,
        forecast_status=forecast["status"],
        forecast_retrieved_at=forecast["retrieved_at"],
        essential_kw=forecast["essential_kw"][start:],
        fixed_kw=forecast["fixed_kw"][start:],
        import_prices=[slot.import_price_per_kwh for slot in home.intervals[start:]],
        export_prices=[
            slot.export_price_per_kwh
            if policy.export_price_per_kwh is None
            else policy.export_price_per_kwh
            for slot in home.intervals[start:]
        ],
        applied_grid_slots=len(affected) if inputs.grid != "as_planned" else 0,
    )
