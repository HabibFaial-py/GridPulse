"""Standardized hourly weather. Radiative quantities describe the preceding hour."""

from dataclasses import dataclass
from datetime import datetime
from zoneinfo import ZoneInfo

KARACHI = ZoneInfo("Asia/Karachi")


@dataclass(frozen=True)
class WeatherHour:
    end: datetime
    temperature_c: float
    wind_ms: float
    cloud_percent: float
    ghi: float
    dni: float
    dhi: float
    poa: float


@dataclass(frozen=True)
class WeatherDay:
    hours: tuple[WeatherHour, ...]  # Midnight through following midnight, inclusive.
    retrieved: datetime
