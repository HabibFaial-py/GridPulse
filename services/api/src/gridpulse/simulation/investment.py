"""Bounded equipment comparison based on seasonal physical dispatch."""

from calendar import monthrange
from dataclasses import dataclass
from datetime import UTC, date, datetime
from functools import lru_cache
from time import monotonic
from typing import Annotated, Literal, Self

from pydantic import Field, model_validator

from gridpulse.domain.energy import (
    BatterySystem,
    EnergyModel,
    Fraction,
    NoSolar,
    NoStorage,
    SolarSystem,
)
from gridpulse.forecasting.planning import AnalysisInput, LoadInput, PlanningTariff
from gridpulse.integrations.historical_weather import AZIMUTH, TILT, weather_day
from gridpulse.optimization.models import DispatchPolicy
from gridpulse.simulation.historical import HistoricalFailure, Period, simulate

Money = Annotated[float, Field(ge=0, le=100_000_000)]
SolarSize = Annotated[float, Field(ge=0, le=25)]
StorageSize = Annotated[float, Field(ge=0, le=60)]
Power = Annotated[float, Field(gt=0, le=25)]
Rate = Annotated[float, Field(ge=-0.2, le=0.3)]


class Equipment(EnergyModel):
    solar_kw: SolarSize = 0
    battery_kwh: StorageSize = 0
    inverter_kw: Power
    charge_kw: Power
    discharge_kw: Power
    outage_backup: bool = False

    @model_validator(mode="after")
    def inverter_limits(self) -> Self:
        if self.battery_kwh and max(self.charge_kw, self.discharge_kw) > self.inverter_kw:
            raise ValueError("Battery charge and discharge ratings must fit the shared inverter.")
        return self


class Quote(Equipment):
    label: Annotated[str, Field(min_length=1, max_length=48)]
    equipment_pkr: Money
    installation_pkr: Money = 0
    installer_reviewed: bool = False


class Finance(EnergyModel):
    years: Annotated[int, Field(ge=1, le=30)] = 15
    discount: Annotated[float, Field(ge=0, le=0.5)] = 0.10
    grid_escalation: Rate = 0.06
    export_escalation: Rate = 0
    cost_escalation: Rate = 0.05
    demand_growth: Annotated[float, Field(ge=-0.02, le=0.04)] = 0.01
    maintenance_pkr: Money = 0
    fixed_grid_monthly_pkr: Money = 0
    battery_replacement_per_kwh: Money = 0
    inverter_replacement_pkr: Money = 0
    inverter_life: Annotated[int, Field(ge=1, le=40)] = 12
    pv_degradation: Annotated[float, Field(ge=0, le=0.04)] = 0.005
    existing_battery_health: Annotated[float, Field(ge=0.5, le=1)] = 1
    calendar_fade: Annotated[float, Field(ge=0, le=0.15)] = 0.02
    cycle_fade_per_1000: Annotated[float, Field(ge=0, le=0.5)] = 0.08
    replacement_threshold: Annotated[float, Field(ge=0.5, le=0.95)] = 0.75
    residual_fraction: Fraction = 0


class Sensitivity(EnergyModel):
    grid: Annotated[float, Field(ge=0.25, le=2)]
    export: Annotated[float, Field(ge=0, le=2)]
    solar: Annotated[float, Field(ge=0.6, le=1.4)]
    growth_delta: Annotated[float, Field(ge=-0.02, le=0.02)]
    capital: Annotated[float, Field(ge=0.5, le=2)]
    replacement: Annotated[float, Field(ge=0.5, le=2)]
    outage_slots_delta: Annotated[int, Field(ge=-4, le=4)]
    outage_days_delta: Annotated[int, Field(ge=-3, le=3)]


