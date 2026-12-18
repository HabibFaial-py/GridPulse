from collections.abc import AsyncIterator

import httpx
import pytest
from pydantic import ValidationError

from gridpulse.core.config import Settings
from gridpulse.domain.energy import ReferenceHousehold
from gridpulse.main import VERSION, create_app


@pytest.fixture
def anyio_backend() -> str:
    return "asyncio"


@pytest.fixture
async def client() -> AsyncIterator[httpx.AsyncClient]:
    app = create_app(Settings(_env_file=None, cors_origins=("http://localhost:3000",)))
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app), base_url="http://test"
    ) as client:
        yield client


@pytest.mark.anyio
async def test_health(client: httpx.AsyncClient) -> None:
    response = await client.get("/health")
    assert response.status_code == 200
    assert response.json() == {"status": "ok", "version": VERSION}


@pytest.mark.anyio
async def test_reference(client: httpx.AsyncClient) -> None:
    url = "/api/v1/demo/reference-household"
    response = await client.get(url)
    assert response.status_code == 200
    household = ReferenceHousehold.model_validate_json(response.content)
    assert household.profile_kind == "synthetic"
    assert len(household.intervals) == 48
    assert response.json() == (await client.get(url)).json()


@pytest.mark.anyio
async def test_openapi(client: httpx.AsyncClient) -> None:
    response = await client.get("/openapi.json")
    assert response.status_code == 200
    assert "/api/v1/demo/reference-household" in response.json()["paths"]
    assert "ReferenceHousehold" in response.json()["components"]["schemas"]


@pytest.mark.anyio
async def test_structured_not_found(client: httpx.AsyncClient) -> None:
    response = await client.get("/missing")
    assert response.status_code == 404
    assert response.json()["error"] == {"code": "http_error", "message": "Not Found"}


@pytest.mark.anyio
async def test_explicit_cors(client: httpx.AsyncClient) -> None:
    allowed = await client.get("/health", headers={"Origin": "http://localhost:3000"})
    rejected = await client.get("/health", headers={"Origin": "https://unlisted.example"})
    assert allowed.headers["Access-Control-Allow-Origin"] == "http://localhost:3000"
    assert "Access-Control-Allow-Origin" not in rejected.headers


@pytest.mark.parametrize("origin", ["*", "https://*.example", "http://localhost:3000/path"])
def test_rejects_invalid_cors_configuration(origin: str) -> None:
    with pytest.raises(ValidationError):
        Settings(_env_file=None, cors_origins=(origin,))


@pytest.mark.parametrize(
    "value",
    [
        ' ["https://frontend.example"] ',
        "'[\"https://frontend.example\"]'",
        '"["https://frontend.example"]"',
        r'"[\"https://frontend.example\"]"',
        " https://frontend.example ",
    ],
)
def test_cors_environment_accepts_hosting_dashboard_formats(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    monkeypatch.setenv("GRIDPULSE_CORS_ORIGINS", value)
    assert Settings(_env_file=None).cors_origins == ("https://frontend.example",)


@pytest.mark.parametrize(
    "value", ["*", "https://frontend.example/", '["https://frontend.example",]']
)
def test_cors_environment_rejects_invalid_values(
    monkeypatch: pytest.MonkeyPatch, value: str
) -> None:
    monkeypatch.setenv("GRIDPULSE_CORS_ORIGINS", value)
    with pytest.raises(ValidationError, match="GRIDPULSE_CORS_ORIGINS"):
        Settings(_env_file=None)


@pytest.mark.anyio
async def test_cors_environment_controls_browser_preflight(monkeypatch: pytest.MonkeyPatch) -> None:
    origin = "https://frontend.example"
    monkeypatch.setenv("GRIDPULSE_CORS_ORIGINS", f"http://localhost:3000, {origin}")
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(create_app(Settings(_env_file=None))), base_url="http://test"
    ) as client:
        headers = {"Access-Control-Request-Method": "POST", "Origin": origin}
        allowed = await client.options("/api/v1/configuration/validate", headers=headers)
        rejected = await client.options(
            "/api/v1/configuration/validate", headers={**headers, "Origin": "https://other.example"}
        )
    assert allowed.status_code == 200
    assert allowed.headers["Access-Control-Allow-Origin"] == origin
    assert rejected.status_code == 400
    assert "Access-Control-Allow-Origin" not in rejected.headers


