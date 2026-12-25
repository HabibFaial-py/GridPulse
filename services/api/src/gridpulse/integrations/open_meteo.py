"""Open-Meteo non-commercial forecast adapter with bounded, per-process caching."""

import asyncio
import hashlib
import json
import logging
import math
import random
from collections import OrderedDict
from contextlib import suppress
from dataclasses import astuple
from datetime import UTC, date, datetime, time, timedelta
from email.utils import parsedate_to_datetime
from pathlib import Path
from tempfile import NamedTemporaryFile
from time import monotonic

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


MAX_AGE = 6 * 3600
CACHE_SIZE = 32
COOLDOWN = 60
ATTEMPTS = 3
logger = logging.getLogger(__name__)


class WeatherUnavailable(RuntimeError):
    pass


def decode(payload, day: date, *, retrieved: datetime | None = None) -> WeatherDay:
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
        return WeatherDay(tuple(hours), retrieved or datetime.now(UTC))
    except (KeyError, IndexError, TypeError, ValueError, AttributeError, OverflowError) as exc:
        raise WeatherUnavailable(
            "Open-Meteo returned incomplete hourly data. Retry later or use sample solar."
        ) from exc


def retry_seconds(value: str) -> int | None:
    value = value.strip()
    if value.isascii() and value.isdigit():
        digits = value.lstrip("0") or "0"
        return int(digits) if len(digits) <= 10 else 10**10
    try:
        return max(0, math.ceil((parsedate_to_datetime(value) - datetime.now(UTC)).total_seconds()))
    except (TypeError, ValueError, OverflowError):
        return None


def age(data):
    return (datetime.now(UTC) - data.retrieved).total_seconds() if data else math.inf


def fingerprint(key):
    # Keep raw household coordinates out of the snapshot. Normalize int/float keys.
    day, *numbers = key
    return hashlib.sha256(json.dumps([day.isoformat(), *map(float, numbers)]).encode()).hexdigest()