class InvestmentInput(EnergyModel):
    weather: Literal["era5", "illustrative"] = "era5"
    load: LoadInput
    essential_kw: Annotated[float, Field(gt=0, le=15)]
    budget_pkr: Money
    backup_hours: Annotated[float, Field(ge=0, le=8, multiple_of=0.5)]
    min_essential_coverage: Fraction = 0.95
    outage_start_slot: Annotated[int, Field(ge=0, le=47)] = 38
    outage_slots: Annotated[int, Field(ge=0, le=24)] = 4
    outage_days_per_week: Annotated[int, Field(ge=0, le=7)] = 7
    grid_limit_kw: Power = 5
    allow_grid_charging: bool = False
    tariff: PlanningTariff
    maximum_solar_kw: SolarSize
    existing: Equipment
    candidates: Annotated[list[Quote], Field(min_length=1, max_length=4)]
    priority: Literal["lifetime", "backup", "balanced"] = "balanced"
    finance: Finance = Finance()
    conservative: Sensitivity = Sensitivity(
        grid=0.90,
        export=0.70,
        solar=0.90,
        growth_delta=0.01,
        capital=1.10,
        replacement=1.20,
        outage_slots_delta=2,
        outage_days_delta=1,
    )
    favorable: Sensitivity = Sensitivity(
        grid=1.10,
        export=1.15,
        solar=1.08,
        growth_delta=-0.01,
        capital=0.95,
        replacement=0.90,
        outage_slots_delta=-1,
        outage_days_delta=-1,
    )

    @model_validator(mode="after")
    def constraints(self) -> Self:
        labels = [quote.label.casefold().strip() for quote in self.candidates]
        if len(labels) != len(set(labels)) or "existing system" in labels:
            raise ValueError("Use a unique name for each quote.")
        if self.load.method == "smart" and self.load.monthly_kwh is None:
            raise ValueError("Enter whole-home 30-day consumption for the PRECON estimate.")
        if self.backup_hours and not self.outage_days_per_week:
            raise ValueError("Enter expected outage days to test a backup target.")
        if (self.backup_hours or self.min_essential_coverage) and (
            not self.outage_slots or not self.outage_days_per_week
        ):
            raise ValueError("Enter an outage schedule or set both backup requirements to zero.")
        if self.existing.solar_kw > self.maximum_solar_kw:
            raise ValueError("The confirmed PV limit is below the existing array capacity.")
        return self


CENTRAL = Sensitivity(
    grid=1,
    export=1,
    solar=1,
    growth_delta=0,
    capital=1,
    replacement=1,
    outage_slots_delta=0,
    outage_days_delta=0,
)
MODEL = "gridpulse-investment-v2.4"


def representative_periods(year: int):
    # Two whole calendar weeks would be too expensive for the free web path.
    seasons = (
        (1, 2, 4, "Winter"),
        (3, 3, 2, "Spring"),
        (6, 4, 0, "Summer and monsoon"),
        (10, 3, 5, "Autumn"),
    )
    periods = []
    for first, count, weekday, label in seasons:
        sample_month = first + count // 2
        anchor = date(year, sample_month, 12)
        start = date.fromordinal(anchor.toordinal() + (weekday - anchor.weekday()) % 7)
        length = sum(monthrange(year, month)[1] for month in range(first, first + count))
        periods.append(Period(start, date.fromordinal(start.toordinal() + 2), length / 3, label))
    return periods


def outages_for(inputs, sensitivity):
    duration = min(28, max(0, inputs.outage_slots + sensitivity.outage_slots_delta))
    frequency = min(7, max(0, inputs.outage_days_per_week + sensitivity.outage_days_delta))
    order = (4, 6, 0, 3, 5, 1, 2)
    active = set(order[:frequency])
    begin = inputs.outage_start_slot

    def slots(day):
        today = range(begin, min(48, begin + duration)) if day.weekday() in active else ()
        carry = range(max(0, begin + duration - 48)) if (day.weekday() - 1) % 7 in active else ()
        return [*carry, *today]

    return slots


