from datetime import date, datetime, time, timedelta
from uuid import UUID

import pytest
from fastapi.testclient import TestClient

from gridpulse.core.config import Settings
from gridpulse.knowledge.retrieval import REVIEWED, answer
from gridpulse.main import create_app
from gridpulse.repositories.supabase import CloudError

EVALUATOR = UUID("4a8a8b0a-3da9-4ad5-bd72-13d959301c66")
PUBLIC = "/api/v1/guide/search"
APPROVED = "/api/v1/account/guide/answer"


@pytest.fixture(autouse=True)
def verified_review_date(monkeypatch):
    class Clock(datetime):
        @classmethod
        def now(cls, tz=None):
            return datetime.combine(REVIEWED, time.min, tz)

    monkeypatch.setattr("gridpulse.api.guide.datetime", Clock)


@pytest.mark.parametrize(
    ("question", "expected", "locale"),
    [
        ("What is net billing for new solar?", "net-billing", "en"),
        ("Will my existing 2015 net metering agreement be protected?", "saved-agreements", "en"),
        ("Mera bijli ka bill ghalat aya, shikayat kaise karun?", "complaint-first", "en"),
        ("Peak aur off peak units ka farq?", "tou-meter", "en"),
        ("Can I pay my bill in installments?", "consumer-installments", "en"),
        ("بیٹری بیک اپ کیا ہے؟", "battery-basics", "ur"),
        ("بجلی کا بل غلط ہے شکایت کیسے کروں؟", "complaint-first", "ur"),
        ("Historical 2015 net metering rules", "legacy-archive", "en"),
        ("Draft proposed net billing regulations 2025", "draft-archive", "en"),
        ("Solar concurrence fee above 25 kW", "application-fee", "en"),
        ("Who approves a 25 kW prosumer system?", "approval-route", "en"),
        ("Where can I download my duplicate KE bill?", "ke-paying", "en"),
    ],
)
def test_relevance_and_citations(question, expected, locale):
    result = answer(question=question, on=REVIEWED)
    assert result["mode"] == "retrieval"
    assert result["answer"][0]["citation_id"] == expected
    assert result["answer"][0]["language"] == locale
    assert all(c["url"].startswith("https://") and c["section"] for c in result["citations"])


def test_abstention_scope_and_review_window():
    for question in (
        "What is the train fare from Lahore to Karachi?",
        "Get my bill 0123456789",
        "What are peak hours?",
        "Off peak electricity price as of 2026-12-13",
    ):
        result = answer(question=question, on=REVIEWED)
        assert result["mode"] == "abstained" and result["answer"] == []
    assert answer(question="IESCO off peak rate today", on=REVIEWED)["citations"] == []
    stale = answer(template="net_billing", on=REVIEWED + timedelta(days=46))
    assert stale["mode"] == "abstained"
    current = answer(template="net_billing", on=REVIEWED)
    assert {c["status"] for c in current["citations"]} == {"current", "amended"}
    assert current["citations"][1]["url"].endswith("#page=1")
    assert current["citations"][1]["effective"] == "2026-02-09"
    assert answer(question="Draft prosumer regulations", on=REVIEWED)["archive"]
    assert not answer(question="Solar panels", on=date(2026, 12, 14))["archive"]


def test_routes_work_without_credentials():
    client = TestClient(create_app(Settings(_env_file=None)))
    assert client.post(PUBLIC, json={"template": "bill_complaint"}).json()["mode"] == "retrieval"
    assert client.post(PUBLIC, json={"question": "x" * 361}).status_code == 422
    assert (
        client.post(PUBLIC, json={"question": "peak rate", "template": "net_billing"}).status_code
        == 422
    )
    assert (
        client.post(APPROVED, json={"template": "net_billing", "eligible": True}).status_code == 401
    )