class WeatherProvider:
    def __init__(self, ttl_seconds: int, cache_dir: Path | None = None):
        self.ttl = ttl_seconds
        self.cache = OrderedDict()
        self.failed_until = OrderedDict()
        self.pending = {}
        self.retry_after = 0.0
        self.reason = "Open-Meteo temporarily unavailable."
        self.snapshot = cache_dir / "open-meteo-v1.json" if cache_dir else None
        self.write_lock = asyncio.Lock()
        if self.snapshot:
            self._restore()

    def _restore(self):
        try:
            with self.snapshot.open("rb") as file:
                saved = json.loads(file.read(512_000))
            delay = (datetime.fromisoformat(saved["retry_at"]) - datetime.now(UTC)).total_seconds()
            if 0 < delay <= 10**10:
                self.retry_after = monotonic() + delay
            for digest, stamp, payload in saved["days"][-CACHE_SIZE:]:
                retrieved = datetime.fromisoformat(stamp)
                day = date.fromisoformat(payload["hourly"]["time"][0][:10])
                data = decode(payload, day, retrieved=retrieved)
                if 0 <= age(data) < MAX_AGE:
                    self.cache[digest] = data
        except FileNotFoundError:
            pass
        except (
            OSError,
            RecursionError,
            ValueError,
            KeyError,
            TypeError,
            IndexError,
            OverflowError,
            WeatherUnavailable,
        ):
            logger.warning("Could not restore Open-Meteo cache")

    async def _save(self):
        if not self.snapshot:
            return
        async with self.write_lock:
            remaining = max(0, self.retry_after - monotonic())
            retry_at = datetime.now(UTC) + timedelta(seconds=remaining)
            entries = list(self.cache.items())
            await asyncio.to_thread(self._write, entries, retry_at)

    def _write(self, entries, retry_at):
        days = []
        for digest, data in entries:
            if not 0 <= age(data) < MAX_AGE:
                continue
            # Store only validated hourly fields and reuse the decoder on startup.
            columns = zip(*(astuple(hour)[1:] for hour in data.hours), strict=True)
            hourly = dict(zip(FIELDS, columns, strict=True))
            hourly["time"] = [h.end.strftime("%Y-%m-%dT%H:%M") for h in data.hours]
            payload = dict(
                timezone="Asia/Karachi",
                utc_offset_seconds=18000,
                hourly=hourly,
                hourly_units={k: v[0] for k, v in FIELDS.items()},
            )
            days.append((digest, data.retrieved.isoformat(), payload))
        temp = None
        try:
            self.snapshot.parent.mkdir(mode=0o700, parents=True, exist_ok=True)
            with NamedTemporaryFile(dir=self.snapshot.parent, delete=False) as file:
                temp = Path(file.name)
                file.write(json.dumps(dict(days=days, retry_at=retry_at.isoformat())).encode())
            temp.replace(self.snapshot)
        except OSError:
            logger.warning("Could not save Open-Meteo cache")
            if temp:
                with suppress(OSError):
                    temp.unlink(missing_ok=True)

    def _check_cooldown(self):
        remaining = self.retry_after - monotonic()
        if remaining > 0:
            raise WeatherUnavailable(
                f"{self.reason} Try again in {math.ceil(remaining)} seconds or use sample solar."
            )

    async def get(self, day, lat, lon, tilt, azimuth, refresh=False):
        key = (day, lat, lon, tilt, azimuth)
        digest = fingerprint(key) if self.snapshot else key
        cached = self.cache.get(digest)
        if cached and 0 <= age(cached) < (60 if refresh else self.ttl):
            self.cache.move_to_end(digest)
            return cached, "cached"
        try:
            if key not in self.pending:
                self._check_cooldown()
                if len(self.pending) >= 4:
                    raise WeatherUnavailable("Weather requests are busy. Retry shortly.")
                if monotonic() < self.failed_until.get(key, 0):
                    raise WeatherUnavailable(
                        "Weather update paused. Retry shortly or use sample solar."
                    )
                self.pending[key] = asyncio.create_task(self._load(key, digest))
            data = await asyncio.shield(self.pending[key])
            return data, "live"
        except WeatherUnavailable:
            if cached and 0 <= age(cached) < MAX_AGE:
                return cached, "stale"
            raise

    def _observe_limits(self, response, final_attempt):
        status = response.status_code
        if status != 429 and status < 500:
            return
        delay = retry_seconds(response.headers.get("Retry-After", ""))
        if delay is None and status != 429 and not (status == 503 and final_attempt):
            return
        deadline = monotonic() + max(COOLDOWN, delay or 0)
        if deadline > self.retry_after:
            self.retry_after = deadline
            self.reason = (
                "Open-Meteo rate limit reached."
                if status == 429
                else "Open-Meteo temporarily unavailable."
            )
        self._check_cooldown()

    async def _fetch(self, client, params, day):
        for attempt in range(ATTEMPTS):
            self._check_cooldown()
            try:
                async with asyncio.timeout(5):
                    response = await client.get(URL, params=params)
                self._observe_limits(response, attempt == ATTEMPTS - 1)
                response.raise_for_status()
                return decode(response.json(), day)
            except (httpx.TimeoutException, TimeoutError):
                message = "Open-Meteo timed out."
            except httpx.HTTPStatusError as exc:
                if exc.response.status_code < 500 and exc.response.status_code != 408:
                    raise WeatherUnavailable(
                        "Open-Meteo rejected the request. Check the location or use sample solar."
                    ) from exc
                message = "Open-Meteo temporarily unavailable."
            except httpx.RequestError:
                message = "Could not reach Open-Meteo."
            except ValueError as exc:
                raise WeatherUnavailable(
                    "Invalid Open-Meteo response. Retry later or use sample solar."
                ) from exc
            if attempt == ATTEMPTS - 1:
                raise WeatherUnavailable(f"{message} Retry in a minute or use sample solar.")
            await asyncio.sleep(random.uniform(0.25, 0.5) * 2**attempt)

    async def _load(self, key, digest):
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
            async with httpx.AsyncClient(timeout=httpx.Timeout(5, connect=3)) as client:
                data = await self._fetch(client, params, day)
            self.failed_until.pop(key, None)
            self.cache[digest] = data
            self.cache.move_to_end(digest)
            if len(self.cache) > CACHE_SIZE:
                self.cache.popitem(last=False)
            await self._save()
            return data
        except WeatherUnavailable:
            self.failed_until[key] = monotonic() + COOLDOWN
            self.failed_until.move_to_end(key)
            if len(self.failed_until) > CACHE_SIZE:
                self.failed_until.popitem(last=False)
            if self.retry_after > monotonic():
                await self._save()
            raise
        finally:
            self.pending.pop(key, None)
