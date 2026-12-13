"""Sequential Karachi dispatch with distinct planning and realization inputs."""

from dataclasses import asdict, dataclass, fields
from datetime import date, timedelta
from functools import lru_cache
from time import monotonic
from typing import Literal

import numpy as np

from gridpulse.domain.energy import PlanningHousehold
from gridpulse.forecasting.demand import allocate
from gridpulse.forecasting.planning import AnalysisInput, build_day
from gridpulse.forecasting.replay import checked_profile
from gridpulse.forecasting.solar import physical_profile
from gridpulse.integrations.historical_weather import LATITUDE, LONGITUDE, days
from gridpulse.optimization.dispatch import (
    HALF_HOUR,
    InfeasibleDispatch,
    SolverUnavailable,
    optimize_dispatch,
)
from gridpulse.simulation.risk import Scenarios, replay

Strategy = Literal["fixed", "rule", "milp", "precon_milp"]


class HistoricalFailure(ValueError):
    pass


@dataclass
class Totals:
    solar_kwh: float = 0
    demand_kwh: float = 0
    imported_kwh: float = 0
    exported_kwh: float = 0
    solar_consumed_kwh: float = 0
    import_cost: float = 0
    export_credit: float = 0
    unmet_essential_kwh: float = 0
    unmet_kwh: float = 0
    battery_throughput_kwh: float = 0
    battery_depletion_kwh: float = 0
    outage_essential_kwh: float = 0
    outage_unmet_kwh: float = 0
    outage_hours: float = 0
    backed_hours: float = 0
    minimum_event_backup_hours: float | None = None
    peak_demand_kw: float = 0
    final_above_minimum_kwh: float = 0

    def accumulate(self, source, weight=1):
        for field in fields(self):
            name = field.name
            value = getattr(source, name)
            if name == "minimum_event_backup_hours":
                current = self.minimum_event_backup_hours
                if value is not None:
                    self.minimum_event_backup_hours = (
                        value if current is None else min(current, value)
                    )
            elif name == "peak_demand_kw":
                self.peak_demand_kw = max(self.peak_demand_kw, value)
            else:
                setattr(self, name, getattr(self, name) + weight * value)

    def summary(self):
        return {
            **asdict(self),
            "net_grid_cost": self.import_cost - self.export_credit,
            "essential_coverage": (
                max(0.0, 1 - self.outage_unmet_kwh / self.outage_essential_kwh)
                if self.outage_essential_kwh > 0
                else None
            ),
            "self_consumption": self.solar_consumed_kwh / self.solar_kwh
            if self.solar_kwh
            else None,
        }


@dataclass(frozen=True)
class Period:
    start: date
    end: date
    weight: float = 1
    label: str = "Full period"


@dataclass(frozen=True)
class DayResult:
    totals: Totals
    end_soc: float
    outage: np.ndarray
    full_service: np.ndarray


def demand_arrays(home):
    return (
        np.array([s.essential_demand_kw for s in home.intervals]),
        np.array([s.other_fixed_demand_kw for s in home.intervals]),
    )


def with_observation(home, profile):
    total = checked_profile(profile)
    essential, _ = demand_arrays(home)
    flexible = sum(
        item.power_kw * item.required_runtime_minutes / 60
        for item in home.household.flexible_appliances
    )
    # A measured meter cannot supply an essential split. Treat the stated essential
    # demand as an assumption and limit it to what the meter saw in each slot.
    essential = np.minimum(essential, total)
    fixed = allocate(total, essential, flexible)
    if (
        fixed is None
        or abs((essential.sum() + fixed.sum()) / 2 + flexible - total.sum() / 2) > 1e-7
    ):
        raise HistoricalFailure("Essential and flexible loads exceed the measured demand budget.")
    return home.model_copy(
        update={
            "intervals": tuple(
                slot.model_copy(
                    update={
                        "essential_demand_kw": float(e),
                        "other_fixed_demand_kw": float(f),
                    }
                )
                for slot, e, f in zip(home.intervals, essential, fixed, strict=True)
            ),
        }
    )


@lru_cache(maxsize=160)
def pv_profile(weather, solar):
    if solar.rated_dc_kw == 0:
        return np.zeros(48)
    return physical_profile(weather, LATITUDE, LONGITUDE, solar)[0]


def prepare(config, day, weather, observed=None) -> PlanningHousehold:
    solar = config.solar
    preset = pv_profile(weather, solar) if weather is not None and solar is not None else None
    home, meta = build_day(config, day, None, "historical", preset_solar=preset)
    if observed is not None:
        return with_observation(home, observed)
    if meta["demand"]["fallback"]:
        raise HistoricalFailure(meta["demand"]["assumption"])
    return home