def configuration(inputs, system, solar_factor, load_factor, health):
    load = inputs.load.model_copy(
        update={
            "continuous_kw": inputs.essential_kw,
            "fridge_kw": 0.0,
            "other_essential_kw": 0.0,
            "appliances": inputs.load.appliances or [],
        }
    )
    solar_type = SolarSystem if system.solar_kw else NoSolar
    battery_type = BatterySystem if system.battery_kwh else NoStorage
    return AnalysisInput(
        mode="synthetic",
        midnight_soc=0.2,
        solar_multiplier=1,
        demand_multiplier=load_factor,
        load=load,
        tariff=inputs.tariff,
        solar=solar_type(
            rated_dc_kw=system.solar_kw * solar_factor,
            inverter_ac_kw=system.inverter_kw,
            system_loss_fraction=0.15,
            panel_tilt_deg=TILT,
            panel_azimuth_deg=AZIMUTH,
        ),
        battery=battery_type(
            capacity_kwh=system.battery_kwh * health if system.battery_kwh else 1.0,
            max_charge_kw=system.charge_kw if system.battery_kwh else 0,
            max_discharge_kw=system.discharge_kw if system.battery_kwh else 0,
            charge_efficiency=0.95,
            discharge_efficiency=0.95,
            initial_soc=0.2,
            min_soc=0.2,
            max_soc=1.0,
            chemistry="other",
        ),
        policy=DispatchPolicy(
            grid_limit_kw=inputs.grid_limit_kw,
            allow_export=inputs.tariff.export_price > 0,
            allow_grid_charging=inputs.allow_grid_charging,
            allow_islanded_supply=system.outage_backup,
            reserve_soc=0.2,
        ),
    )


def present_value(cash, rate):
    return sum(value / (1 + rate) ** year for year, value in enumerate(cash))


def payback(cash, discount=0):
    if cash[0] >= 0:
        return None
    balance = cash[0]
    for year, value in enumerate(cash[1:], 1):
        amount = value / (1 + discount) ** year
        if balance + amount >= 0:
            return year - 1 - balance / amount
        balance += amount
    return None


def irr(cash):
    signs = [value > 0 for value in cash if value != 0]
    if sum(a != b for a, b in zip(signs, signs[1:], strict=False)) != 1:
        return None
    low, high = -0.999, 4096.0
    sign = present_value(cash, low) > 0
    if sign == (present_value(cash, high) > 0):
        return None
    for _ in range(60):
        middle = (low + high) / 2
        if (present_value(cash, middle) > 0) == sign:
            low = middle
        else:
            high = middle
    return (low + high) / 2


def blend(a, b, weight):
    return {
        key: (1 - weight) * a[key] + weight * b[key]
        for key in (
            "import_cost",
            "export_credit",
            "battery_depletion_kwh",
        )
    }


@dataclass
class Projection:
    initial: dict
    seasonal: list
    costs: list[float]
    residual: float
    replacements: list[int]
    cycles_y1: float
    health_last_year: float


