"""Scenario inputs and construction of the optimizer's validated planning day."""

from datetime import UTC, datetime, time, timedelta
from typing import Annotated, Literal, Self

import numpy as np
from pydantic import Field, model_validator

from gridpulse.domain.energy import (
    BatterySystem,
    EnergyModel,
    FlexibleAppliance,
    Fraction,
    OperatingWindow,
    PlanningHousehold,
    ProfileKind,
    SolarSystem,
)
from gridpulse.forecasting.demand import demand_for_day
from gridpulse.forecasting.solar import physical_profile
from gridpulse.forecasting.weather import KARACHI
from gridpulse.optimization.models import DispatchPolicy
from gridpulse.simulation.reference import create_reference_household

LoadPower = Annotated[float, Field(ge=0, le=15)]
Slot = Annotated[int, Field(ge=0, le=47)]


class ForecastInput(EnergyModel):
    mode: ProfileKind = "live"
    adjusted_base: Literal["live", "synthetic"] = "live"
    day_offset: Annotated[int, Field(ge=0, le=5)] = 1
    latitude: Annotated[float, Field(ge=-89, le=89)] = 24.8607
    longitude: Annotated[float, Field(ge=-180, le=180)] = 67.0011
    solar_multiplier: Annotated[float, Field(ge=0, le=3)] = 1
    refresh: bool = False

    @model_validator(mode="after")
    def check_multiplier(self) -> Self:
        if self.mode != "adjusted" and self.solar_multiplier != 1:
            raise ValueError("Solar multipliers require adjusted mode")
        return self


class ApplianceInput(EnergyModel):
    name: Annotated[str, Field(min_length=1, max_length=60, pattern=r"\S")]
    power_kw: Annotated[float, Field(gt=0, le=15)]
    slots: Annotated[int, Field(ge=1, le=48)]
    first_slot: Slot
    end_slot: Annotated[int, Field(ge=1, le=48)]

    @model_validator(mode="after")
    def check_fit(self) -> Self:
        if self.first_slot + self.slots > self.end_slot:
            raise ValueError("Appliance run must fit its window")
        return self

    def appliance(self):
        return FlexibleAppliance(
            name=self.name,
            power_kw=self.power_kw,
            required_runtime_minutes=self.slots * 30,
            operating_windows=(
                OperatingWindow(start_minute=self.first_slot * 30, end_minute=self.end_slot * 30),
            ),
        )


class LoadInput(EnergyModel):
    method: Literal["manual", "smart"] = "manual"
    monthly_kwh: Annotated[float, Field(gt=0, le=6000)] | None = None
    preset: Literal["small", "medium", "high"] = "medium"
    continuous_kw: LoadPower | None = None
    fridge_kw: LoadPower | None = None
    other_essential_kw: LoadPower = 0
    lighting_kw: LoadPower | None = None
    fans_kw: LoadPower | None = None
    ac_kw: LoadPower | None = None
    day_factor: Annotated[float, Field(ge=0, le=3)] = 1
    night_factor: Annotated[float, Field(ge=0, le=3)] = 1
    appliances: Annotated[list[ApplianceInput], Field(max_length=6)] | None = None

    def estimate(self):
        scale = {"small": 0.55, "medium": 1, "high": 1.8}[self.preset]

        def setting(value, default):
            return default * scale if value is None else value

        hours = np.arange(48) / 2 + 0.25
        day = (hours >= 7) & (hours < 19)
        hot = (hours >= 12) & (hours < 23)
        evening = (hours >= 18) & (hours < 24)
        essential = setting(self.continuous_kw, 0.14) + setting(self.fridge_kw, 0.18) * np.where(
            day, 0.65, 0.4
        )
        fixed = (
            setting(self.lighting_kw, 0.14) * np.where(evening, 1, 0.12)
            + setting(self.fans_kw, 0.24) * np.where(hot, 1, 0.55)
            + setting(self.ac_kw, 1.4) * np.where(hot, 0.8, 0.1)
        )
        return essential + self.other_essential_kw, fixed * np.where(
            day, self.day_factor, self.night_factor
        )


