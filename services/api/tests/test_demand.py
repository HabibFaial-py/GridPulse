from datetime import date, datetime

import numpy as np
import pytest

from gridpulse.forecasting import demand
from gridpulse.forecasting.planning import AnalysisInput, LoadInput, build_day
from gridpulse.forecasting.replanning import ReplanInput, replan
from gridpulse.forecasting.replay import previous_day, replay_day
from gridpulse.forecasting.weather import KARACHI
from gridpulse.optimization.dispatch import optimize_dispatch

DAY = date(2026, 12, 13)


def test_smart_budget_and_replan():
    request = AnalysisInput.model_validate(
        {
            "mode": "synthetic",
            "load": {
                "method": "smart",
                "appliances": [
                    {"name": "Pump", "slots": 2, "power_kw": 0.8, "first_slot": 10, "end_slot": 40}
                ],
            },
        }
    )
    home, forecast = build_day(request, DAY, None, "synthetic")
    info = forecast["demand"]
    assert info["source"] == "PRECON"
    assert len(info["kw"]) == 48
    assert np.all(np.asarray(info["lower_kw"]) <= info["kw"])
    assert np.all(np.asarray(info["upper_kw"]) >= info["kw"])
    np.testing.assert_allclose(forecast["essential_kw"], request.load.estimate()[0])
    assert (sum(forecast["essential_kw"]) + sum(forecast["fixed_kw"])) / 2 + 0.8 == pytest.approx(
        info["daily_kwh"]
    )
    assert optimize_dispatch(home, request.policy).appliance_runs
    revision = replan(
        ReplanInput(configuration=request, reported_soc=0.6, completed=[0]),
        datetime(2026, 12, 13, 12, tzinfo=KARACHI),
        None,
        "synthetic",
    )
    assert not revision.plan.appliance_runs
    assert revision.fixed_kw == forecast["fixed_kw"][revision.start_slot :]


def test_manual_fallback(monkeypatch, tmp_path):
    load = LoadInput(method="smart")
    demand.load_profile.cache_clear()
    monkeypatch.setattr(demand, "ARTIFACT", tmp_path / "missing.json")
    _, fixed, details = demand.demand_for_day(DAY, load, 1, 0)
    assert details["source"] == "manual" and details["fallback"]
    np.testing.assert_allclose(fixed, load.estimate()[1])


def test_replay_uses_prior_day_only():
    profile = previous_day(DAY, {date(2026, 12, 12): [1.0] * 48, DAY: [5.0] * 48})
    assert profile.sum() == 48
    assert len(replay_day(AnalysisInput(mode="synthetic"), DAY, profile).intervals) == 48
    with pytest.raises(ValueError):
        previous_day(DAY, {date(2026, 12, 12): [0.5] * 47})