def project(inputs, system, sensitivity, periods, weather, deadline, capital, *, reference=False):
    f = inputs.finance
    size = system.battery_kwh
    growth = max(-0.02, min(0.04, f.demand_growth + sensitivity.growth_delta))
    threshold = f.replacement_threshold
    starting = (
        f.existing_battery_health if reference or size == inputs.existing.battery_kwh else 1.0
    )
    least_health = min(starting, threshold)
    weather_outages = outages_for(inputs, sensitivity)

    def dispatch(year, health):
        config = configuration(
            inputs,
            system,
            sensitivity.solar * (1 - f.pv_degradation) ** year,
            (1 + growth) ** year,
            health,
        )
        result, seasons = simulate(
            config,
            periods,
            weather,
            outages=weather_outages,
            deadline=deadline,
        )
        return result.summary(), seasons

    initial, seasonal = dispatch(0, starting if size else 1)
    fresh = initial if not size or starting == 1 else dispatch(0, 1)[0]
    aged = dispatch(0, least_health)[0] if size and starting != least_health else initial
    end_fresh = dispatch(f.years - 1, 1)[0] if f.years > 1 else fresh
    end_aged = (
        dispatch(f.years - 1, least_health)[0]
        if size and f.years > 1
        else end_fresh
        if not size
        else aged
    )
    health = starting
    costs, replacements = [capital], []
    cycles_y1 = 0.0
    for year in range(1, f.years + 1):
        last_health = health
        age = (year - 1) / max(1, f.years - 1)
        loss = min(1.0, max(0.0, (1 - health) / (1 - least_health))) if size else 0.0
        energy = blend(blend(fresh, aged, loss), blend(end_fresh, end_aged, loss), age)
        if year == 1:
            energy = initial
        costs_due = (
            energy["import_cost"] * sensitivity.grid * (1 + f.grid_escalation) ** (year - 1)
            - energy["export_credit"] * sensitivity.export * (1 + f.export_escalation) ** (year - 1)
            + f.fixed_grid_monthly_pkr * 12
        )
        running = f.maintenance_pkr if system.solar_kw or size else 0
        if (system.solar_kw or size) and year % f.inverter_life == 0 and year < f.years:
            running += f.inverter_replacement_pkr
        if size:
            cycles = energy["battery_depletion_kwh"] / size
            if year == 1:
                cycles_y1 = cycles
            health -= f.calendar_fade + f.cycle_fade_per_1000 * cycles / 1000
            if health <= threshold and year < f.years:
                running += size * f.battery_replacement_per_kwh * sensitivity.replacement
                replacements.append(year)
                health = 1.0
        costs.append(costs_due + running * (1 + f.cost_escalation) ** (year - 1))
    residual = capital * f.residual_fraction
    costs[-1] -= residual
    return Projection(initial, seasonal, costs, residual, replacements, cycles_y1, last_health)


def finances(result, baseline, f):
    cash = [a - b for a, b in zip(baseline, result.costs, strict=True)]
    cumulative = []
    for value in cash:
        cumulative.append(value + (cumulative[-1] if cumulative else 0))
    return {
        "annual_savings_pkr": cash[1] - (result.residual if f.years == 1 else 0),
        "net_present_value_pkr": present_value(cash, f.discount),
        "total_ownership_cost_pkr": present_value(result.costs, f.discount),
        "simple_payback_years": payback(cash),
        "discounted_payback_years": payback(cash, f.discount),
        "irr": irr(cash),
        "cumulative_cash_flow_pkr": cumulative,
        "annual_cost_pkr": result.costs,
        "battery_replacement_years": result.replacements,
        "year_one_equivalent_full_cycles": result.cycles_y1,
        "final_year_starting_battery_health": result.health_last_year,
    }


def rank(items, priority):
    feasible = [r for r in items if not r["shortfalls"]]
    if not feasible:
        return {}, []

    def cost(r):
        return r["scenarios"]["central"]["financial"]["total_ownership_cost_pkr"]

    def unmet(r):
        return r["scenarios"]["central"]["energy"]["unmet_essential_kwh"]

    def backup(r):
        return r["scenarios"]["central"]["energy"]["minimum_event_backup_hours"] or 0

    def capex(r):
        return r["capital_pkr"]

    values = {r["label"]: (capex(r), cost(r), unmet(r), -backup(r)) for r in feasible}
    pareto = [
        label
        for label, point in values.items()
        if not any(
            all(a <= b for a, b in zip(other, point, strict=True)) and other != point
            for other in values.values()
        )
    ]
    spread = {
        i: (min(v[i] for v in values.values()), max(v[i] for v in values.values()))
        for i in range(4)
    }

    def balance(r):
        value = values[r["label"]]
        fractions = [
            (value[i] - low) / (high - low) if high > low else 0.0
            for i, (low, high) in spread.items()
        ]
        return 0.15 * fractions[0] + 0.45 * fractions[1] + 0.20 * sum(fractions[2:])

    picks = {
        "lowest_upfront": min(feasible, key=lambda r: (capex(r), cost(r)))["label"],
        "lowest_lifetime": min(feasible, key=lambda r: (cost(r), unmet(r)))["label"],
        "strongest_backup": min(feasible, key=lambda r: (-backup(r), unmet(r), cost(r)))["label"],
        "balanced": min(feasible, key=balance)["label"],
    }
    picks["recommended"] = picks[
        {"lifetime": "lowest_lifetime", "backup": "strongest_backup", "balanced": "balanced"}[
            priority
        ]
    ]
    return picks, pareto


