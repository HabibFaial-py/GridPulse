"""Adapters to existing forecast, dispatch and outage replay engines."""

import asyncio
from datetime import datetime, timedelta

import numpy as np

from gridpulse.agents.schemas import Scenario
from gridpulse.api.analysis_models import ForecastResult
from gridpulse.forecasting.planning import (
    AnalysisInput,
    ApplianceInput,
    LoadInput,
    build_day,
    get_weather,
)
from gridpulse.forecasting.replanning import ReplanInput, replan
from gridpulse.forecasting.weather import KARACHI
from gridpulse.optimization.dispatch import optimize_dispatch
from gridpulse.repositories.supabase import CloudError
from gridpulse.simulation.reference import create_reference_household
from gridpulse.simulation.risk import replay, scenarios


def reference():
    return AnalysisInput(
        load=LoadInput(
            method="smart",
            appliances=[
                ApplianceInput(
                    name="Washing machine", power_kw=0.55, slots=2, first_slot=18, end_slot=32
                ),
                ApplianceInput(
                    name="Water pump", power_kw=0.75, slots=1, first_slot=22, end_slot=30
                ),
            ],
        )
    )


def configure(config, scenario, synthetic, outage=False, window=None):
    raw = config.model_dump()
    ref = create_reference_household()
    battery = (config.battery or ref.battery).model_dump()
    if scenario.capacity is not None:
        battery["capacity_kwh"] = scenario.capacity
    source = "synthetic" if synthetic else "live"
    raw.update(
        day_offset=scenario.day,
        battery=battery,
        refresh=False,
        mode="adjusted" if scenario.cloudy else source,
        adjusted_base=source,
        solar_multiplier=0.45 if scenario.cloudy else 1,
    )
    if scenario.soc is not None:
        raw["midnight_soc"] = scenario.soc
    if outage:
        if scenario.soc is None:
            raw["midnight_soc"] = min(battery["max_soc"], max(battery["min_soc"], 0.6))
        raw["load"].update(appliances=[], method="manual")
        raw["scheduled_outage_slots"] = list(range(48))
    if window:
        items = raw["load"]["appliances"]
        if not items:
            raise CloudError(422, "Add a flexible appliance to compare its windows.")
        first = items[0]
        lower, upper = (12, 24) if window == "Morning" else (36, 48)
        # These are explicit alternative availability windows, never persisted.
        first.update(first_slot=lower, end_slot=upper)
    return AnalysisInput.model_validate(raw)


def forecast_meta(f):
    return dict(
        source=f.source,
        status=f.status,
        valid_from=f.valid_from,
        valid_until=f.valid_until,
        retrieved_at=f.retrieved_at,
        age_seconds=f.age_seconds,
    )