class RiskInput(EnergyModel):
    count: Annotated[int, Field(ge=1, le=2000)] = 500
    seed: Annotated[int, Field(ge=0, le=2**32 - 1)] = 42
    outage_probability: Fraction = 0.35
    duration_hours: Annotated[float, Field(ge=0.5, le=24)] = 2
    solar_uncertainty: Annotated[float, Field(ge=0, le=1)] = 0.2
    demand_uncertainty: Annotated[float, Field(ge=0, le=1)] = 0.15
    target_reliability: Fraction = 0.98


class PlanningTariff(EnergyModel):
    mode: Literal["flat", "time_of_use"] = "time_of_use"
    peak_price: Annotated[float, Field(ge=0, le=1000)] = 52
    off_peak_price: Annotated[float, Field(ge=0, le=1000)] = 35
    export_price: Annotated[float, Field(ge=0, le=1000)] = 0
    peak_slots: Annotated[list[Slot], Field(max_length=48)] = list(range(36, 44))

    @model_validator(mode="after")
    def check_prices(self) -> Self:
        if self.mode == "time_of_use" and (
            self.peak_price < self.off_peak_price or not self.peak_slots
        ):
            raise ValueError(
                "Time-of-use tariffs require peak slots and a peak price at least as high "
                "as off-peak"
            )
        return self


class AnalysisInput(ForecastInput):
    load: LoadInput = LoadInput()
    risk: RiskInput = RiskInput()
    policy: DispatchPolicy = DispatchPolicy()
    midnight_soc: Fraction = 0.6
    solar: SolarSystem | None = None
    battery: BatterySystem | None = None
    tariff: PlanningTariff | None = None
    demand_multiplier: Annotated[float, Field(ge=0.1, le=3)] = 1
    scheduled_outage_slots: Annotated[list[Slot], Field(max_length=48)] = [22, 23, 38, 39]

    @model_validator(mode="after")
    def check_system(self) -> Self:
        battery = self.battery or create_reference_household().battery
        if not battery.min_soc <= self.midnight_soc <= battery.max_soc:
            raise ValueError("Starting charge must be within the battery limits")
        if self.solar and max(self.solar.rated_dc_kw, self.solar.inverter_ac_kw) > 100:
            raise ValueError("Solar and inverter capacity must be at most 100 kW")
        if battery.capacity_kwh > 250 or max(battery.max_charge_kw, battery.max_discharge_kw) > 100:
            raise ValueError("Battery capacity or power exceeds household planning limits")
        if self.policy.grid_limit_kw > 100 or (self.policy.export_price_per_kwh or 0) > 1000:
            raise ValueError("Grid policy exceeds household planning limits")
        return self


async def get_weather(provider, request, day, solar):
    source = request.adjusted_base if request.mode == "adjusted" else request.mode
    if source == "synthetic":
        return None, "synthetic"
    return await provider.get(
        day,
        request.latitude,
        request.longitude,
        solar.panel_tilt_deg if solar.panel_tilt_deg is not None else 25,
        solar.panel_azimuth_deg if solar.panel_azimuth_deg is not None else 180,
        request.refresh,
    )


