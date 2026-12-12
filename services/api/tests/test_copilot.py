from datetime import datetime, timedelta

import httpx
import pytest

from gridpulse.forecasting.weather import KARACHI
from gridpulse.integrations.telegram import TelegramClient
from gridpulse.jobs.copilot import MessageInput, digest
from gridpulse.main import create_app


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
async def test_guest_plan_can_preview_without_cloud():
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(create_app()), base_url="http://test"
    ) as client:
        for path in ("internal/scheduler", "telegram/webhook", "account/delete"):
            assert (
                await client.post(f"/api/v1/{path}", json={"confirmation": "DELETE"})
            ).status_code == 401
        computed = await client.post(
            "/api/v1/analysis", json={"mode": "synthetic", "risk": {"count": 12}}
        )
        assert computed.status_code == 200, computed.text
        values = computed.json()
        preview = {
            k: values[k] for k in ("forecast", "plan", "optimized", "recommendation", "comparison")
        }
        response = await client.post("/api/v1/copilot/preview", json=preview)
        assert response.status_code == 200, response.text
        assert f"{values['forecast']['daily_kwh']:.1f} kWh solar" in response.json()["text"]
        message = MessageInput.model_validate(preview)
        at = message.forecast.valid_from + timedelta(hours=17)
        assert not any(
            run.name in digest(message, "https://gridpulse.example", at)
            for run in message.plan.appliance_runs
            if run.start < at
        )
        stale = message.model_copy(
            update={"forecast": message.forecast.model_copy(update={"status": "stale"})}
        )
        assert "stale" in digest(stale, "https://gridpulse.example", at)
        assert "planning day has ended" in digest(
            message, "https://gridpulse.example", at + timedelta(days=1)
        )


@pytest.mark.anyio
@pytest.mark.parametrize(
    ("status", "body", "outcome"),
    [
        (200, {"ok": True, "result": {"message_id": 1}}, "sent"),
        (429, {"ok": False, "parameters": {"retry_after": 73}}, "retry"),
        (403, {"ok": False}, "failed"),
        (502, {}, "unknown"),
    ],
)
async def test_telegram_delivery_boundary(status, body, outcome):
    def handler(_request):
        return httpx.Response(status, json=body)

    result = await TelegramClient("fixture-token", transport=httpx.MockTransport(handler)).send(
        1, "Example"
    )
    assert result.outcome == outcome
    if status == 429:
        assert result.delay == 73


@pytest.mark.anyio
async def test_cached_public_snapshot_is_retained_when_stale():
    app = create_app()
    state = app.app.app.state

    class ScheduledSettings:
        scheduler_configured = True

    # Skip storage reads so the assertion focuses on the public stale response.
    state.cloud.settings = ScheduledSettings()
    state.twin.latest = {
        "generated_at": (datetime.now(KARACHI) - timedelta(hours=3)).isoformat(),
        "analysis_date": datetime.now(KARACHI).date().isoformat(),
        "freshness": "live",
    }
    state.twin.read_after = datetime.now(KARACHI) + timedelta(minutes=1)
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app), base_url="http://test"
    ) as client:
        response = await client.get("/api/v1/twin")
    assert response.status_code == 200
    assert response.json()["cache_status"] == "stale"
    assert response.json()["automatic"] is True