def test_public_template_only_quota_and_citation_validation(monkeypatch):
    class Cloud:
        configured = True
        permitted = True
        used = 0

        async def user(self, token):
            assert token == "test"
            return EVALUATOR

        async def rpc(self, name, payload):
            assert name == "reserve_copilot" and payload["p_user"] == str(EVALUATOR)
            self.used += 1
            return self.permitted

    class Provider:
        chosen = ["saved-agreements", "net-billing"]
        seen = []

        async def select_guide_notes(self, question, notes):
            self.seen.append((question, notes))
            return self.chosen

    app = create_app(
        Settings(
            _env_file=None,
            COPILOT_ENABLED=True,
            GEMINI_API_KEY="mock",
            COPILOT_EVALUATORS=str(EVALUATOR),
            SUPABASE_URL="https://example.test",
            SUPABASE_PUBLISHABLE_KEY="sb_publishable_test",
            SUPABASE_SECRET_KEY="sb_secret_test",
        )
    )
    state = app.app.app.state
    state.cloud = cloud = Cloud()
    provider = Provider()
    state.provider_factory = lambda _: provider
    client = TestClient(app, headers={"Authorization": "Bearer test"})
    payload = {"template": "net_billing", "eligible": True}
    reviewed = client.post(PUBLIC, json={"template": "net_billing"}).json()
    assert client.post(APPROVED, json=payload).json() == reviewed
    assert not provider.seen and cloud.used == 0
    assert not client.get("/api/v1/account/copilot/capabilities").json()["guide_gemini"]
    monkeypatch.setattr(state.settings, "guide_gemini_enabled", True)
    assert client.get("/api/v1/account/copilot/capabilities").json()["guide_gemini"]
    with monkeypatch.context() as patch:
        patch.setattr(state.settings, "copilot_evaluators", "")
        assert client.post(APPROVED, json=payload).json()["mode"] == "retrieval"
    assert client.post(APPROVED, json=payload | {"eligible": False}).json()["mode"] == "retrieval"
    assert (
        client.post(APPROVED, json=payload | {"question": "private bill 0123456789"}).status_code
        == 422
    )
    assert (
        client.post(PUBLIC, json={"question": "private bill 0123456789"}).json()["mode"]
        == "abstained"
    )
    assert not provider.seen and cloud.used == 0
    row = client.post(APPROVED, json=payload).json()
    assert row["mode"] == "gemini"
    assert row["answer"][0]["citation_id"] == "saved-agreements"
    assert len(provider.seen) == cloud.used == 1
    assert "0123456789" not in str(provider.seen)
    for invalid in (
        ["invented-id", "net-billing"],
        ["net-billing"],
        ["net-billing", "net-billing"],
        [None, "net-billing"],
        "net-billing",
    ):
        provider.chosen = invalid
        fallback = client.post(APPROVED, json=payload).json()
        assert fallback["mode"] == "retrieval"
        assert fallback["answer"] == reviewed["answer"]
    cloud.permitted = False
    assert "limit" in client.post(APPROVED, json=payload).json()["provider_notice"]
    assert len(provider.seen) == 6

    cloud.permitted = True
    for failure in (CloudError(429, "busy"), CloudError(503, "unavailable"), TimeoutError()):

        async def unavailable(*_args, error=failure):
            raise error

        provider.select_guide_notes = unavailable
        response = client.post(APPROVED, json=payload)
        assert response.status_code == 200
        fallback = response.json()
        assert fallback["mode"] == "retrieval"
        assert fallback["answer"] == reviewed["answer"]
        assert fallback["citations"] == reviewed["citations"]
        expected = (
            "rate limited"
            if isinstance(failure, CloudError) and failure.status == 429
            else "unavailable"
        )
        assert expected in fallback["provider_notice"]


@pytest.mark.anyio
@pytest.mark.parametrize("anyio_backend", ["asyncio"])
async def test_guide_sdk_wire_format(monkeypatch, anyio_backend):
    import json

    import httpx

    from gridpulse.agents.gemini_provider import Gemini

    provider = Gemini(Settings(_env_file=None, GEMINI_API_KEY="mock"))
    notes = [{"id": "one", "text": "Public note."}]
    requests = []
    status = 200

    async def serve(request):
        requests.append(request)
        if status != 200:
            return httpx.Response(status, json={"error": {"code": status, "message": "sensitive"}})
        part = {"text": json.dumps({"ids": ["one"]})}
        return httpx.Response(
            200,
            json={
                "candidates": [
                    {"content": {"role": "model", "parts": [part]}, "finishReason": "STOP"}
                ]
            },
        )

    init = httpx.AsyncClient.__init__

    def intercept(self, *args, **kwargs):
        kwargs["transport"] = httpx.MockTransport(serve)
        init(self, *args, **kwargs)

    monkeypatch.setattr(httpx.AsyncClient, "__init__", intercept)
    assert await provider.select_guide_notes("Fixed question", notes) == ["one"]
    request = requests[0]
    assert request.url.path.endswith("/models/gemini-3.1-flash-lite:generateContent")
    assert request.headers["x-goog-api-key"] == "mock"
    config = json.loads(request.content)["generationConfig"]
    assert config["responseMimeType"] == "application/json"
    assert config["responseJsonSchema"]["properties"]["ids"]["items"]["enum"] == ["one"]
    for status in (400, 429, 503):
        with pytest.raises(CloudError) as error:
            await provider.select_guide_notes("Fixed question", notes)
        assert error.value.status == (429 if status == 429 else 503)
        assert "sensitive" not in str(error.value)
    assert len(requests) == 4
