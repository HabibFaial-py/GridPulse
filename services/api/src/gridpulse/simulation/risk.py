"""Common random scenarios and causal, vectorized AC dispatch replay."""

from dataclasses import dataclass
from time import perf_counter

import numpy as np

from gridpulse.forecasting.planning import RiskInput
from gridpulse.optimization.dispatch import HALF_HOUR, candidate_starts

EPS = 1e-6


@dataclass
class Scenarios:
    pv: np.ndarray
    essential: np.ndarray
    fixed: np.ndarray
    grid: np.ndarray


def scenarios(home, risk: RiskInput):
    rng = np.random.default_rng(risk.seed)
    shape = (risk.count, 48)

    def multiplier(cv):
        # Stationary AR(1) in log space. Each marginal multiplier has mean one.
        z = rng.standard_normal(shape)
        for t in range(1, 48):
            z[:, t] = 0.8 * z[:, t - 1] + 0.6 * z[:, t]
        variance = np.log1p(cv**2)
        return np.exp(np.sqrt(variance) * z - variance / 2)

    solar = multiplier(risk.solar_uncertainty)
    load = multiplier(risk.demand_uncertainty)
    grid = np.tile([s.grid_available for s in home.intervals], (risk.count, 1))
    affected_days = np.flatnonzero(rng.random(risk.count) < risk.outage_probability)
    for row in affected_days:
        for start in rng.integers(0, 48, size=1 + rng.poisson(0.5)):
            duration = rng.geometric(HALF_HOUR / risk.duration_hours)
            grid[row, start : start + duration] = False
    return Scenarios(
        np.minimum(
            solar * [s.solar_generation_kw for s in home.intervals], home.solar.inverter_ac_kw
        ),
        load * [s.essential_demand_kw for s in home.intervals],
        load * [s.other_fixed_demand_kw for s in home.intervals],
        grid,
    )


def appliance_slots(home, plan, *, fixed_schedule=False, allow_islanded_supply=True):
    """Baseline picks the sunniest allowed continuous window, preferring grid availability."""
    result = []
    for i, appliance in enumerate(home.household.flexible_appliances):
        length = appliance.required_runtime_minutes // 30
        if plan is None:

            def score(t, length=length):
                window = home.intervals[t : t + length]
                return (
                    sum(
                        s.solar_generation_kw
                        for s in window
                        if s.grid_available or allow_islanded_supply
                    ),
                    sum(s.grid_available for s in window),
                    -t,
                )

            starts = candidate_starts(appliance)
            start = starts[0] if fixed_schedule else max(starts, key=score)
        else:
            start = int(
                (plan.appliance_runs[i].start - home.intervals[0].start).total_seconds() // 1800
            )
        result.append((start, start + length, appliance.power_kw))
    return result


