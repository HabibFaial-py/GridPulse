"""Open-Meteo non-commercial forecast adapter with bounded, per-process caching."""

import asyncio
import math
from collections import OrderedDict
from datetime import UTC, date, datetime, time, timedelta

import httpx

from gridpulse.forecasting.weather import KARACHI, WeatherDay, WeatherHour

FIELDS = {
    "temperature_2m": ("°C", -100, 70),
    "wind_speed_10m": ("m/s", 0, 150),
    "cloud_cover": ("%", 0, 100),
    "shortwave_radiation": ("W/m²", 0, 1800),
    "direct_normal_irradiance": ("W/m²", 0, 1800),
    "diffuse_radiation": ("W/m²", 0, 1800),
    "global_tilted_irradiance": ("W/m²", 0, 2000),
}
URL = "https://api.open-meteo.com/v1/forecast"


class WeatherUnavailable(RuntimeError):
    pass


def decode(payload, day: date) -> WeatherDay:
    """Select 25 consecutive hour boundaries, including midnight of the following day."""
    try:
        series = payload["hourly"]
        units = payload["hourly_units"]
        if payload["timezone"] != "Asia/Karachi" or payload["utc_offset_seconds"] != 18000:
            raise ValueError("Invalid forecast timezone")
        if any(units[key] != unit for key, (unit, _, _) in FIELDS.items()):
            raise ValueError("Unexpected weather units")
        first = datetime.combine(day, time.min, KARACHI)
        times = series["time"]
        offset = times.index(first.strftime("%Y-%m-%dT%H:%M"))
        hours = []
        for h in range(25):
            index = offset + h
            stamp = first + timedelta(hours=h)
            if times[index] != stamp.strftime("%Y-%m-%dT%H:%M"):
                raise ValueError("Incomplete weather timeline")
            values = []
            for key, (_, low, high) in FIELDS.items():
                value = series[key][index]
                if (
                    type(value) not in (float, int)
                    or not math.isfinite(value)
                    or not low <= value <= high
                ):
                    raise ValueError("Invalid weather value")
                values.append(float(value))
            hours.append(WeatherHour(stamp, *values))
        return WeatherDay(tuple(hours), datetime.now(UTC))
    except (KeyError, IndexError, TypeError, ValueError, AttributeError) as exc:
        raise WeatherUnavailable(
            "Weather provider returned incomplete or invalid hourly data."
        ) from exc


class WeatherProvider:
    def __init__(self, ttl_seconds: int):
        self.ttl = ttl_seconds
        self.cache = OrderedDict()
        self.failed_until = OrderedDict()
        self.pending = {}
        self.retry_after = 0.0

    async def get(self, day, lat, lon, tilt, azimuth, refresh=False):
        key = (day, lat, lon, tilt, azimuth)
        cached = self.cache.get(key)
        age = (datetime.now(UTC) - cached.retrieved).total_seconds() if cached else math.inf
        if cached and age < (60 if refresh else self.ttl):
            self.cache.move_to_end(key)
            return cached, "cached"
        try:
            if key not in self.pending:
                retry_at = max(self.retry_after, self.failed_until.get(key, 0))
                if len(self.pending) >= 4 or asyncio.get_running_loop().time() < retry_at:
                    raise WeatherUnavailable("Weather provider is busy. Try again later.")
                self.pending[key] = asyncio.create_task(self._load(key))
            data = await asyncio.shield(self.pending[key])
            return data, "live"
        except WeatherUnavailable:
            if cached and age < 21600:
                return cached, "stale"
            raise

    async def _load(self, key):
        day, lat, lon, tilt, azimuth = key
        params = dict(
            latitude=lat,
            longitude=lon,
            timezone="Asia/Karachi",
            tilt=tilt,
            azimuth=azimuth - 180,
            wind_speed_unit="ms",
            hourly=",".join(FIELDS),
            start_date=day.isoformat(),
            end_date=(day + timedelta(days=1)).isoformat(),
        )
        try:
            async with httpx.AsyncClient(timeout=httpx.Timeout(8, connect=3)) as client:
                for attempt in range(2):
                    try:
                        async with asyncio.timeout(12):
                            response = await client.get(URL, params=params)
                        if response.status_code == 429:
                            delay = response.headers.get("Retry-After", "")
                            seconds = int(delay) if delay.isdigit() and len(delay) <= 8 else 60
                            self.retry_after = asyncio.get_running_loop().time() + max(60, seconds)
                            raise WeatherUnavailable(
                                "Open-Meteo rate limit reached. Try again later."
                            )
                        response.raise_for_status()
                        data = decode(response.json(), day)
                        self.failed_until.pop(key, None)
                        self.cache[key] = data
                        self.cache.move_to_end(key)
                        if len(self.cache) > 32:
                            self.cache.popitem(last=False)
                        return data
                    except (httpx.HTTPError, TimeoutError, ValueError) as exc:
                        permanent = (
                            isinstance(exc, httpx.HTTPStatusError)
                            and exc.response.status_code < 500
                        )
                        if attempt or permanent:
                            raise WeatherUnavailable(
                                "Open-Meteo forecast unavailable. Retry or select synthetic input."
                            ) from exc
                        await asyncio.sleep(0.4)
        except WeatherUnavailable:
            self.failed_until[key] = asyncio.get_running_loop().time() + 60
            self.failed_until.move_to_end(key)
            if len(self.failed_until) > 32:
                self.failed_until.popitem(last=False)
            raise
        finally:
            self.pending.pop(key, None)
