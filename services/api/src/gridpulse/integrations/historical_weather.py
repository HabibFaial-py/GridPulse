"""Pinned Karachi historical weather, cached outside version control."""

import json
import os
from datetime import UTC, date, datetime, time, timedelta
from functools import lru_cache
from pathlib import Path
from tempfile import NamedTemporaryFile

import httpx

from gridpulse.forecasting.weather import KARACHI, WeatherDay
from gridpulse.integrations.open_meteo import FIELDS, WeatherUnavailable, decode

ARCHIVE_URL = "https://archive-api.open-meteo.com/v1/archive"
RUN_URL = "https://single-runs-api.open-meteo.com/v1/forecast"
LATITUDE, LONGITUDE = 24.8607, 67.0011
TILT, AZIMUTH = 25, 180
DEFAULT_YEAR = 2024


def cache_path() -> Path:
    return Path(os.environ.get("GRIDPULSE_HISTORY_CACHE", ".history"))


def archive_path(start: date, end: date, *, root: Path | None = None) -> Path:
    return (root or cache_path()) / f"karachi-era5-{start}-{end}.json"


def year_path(year: int, *, root: Path | None = None) -> Path:
    return archive_path(date(year, 1, 1), date(year, 12, 31), root=root)


def days(start: date, end: date):
    return (start + timedelta(days=i) for i in range((end - start).days + 1))


def read_archive(path: Path):
    try:
        data = json.loads(path.read_bytes())
        if data["schema"] != 1:
            raise ValueError("Unknown weather cache version")
        datetime.fromisoformat(data["retrieved_at"]).astimezone(UTC)
        return data
    except (OSError, ValueError, KeyError, TypeError) as exc:
        raise WeatherUnavailable("Historical weather cache is missing or invalid.") from exc


@lru_cache(maxsize=2)
def load_archive(path: Path, modified_ns: int):
    return read_archive(path)


def from_cache(path: Path):
    try:
        return load_archive(path, path.stat().st_mtime_ns)
    except OSError as exc:
        raise WeatherUnavailable(
            "Prepare the historical weather cache or use the illustrative year."
        ) from exc


def weather_day(archive: dict, day: date) -> WeatherDay:
    weather = decode(archive["payload"], day)
    return WeatherDay(weather.hours, datetime.fromisoformat(archive["retrieved_at"]))


def fetch(start: date, end: date, *, forecast: bool = False):
    if not 0 <= (end - start).days <= 366:
        raise ValueError("Request between 1 and 367 consecutive days.")
    if forecast and start != end:
        raise ValueError("An individually initialized forecast can be cached for one decision day.")
    if forecast:
        # Midnight Karachi is 19:00 UTC on the prior day. The 06Z cycle allows
        # 13h for dissemination. Model initialization is not proof of publication.
        run = datetime.combine(start - timedelta(days=1), time(6), UTC)
        path = cache_path() / f"karachi-ifs-{start}.json"
        url, model = RUN_URL, "ecmwf_ifs"
    else:
        run = None
        path = archive_path(start, end)
        url, model = ARCHIVE_URL, "era5"
    if path.exists():
        return path

    params = {
        "latitude": LATITUDE,
        "longitude": LONGITUDE,
        "timezone": "Asia/Karachi",
        "wind_speed_unit": "ms",
        "tilt": TILT,
        "azimuth": AZIMUTH - 180,
        "hourly": ",".join(FIELDS),
        "models": model,
    }
    if run:
        params["run"] = run.strftime("%Y-%m-%dT%H:%M")
    else:
        params.update(start_date=start.isoformat(), end_date=(end + timedelta(days=1)).isoformat())
    try:
        response = httpx.get(url, params=params, timeout=httpx.Timeout(45, connect=8))
        response.raise_for_status()
        payload = response.json()
    except (httpx.HTTPError, ValueError) as exc:
        raise WeatherUnavailable(
            f"Open-Meteo could not supply {model} for {start} through {end}."
        ) from exc
    data = {
        "schema": 1,
        "source": url,
        "model": model,
        "start": start.isoformat(),
        "end": end.isoformat(),
        "retrieved_at": datetime.now(UTC).isoformat(),
        "latitude": LATITUDE,
        "longitude": LONGITUDE,
        "tilt_deg": TILT,
        "azimuth_deg": AZIMUTH,
        "radiation_timestamp": "preceding hour mean",
        "run_initialized_at": run.isoformat() if run else None,
        "assumed_available_at": (run + timedelta(hours=12)).isoformat() if run else None,
        "missing_hours": 0,
        "payload": payload,
    }
    for day in days(start, end):
        weather_day(data, day)
    path.parent.mkdir(parents=True, exist_ok=True)
    with NamedTemporaryFile(dir=path.parent, delete=False) as handle:
        temporary = Path(handle.name)
        handle.write(json.dumps(data, separators=(",", ":"), allow_nan=False).encode())
    try:
        temporary.replace(path)
    finally:
        temporary.unlink(missing_ok=True)
    return path


def forecast_day(path: Path, day: date) -> WeatherDay:
    archive = from_cache(path)
    cutoff = datetime.combine(day, time.min, KARACHI)
    try:
        run = datetime.fromisoformat(archive["run_initialized_at"])
        available = datetime.fromisoformat(archive["assumed_available_at"])
        eligible = archive["source"] == RUN_URL and run + timedelta(hours=12) <= available < cutoff
    except (TypeError, KeyError, ValueError):
        eligible = False
    if not eligible:
        raise WeatherUnavailable(f"No eligible archived forecast before Karachi midnight on {day}.")
    return weather_day(archive, day)