def evaluate(inputs, year, archive=None, *, deadline=None):
    started = monotonic()
    deadline = deadline or started + 24
    periods = representative_periods(year)

    @lru_cache(maxsize=12)
    def weather(day):
        return weather_day(archive, day) if archive else None

    cases = {"conservative": inputs.conservative, "central": CENTRAL, "favorable": inputs.favorable}
    systems = [("Existing system", inputs.existing), *((q.label, q) for q in inputs.candidates)]
    rows = []
    baseline = {}
    for label, system in systems:
        quote = system if isinstance(system, Quote) else None
        capital = quote.equipment_pkr + quote.installation_pkr if quote else 0.0
        issues = []
        if system.solar_kw > inputs.maximum_solar_kw:
            issues.append("Exceeds the confirmed PV limit.")
        if (
            system.solar_kw < inputs.existing.solar_kw
            or system.battery_kwh < inputs.existing.battery_kwh
        ):
            issues.append(
                "This quote removes existing capacity. The planner compares additions and upgrades."
            )
        if capital > inputs.budget_pkr:
            issues.append("Exceeds the installation budget.")
        if (
            quote
            and capital == 0
            and (
                system.solar_kw > inputs.existing.solar_kw
                or system.battery_kwh > inputs.existing.battery_kwh
            )
        ):
            issues.append("Enter the quoted cost to compare this added capacity.")
        excluded = bool(issues)
        if quote and not quote.installer_reviewed:
            issues.append("Requires professional installer review before ranking.")
        scores = {}
        if not excluded:
            for case, sensitivity in cases.items():
                try:
                    p = project(
                        inputs,
                        system,
                        sensitivity,
                        periods,
                        weather,
                        deadline,
                        capital * sensitivity.capital,
                        reference=quote is None,
                    )
                except HistoricalFailure as exc:
                    if quote is None or "Time budget exhausted" in str(exc):
                        raise
                    issues.append(str(exc))
                    break
                if quote is None:
                    baseline[case] = p.costs
                adjusted = {
                    **p.initial,
                    "net_grid_cost": p.initial["import_cost"] * sensitivity.grid
                    - p.initial["export_credit"] * sensitivity.export,
                }
                scores[case] = {
                    "capital_pkr": p.costs[0],
                    "energy": adjusted,
                    "seasonal": p.seasonal,
                    "financial": finances(p, baseline[case], inputs.finance),
                }
            if "central" in scores:
                central = scores["central"]["energy"]
                if central["essential_coverage"] is not None and (
                    central["essential_coverage"] + 1e-8 < inputs.min_essential_coverage
                ):
                    issues.append("Falls below the minimum scheduled-outage essential coverage.")
                if (central["minimum_event_backup_hours"] or 0) + 1e-8 < inputs.backup_hours:
                    issues.append("Falls short of the requested uninterrupted backup duration.")
        rows.append(
            {
                "label": label,
                "reference": quote is None,
                "equipment": system.model_dump(),
                "capital_pkr": capital,
                "usable_battery_kwh": system.battery_kwh * 0.8,
                "shortfalls": issues,
                "scenarios": scores,
            }
        )
    picks, frontier = rank(rows, inputs.priority)
    return {
        "model": MODEL,
        "generated_at": datetime.now(UTC).isoformat(),
        "year": year,
        "weather": ({k: v for k, v in archive.items() if k != "payload"} if archive else None),
        "experiment": "Constructed scenario with modeled consumption",
        "demand": (
            "PRECON slot median scaled to whole-home 30-day use"
            if inputs.load.method == "smart"
            else "Manual household load assumptions"
        ),
        "periods": [
            {"label": p.label, "start": p.start, "end": p.end, "weight": p.weight} for p in periods
        ],
        "elapsed_ms": round((monotonic() - started) * 1000),
        "assumptions": inputs.model_dump(),
        "candidates": rows,
        "selections": picks,
        "pareto": frontier,
    }
