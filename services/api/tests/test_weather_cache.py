import asyncio
import json
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta
from email.utils import format_datetime

import httpx
import pytest

from gridpulse.core.config import Settings
from gridpulse.integrations import open_meteo
from gridpulse.integrations.open_meteo import FIELDS, WeatherProvider, WeatherUnavailable
from gridpulse.main import create_app


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.fixture
def mock_weather(monkeypatch):
    client = httpx.AsyncClient

    def install(serve):
        monkeypatch.setattr(
            httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(serve), **kw)
        )

    return install


@pytest.fixture
def delays(monkeypatch):
    pauses = []

    async def pause(seconds):
        pauses.append(seconds)

    monkeypatch.setattr(asyncio, "sleep", pause)
    return pauses


KEY = (date(2026, 12, 12), 24.86, 67, 25, 180)


def forecast(day=KEY[0]):
    start = datetime.combine(day, datetime.min.time())
    return httpx.Response(
        200,
        json={
            "timezone": "Asia/Karachi",
            "utc_offset_seconds": 18000,
            "hourly_units": {k: v[0] for k, v in FIELDS.items()},
            "hourly": {
                **{k: [0] * 25 for k in FIELDS},
                "time": [
                    (start + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M") for i in range(25)
                ],
            },
        },
    )


@pytest.mark.anyio
async def test_coalesced_request_and_bounded_stale_fallback(mock_weather):
    key = KEY
    calls = []

    async def serve(request):
        calls.append(request)
        await asyncio.sleep(0)
        if len(calls) > 1:
            return httpx.Response(429, headers={"Retry-After": "120"})
        assert request.url.params["azimuth"] == "0"
        return forecast()

    mock_weather(serve)
    provider = WeatherProvider(1800)
    first, second = await asyncio.gather(provider.get(*key), provider.get(*key))
    assert first == second and len(calls) == 1
    assert (await provider.get(*key))[1] == "cached"
    provider.cache[key] = replace(first[0], retrieved=datetime.now(UTC) - timedelta(hours=1))
    assert (await provider.get(*key))[1] == "stale"
    assert (await provider.get(*key))[1] == "stale"
    provider.cache[key] = replace(first[0], retrieved=datetime.now(UTC) - timedelta(hours=7))
    with pytest.raises(WeatherUnavailable):
        await provider.get(*key)
    assert len(calls) == 2


@pytest.mark.anyio
@pytest.mark.parametrize("status", [429, 503])
@pytest.mark.parametrize("as_date", [True, False])
async def test_provider_pause_survives_restart(mock_weather, tmp_path, status, as_date):
    calls = []
    header = format_datetime(datetime.now(UTC) + timedelta(minutes=4)) if as_date else "240"

    def serve(request):
        calls.append(request)
        return httpx.Response(status, headers={"Retry-After": header})

    mock_weather(serve)
    provider = WeatherProvider(1800, tmp_path)
    with pytest.raises(WeatherUnavailable, match="rate limit" if status == 429 else "temporarily"):
        await provider.get(*KEY)
    restarted = WeatherProvider(1800, tmp_path)
    assert 230 < restarted.retry_after - open_meteo.monotonic() <= 240
    with pytest.raises(WeatherUnavailable, match="seconds"):
        await restarted.get(*KEY[:-1], 179, refresh=True)
    assert len(calls) == 1


@pytest.mark.anyio
async def test_retry_backoff_and_recovery(mock_weather, delays):
    responses = iter([httpx.Response(503), httpx.Response(502), forecast()])
    mock_weather(lambda request: next(responses))
    provider = WeatherProvider(1800)
    assert (await provider.get(*KEY))[1] == "live"
    assert (await provider.get(*KEY, refresh=True))[1] == "cached"
    assert len(delays) == 2
    assert 0.25 <= delays[0] <= 0.5 and 0.5 <= delays[1] <= 1


@pytest.mark.anyio
@pytest.mark.parametrize("failure", [httpx.ReadTimeout, TimeoutError, 503, 400])
async def test_failure_budget_and_recovery(mock_weather, delays, failure, monkeypatch):
    calls = []
    now = 1000
    monkeypatch.setattr(open_meteo, "monotonic", lambda: now)

    def serve(request):
        calls.append(request)
        if now > 1000:
            return forecast()
        if isinstance(failure, int):
            return httpx.Response(failure)
        raise failure("timeout")

    mock_weather(serve)
    provider = WeatherProvider(1800)
    with pytest.raises(WeatherUnavailable, match="Open-Meteo"):
        await provider.get(*KEY)
    with pytest.raises(WeatherUnavailable):
        await provider.get(*KEY, refresh=True)
    assert len(calls) == (1 if failure == 400 else 3)
    assert len(delays) == len(calls) - 1
    now += 61
    assert (await provider.get(*KEY))[1] == "live"


@pytest.mark.anyio
async def test_another_key_can_stop_a_pending_retry(mock_weather, monkeypatch):
    calls = []
    provider = WeatherProvider(1800)

    def serve(request):
        calls.append(request)
        return httpx.Response(503 if len(calls) == 1 else 429)

    async def pause(seconds):
        with pytest.raises(WeatherUnavailable, match="rate limit"):
            await provider.get(*KEY[:-1], 179)

    mock_weather(serve)
    monkeypatch.setattr(asyncio, "sleep", pause)
    with pytest.raises(WeatherUnavailable, match="rate limit"):
        await provider.get(*KEY)
    assert len(calls) == 2


@pytest.mark.anyio
async def test_snapshot_preserves_age_and_exact_match(mock_weather, tmp_path):
    calls = []

    def serve(request):
        calls.append(request)
        return forecast() if len(calls) == 1 else httpx.Response(429)

    mock_weather(serve)
    provider = WeatherProvider(1800, tmp_path)
    data, status = await provider.get(*KEY)
    assert status == "live"
    restarted = WeatherProvider(1800, tmp_path)
    assert await restarted.get(*KEY[:-1], 180.0) == (data, "cached")
    with pytest.raises(WeatherUnavailable):
        await restarted.get(*KEY[:-1], 179)
    path = provider.snapshot
    saved = json.loads(path.read_bytes())
    assert str(KEY[1]) not in path.read_text()
    for hours in (1, 7):
        saved["days"][0][1] = (datetime.now(UTC) - timedelta(hours=hours)).isoformat()
        path.write_text(json.dumps(saved))
        restarted = WeatherProvider(1800, tmp_path)
        if hours == 1:
            stale, status = await restarted.get(*KEY)
            assert status == "stale" and stale.hours == data.hours
        else:
            with pytest.raises(WeatherUnavailable):
                await restarted.get(*KEY)
    assert len(calls) == 2


@pytest.mark.anyio
async def test_broken_snapshot_is_optional(mock_weather, tmp_path):
    path = tmp_path / "open-meteo-v1.json"
    path.write_text("{")
    mock_weather(lambda request: forecast())
    assert (await WeatherProvider(1800, tmp_path).get(*KEY))[1] == "live"
    assert (await WeatherProvider(1800, path).get(*KEY))[1] == "live"


@pytest.mark.anyio
async def test_invalid_response_cannot_replace_cache(mock_weather):
    responses = iter([forecast(), httpx.Response(200, text="bad"), httpx.Response(200, json={})])
    mock_weather(lambda request: next(responses))
    provider = WeatherProvider(1800)
    data, _ = await provider.get(*KEY)
    provider.cache[KEY] = replace(data, retrieved=datetime.now(UTC) - timedelta(hours=1))
    for _ in range(2):
        provider.failed_until.clear()
        assert await provider.get(*KEY) == (provider.cache[KEY], "stale")


@pytest.mark.anyio
async def test_forecast_api_keeps_provenance_and_recovery_choices(mock_weather):
    app = create_app(Settings(_env_file=None, weather_cache_dir=None))
    calls = []

    def serve(request):
        calls.append(request)
        if len(calls) > 1:
            return httpx.Response(429, headers={"Retry-After": "120"})
        return forecast(date.fromisoformat(request.url.params["start_date"]))

    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app), base_url="http://test"
    ) as client:
        mock_weather(serve)

        async def post(**inputs):
            return await client.post("/api/v1/forecast", json=inputs)

        live = (await post()).json()
        assert live["status"] == "live"
        cached = (await post()).json()
        assert cached["status"] == "cached" and cached["retrieved_at"] == live["retrieved_at"]
        error = await post(latitude=25)
        assert error.status_code == 503
        assert error.json()["error"]["code"] == "weather_unavailable"
        assert "rate limit" in error.json()["error"]["message"]
        assert (await post()).json()["status"] == "cached"
        sample = (await post(mode="synthetic")).json()
        assert sample["status"] == "synthetic" and sample["retrieved_at"] is None
        assert len(calls) == 2
