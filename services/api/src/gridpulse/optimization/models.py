"""Public scientific inputs and outputs. All dispatch powers are AC-side kW."""

from typing import Literal

from pydantic import AwareDatetime

from gridpulse.domain.energy import EnergyModel, Fraction, NonNegative, ProfileKind


class DispatchPolicy(EnergyModel):
    grid_limit_kw: NonNegative = 5.0
    allow_export: bool = False
    allow_grid_charging: bool = False
    allow_islanded_supply: bool = True
    terminal_soc: Fraction | None = None  # Defaults to the initial SoC.
    reserve_soc: Fraction = 0.4
    export_price_per_kwh: NonNegative | None = None  # Scenario override.


class DispatchInterval(EnergyModel):
    start: AwareDatetime
    grid_available: bool
    grid_import_kw: NonNegative
    grid_export_kw: NonNegative
    solar_available_kw: NonNegative
    solar_to_load_kw: NonNegative
    solar_to_battery_kw: NonNegative
    solar_curtailed_kw: NonNegative
    grid_to_battery_kw: NonNegative
    battery_charge_kw: NonNegative
    battery_discharge_kw: NonNegative
    appliance_kw: NonNegative
    unserved_essential_kw: NonNegative
    unserved_nonessential_kw: NonNegative
    reserve_shortfall_kwh: NonNegative


class ApplianceRun(EnergyModel):
    name: str
    start: AwareDatetime
    end: AwareDatetime
    power_kw: NonNegative


class DispatchPlan(EnergyModel):
    status: Literal["optimal"]
    profile_kind: ProfileKind
    policy: DispatchPolicy
    currency: str
    net_grid_cost: float
    import_cost: NonNegative
    export_credit: NonNegative
    imported_kwh: NonNegative
    exported_kwh: NonNegative
    unserved_essential_kwh: NonNegative
    unserved_nonessential_kwh: NonNegative
    battery_energy_kwh: tuple[NonNegative, ...]
    appliance_runs: tuple[ApplianceRun, ...]
    intervals: tuple[DispatchInterval, ...]