def dispatch_day(actual, planning, policy, strategy: Strategy, deadline) -> DayResult:
    essential, fixed = demand_arrays(actual)
    pv = np.array([s.solar_generation_kw for s in actual.intervals])
    grid = np.array([s.grid_available for s in actual.intervals])
    pv *= grid | policy.allow_islanded_supply
    buy = np.array([s.import_price_per_kwh for s in actual.intervals])
    sell = np.array([s.export_price_per_kwh for s in actual.intervals])
    plan = None
    if strategy in {"milp", "precon_milp"}:
        plan = optimize_dispatch(planning, policy, time_limit=min(15, deadline - monotonic()))
    if plan is not None and planning is actual:
        intervals = plan.intervals
        imports, exports, cut, charge, discharge, lost_essential, lost_other = (
            np.array([getattr(slot, key) for slot in intervals])
            for key in (
                "grid_import_kw",
                "grid_export_kw",
                "solar_curtailed_kw",
                "battery_charge_kw",
                "battery_discharge_kw",
                "unserved_essential_kw",
                "unserved_nonessential_kw",
            )
        )
        unmet = (lost_essential + lost_other) * HALF_HOUR
        end = plan.battery_energy_kwh[-1]
        flexible = np.array([slot.appliance_kw for slot in intervals])
    else:
        trace = []
        result = replay(
            planning,
            policy,
            Scenarios(pv[None, :], essential[None, :], fixed[None, :], grid[None, :]),
            plan,
            flow_trace=trace,
            fixed_schedule=strategy == "fixed",
        )
        imports, exports, cut, charge, discharge, lost_essential, unmet = np.array(trace)[:, :, 0].T
        end = result["terminal_kwh"]
        from gridpulse.simulation.risk import appliance_slots

        flexible = np.zeros(48)
        for first, last, power in appliance_slots(
            planning,
            plan,
            fixed_schedule=strategy == "fixed",
            allow_islanded_supply=policy.allow_islanded_supply,
        ):
            flexible[first:last] += power
    battery = actual.battery
    outage = ~grid
    served = lost_essential < 1e-6
    demand = essential + fixed + flexible
    return DayResult(
        Totals(
            solar_kwh=float(pv.sum() * HALF_HOUR),
            demand_kwh=float(demand.sum() * HALF_HOUR),
            imported_kwh=float(imports.sum() * HALF_HOUR),
            exported_kwh=float(exports.sum() * HALF_HOUR),
            solar_consumed_kwh=max(0.0, float((pv - exports - cut).sum() * HALF_HOUR)),
            import_cost=float(imports @ buy * HALF_HOUR),
            export_credit=float(exports @ sell * HALF_HOUR),
            unmet_essential_kwh=float(lost_essential.sum() * HALF_HOUR),
            unmet_kwh=float(unmet.sum()),
            battery_throughput_kwh=float((charge + discharge).sum() * HALF_HOUR),
            battery_depletion_kwh=float(discharge.sum() * HALF_HOUR / battery.discharge_efficiency),
            outage_essential_kwh=float(essential[outage].sum() * HALF_HOUR),
            outage_unmet_kwh=float(lost_essential[outage].sum() * HALF_HOUR),
            outage_hours=float(outage.sum() * HALF_HOUR),
            backed_hours=float((outage & served).sum() * HALF_HOUR),
            peak_demand_kw=float(demand.max()),
        ),
        max(battery.min_soc, min(battery.max_soc, end / battery.capacity_kwh)),
        outage,
        served,
    )


def simulate(
    config: AnalysisInput,
    periods: list[Period],
    weather,
    strategy: Strategy = "rule",
    *,
    observed=None,
    forecast=None,
    forecast_load=None,
    outages=None,
    deadline=float("inf"),
):
    """Run contiguous days per block. Independent weighted blocks start at minimum charge."""
    if strategy == "precon_milp" and (forecast is None or forecast_load is None):
        raise HistoricalFailure("PRECON strategy comparison requires separate forecast inputs.")
    battery = config.battery
    if battery is None:
        raise HistoricalFailure("Supply an explicit battery or an inert battery for no storage.")
    policy = config.policy.model_copy(update={"terminal_soc": battery.min_soc})

    def outage_slots(day):
        return outages(day) if outages else config.scheduled_outage_slots

    aggregate = Totals()
    summaries = []
    for period in periods:
        soc = battery.min_soc
        result = Totals()
        backup = []
        clipped = 47 in outage_slots(period.start - timedelta(days=1)) and (
            0 in outage_slots(period.start)
        )
        active, intact, continuous = False, True, 0.0
        for day in days(period.start, period.end):
            if monotonic() >= deadline:
                raise SolverUnavailable(f"Time budget exhausted before {day}.")
            try:
                inputs = config.model_copy(
                    update={
                        "midnight_soc": soc,
                        "scheduled_outage_slots": outage_slots(day),
                    }
                )
                actual = prepare(inputs, day, weather(day), observed(day) if observed else None)
                planning = actual
                if forecast is not None:
                    load, profile = (
                        forecast_load(inputs.load, day) if forecast_load else (inputs.load, None)
                    )
                    planning = prepare(
                        inputs.model_copy(update={"load": load}), day, forecast(day), profile
                    )
                daily = dispatch_day(actual, planning, policy, strategy, deadline)
            except (
                InfeasibleDispatch,
                SolverUnavailable,
                HistoricalFailure,
                ArithmeticError,
            ) as exc:
                raise HistoricalFailure(
                    f"{day} failed. Later days were not simulated. {exc}"
                ) from exc
            soc = daily.end_soc
            result.accumulate(daily.totals)
            for is_out, served in zip(daily.outage, daily.full_service, strict=True):
                if is_out:
                    active = True
                    intact = intact and served
                    continuous += HALF_HOUR if intact else 0.0
                elif active:
                    if not clipped:
                        backup.append(continuous)
                    clipped = False
                    active, intact, continuous = False, True, 0.0
        if active and not clipped and 0 not in outage_slots(period.end + timedelta(days=1)):
            backup.append(continuous)
        result.minimum_event_backup_hours = min(backup, default=None)
        result.final_above_minimum_kwh = (soc - battery.min_soc) * battery.capacity_kwh
        aggregate.accumulate(result, period.weight)
        summaries.append(
            {
                "label": period.label,
                "start": period.start.isoformat(),
                "end": period.end.isoformat(),
                "weight": period.weight,
                **result.summary(),
            }
        )
    return aggregate, summaries
