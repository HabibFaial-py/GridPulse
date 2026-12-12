"""Deterministic, illustrative data for the public Karachi demonstration."""

from datetime import date, datetime, time, timedelta
from zoneinfo import ZoneInfo

import numpy as np

from gridpulse.domain.energy import (
    BatterySystem,
    EnergyInterval,
    FlexibleAppliance,
    HouseholdConfiguration,
    Location,
    OperatingWindow,
    ReferenceHousehold,
    SolarSystem,
    TariffConfiguration,
)


def create_reference_household() -> ReferenceHousehold:
    profile_date = date(2025, 6, 15)
    midnight = datetime.combine(profile_date, time.min, tzinfo=ZoneInfo("Asia/Karachi"))
    solar = SolarSystem(
        rated_dc_kw=6.0,
        inverter_ac_kw=5.0,
        system_loss_fraction=0.15,
        panel_azimuth_deg=180.0,
        panel_tilt_deg=25.0,
    )
    battery = BatterySystem(
        capacity_kwh=10.0,
        max_charge_kw=3.0,
        max_discharge_kw=3.0,
        charge_efficiency=0.95,
        discharge_efficiency=0.95,
        min_soc=0.20,
        max_soc=1.0,
        initial_soc=0.60,
        chemistry="lfp",
    )
    household = HouseholdConfiguration(
        timezone="Asia/Karachi",
        location=Location(
            city="Karachi", country_code="PK", latitude_deg=24.8607, longitude_deg=67.0011
        ),
        essential_load_kw=0.25,
        flexible_appliances=(
            FlexibleAppliance(
                name="Washing machine",
                power_kw=0.55,
                required_runtime_minutes=60,
                operating_windows=(OperatingWindow(start_minute=540, end_minute=960),),
            ),
            FlexibleAppliance(
                name="Water pump",
                power_kw=0.75,
                required_runtime_minutes=30,
                operating_windows=(
                    OperatingWindow(start_minute=360, end_minute=480),
                    OperatingWindow(start_minute=660, end_minute=900),
                ),
            ),
        ),
    )
    tariff = TariffConfiguration(
        currency="PKR",
        mode="time_of_use",
        peak_import_price_per_kwh=52.0,
        off_peak_import_price_per_kwh=35.0,
        effective_date=profile_date,
        source="GridPulse synthetic scenario assumptions",
        illustrative=True,
        verified=False,
    )

    midpoint_hours = (np.arange(48) + 0.5) / 2
    daylight = (midpoint_hours >= 6) & (midpoint_hours < 19)
    phase = np.clip((midpoint_hours - 6) / 13, 0, 1)
    solar_kw = np.where(
        daylight,
        np.minimum(
            solar.inverter_ac_kw,
            solar.rated_dc_kw * (1 - solar.system_loss_fraction) * np.sin(np.pi * phase) ** 1.5,
        ),
        0.0,
    )
    essential_kw = household.essential_load_kw + 0.17 * np.exp(-(((midpoint_hours - 19) / 4) ** 2))
    fixed_kw = (
        0.12
        + 0.65 * np.exp(-(((midpoint_hours - 7.5) / 1.6) ** 2))
        + 0.65 * np.exp(-(((midpoint_hours - 14) / 3.2) ** 2))
        + 1.45 * np.exp(-(((midpoint_hours - 20.5) / 2.2) ** 2))
    )
    intervals = tuple(
        EnergyInterval(
            start=midnight + timedelta(minutes=30 * index),
            duration_minutes=30,
            solar_generation_kw=round(float(solar_kw[index]), 3),
            essential_demand_kw=round(float(essential_kw[index]), 3),
            other_fixed_demand_kw=round(float(fixed_kw[index]), 3),
            grid_available=not (11 <= hour < 12 or 19 <= hour < 20),
            import_price_per_kwh=(
                tariff.peak_import_price_per_kwh
                if 18 <= hour < 22
                else tariff.off_peak_import_price_per_kwh
            ),
            export_price_per_kwh=tariff.export_price_per_kwh or 0.0,
        )
        for index, hour in enumerate(midpoint_hours)
    )
    return ReferenceHousehold(
        household_id="karachi-reference",
        profile_kind="synthetic",
        profile_date=profile_date,
        solar=solar,
        battery=battery,
        household=household,
        tariff=tariff,
        intervals=intervals,
    )
