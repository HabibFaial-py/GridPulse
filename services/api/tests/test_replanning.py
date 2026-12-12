from datetime import datetime, timedelta

import pytest

from gridpulse.forecasting.planning import AnalysisInput, ApplianceInput, LoadInput
from gridpulse.forecasting.replanning import ReplanInput, RunningAppliance, replan
from gridpulse.forecasting.weather import KARACHI
from gridpulse.optimization.dispatch import InfeasibleDispatch
from gridpulse.optimization.models import DispatchPolicy


def test_remaining_dispatch_preserves_confirmed_activity_and_physics():
    now = datetime(2026, 8, 5, 13, 41, tzinfo=KARACHI)
    config = AnalysisInput(
        mode="synthetic",
        load=LoadInput(
            appliances=[
                ApplianceInput(name="Washer", power_kw=0.6, first_slot=18, end_slot=26, slots=2),
                ApplianceInput(name="Pump", power_kw=0.4, first_slot=26, end_slot=32, slots=2),
            ]
        ),
        policy=DispatchPolicy(terminal_soc=0.2),
    )
    result = replan(
        ReplanInput(
            configuration=config,
            reported_soc=0.56,
            grid="outage",
            grid_slots=4,
            completed=[0],
            running=[RunningAppliance(index=1, slots_left=1)],
        ),
        now,
        None,
        "synthetic",
    )
    assert result.start_slot == 28
    assert result.starts_at == now.replace(hour=14, minute=0)
    assert len(result.plan.intervals) == 20
    assert len(result.plan.battery_energy_kwh) == 21
    assert result.plan.battery_energy_kwh[0] == pytest.approx(5.6)
    assert result.applied_grid_slots == 4
    assert len(result.plan.appliance_runs) == 1
    run = result.plan.appliance_runs[0]
    assert run.name == "Pump"
    assert run.start == result.starts_at
    assert run.end - run.start == timedelta(minutes=30)
    for i, row in enumerate(result.plan.intervals):
        assert row.start >= result.starts_at
        if i < 4:
            assert not row.grid_available
            assert row.grid_import_kw == row.grid_export_kw == 0
        available = row.solar_available_kw + row.grid_import_kw + row.battery_discharge_kw
        served = result.essential_kw[i] + result.fixed_kw[i]
        served -= row.unserved_essential_kw + row.unserved_nonessential_kw
        used = served + row.appliance_kw + row.battery_charge_kw
        assert available == pytest.approx(used + row.solar_curtailed_kw + row.grid_export_kw)
        energy = result.plan.battery_energy_kwh
        assert 2 - 1e-6 <= energy[i + 1] <= 10 + 1e-6
        assert energy[i + 1] == pytest.approx(
            energy[i] + 0.5 * (0.95 * row.battery_charge_kw - row.battery_discharge_kw / 0.95)
        )
        assert min(row.battery_charge_kw, row.battery_discharge_kw) < 1e-6


def test_replan_rejects_elapsed_appliance_window():
    config = AnalysisInput(
        mode="synthetic",
        load=LoadInput(
            appliances=[
                ApplianceInput(name="Washer", power_kw=0.6, first_slot=18, end_slot=26, slots=2),
            ]
        ),
    )
    now = datetime(2026, 8, 5, 13, 0, tzinfo=KARACHI)
    with pytest.raises(InfeasibleDispatch, match="Washer cannot finish"):
        replan(ReplanInput(configuration=config, reported_soc=0.5), now, None, "synthetic")