@pytest.mark.anyio
async def test_browser_optimization_request(client: httpx.AsyncClient) -> None:
    url = "/api/v1/demo/optimize"
    preflight = await client.options(
        url,
        headers={
            "Origin": "http://localhost:3000",
            "Access-Control-Request-Method": "POST",
            "Access-Control-Request-Headers": "content-type",
        },
    )
    assert preflight.status_code == 200
    response = await client.post(url, json={"terminal_soc": 0.7})
    assert response.status_code == 200
    assert response.json()["status"] == "optimal"
    assert response.json()["battery_energy_kwh"][-1] >= 7 - 1e-6
    invalid = await client.post(url, json={"reserve_soc": 1.2})
    assert invalid.status_code == 422


@pytest.mark.anyio
async def test_offline_analysis_response(client: httpx.AsyncClient) -> None:
    response = await client.post(
        "/api/v1/analysis",
        json={
            "mode": "adjusted",
            "adjusted_base": "synthetic",
            "solar_multiplier": 0.8,
            "risk": {"count": 16},
            "load": {"preset": "small", "appliances": []},
        },
    )
    assert response.status_code == 200, response.text
    body = response.json()
    assert body["forecast"]["status"] == "synthetic"
    assert body["plan"]["profile_kind"] == "adjusted"
    assert len(body["optimized"]["scenarios"]["cost"]) == 16
    assert len(body["baseline"]["soc_percentiles"][1]) == 49
    assert 1 <= len(body["candidates"]) <= 4
    assert body["recommendation"]["messages"]


@pytest.mark.anyio
async def test_guest_cannot_use_account_routes(client: httpx.AsyncClient) -> None:
    for path in ("installations", "analyses", "preferences"):
        assert (await client.get(f"/api/v1/account/{path}")).status_code == 401
    response = await client.get(
        "/api/v1/account/installations", headers={"Authorization": "Bearer unused"}
    )
    assert response.status_code == 503


@pytest.mark.anyio
async def test_body_limit_and_configuration_validation(client: httpx.AsyncClient) -> None:
    response = await client.post("/api/v1/analysis", content=b"x" * 65537)
    assert response.status_code == 413
    assert (await client.post("/api/v1/configuration/validate", json={})).status_code == 204
    invalid = await client.post("/api/v1/configuration/validate", json={"midnight_soc": 0.1})
    assert invalid.status_code == 422


@pytest.mark.anyio
async def test_partial_body_times_out(client: httpx.AsyncClient, monkeypatch) -> None:
    import asyncio

    monkeypatch.setattr("gridpulse.api.limits.BODY_TIMEOUT_SECONDS", 0.01)

    async def unfinished_body():
        yield b"{"
        await asyncio.sleep(60)

    response = await client.post("/api/v1/configuration/validate", content=unfinished_body())
    assert response.status_code == 408
    assert response.json()["error"]["code"] == "body_timeout"


@pytest.mark.anyio
async def test_write_request_rate_limit(client: httpx.AsyncClient) -> None:
    path = "/api/v1/configuration/validate"
    for _ in range(45):
        assert (await client.post(path, json={})).status_code == 204
    limited = await client.post(path, json={})
    assert limited.status_code == 429
    assert limited.headers["Retry-After"] == "60"
    assert (await client.get("/health")).status_code == 200


@pytest.mark.anyio
async def test_global_rate_limit_and_recovery(monkeypatch: pytest.MonkeyPatch) -> None:
    # No real traffic or sleeping: exercise the production middleware in-process.
    clock = 100.0
    monkeypatch.setattr("gridpulse.api.limits.monotonic", lambda: clock)
    app = create_app(Settings(_env_file=None, cors_origins=("http://localhost:3000",)))
    path = "/api/v1/configuration/validate"
    for peer in range(1, 7):
        async with httpx.AsyncClient(
            transport=httpx.ASGITransport(app, client=(f"192.0.2.{peer}", 12345)),
            base_url="http://test",
        ) as client:
            for _ in range(40):
                assert (await client.post(path, json={})).status_code == 204
    async with httpx.AsyncClient(
        transport=httpx.ASGITransport(app, client=("192.0.2.7", 12345)),
        base_url="http://test",
    ) as client:
        limited = await client.post(path, json={}, headers={"Origin": "http://localhost:3000"})
        assert limited.status_code == 429
        assert limited.headers["Retry-After"] == "60"
        assert limited.headers["Access-Control-Allow-Origin"] == "http://localhost:3000"
        assert (await client.get("/health")).status_code == 200
        clock += 61
        assert (await client.post(path, json={})).status_code == 204