def simulate(days, config, s):
    home, f = days[0]
    # The draw sets use the same seeds for each alternative. Isolate the interruption by
    # zeroing generation and loads outside it. This preserves the specified starting SoC.
    risk = config.risk.model_copy(update={"count": 101, "seed": 42, "outage_probability": 0.0})
    extra = 1.4 * s.ac + 0.075 * s.fans + s.extra_kw
    end = s.start + s.slots
    pv = [v for _, profile in days for v in profile.solar_kw][s.start : end]
    ess = [v for _, profile in days for v in profile.essential_kw][s.start : end]
    # Reserve row zero for the deterministic inputs. Generate the remaining paired
    # paths against the shifted forecast, including outages that cross midnight.
    shifted = home.model_copy(
        update={
            "intervals": tuple(
                slot.model_copy(
                    update={
                        "solar_generation_kw": pv[i] if i < s.slots else 0,
                        "essential_demand_kw": ess[i] if i < s.slots else 0,
                        "other_fixed_demand_kw": extra if i < s.slots else 0,
                    }
                )
                for i, slot in enumerate(home.intervals)
            )
        }
    )
    draws = scenarios(shifted, risk)
    draws.pv[0, : s.slots] = pv
    draws.essential[0, : s.slots] = ess
    draws.fixed[0, : s.slots] = extra
    trace = []
    result = replay(shifted, config.policy, draws, unmet_trace=trace)
    loss = np.asarray(trace)[: s.slots, 0]
    first = next((i for i, v in enumerate(loss) if v > 1e-6), s.slots)
    start = f.valid_from + timedelta(minutes=30 * s.start)
    limited = any(
        demand + extra > min(home.solar.inverter_ac_kw, sun + home.battery.max_discharge_kw) + 1e-6
        for demand, sun in zip(ess, pv, strict=True)
    )
    return dict(
        runtime_h=first / 2,
        requested_h=s.slots / 2,
        unmet_kwh=float(loss.sum()),
        power_limited=limited,
        full_service_pct=int(
            np.count_nonzero(np.asarray(result["scenarios"]["unserved_kwh"])[1:] <= 1e-6)
        ),
        starts_at=start,
        ends_at=start + timedelta(minutes=30 * s.slots),
        essential_kwh=sum(ess) / 2,
        extra_kw=extra,
        solar_kwh=sum(pv) / 2,
        forecasts=[forecast_meta(p) for _, p in days],
        assumptions=[
            *(
                [
                    "Load exceeds available solar plus battery power or the inverter limit. "
                    "More charge alone cannot cover it."
                ]
                if limited
                else []
            ),
            "Starting charge is assumed at outage onset. No telemetry or midnight reading used.",
            f"Essential profile plus {s.ac} AC × 1.4 kW, {s.fans} fans × 0.075 kW "
            f"and {s.extra_kw:g} kW extra.",
            "Runtime counts complete half-hours before the first shortfall, capped at outage end.",
            f"100 paired simulations, seed 42. Solar variation {risk.solar_uncertainty:.0%}, "
            f"demand variation {risk.demand_uncertainty:.0%}. Conditional on this outage.",
        ],
    )


def compute(kind, config, s, turn, now, weather):
    day = now.date() + timedelta(days=config.day_offset)
    if kind == "replan_energy":
        revision = replan(
            ReplanInput(
                configuration=config,
                reported_soc=turn.charge / 100,
                completed=turn.completed,
                grid=turn.grid,
                grid_slots=s.slots,
            ),
            now,
            *weather[0],
        )
        plan = revision.plan
        facts = dict(
            starts_at=revision.starts_at,
            reported_percent=turn.charge,
            completed=turn.completed,
            grid=turn.grid,
            applied_slots=revision.applied_grid_slots,
        )
    days = []
    for offset, (data, status) in enumerate(weather):
        home, raw = build_day(config, day + timedelta(days=offset), data, status)
        days.append((home, ForecastResult.model_validate(raw)))
    home, f = days[0]
    b = home.battery
    common = dict(
        capacity_kwh=b.capacity_kwh,
        charge_pct=b.initial_soc * 100,
        minimum_pct=b.min_soc * 100,
        discharge_kw=b.max_discharge_kw,
        inverter_kw=home.solar.inverter_ac_kw,
        solar_factor=config.solar_multiplier,
    )
    if kind == "simulate_outage":
        return {**common, **simulate(days, config, s)}
    meta = dict(forecasts=[forecast_meta(f)], assumptions=[f.assumptions, *f.warnings])
    if kind == "get_weather_forecast":
        if not f.weather:
            raise CloudError(422, "Choose forecast mode for weather.")
        return {
            **meta,
            "solar_kwh": f.daily_kwh,
            "peak_at": f.peak_start,
            "cloud_pct": sum(f.weather.cloud_percent) / 48,
            "high_c": max(f.weather.temperature_c),
            "solar_factor": config.solar_multiplier,
            "solar_kw": f.solar_kw,
        }
    d = f.demand
    if kind == "predict_household_demand":
        return {"demand": d.model_dump(exclude_none=True)}
    if kind == "optimize_energy_plan":
        plan = optimize_dispatch(home, config.policy)
        facts = dict(starts_at=f.valid_from)
    else:
        common["charge_pct"] = turn.charge
        meta["assumptions"] = [
            f.assumptions,
            "Reported charge applies at the next half-hour. Illustrative tariffs.",
            *([revision.demand_warning] if revision.demand_warning else []),
        ]
    meta["assumptions"].append(d.assumption)
    active = [slot for slot in plan.intervals if slot.appliance_kw > 0]
    return {
        **meta,
        **common,
        **facts,
        "demand_source": d.source,
        "version": d.version,
        "cost_pkr": plan.net_grid_cost,
        "import_kwh": plan.imported_kwh,
        "cycle_window_import_kwh": sum(slot.grid_import_kw for slot in active) * 0.5,
        "cycle_window_solar_kwh": sum(slot.solar_to_load_kw for slot in active) * 0.5,
        "unmet_kwh": plan.unserved_essential_kwh + plan.unserved_nonessential_kwh,
        "runs": [a.model_dump() for a in plan.appliance_runs],
        "battery_kwh": list(plan.battery_energy_kwh),
    }


