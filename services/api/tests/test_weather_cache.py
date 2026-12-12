import asyncio
from dataclasses import replace
from datetime import UTC, date, datetime, timedelta

import httpx
import pytest

from gridpulse.integrations.open_meteo import FIELDS, WeatherProvider, WeatherUnavailable


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
async def test_coalesced_request_and_bounded_stale_fallback(monkeypatch):
    day = date(2026, 12, 12)
    key = (day, 24.86, 67, 25, 180)
    calls = []

    async def serve(request):
        calls.append(request)
        await asyncio.sleep(0)
        if len(calls) > 1:
            return httpx.Response(429, headers={"Retry-After": "120"})
        assert request.url.params["azimuth"] == "0"
        return httpx.Response(
            200,
            json={
                "timezone": "Asia/Karachi",
                "utc_offset_seconds": 18000,
                "hourly_units": {k: v[0] for k, v in FIELDS.items()},
                "hourly": {
                    **{k: [0] * 25 for k in FIELDS},
                    "time": [
                        (datetime(2026, 12, 12) + timedelta(hours=i)).strftime("%Y-%m-%dT%H:%M")
                        for i in range(25)
                    ],
                },
            },
        )

    client = httpx.AsyncClient
    monkeypatch.setattr(
        httpx, "AsyncClient", lambda **kw: client(transport=httpx.MockTransport(serve), **kw)
    )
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
