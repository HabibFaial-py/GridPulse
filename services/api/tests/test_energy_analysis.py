from datetime import UTC, date, datetime, timedelta

import numpy as np
import pytest

from gridpulse.forecasting.planning import AnalysisInput, RiskInput, build_day
from gridpulse.forecasting.solar import physical_profile
from gridpulse.forecasting.weather import KARACHI, WeatherDay, WeatherHour
from gridpulse.optimization.dispatch import optimize_dispatch
from gridpulse.simulation.reference import create_reference_household
from gridpulse.simulation.risk import replay, scenarios


def test_interval_ending_irradiance_drives_correct_start_slots():
    # Deliberate synthetic midday radiation impulse in the hour ending at 13:00.
    start = datetime(2026, 12, 12, tzinfo=KARACHI)
    hours = tuple(
        WeatherHour(start + timedelta(hours=h), 24, 2, 0, 0, 0, 0, 650 if h == 13 else 0)
        for h in range(25)
    )
    weather = WeatherDay(hours, datetime.now(UTC))
    solar = create_reference_household().solar
    inputs = AnalysisInput(mode="adjusted", solar_multiplier=0.5)
    power, info = physical_profile(weather, inputs.latitude, inputs.longitude, solar)
    assert len(power) == 48
    assert np.flatnonzero(power).tolist() == [24, 25]
    assert sum(info["poa_w_m2"]) * 0.5 == pytest.approx(650)
    assert max(power) <= solar.inverter_ac_kw
    home, forecast = build_day(inputs, start.date(), weather, "cached")
    assert forecast["daily_kwh"] == pytest.approx(power.sum() / 4)
    plan = optimize_dispatch(home)
    np.testing.assert_allclose([s.solar_available_kw for s in plan.intervals], power / 2)


def test_zero_uncertainty_matches_planned_battery_and_cost():
    inputs = AnalysisInput(mode="synthetic")
    home, _ = build_day(inputs, date(2026, 12, 12), None, "synthetic")
    plan = optimize_dispatch(home, inputs.policy)
    draws = scenarios(
        home, RiskInput(count=10, solar_uncertainty=0, demand_uncertainty=0, outage_probability=0)
    )
    np.testing.assert_equal(
        draws.grid, np.tile([s.grid_available for s in home.intervals], (10, 1))
    )
    result = replay(home, inputs.policy, draws, plan)
    assert result["expected_cost"] == pytest.approx(plan.net_grid_cost, abs=1e-4)
    np.testing.assert_allclose(
        result["soc_percentiles"][1],
        np.asarray(plan.battery_energy_kwh) / home.battery.capacity_kwh,
        atol=1e-6,
    )


def test_seeded_common_draws_and_interrupted_appliances():
    inputs = AnalysisInput(mode="synthetic")
    home, _ = build_day(inputs, date(2026, 12, 12), None, "synthetic")
    plan = optimize_dispatch(home, inputs.policy)
    draws = scenarios(home, inputs.risk)
    other = scenarios(home, inputs.risk)
    np.testing.assert_equal(draws.pv, other.pv)
    np.testing.assert_equal(draws.grid, other.grid)
    assert draws.grid.shape == (500, 48)
    assert not draws.grid[:, inputs.scheduled_outage_slots].any()
    # Realized total feeder outage and loss of PV, with the original day-ahead plan.
    draws.grid[:] = False
    draws.pv[:] = 0
    result = replay(home, inputs.policy, draws, plan)
    assert result["reliability"] == result["expected_cost"] == 0
    assert result["expected_essential_unserved_kwh"] > 0
    assert result["missed_appliance_minutes"] > 0
    assert result["minimum_soc_probability"] == 1
    assert result["terminal_kwh"] == pytest.approx(2)