def build_day(
    request: AnalysisInput, day, weather, status, *, original_load=None, preset_solar=None
):
    ref = create_reference_household()
    solar = request.solar or ref.solar
    midnight = datetime.combine(day, time.min, KARACHI)
    weather_info = None
    if preset_solar is not None:
        pv = preset_solar
    elif weather is not None:
        pv, weather_info = physical_profile(weather, request.latitude, request.longitude, solar)
    elif request.solar is None:
        pv = np.array([s.solar_generation_kw for s in ref.intervals])
    else:
        phase = np.clip((np.arange(48) / 2 + 0.25 - 6) / 13, 0, 1)
        pv = np.where(
            (phase > 0) & (phase < 1),
            solar.rated_dc_kw * (1 - solar.system_loss_fraction) * np.sin(np.pi * phase) ** 1.5,
            0,
        )
        pv = np.minimum(pv, solar.inverter_ac_kw)
    power = np.clip(pv * request.solar_multiplier, 0, solar.inverter_ac_kw)
    # Keep completed cycles out of the residual during a remaining-day replan.
    schedule = (original_load or request.load).appliances
    if schedule is None:
        appliances = ref.household.flexible_appliances
    else:
        appliances = tuple(a.appliance() for a in schedule)
    flexible_kwh = sum(a.power_kw * a.required_runtime_minutes / 60 for a in appliances)
    essential, fixed, demand = demand_for_day(
        day, request.load, request.demand_multiplier, flexible_kwh
    )
    config = ref.model_dump()
    config.update(profile_kind=request.mode, profile_date=day)
    config["solar"] = solar.model_dump()
    config["battery"] = (request.battery or ref.battery).model_dump()
    config["tariff"]["effective_date"] = day
    tariff = request.tariff or PlanningTariff()
    peak_slots = tariff.peak_slots if tariff.mode == "time_of_use" else []
    config["peak_slots"] = tuple(peak_slots)
    config["tariff"].update(
        mode=tariff.mode,
        peak_import_price_per_kwh=tariff.peak_price if peak_slots else tariff.off_peak_price,
        off_peak_import_price_per_kwh=tariff.off_peak_price,
        export_price_per_kwh=tariff.export_price,
    )
    config["battery"]["initial_soc"] = request.midnight_soc
    config["household"]["essential_load_kw"] = float(essential.min())
    config["household"]["location"].update(
        latitude_deg=request.latitude, longitude_deg=request.longitude
    )
    if request.load.appliances is not None:
        config["household"]["flexible_appliances"] = tuple(
            a.appliance() for a in request.load.appliances
        )
    for t, slot in enumerate(config["intervals"]):
        slot.update(
            start=midnight + timedelta(minutes=30 * t),
            solar_generation_kw=float(power[t]),
            essential_demand_kw=float(essential[t]),
            other_fixed_demand_kw=float(fixed[t]),
            grid_available=t not in request.scheduled_outage_slots,
            import_price_per_kwh=tariff.peak_price if t in peak_slots else tariff.off_peak_price,
            export_price_per_kwh=tariff.export_price,
        )
    home = PlanningHousehold.model_validate(config)
    peak = int(np.argmax(power))
    warnings = [
        "Estimated loads and illustrative tariffs/outages. Initial charge applies at midnight."
    ]
    if request.day_offset == 0:
        warnings.append("Full-day planning estimate includes elapsed intervals.")
    if status == "stale":
        warnings.append("Provider unavailable. Using a stale cached forecast.")
    if demand["fallback"]:
        warnings.append(demand["assumption"])
    return home, {
        "demand": demand,
        "mode": request.mode,
        "source": "Open-Meteo" if weather else "Synthetic reference",
        "status": status,
        "latitude": request.latitude,
        "longitude": request.longitude,
        "valid_from": midnight,
        "valid_until": midnight + timedelta(days=1),
        "retrieved_at": weather.retrieved if weather else None,
        "age_seconds": int((datetime.now(UTC) - weather.retrieved).total_seconds())
        if weather
        else None,
        "solar_kw": power.tolist(),
        "daily_kwh": float(power.sum() / 2),
        "peak_kw": float(power[peak]),
        "peak_start": home.intervals[peak].start if power[peak] > 0 else None,
        "essential_kw": essential.tolist(),
        "fixed_kw": fixed.tolist(),
        "weather": weather_info,
        "assumptions": (
            "Hourly tilted irradiance, Faiman cell temperature, PVWatts, "
            f"{solar.system_loss_fraction:.1%} pre-inverter loss and "
            "96% nominal inverter efficiency."
        )
        if weather
        else "Synthetic reference daylight curve.",
        "warnings": warnings,
        "peak_slots": peak_slots,
    }
