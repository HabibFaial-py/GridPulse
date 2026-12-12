from datetime import time, timedelta

import pytest
from pydantic import ValidationError

from gridpulse.domain.energy import ReferenceHousehold, TariffConfiguration
from gridpulse.simulation.reference import create_reference_household


def test_reference_is_deterministic_and_synthetic() -> None:
    first = create_reference_household()
    assert first.model_dump_json() == create_reference_household().model_dump_json()
    assert first.profile_kind == "synthetic"
    assert first.tariff.illustrative and not first.tariff.verified


def test_reference_timeline() -> None:
    fixture = create_reference_household()
    assert fixture.household.timezone == "Asia/Karachi"
    assert len(fixture.intervals) == 48
    assert fixture.intervals[0].start.time() == time.min
    assert fixture.intervals[0].start.date() == fixture.profile_date
    assert fixture.intervals[-1].start.time() == time(23, 30)
    for index, interval in enumerate(fixture.intervals):
        assert interval.start.utcoffset() == timedelta(hours=5)
        assert interval.duration_minutes == 30
        assert interval.start == fixture.intervals[0].start + timedelta(minutes=30 * index)


def test_profile_physical_ranges_and_nighttime() -> None:
    fixture = create_reference_household()
    by_hour = fixture.intervals
    assert any(interval.solar_generation_kw > 0 for interval in by_hour)
    assert any(not interval.grid_available for interval in by_hour)
    for interval in by_hour:
        assert 0 <= interval.solar_generation_kw <= fixture.solar.inverter_ac_kw
        assert interval.essential_demand_kw >= 0
        assert interval.other_fixed_demand_kw >= 0
        if interval.start.hour < 6 or interval.start.hour >= 19:
            assert interval.solar_generation_kw == 0


@pytest.mark.parametrize("problem", ["missing", "shifted", "over_inverter", "wrong_price"])
def test_reference_rejects_invalid_profile(problem: str) -> None:
    payload = create_reference_household().model_dump()
    intervals = payload["intervals"]
    if problem == "missing":
        payload["intervals"] = intervals[:-1]
    elif problem == "shifted":
        intervals[1]["start"] += timedelta(minutes=1)
    elif problem == "over_inverter":
        intervals[1]["solar_generation_kw"] = 5.1
    else:
        intervals[1]["import_price_per_kwh"] = 5.1
    with pytest.raises(ValidationError):
        ReferenceHousehold.model_validate(payload)


@pytest.mark.parametrize(
    "changes",
    [
        {"mode": "flat"},
        {"peak_import_price_per_kwh": 10},
        {"verified": True},
        {"export_price_per_kwh": -1},
    ],
)
def test_invalid_tariff(changes: dict) -> None:
    valid = create_reference_household().tariff.model_dump()
    with pytest.raises(ValidationError):
        TariffConfiguration.model_validate(valid | changes)
