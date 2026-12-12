from datetime import timedelta

import pytest

from gridpulse.domain.energy import ReferenceHousehold
from gridpulse.optimization.dispatch import InfeasibleDispatch, optimize_dispatch
from gridpulse.optimization.models import DispatchPolicy
from gridpulse.simulation.reference import create_reference_household


@pytest.mark.parametrize("allow_export", [True, False])
def test_dispatch_conserves_energy_and_respects_limits(allow_export):
    home = create_reference_household()
    policy = DispatchPolicy(
        grid_limit_kw=1.3,
        allow_export=allow_export,
        allow_grid_charging=allow_export,
        export_price_per_kwh=15,
    )
    plan = optimize_dispatch(home, policy)
    energy = plan.battery_energy_kwh
    battery = home.battery
    assert len(energy) == 49
    assert energy[0] == pytest.approx(battery.capacity_kwh * battery.initial_soc)
    assert energy[-1] >= energy[0] - 1e-6
    cost = 0
    for t, (row, slot) in enumerate(zip(plan.intervals, home.intervals, strict=True)):
        served = (
            slot.essential_demand_kw
            + slot.other_fixed_demand_kw
            - row.unserved_essential_kw
            - row.unserved_nonessential_kw
        )
        used_pv = slot.solar_generation_kw - row.solar_curtailed_kw
        assert used_pv == pytest.approx(
            row.solar_to_load_kw + row.solar_to_battery_kw + row.grid_export_kw, abs=1e-6
        )
        assert used_pv + row.grid_import_kw + row.battery_discharge_kw == pytest.approx(
            served + row.appliance_kw + row.battery_charge_kw + row.grid_export_kw, abs=1e-6
        )
        assert (
            used_pv + row.grid_to_battery_kw + row.battery_discharge_kw
            <= home.solar.inverter_ac_kw + 1e-6
        )
        assert energy[t + 1] == pytest.approx(
            energy[t]
            + 0.5
            * (
                row.battery_charge_kw * battery.charge_efficiency
                - row.battery_discharge_kw / battery.discharge_efficiency
            ),
            abs=1e-6,
        )
        assert row.battery_charge_kw <= battery.max_charge_kw + 1e-6
        assert row.battery_discharge_kw <= battery.max_discharge_kw + 1e-6
        assert min(row.battery_charge_kw, row.battery_discharge_kw) <= 1e-6
        assert min(row.grid_import_kw, row.grid_export_kw) <= 1e-6
        assert (
            max(row.grid_import_kw, row.grid_export_kw)
            <= policy.grid_limit_kw * slot.grid_available + 1e-6
        )
        assert (
            battery.capacity_kwh * battery.min_soc - 1e-6
            <= energy[t + 1]
            <= battery.capacity_kwh * battery.max_soc + 1e-6
        )
        assert row.reserve_shortfall_kwh == pytest.approx(
            max(0, policy.reserve_soc * battery.capacity_kwh - energy[t + 1]), abs=1e-6
        )
        if not allow_export:
            assert row.grid_to_battery_kw == row.grid_export_kw == 0
        assert row.appliance_kw == pytest.approx(
            sum(run.power_kw for run in plan.appliance_runs if run.start <= slot.start < run.end)
        )
        cost += 0.5 * (slot.import_price_per_kwh * row.grid_import_kw - 15 * row.grid_export_kw)
    assert plan.net_grid_cost == pytest.approx(cost)
    if allow_export:
        assert plan.exported_kwh > 0
    for run, appliance in zip(plan.appliance_runs, home.household.flexible_appliances, strict=True):
        assert run.name == appliance.name
        minute = run.start.hour * 60 + run.start.minute
        assert run.end - run.start == timedelta(minutes=appliance.required_runtime_minutes)
        assert any(
            w.start_minute <= minute and minute + appliance.required_runtime_minutes <= w.end_minute
            for w in appliance.operating_windows
        )


def dark_day():
    data = create_reference_household().model_dump()
    data["household"]["flexible_appliances"] = ()
    data["battery"].update(initial_soc=0.2, max_soc=0.8)
    for slot in data["intervals"]:
        slot.update(
            solar_generation_kw=0,
            essential_demand_kw=1,
            other_fixed_demand_kw=1,
            grid_available=True,
        )
    return ReferenceHousehold.model_validate(data)


def test_limited_supply_serves_essential_load_first():
    plan = optimize_dispatch(dark_day(), DispatchPolicy(grid_limit_kw=1, reserve_soc=1))
    assert plan.imported_kwh == pytest.approx(24)
    assert plan.unserved_essential_kwh == pytest.approx(0, abs=1e-6)
    assert plan.unserved_nonessential_kwh == pytest.approx(24)
    assert plan.battery_energy_kwh == pytest.approx([2.0] * 49)
    assert all(row.reserve_shortfall_kwh == pytest.approx(8) for row in plan.intervals)


def test_grid_charging_can_satisfy_hard_terminal_target():
    home = dark_day()
    with pytest.raises(InfeasibleDispatch):
        optimize_dispatch(home, DispatchPolicy(terminal_soc=0.8))
    plan = optimize_dispatch(home, DispatchPolicy(terminal_soc=0.8, allow_grid_charging=True))
    assert plan.battery_energy_kwh[-1] == pytest.approx(8)
    assert sum(row.grid_to_battery_kw * 0.5 for row in plan.intervals) >= 6 / 0.95 - 1e-6
    with pytest.raises(InfeasibleDispatch):
        optimize_dispatch(home, DispatchPolicy(terminal_soc=0.9))


def test_shared_inverter_binds_during_an_islanded_solar_interval():
    data = dark_day().model_dump()
    data["battery"]["initial_soc"] = 0.8
    data["solar"]["inverter_ac_kw"] = 2
    data["intervals"][24].update(
        solar_generation_kw=2, essential_demand_kw=3, other_fixed_demand_kw=0, grid_available=False
    )
    plan = optimize_dispatch(
        ReferenceHousehold.model_validate(data), DispatchPolicy(terminal_soc=0.2)
    )
    noon = plan.intervals[24]
    assert noon.unserved_essential_kw == pytest.approx(1, abs=1e-6)
    assert noon.solar_to_load_kw + noon.battery_discharge_kw == pytest.approx(2)