def replay(
    home, policy, draws, plan=None, *, unmet_trace=None, flow_trace=None, fixed_schedule=False
):
    """Follow planned battery power where feasible, redispatching with current observations only."""
    started = perf_counter()
    n, horizon = draws.grid.shape
    b = home.battery
    charge_factor, discharge_factor = b.energy_factors(HALF_HOUR)
    inv = home.solar.inverter_ac_kw
    floor, ceiling = b.capacity_kwh * b.min_soc, b.capacity_kwh * b.max_soc
    terminal = b.capacity_kwh * (
        b.initial_soc if policy.terminal_soc is None else policy.terminal_soc
    )
    reserve = policy.reserve_soc * b.capacity_kwh
    energy = np.empty((n, horizon + 1))
    energy[:, 0] = b.initial_soc * b.capacity_kwh
    runs = appliance_slots(
        home,
        plan,
        fixed_schedule=fixed_schedule,
        allow_islanded_supply=policy.allow_islanded_supply,
    )
    # A baseline can see the same published day-ahead inputs as the optimizer.
    # Estimate the energy to hold for known deficits and the final target.
    required = terminal
    floor_after = np.zeros(horizon)
    for t in reversed(range(horizon)):
        floor_after[t] = min(ceiling, required)
        slot = home.intervals[t]
        demand = (
            slot.essential_demand_kw
            + slot.other_fixed_demand_kw
            + sum(kw for first, end, kw in runs if first <= t < end)
        )
        grid_limit = policy.grid_limit_kw if slot.grid_available else 0
        if not (slot.grid_available or policy.allow_islanded_supply):
            continue
        deficit = max(0, demand - slot.solar_generation_kw - grid_limit)
        surplus = max(0, slot.solar_generation_kw - demand)
        if policy.allow_grid_charging:
            surplus += max(0, grid_limit - max(0, demand - slot.solar_generation_kw))
        charge_room = max(0, inv - min(demand, slot.solar_generation_kw))
        required = max(
            floor,
            floor_after[t]
            + min(deficit, b.max_discharge_kw) * HALF_HOUR / b.discharge_efficiency
            - min(surplus, charge_room, b.max_charge_kw) * HALF_HOUR * b.charge_efficiency,
        )
    failed = np.zeros((len(runs), n), bool)
    missed = np.zeros(n)
    total_cost, throughput, peak_import, shed_e, shed_total = np.zeros((5, n))
    for t, slot in enumerate(home.intervals):
        stored = energy[:, t]
        inverter_available = draws.grid[:, t] | policy.allow_islanded_supply
        pv = draws.pv[:, t] * inverter_available
        essential = draws.essential[:, t]
        fixed = draws.fixed[:, t]
        connection = draws.grid[:, t] * policy.grid_limit_kw
        p_dis = np.minimum(b.max_discharge_kw, np.maximum(0, stored - floor) / discharge_factor)
        p_dis *= inverter_available
        p_ch = np.minimum(b.max_charge_kw, np.maximum(0, ceiling - stored) / charge_factor)
        # First allocate actual service under the maximum feasible AC supply.
        available = connection + np.minimum(inv, pv + p_dis)
        served_e = np.minimum(essential, available)
        remaining = np.maximum(0, available - served_e)
        scheduled = 0.0
        served_appliances = np.zeros(n)
        for i, (first, end, power) in enumerate(runs):
            if first <= t < end:
                scheduled += power
                failed[i] |= remaining + 1e-10 < power
                running = ~failed[i]
                served_appliances += power * running
                remaining = np.maximum(0, remaining - power * running)
                missed += 30 * failed[i]
        served_f = np.minimum(fixed, remaining)
        load = served_e + served_appliances + served_f
        # Mandatory local generation when connection is insufficient. Reserve never blocks rescue.
        local_min = np.maximum(0, load - connection)
        planned = plan.intervals[t] if plan is not None else None
        if planned:
            want_dis = planned.battery_discharge_kw
            want_pv_ch = planned.solar_to_battery_kw
            want_grid_ch = planned.grid_to_battery_kw
            want_export = planned.grid_export_kw
        else:
            # Self-consumption with reserve retention while connected. A terminal energy floor
            # ramps up when the remaining charging time becomes short.
            target = max(reserve, floor_after[t])
            want_dis = np.maximum(0, stored - target) * b.discharge_efficiency / HALF_HOUR
            want_pv_ch = np.maximum(0, pv - load)
            want_grid_ch = (
                np.maximum(0, target - stored) / (b.charge_efficiency * HALF_HOUR)
                if policy.allow_grid_charging
                else 0.0
            )
            want_export = np.maximum(0, pv - load)
        # Preserve planned PV uses only after ensuring enough local power to serve loads.
        diverted = (
            np.minimum(np.maximum(0, pv - local_min), np.minimum(p_ch, want_pv_ch) + want_export)
            if planned
            else 0.0
        )
        pv_load = np.minimum(load, pv - diverted)
        deficit = np.maximum(0, load - pv_load)
        discharge = np.minimum.reduce(
            [p_dis, inv - pv_load, deficit, np.maximum(want_dis, deficit - connection)]
        )
        imports = np.minimum(connection, np.maximum(0, deficit - discharge))
        surplus = np.maximum(0, pv - pv_load)
        headroom = np.maximum(0, inv - pv_load - discharge)
        charging = discharge < 1e-10
        charge_request = (
            (
                want_pv_ch
                + np.maximum(0, surplus - (planned.solar_available_kw - planned.solar_to_load_kw))
            )
            if planned
            else surplus
        )
        pv_ch = np.minimum.reduce([surplus, p_ch, headroom, charge_request]) * charging
        grid_ch = (
            np.maximum(
                0,
                np.minimum.reduce(
                    [
                        connection - imports,
                        p_ch - pv_ch,
                        headroom - pv_ch,
                        np.broadcast_to(want_grid_ch, (n,)),
                    ]
                ),
            )
            * charging
        )
        imports += grid_ch
        exports = (
            np.minimum.reduce([surplus - pv_ch, headroom - pv_ch - grid_ch, connection])
            if policy.allow_export
            else np.zeros(n)
        )
        exports = np.maximum(0, exports) * (imports < 1e-10)
        charge = pv_ch + grid_ch
        curtailed = surplus - pv_ch - exports
        end_energy = stored + charge * charge_factor - discharge * discharge_factor
        if (
            np.max(np.abs(pv + imports + discharge - load - charge - exports - curtailed)) > EPS
            or np.any(end_energy < floor - EPS)
            or np.any(end_energy > ceiling + EPS)
            or np.any(imports + exports > connection + EPS)
            or np.any(np.minimum(imports, exports) > EPS)
            or np.any(np.minimum(charge, discharge) > EPS)
            or np.any(charge > b.max_charge_kw + EPS)
            or np.any(discharge > b.max_discharge_kw + EPS)
            or np.any(pv - curtailed + grid_ch + discharge > inv + EPS)
        ):
            raise ArithmeticError("Scenario dispatch violated physical constraints")
        energy[:, t + 1] = np.clip(end_energy, floor, ceiling)
        ess_loss = np.maximum(0, essential - served_e)
        shed_e += HALF_HOUR * ess_loss
        interval_loss = HALF_HOUR * (
            ess_loss + np.maximum(0, fixed - served_f) + scheduled - served_appliances
        )
        shed_total += interval_loss
        if unmet_trace is not None:
            unmet_trace.append(interval_loss.copy())
        if flow_trace is not None:
            flow_trace.append(
                (imports, exports, curtailed, charge, discharge, ess_loss, interval_loss)
            )
        price = (
            slot.export_price_per_kwh
            if policy.export_price_per_kwh is None
            else policy.export_price_per_kwh
        )
        total_cost += HALF_HOUR * (imports * slot.import_price_per_kwh - exports * price)
        throughput += HALF_HOUR * (charge + discharge)
        peak = (
            t in home.peak_slots
            if home.peak_slots is not None
            else home.tariff.mode == "time_of_use"
            and slot.import_price_per_kwh == home.tariff.peak_import_price_per_kwh
        )
        if peak:
            peak_import += HALF_HOUR * imports

    survived = shed_e <= EPS
    p = survived.mean()
    # Wilson 95% interval remains informative for zero or all successes.
    z = 1.96
    center = (p + z * z / (2 * n)) / (1 + z * z / n)
    radius = z * np.sqrt(p * (1 - p) / n + z * z / (4 * n * n)) / (1 + z * z / n)
    soc = energy / b.capacity_kwh
    reserve_event = np.min(energy[:, 1:], axis=1) < reserve - EPS
    minimum_event = np.min(energy, axis=1) <= floor + EPS
    return {
        "reliability": float(p),
        "sampling_interval": [max(0.0, center - radius), min(1.0, center + radius)],
        "reserve_shortfall_probability": float(reserve_event.mean()),
        "minimum_soc_probability": float(minimum_event.mean()),
        "expected_essential_unserved_kwh": float(shed_e.mean()),
        "expected_unserved_kwh": float(shed_total.mean()),
        "expected_cost": float(total_cost.mean()),
        "cost_percentiles": np.percentile(total_cost, [10, 50, 90]).tolist(),
        "soc_percentiles": np.percentile(soc, [10, 50, 90], axis=0).tolist(),
        "terminal_kwh": float(energy[:, -1].mean()),
        "expected_minimum_soc": float(soc.min(axis=1).mean()),
        "battery_throughput_kwh": float(throughput.mean()),
        "peak_import_kwh": float(peak_import.mean()),
        "missed_appliance_minutes": float(missed.mean()),
        "failed_cycle_probability": float(failed.any(axis=0).mean()),
        "elapsed_ms": (perf_counter() - started) * 1000,
        "scenarios": {
            "cost": total_cost.tolist(),
            "essential_unserved_kwh": shed_e.tolist(),
            "unserved_kwh": shed_total.tolist(),
            "terminal_kwh": energy[:, -1].tolist(),
            "missed_minutes": missed.tolist(),
            "failed_cycles": failed.sum(axis=0).tolist(),
            "battery_throughput_kwh": throughput.tolist(),
            "peak_import_kwh": peak_import.tolist(),
            "reserve_shortfall": reserve_event.tolist(),
            "minimum_soc": minimum_event.tolist(),
        },
    }
