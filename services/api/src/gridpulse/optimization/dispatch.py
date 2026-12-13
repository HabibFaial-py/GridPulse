"""Half-hour dispatch MILP. Candidate start binaries encode uninterrupted appliance runs."""

from datetime import timedelta
from time import monotonic

import numpy as np
from scipy.optimize import Bounds, LinearConstraint, milp
from scipy.sparse import coo_array

from gridpulse.domain.energy import FlexibleAppliance, PlanningHousehold
from gridpulse.optimization.models import (
    ApplianceRun,
    DispatchInterval,
    DispatchPlan,
    DispatchPolicy,
)

HALF_HOUR = 0.5
SLOTS = 48


class InfeasibleDispatch(ValueError):
    """No schedule satisfies the hard constraints."""


class SolverUnavailable(RuntimeError):
    """Optimization ended without a certified optimal schedule."""


class LinearModel:
    """Allocate consecutive columns and assemble sparse rows in engineering units."""

    def __init__(self):
        self.cost = []
        self.upper = []
        self.integer = []
        self.row_indices = []
        self.columns = []
        self.values = []
        self.lower_rhs = []
        self.upper_rhs = []

    def variables(self, upper, cost=0.0, *, count=SLOTS, binary=False):
        start = len(self.cost)
        self.upper.extend(np.broadcast_to(upper, (count,)))
        self.cost.extend(np.broadcast_to(cost, (count,)))
        self.integer.extend([int(binary)] * count)
        return range(start, start + count)

    def row(self, coefficients, lower=-np.inf, upper=np.inf):
        for column, value in coefficients.items():
            self.row_indices.append(len(self.lower_rhs))
            self.columns.append(column)
            self.values.append(value)
        self.lower_rhs.append(lower)
        self.upper_rhs.append(upper)

    def solve(self, objective, deadline):
        matrix = coo_array(
            (self.values, (self.row_indices, self.columns)),
            shape=(len(self.lower_rhs), len(self.cost)),
        ).tocsc()
        constraints = LinearConstraint(matrix, self.lower_rhs, self.upper_rhs)
        result = milp(
            objective,
            integrality=self.integer,
            bounds=Bounds(0, self.upper),
            constraints=constraints,
            options={"time_limit": max(0.0, deadline - monotonic()), "mip_rel_gap": 0.0},
        )
        if result.status == 2:
            raise InfeasibleDispatch(
                "No schedule satisfies these grid, battery and appliance limits."
            )
        if not result.success or result.x is None:
            raise SolverUnavailable("The solver could not certify a schedule within its limits.")
        values = result.x
        activity = matrix @ values
        binaries = values[np.asarray(self.integer, dtype=bool)]
        tol = 1e-6
        if (
            not np.all(np.isfinite(values))
            or np.any(values < -tol)
            or np.any(values > np.asarray(self.upper) + tol)
            or np.any(np.abs(binaries - np.rint(binaries)) > tol)
            or np.any(activity < np.asarray(self.lower_rhs) - tol)
            or np.any(activity > np.asarray(self.upper_rhs) + tol)
        ):
            raise SolverUnavailable(
                "The returned dispatch exceeded numerical feasibility tolerances."
            )
        # Remove floating-point dust on nonnegative flows before serialization.
        return np.maximum(result.x, 0.0)


def candidate_starts(appliance: FlexibleAppliance) -> list[int]:
    runtime = appliance.required_runtime_minutes
    if runtime % 30:
        raise InfeasibleDispatch(f"{appliance.name} needs a runtime divisible by 30 minutes.")
    starts = [
        t
        for t in range(SLOTS)
        if any(
            window.start_minute <= 30 * t and 30 * t + runtime <= window.end_minute
            for window in appliance.operating_windows
        )
    ]
    if not starts:
        raise InfeasibleDispatch(f"{appliance.name} has no half-hour start inside its windows.")
    return starts


