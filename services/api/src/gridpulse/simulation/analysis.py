"""Optimize once per candidate and compare strategies on common realized conditions."""

from time import perf_counter

from gridpulse.forecasting.planning import AnalysisInput, RiskInput
from gridpulse.optimization.dispatch import InfeasibleDispatch, SolverUnavailable, optimize_dispatch
from gridpulse.simulation.risk import replay, scenarios


def compare(home, forecast, request: AnalysisInput):
    started = perf_counter()
    policy = request.policy
    plan = optimize_dispatch(home, policy)
    simulation_start = perf_counter()
    common = scenarios(home, request.risk)
    optimized = replay(home, policy, common, plan)
    baseline = replay(home, policy, common)
    simulation_ms = (perf_counter() - simulation_start) * 1000
    nominal = scenarios(
        home, RiskInput(count=1, outage_probability=0, solar_uncertainty=0, demand_uncertainty=0)
    )
    nominal_base = replay(home, policy, nominal)

    def summary(target, metrics):
        return dict(
            reserve_soc=target,
            reliability=metrics["reliability"],
            expected_cost=metrics["expected_cost"],
            reserve_event=metrics["reserve_shortfall_probability"],
            expected_minimum_soc=metrics["expected_minimum_soc"],
            terminal_kwh=metrics["terminal_kwh"],
        )

    candidates = [summary(policy.reserve_soc, optimized)]
    candidate_plans = {policy.reserve_soc: plan}
    unavailable = []
    b = home.battery
    for target in sorted(
        {b.min_soc, (b.min_soc + b.max_soc) / 2, b.max_soc} - {policy.reserve_soc}
    ):
        candidate_policy = policy.model_copy(update={"reserve_soc": target})
        try:
            candidate = optimize_dispatch(home, candidate_policy)
            candidate_stats = replay(home, candidate_policy, common, candidate)
        except (InfeasibleDispatch, SolverUnavailable) as exc:
            unavailable.append({"reserve_soc": target, "reason": str(exc)})
            continue
        candidates.append(summary(target, candidate_stats))
        candidate_plans[target] = candidate
    eligible = [c for c in candidates if b.min_soc <= c["reserve_soc"] <= b.max_soc]
    feasible = [c for c in eligible if c["reliability"] >= request.risk.target_reliability]

    # Among target-meeting policies prefer lowest expected cost. For indistinguishable
    # costs prefer more energy retained at the daily minimum, then the current setting.
    def rank(c):
        return (
            0 if feasible else -c["reliability"],
            round(c["expected_cost"], 4),
            -c["expected_minimum_soc"],
            abs(c["reserve_soc"] - policy.reserve_soc),
        )

    if not eligible:
        raise SolverUnavailable("No reserve candidate within battery limits could be evaluated.")
    best = min(feasible or eligible, key=rank)
    notes = [
        f"The {best['reserve_soc']:.0%} reserve policy served all essential demand in "
        f"{best['reliability']:.1%} of scenarios at an expected {home.tariff.currency} "
        f"{best['expected_cost']:.2f}."
    ]
    notes.append(
        f"At that setting, the mean daily minimum charge was "
        f"{best['expected_minimum_soc']:.1%}. A reserve shortfall occurred in "
        f"{best['reserve_event']:.1%} of simulated days."
    )
    if not feasible:
        notes.append("The tested policies did not reach the reliability target with this hardware.")
    if abs(best["terminal_kwh"] - optimized["terminal_kwh"]) >= 0.01:
        notes.append(
            f"Mean final energy changes from {optimized['terminal_kwh']:.2f} to "
            f"{best['terminal_kwh']:.2f} kWh under this recommendation."
        )
    suggested_plan = candidate_plans[best["reserve_soc"]]
    if suggested_plan.appliance_runs:
        run = suggested_plan.appliance_runs[0]
        t = int((run.start - home.intervals[0].start).total_seconds() // 1800)
        notes.append(
            f"Schedule {run.name} at {run.start:%H:%M} Karachi time. "
            f"Expected solar at the start is {home.intervals[t].solar_generation_kw:.2f} kW."
        )
    if optimized["expected_unserved_kwh"] > 0.01:
        notes.append(
            f"Review discretionary loads. The optimized strategy left an average "
            f"{optimized['expected_unserved_kwh']:.2f} kWh of demand unserved."
        )

    def comparable(a_energy, b_energy, a_unserved, b_unserved):
        return abs(a_energy - b_energy) < 0.01 and abs(a_unserved - b_unserved) < 0.01

    nominal_unserved = plan.unserved_nonessential_kwh + plan.unserved_essential_kwh
    return {
        "forecast": forecast,
        "plan": plan,
        "risk_inputs": request.risk.model_dump(),
        "simulation_assumptions": [
            "Illustrative daily outage probability, uniform starts, one plus Poisson(0.5) events "
            "on affected days and geometric half-hour durations.",
            "Independent solar and aggregate demand multipliers use mean-one lognormal "
            "marginals and lag-one log-error correlation of 0.8.",
            "All essential demand served means at most 1e-6 kWh unserved. The Wilson "
            "95% interval reflects finite scenario sampling under the assumed model.",
        ],
        "load_inputs": request.load.model_dump(),
        "scheduled_outage_slots": request.scheduled_outage_slots,
        "optimized": optimized,
        "baseline": baseline,
        "candidates": candidates,
        "candidate_failures": unavailable,
        "recommendation": {
            **best,
            "target_met": bool(feasible),
            "cost_delta": best["expected_cost"] - optimized["expected_cost"],
            "reliability_delta": best["reliability"] - optimized["reliability"],
            "messages": notes,
        },
        "comparison": {
            "deterministic_baseline_cost": nominal_base["expected_cost"],
            "deterministic_cost_difference": nominal_base["expected_cost"] - plan.net_grid_cost,
            "expected_cost_difference": baseline["expected_cost"] - optimized["expected_cost"],
            "deterministic_comparable": nominal_base["missed_appliance_minutes"] < 0.01
            and abs(nominal_base["expected_essential_unserved_kwh"] - plan.unserved_essential_kwh)
            < 0.01
            and comparable(
                nominal_base["terminal_kwh"],
                plan.battery_energy_kwh[-1],
                nominal_base["expected_unserved_kwh"],
                nominal_unserved,
            ),
            "stochastic_comparable": comparable(
                baseline["terminal_kwh"],
                optimized["terminal_kwh"],
                baseline["expected_unserved_kwh"],
                optimized["expected_unserved_kwh"],
            )
            and abs(baseline["missed_appliance_minutes"] - optimized["missed_appliance_minutes"])
            < 0.01
            and abs(baseline["reliability"] - optimized["reliability"]) < 1e-9,
        },
        "simulation_ms": simulation_ms,
        "analysis_ms": (perf_counter() - started) * 1000,
    }
