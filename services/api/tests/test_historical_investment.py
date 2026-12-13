from datetime import UTC, date, datetime, timedelta

import numpy as np
import pytest
from fastapi.testclient import TestClient

from gridpulse.core.config import Settings
from gridpulse.domain.energy import SolarSystem
from gridpulse.forecasting.solar import physical_profile
from gridpulse.forecasting.weather import KARACHI, WeatherDay, WeatherHour
from gridpulse.main import create_app
from gridpulse.simulation.historical import Period, simulate
from gridpulse.simulation.investment import (
    configuration,
    evaluate,
    irr,
    payback,
    present_value,
    representative_periods,
)
from gridpulse.simulation.research import research_inputs


def test_preceding_hour_radiation_preserves_energy():
    midnight = datetime(2024, 6, 1, tzinfo=KARACHI)
    hours = tuple(
        WeatherHour(midnight + timedelta(hours=h), 27, 2, 10, 0, 0, 0, 400 if h == 13 else 0)
        for h in range(25)
    )
    weather = WeatherDay(hours, datetime(2026, 12, 13, tzinfo=UTC))
    solar = SolarSystem(rated_dc_kw=5, inverter_ac_kw=4, system_loss_fraction=0.15)
    _, trace = physical_profile(weather, 24.8607, 67.0011, solar)
    radiation = np.array(trace["poa_w_m2"])
    assert np.flatnonzero(radiation).tolist() == [24, 25]
    assert radiation.sum() / 2 == pytest.approx(400)


def test_continuity_and_equal_daily_energy():
    inputs = research_inputs()
    config = configuration(inputs, inputs.existing, 1, 1, 1)
    start, end = date(2024, 6, 1), date(2024, 6, 2)

    def outage(_day):
        return [0, 1]

    def synthetic(_day):
        return None

    joined, _ = simulate(config, [Period(start, end)], synthetic, outages=outage)
    reset, _ = simulate(config, [Period(start, start), Period(end, end)], synthetic, outages=outage)
    optimized, _ = simulate(config, [Period(start, end)], synthetic, "milp", outages=outage)
    assert joined.unmet_essential_kwh < reset.unmet_essential_kwh
    assert joined.demand_kwh == pytest.approx(reset.demand_kwh)
    assert joined.demand_kwh == pytest.approx(optimized.demand_kwh)
    assert joined.solar_kwh == pytest.approx(optimized.solar_kwh)
    grid_following = config.model_copy(
        update={
            "policy": config.policy.model_copy(update={"allow_islanded_supply": False}),
        }
    )
    disconnected, _ = simulate(grid_following, [Period(start, end)], synthetic, outages=outage)
    assert disconnected.outage_unmet_kwh == pytest.approx(disconnected.outage_essential_kwh)
    assert sum(p.weight * 3 for p in representative_periods(2024)) == pytest.approx(366)


def test_financial_edge_cases():
    assert payback([-1000, 600, 600]) == pytest.approx(1 + 400 / 600)
    assert payback([-1000, 0, -25]) is None
    assert payback([-1000, 600, 600], 0.25) is None
    assert present_value([-100, 110], 0.1) == pytest.approx(0)
    assert irr([-100, 110]) == pytest.approx(0.1)
    assert irr([-100, 230, -132]) is None


def test_constraints_sensitivity_and_http_limits():
    inputs = research_inputs()
    expensive = inputs.candidates[0].model_copy(update={"equipment_pkr": 2_000_000})
    inputs = inputs.model_copy(
        update={
            "weather": "illustrative",
            "candidates": [expensive],
            "backup_hours": 8,
            "finance": inputs.finance.model_copy(update={"years": 2}),
        }
    )
    result = evaluate(inputs, 2024)
    assert result["selections"] == {}
    assert "Exceeds the installation budget." in result["candidates"][1]["shortfalls"]
    row = result["candidates"][0]
    assert "Falls short of the requested uninterrupted backup duration." in row["shortfalls"]
    assert (
        row["scenarios"]["conservative"]["energy"]["solar_kwh"]
        < (row["scenarios"]["central"]["energy"]["solar_kwh"])
    )
    client = TestClient(create_app(Settings(_env_file=None, COPILOT_ENABLED=True)))
    request = inputs.model_dump(mode="json")
    request["candidates"] *= 5
    assert client.post("/api/v1/investment/analyses", json=request).status_code == 422
    turn = client.post(
        "/api/v1/copilot/turns",
        json={
            "message": "Show the historical solar benchmark",
            "synthetic": True,
        },
    )
    assert turn.status_code == 200
    assert len(turn.json()["results"]["get_investment_benchmark"]["strategies"]) == 3
