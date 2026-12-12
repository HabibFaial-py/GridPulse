"""Energy-preserving hourly GTI disaggregation and half-hour PVWatts AC estimate."""

from dataclasses import asdict

import numpy as np
import pandas as pd
import pvlib

from gridpulse.domain.energy import SolarSystem
from gridpulse.forecasting.weather import WeatherDay


def physical_profile(weather: WeatherDay, latitude: float, longitude: float, solar: SolarSystem):
    start = weather.hours[0].end
    # Weight hourly irradiance by positive elevation sampled every minute. Both halves
    # together retain the hourly energy, including hours that straddle sunrise or sunset.
    centers = pd.date_range(start, periods=1440, freq="min") + pd.Timedelta(seconds=30)
    elevation = pvlib.solarposition.get_solarposition(centers, latitude, longitude)[
        "apparent_elevation"
    ]
    daylight = (
        np.maximum(np.sin(np.radians(elevation.to_numpy())), 0).reshape(24, 2, 30).mean(axis=2)
    )
    totals = daylight.sum(axis=1, keepdims=True)
    weights = np.divide(2 * daylight, totals, out=np.zeros_like(daylight), where=totals > 0)
    poa = (np.array([hour.poa for hour in weather.hours[1:]])[:, None] * weights).ravel()
    mid = np.arange(48) * 0.5 + 0.25

    def interpolate(field):
        return np.interp(mid, np.arange(25), [getattr(h, field) for h in weather.hours])

    temp = interpolate("temperature_c")
    wind = interpolate("wind_ms")
    cell = pvlib.temperature.faiman(poa, temp, wind)
    dc = pvlib.pvsystem.pvwatts_dc(poa, cell, solar.rated_dc_kw * 1000, -0.0037)
    ac = pvlib.inverter.pvwatts(
        dc * (1 - solar.system_loss_fraction), solar.inverter_ac_kw * 1000 / 0.96
    )
    power = np.clip(ac / 1000, 0, solar.inverter_ac_kw)
    return power, {
        "temperature_c": temp.tolist(),
        "cloud_percent": interpolate("cloud_percent").tolist(),
        "wind_ms": wind.tolist(),
        "poa_w_m2": poa.tolist(),
        "cell_temperature_c": cell.tolist(),
        "hourly": [asdict(h) for h in weather.hours],
    }
