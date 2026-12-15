from datetime import datetime, timedelta
from types import SimpleNamespace

import httpx
import pytest

from gridpulse.api.accounts import authenticated
from gridpulse.core.config import Settings
from gridpulse.forecasting.weather import KARACHI
from gridpulse.integrations.brevo import BrevoClient
from gridpulse.jobs.copilot import MessageInput, digest
from gridpulse.jobs.email import email_content
from gridpulse.main import create_app


@pytest.fixture
def anyio_backend():
    return "asyncio"


@pytest.mark.anyio
async def test_guest_plan_can_preview_without_cloud():
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(create_app()), base_url="http://test"
    ) as client:
        for path in ("internal/scheduler", "account/notifications/test", "account/delete"):
            assert (
                await client.post(f"/api/v1/{path}", json={"confirmation": "DELETE"})
            ).status_code == 401
        assert (await client.post("/api/v1/telegram/webhook")).status_code == 404
        computed = await client.post(
            "/api/v1/analysis", json={"mode": "synthetic", "risk": {"count": 12}}
        )
        assert computed.status_code == 200, computed.text
        values = computed.json()
        preview = {
            k: values[k] for k in ("forecast", "plan", "optimized", "recommendation", "comparison")
        }
        preview["plan"]["appliance_runs"][0]["name"] = "<b>Washer</b>"
        response = await client.post("/api/v1/copilot/preview", json=preview)
        assert response.status_code == 200, response.text
        assert f"{values['forecast']['daily_kwh']:.1f} kWh solar" in response.json()["text"]
        assert "&lt;b&gt;Washer&lt;/b&gt;" in response.json()["html"]
        assert "Stop daily emails" in response.json()["text"]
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
        (201, {"messageId": "<fixture@brevo.example>"}, "sent"),
        (429, {}, "retry"),
        (403, {}, "failed"),
        (502, {}, "unknown"),
        (201, {}, "unknown"),
    ],
)
async def test_brevo_delivery_boundary(status, body, outcome):
    def handler(request):
        assert request.url == "https://api.brevo.com/v3/smtp/email"
        assert request.headers["api-key"] == "fixture-key"
        assert b'"textContent"' in request.content and b'"htmlContent"' in request.content
        return httpx.Response(status, json=body, headers={"Retry-After": "73"})

    result = await BrevoClient(
        "fixture-key", "sender@example.test", "GridPulse", transport=httpx.MockTransport(handler)
    ).send(
        "recipient@example.test",
        email_content("Test", ["Example"], "https://gridpulse.example"),
    )
    assert result.outcome == outcome
    if outcome == "sent":
        assert result.provider_id == "<fixture@brevo.example>"
    if status == 429:
        assert result.delay == 73


@pytest.mark.anyio
async def test_brevo_does_not_repeat_an_ambiguous_send():
    calls = 0

    def handler(request):
        nonlocal calls
        calls += 1
        raise httpx.ReadTimeout("fixture", request=request)

    email = email_content("Test", ["Example"], "https://gridpulse.example")
    client = BrevoClient(
        "fixture-key", "sender@example.test", "GridPulse", transport=httpx.MockTransport(handler)
    )
    result = await client.send("recipient@example.test", email)
    assert (calls, result.outcome) == (1, "unknown")


@pytest.mark.anyio
async def test_email_request_accepts_only_the_account_recipient():
    app = create_app()
    settings = SimpleNamespace(
        brevo_configured=True, scheduler_configured=True, notifications_enabled=True
    )
    calls = []

    class Repository:
        async def rpc(self, name, arguments, *, token):
            calls.append((name, arguments, token))
            return {"test_queued": True}

    repo = Repository()
    repo.settings = settings
    app.app.app.dependency_overrides[authenticated] = lambda: (repo, "verified-token", "fixture")
    path = "/api/v1/account/notifications/test"
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app), base_url="http://test"
    ) as client:
        assert (await client.post(path, json={"email": "other@example.test"})).status_code == 422
        assert (await client.post(path)).json()["test_queued"] is True
        settings.notifications_enabled = False
        assert (await client.post(path)).status_code == 503
    assert calls == [("email_account", {"action": "test", "config": {}}, "verified-token")]


@pytest.mark.anyio
async def test_scheduler_requires_its_configured_secret(monkeypatch):
    scheduler_secret = "scheduler_fixture_secret_123456789"
    settings = Settings(
        _env_file=None,
        SCHEDULER_SECRET=scheduler_secret,
        SUPABASE_URL="https://example.test",
        SUPABASE_PUBLISHABLE_KEY="sb_publishable_fixture",
        SUPABASE_SECRET_KEY="sb_secret_fixture",
    )
    calls = []

    async def fixture_run(_request):
        calls.append(True)
        return {"status": "completed", "jobs": []}

    monkeypatch.setattr("gridpulse.api.automation.run_jobs", fixture_run)
    path = "/api/v1/internal/scheduler"
    header = "X-GridPulse-Scheduler-Secret"
    transport = httpx.ASGITransport(create_app(settings))
    async with httpx.AsyncClient(transport=transport, base_url="http://test") as client:
        assert (await client.post(path)).status_code == 401
        assert (await client.post(path, headers={header: "incorrect"})).status_code == 401
        assert not calls
        assert (await client.post(path, headers={header: scheduler_secret})).status_code == 200
        assert calls == [True]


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
