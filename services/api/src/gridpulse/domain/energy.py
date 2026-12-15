"""Validated inputs and outputs for the household energy model."""

from datetime import UTC, date, datetime, timedelta
from itertools import pairwise
from typing import Annotated, Literal, Self
from zoneinfo import ZoneInfo

from pydantic import AwareDatetime, BaseModel, ConfigDict, Field, StringConstraints, model_validator

Positive = Annotated[float, Field(gt=0)]
NonNegative = Annotated[float, Field(ge=0)]
Fraction = Annotated[float, Field(ge=0, le=1)]
Efficiency = Annotated[float, Field(gt=0, le=1)]
LocalMinute = Annotated[int, Field(ge=0, lt=1440)]
NonBlank = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1)]


class EnergyModel(BaseModel):
    model_config = ConfigDict(strict=True, extra="forbid", allow_inf_nan=False, frozen=True)


class SolarSystem(EnergyModel):
    rated_dc_kw: Positive
    inverter_ac_kw: Positive
    system_loss_fraction: Annotated[float, Field(ge=0, lt=1)]
    panel_azimuth_deg: Annotated[float, Field(ge=0, lt=360)] | None = None
    panel_tilt_deg: Annotated[float, Field(ge=0, le=90)] | None = None


class BatterySystem(EnergyModel):
    capacity_kwh: Positive
    max_charge_kw: Positive
    max_discharge_kw: Positive
    charge_efficiency: Efficiency
    discharge_efficiency: Efficiency
    min_soc: Fraction
    max_soc: Fraction
    initial_soc: Fraction
    chemistry: Literal["lfp", "nmc", "lead_acid", "other"]

    def energy_factors(self, hours: float) -> tuple[float, float]:
        """Stored kWh added or removed per AC kW sustained over the interval."""
        return hours * self.charge_efficiency, hours / self.discharge_efficiency

    @model_validator(mode="after")
    def check_soc(self) -> Self:
        if not self.min_soc < self.max_soc or not self.min_soc <= self.initial_soc <= self.max_soc:
            raise ValueError("SoC must satisfy min < max and min <= initial <= max")
        return self


class NoSolar(SolarSystem):
    rated_dc_kw: Literal[0] = 0


class NoStorage(BatterySystem):
    """An inert state for dispatch comparisons with no battery hardware."""

    max_charge_kw: Literal[0] = 0
    max_discharge_kw: Literal[0] = 0


class Location(EnergyModel):
    city: NonBlank
    country_code: Annotated[str, Field(pattern=r"^[A-Z]{2}$")]
    latitude_deg: Annotated[float, Field(ge=-90, le=90)]
    longitude_deg: Annotated[float, Field(ge=-180, le=180)]


class OperatingWindow(EnergyModel):
    start_minute: LocalMinute
    end_minute: Annotated[int, Field(gt=0, le=1440)]

    @model_validator(mode="after")
    def check_order(self) -> Self:
        if self.end_minute <= self.start_minute:
            raise ValueError("Operating windows must end after they start on the same local day")
        return self


class FlexibleAppliance(EnergyModel):
    name: NonBlank
    power_kw: Positive
    required_runtime_minutes: Annotated[int, Field(gt=0, le=1440)]
    operating_windows: Annotated[tuple[OperatingWindow, ...], Field(min_length=1)]

    @model_validator(mode="after")
    def check_runtime(self) -> Self:
        windows = sorted(self.operating_windows, key=lambda window: window.start_minute)
        if any(left.end_minute > right.start_minute for left, right in pairwise(windows)):
            raise ValueError("Appliance operating windows must not overlap")
        if not any(
            window.end_minute - window.start_minute >= self.required_runtime_minutes
            for window in windows
        ):
            raise ValueError("Required runtime must fit in one operating window")
        return self


class HouseholdConfiguration(EnergyModel):
    timezone: Literal["Asia/Karachi"]
    location: Location
    essential_load_kw: NonNegative
    flexible_appliances: tuple[FlexibleAppliance, ...]


class TariffConfiguration(EnergyModel):
    currency: Annotated[str, Field(pattern=r"^[A-Z]{3}$")]
    mode: Literal["flat", "time_of_use"]
    peak_import_price_per_kwh: NonNegative
    off_peak_import_price_per_kwh: NonNegative
    export_price_per_kwh: NonNegative | None = None
    effective_date: date
    source: NonBlank
    illustrative: bool
    verified: bool
    verified_on: date | None = None

    @model_validator(mode="after")
    def check_prices_and_provenance(self) -> Self:
        if self.peak_import_price_per_kwh < self.off_peak_import_price_per_kwh:
            raise ValueError("Peak import price must be at least the off-peak price")
        if (
            self.mode == "flat"
            and self.peak_import_price_per_kwh != self.off_peak_import_price_per_kwh
        ):
            raise ValueError("Flat tariffs must have equal import prices")
        if self.verified != (self.verified_on is not None) or (self.illustrative and self.verified):
            raise ValueError("Verification requires a date and a non-illustrative source")
        return self


class EnergyInterval(EnergyModel):
    start: AwareDatetime
    duration_minutes: Annotated[int, Field(gt=0, le=1440)]
    solar_generation_kw: NonNegative
    essential_demand_kw: NonNegative
    other_fixed_demand_kw: NonNegative
    grid_available: bool
    import_price_per_kwh: NonNegative
    export_price_per_kwh: NonNegative


ProfileKind = Literal["synthetic", "live", "adjusted"]


class PlanningHousehold(EnergyModel):
    household_id: NonBlank
    profile_kind: ProfileKind
    profile_date: date
    solar: SolarSystem | NoSolar
    battery: BatterySystem | NoStorage
    household: HouseholdConfiguration
    tariff: TariffConfiguration
    intervals: Annotated[tuple[EnergyInterval, ...], Field(min_length=48, max_length=48)]
    peak_slots: tuple[int, ...] | None = None

    @model_validator(mode="after")
    def check_profile(self) -> Self:
        if not self.tariff.illustrative or self.tariff.effective_date > self.profile_date:
            raise ValueError("The reference day requires an effective illustrative tariff")
        zone = ZoneInfo(self.household.timezone)
        midnight = datetime.combine(self.profile_date, datetime.min.time(), tzinfo=zone)
        import_prices = (
            self.tariff.peak_import_price_per_kwh,
            self.tariff.off_peak_import_price_per_kwh,
        )
        export_price = self.tariff.export_price_per_kwh or 0.0
        for index, interval in enumerate(self.intervals):
            expected = midnight + timedelta(minutes=30 * index)
            if (
                interval.duration_minutes != 30
                or interval.start.astimezone(UTC) != expected.astimezone(UTC)
                or interval.start.utcoffset() != expected.utcoffset()
            ):
                raise ValueError("Profile must contain consecutive Karachi half-hours")
            if interval.solar_generation_kw > self.solar.inverter_ac_kw:
                raise ValueError("AC solar generation must not exceed inverter rating")
            if (
                interval.import_price_per_kwh not in import_prices
                or interval.export_price_per_kwh != export_price
            ):
                raise ValueError("Interval prices must match the illustrative tariff")
        return self


class ReferenceHousehold(PlanningHousehold):
    profile_kind: Literal["synthetic"]