def optimize_dispatch(
    household: PlanningHousehold,
    policy: DispatchPolicy | None = None,
    *,
    start_slot: int = 0,
    time_limit: float = 15,
) -> DispatchPlan:
    """Compute a full-day or remaining-day plan starting at a half-hour boundary."""
    if not 0 <= start_slot < SLOTS:
        raise ValueError("Dispatch must start inside the planning day.")
    policy = policy or DispatchPolicy()
    battery = household.battery
    charge_factor, discharge_factor = battery.energy_factors(HALF_HOUR)
    inverter = household.solar.inverter_ac_kw
    intervals = household.intervals
    terminal = policy.terminal_soc if policy.terminal_soc is not None else battery.initial_soc
    if terminal > battery.max_soc:
        raise InfeasibleDispatch("Terminal target exceeds the physical battery maximum.")

    pv = np.array([slot.solar_generation_kw for slot in intervals])
    essential = np.array([slot.essential_demand_kw for slot in intervals])
    other = np.array([slot.other_fixed_demand_kw for slot in intervals])
    connection = np.array(
        [policy.grid_limit_kw if slot.grid_available else 0 for slot in intervals]
    )
    inverter_available = np.array(
        [slot.grid_available or policy.allow_islanded_supply for slot in intervals]
    )
    pv *= inverter_available
    for profile in (pv, essential, other, connection):
        profile[:start_slot] = 0
    flexible_kw = sum(a.power_kw for a in household.household.flexible_appliances)
    grid = np.minimum(connection, essential + other + flexible_kw + battery.max_charge_kw)
    export_limit = np.minimum(connection, pv) * policy.allow_export
    buy = np.array([slot.import_price_per_kwh for slot in intervals])
    sell = np.array(
        [
            slot.export_price_per_kwh
            if policy.export_price_per_kwh is None
            else policy.export_price_per_kwh
            for slot in intervals
        ]
    )

    model = LinearModel()
    imports = model.variables(grid, buy * HALF_HOUR)
    exports = model.variables(export_limit, -sell * HALF_HOUR)
    pv_load = model.variables(pv)
    pv_charge = model.variables(pv, 0.02 * HALF_HOUR)
    grid_charge = model.variables(grid * policy.allow_grid_charging, 0.02 * HALF_HOUR)
    discharge = model.variables(battery.max_discharge_kw * inverter_available, 0.02 * HALF_HOUR)
    curtail = model.variables(pv, 0.001 * HALF_HOUR)
    energy = model.variables(battery.max_soc * battery.capacity_kwh, count=SLOTS + 1)
    shortfall = model.variables(policy.reserve_soc * battery.capacity_kwh, 2.0 * HALF_HOUR)
    shed_essential = model.variables(essential)
    shed_other = model.variables(other)
    charging_mode = model.variables(1, binary=True)
    importing_mode = model.variables(1, binary=True)

    # Each selected start supplies the appliance's full power for its entire run.
    appliance_columns = [{} for _ in intervals]
    runs = []
    for appliance in household.household.flexible_appliances:
        starts = [start for start in candidate_starts(appliance) if start >= start_slot]
        if not starts:
            raise InfeasibleDispatch(
                f"{appliance.name} cannot finish in its remaining window. "
                "Extend its window or remove it from today's plan."
            )
        choices = model.variables(1, count=len(starts), binary=True)
        model.row(dict.fromkeys(choices, 1), 1, 1)
        for start, column in zip(starts, choices, strict=True):
            for t in range(start, start + appliance.required_runtime_minutes // 30):
                appliance_columns[t][column] = appliance.power_kw
        runs.append((appliance, starts, choices))

    initial_energy = battery.capacity_kwh * battery.initial_soc
    model.row({energy[0]: 1}, initial_energy, initial_energy)
    model.row({energy[-1]: 1}, lower=terminal * battery.capacity_kwh)
    # Keep existing daily column indices. The prefix just anchors the new initial energy.
    for t in range(start_slot):
        model.row({energy[t + 1]: 1}, initial_energy, initial_energy)
        model.row({discharge[t]: 1}, 0, 0)
    for t in range(start_slot, SLOTS):
        model.row({energy[t + 1]: 1}, lower=battery.min_soc * battery.capacity_kwh)
        model.row(
            {energy[t + 1]: 1, shortfall[t]: 1}, lower=policy.reserve_soc * battery.capacity_kwh
        )
        model.row({imports[t]: 1, importing_mode[t]: -grid[t]}, upper=0)
        model.row({exports[t]: 1, importing_mode[t]: export_limit[t]}, upper=export_limit[t])
        model.row({grid_charge[t]: 1, imports[t]: -1}, upper=0)
        model.row(
            {
                pv_charge[t]: 1,
                grid_charge[t]: 1,
                charging_mode[t]: -battery.max_charge_kw,
            },
            upper=0,
        )
        model.row(
            {discharge[t]: 1, charging_mode[t]: battery.max_discharge_kw},
            upper=battery.max_discharge_kw,
        )
        model.row(
            {
                energy[t + 1]: 1,
                energy[t]: -1,
                pv_charge[t]: -charge_factor,
                grid_charge[t]: -charge_factor,
                discharge[t]: discharge_factor,
            },
            0,
            0,
        )

        # Partition all available PV, including direct PV exports and curtailment.
        model.row({pv_load[t]: 1, pv_charge[t]: 1, exports[t]: 1, curtail[t]: 1}, pv[t], pv[t])
        # Shared throughput budget. Utility pass-through to loads bypasses the inverter.
        model.row(
            {pv_load[t]: 1, pv_charge[t]: 1, exports[t]: 1, discharge[t]: 1, grid_charge[t]: 1},
            upper=inverter,
        )
        demand = essential[t] + other[t]
        balance = {
            imports[t]: 1,
            grid_charge[t]: -1,
            discharge[t]: 1,
            pv_load[t]: 1,
            shed_essential[t]: 1,
            shed_other[t]: 1,
        }
        balance.update({column: -power for column, power in appliance_columns[t].items()})
        model.row(balance, demand, demand)

    # Lexicographic service priorities keep tariff incentives from inducing load shedding.
    deadline = monotonic() + time_limit
    for unmet in (shed_essential, shed_other):
        objective = np.zeros(len(model.cost))
        objective[unmet] = HALF_HOUR
        best = model.solve(objective, deadline)
        model.row(dict.fromkeys(unmet, HALF_HOUR), upper=HALF_HOUR * best[unmet].sum() + 1e-8)
    x = model.solve(model.cost, deadline)
    schedule = []
    for appliance, starts, choices in runs:
        start = intervals[starts[int(np.argmax(x[choices]))]].start
        schedule.append(
            ApplianceRun(
                name=appliance.name,
                start=start,
                end=start + timedelta(minutes=appliance.required_runtime_minutes),
                power_kw=appliance.power_kw,
            )
        )

    dispatch = tuple(
        DispatchInterval(
            start=slot.start,
            grid_available=slot.grid_available,
            grid_import_kw=x[imports[t]],
            grid_export_kw=x[exports[t]],
            solar_available_kw=pv[t],
            solar_to_load_kw=x[pv_load[t]],
            solar_to_battery_kw=x[pv_charge[t]],
            solar_curtailed_kw=x[curtail[t]],
            grid_to_battery_kw=x[grid_charge[t]],
            battery_charge_kw=x[pv_charge[t]] + x[grid_charge[t]],
            battery_discharge_kw=x[discharge[t]],
            reserve_shortfall_kwh=x[shortfall[t]],
            appliance_kw=sum(
                power for column, power in appliance_columns[t].items() if x[column] > 0.5
            ),
            unserved_essential_kw=x[shed_essential[t]],
            unserved_nonessential_kw=x[shed_other[t]],
        )
        for t, slot in enumerate(intervals)
        if t >= start_slot
    )
    import_cost = float(buy @ x[imports] * HALF_HOUR)
    export_credit = float(sell @ x[exports] * HALF_HOUR)
    return DispatchPlan(
        status="optimal",
        profile_kind=household.profile_kind,
        policy=policy,
        currency=household.tariff.currency,
        net_grid_cost=import_cost - export_credit,
        import_cost=import_cost,
        export_credit=export_credit,
        imported_kwh=x[imports].sum() * HALF_HOUR,
        exported_kwh=x[exports].sum() * HALF_HOUR,
        unserved_essential_kwh=x[shed_essential].sum() * HALF_HOUR,
        unserved_nonessential_kwh=x[shed_other].sum() * HALF_HOUR,
        battery_energy_kwh=tuple(x[energy][start_slot:]),
        appliance_runs=tuple(schedule),
        intervals=dispatch,
    )