class Science:
    def __init__(self, state, config, turn):
        self.state = state
        self.config = config
        self.turn = turn
        self.now = datetime.now(KARACHI)
        self.weather = {}
        self.solves = 0

    async def run(self, kind, s, window=None):
        if kind == "replan_energy":
            s = s.model_copy(update={"day": 0, "soc": None})
        outage = kind == "simulate_outage"
        live = kind not in ("predict_household_demand",) and not self.turn.synthetic
        if kind in ("optimize_energy_plan", "replan_energy"):
            self.solves += 1
            if self.solves > self.state.settings.copilot_max_solver_runs:
                raise CloudError(429, "Plan calculation limit reached.")
        config = configure(self.config, s, not live, outage, window)
        weather = []
        for offset in range(2 if outage and s.start + s.slots > 48 else 1):
            day = self.now.date() + timedelta(days=config.day_offset + offset)
            key = day, live
            if key not in self.weather:
                self.weather[key] = await get_weather(
                    self.state.weather,
                    config,
                    day,
                    config.solar or create_reference_household().solar,
                )
            weather.append(self.weather[key])
        slots = self.state.analysis_slots
        if slots.locked():
            raise CloudError(503, "Analysis is busy. Retry shortly.")
        await slots.acquire()
        task = asyncio.create_task(
            asyncio.to_thread(compute, kind, config, s, self.turn, self.now, weather)
        )

        # Timeout or client cancellation must not free a CPU slot while HiGHS is running.
        def release(done):
            slots.release()
            if not done.cancelled():
                done.exception()

        task.add_done_callback(release)
        return await asyncio.shield(task)


def alternatives(intent):
    s = intent.scenario
    axis = intent.axis
    choices = intent.values
    if axis == "day" and len(set(choices)) < 2:
        choices = [0, 1]
    defaults = {
        "battery": [5, 10],
        "ac": [1, 2],
        "duration": [2, 4],
        "weather": [False, True],
        "window": ["Morning", "Evening"],
        "day": [0, 1],
    }
    if len(choices) < 2:
        choices = defaults[axis]
    if len(set(choices)) != len(choices):
        raise CloudError(422, "Select distinct options.")
    for value in choices:
        raw = s.model_dump()
        if axis == "battery":
            raw["capacity"] = value
            label = f"{value:g} kWh"
        elif axis == "ac":
            raw["ac"] = int(value)
            label = f"{value:g} AC"
        elif axis == "weather":
            raw["cloudy"] = value
            label = "45% solar" if value else "Base solar"
        elif axis == "duration":
            raw["slots"] = int(value * 2)
            label = f"{value:g} h"
        elif axis == "day":
            raw["day"] = value
            label = "Today" if value == 0 else "Tomorrow"
        else:
            label = value
        yield label, Scenario.model_validate(raw)
