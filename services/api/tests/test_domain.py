import math
from datetime import datetime

import pytest
from pydantic import ValidationError

from gridpulse.domain.energy import (
    BatterySystem,
    EnergyInterval,
    FlexibleAppliance,
    OperatingWindow,
    SolarSystem,
)
from gridpulse.simulation.reference import create_reference_household


def test_valid_solar() -> None:
    solar = SolarSystem(rated_dc_kw=6, inverter_ac_kw=5, system_loss_fraction=0.15)
    assert solar.inverter_ac_kw == 5
    assert solar.panel_azimuth_deg is None


@pytest.mark.parametrize(
    "changes",
    [
        {"rated_dc_kw": 0},
        {"rated_dc_kw": "6"},
        {"rated_dc_kw": True},
        {"rated_dc_kw": math.nan},
        {"rated_dc_kw": math.inf},
        {"inverter_ac_kw": -1},
        {"inverter_ac_kw": -math.inf},
        {"system_loss_fraction": -0.01},
        {"system_loss_fraction": 1},
        {"panel_azimuth_deg": 360},
        {"panel_tilt_deg": 91},
        {"unknown": 1},
    ],
)
def test_invalid_solar(changes: dict) -> None:
    valid = create_reference_household().solar.model_dump()
    with pytest.raises(ValidationError):
        SolarSystem.model_validate(valid | changes)


def test_valid_battery() -> None:
    fixture = create_reference_household().battery
    assert BatterySystem.model_validate_json(fixture.model_dump_json()) == fixture


@pytest.mark.parametrize(
    "changes",
    [
        {"capacity_kwh": -1},
        {"max_discharge_kw": 0},
        {"max_charge_kw": math.inf},
        {"charge_efficiency": 0},
        {"discharge_efficiency": 1.01},
        {"discharge_efficiency": math.nan},
        {"min_soc": -0.01},
        {"max_soc": 1.01},
        {"min_soc": 1},
        {"max_soc": 0.1},
        {"initial_soc": 0.19},
        {"initial_soc": 0.8, "max_soc": 0.7},
    ],
)
def test_invalid_battery(changes: dict) -> None:
    valid = create_reference_household().battery.model_dump()
    with pytest.raises(ValidationError):
        BatterySystem.model_validate(valid | changes)


@pytest.mark.parametrize("start,end", [(600, 540), (540, 540), (-1, 540), (1380, 1441)])
def test_invalid_window(start: int, end: int) -> None:
    with pytest.raises(ValidationError):
        OperatingWindow(start_minute=start, end_minute=end)


@pytest.mark.parametrize(
    "runtime,windows",
    [
        (0, ((0, 60),)),
        (45, ((0, 30), (60, 90))),
        (30, ((0, 60), (45, 120))),
        (30, ()),
    ],
)
def test_invalid_appliance_runtime_and_windows(runtime: int, windows: tuple) -> None:
    with pytest.raises(ValidationError):
        FlexibleAppliance(
            name="Example appliance",
            power_kw=0.5,
            required_runtime_minutes=runtime,
            operating_windows=tuple(
                OperatingWindow(start_minute=start, end_minute=end) for start, end in windows
            ),
        )


@pytest.mark.parametrize(
    "changes",
    [
        {"start": datetime(2025, 6, 15)},
        {"duration_minutes": 0},
        {"solar_generation_kw": -0.5},
        {"essential_demand_kw": math.nan},
        {"other_fixed_demand_kw": -1},
        {"import_price_per_kwh": math.inf},
        {"export_price_per_kwh": -1},
        {"grid_available": 1},
    ],
)
def test_invalid_interval(changes: dict) -> None:
    valid = create_reference_household().intervals[0].model_dump()
    with pytest.raises(ValidationError):
        EnergyInterval.model_validate(valid | changes)
