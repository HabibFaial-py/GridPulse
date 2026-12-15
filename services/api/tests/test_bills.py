from uuid import uuid4

from fastapi.testclient import TestClient

from gridpulse.core.config import Settings
from gridpulse.main import create_app


def test_confirmed_bill_boundary():
    owner = uuid4()
    home = uuid4()
    bill_id = uuid4()
    writes = []

    class Cloud:
        configured = True

        async def user(self, token):
            assert token == "account"
            return owner

        async def data(self, table, **request):
            assert request["token"] == "account"
            if table == "household_installations":
                assert request["params"]["owner_id"] == f"eq.{owner}"
                return [{"id": home}] if request["params"]["id"] == f"eq.{home}" else []
            assert table == "electricity_bills"
            if request.get("method") == "POST":
                writes.append(request["body"])
                return [{"id": bill_id, **request["body"]}]
            assert request["params"]["owner_id"] == f"eq.{owner}"
            return []

    app = create_app(Settings(_env_file=None))
    app.app.app.state.cloud = Cloud()
    url = "/api/v1/account/bills"
    data = {
        "billing_month": "2026-12",
        "provider": "K-Electric",
        "total_units": 212,
        "installation_id": str(home),
        "source": "scan",
    }
    with TestClient(app) as client:
        assert client.post(url, json=data).status_code == 401
        headers = {"Authorization": "Bearer account"}
        assert (
            client.post(url, headers=headers, json={**data, "ocr_text": "private"}).status_code
            == 422
        )
        assert (
            client.post(
                url,
                headers=headers,
                json={
                    **data,
                    "period_start": "2026-12-31",
                    "period_end": "2026-12-01",
                },
            ).status_code
            == 422
        )
        assert (
            client.post(
                url,
                headers=headers,
                json={
                    **data,
                    "installation_id": str(uuid4()),
                },
            ).status_code
            == 404
        )
        assert client.post(url, headers=headers, json=data).status_code == 201
        assert client.delete(f"{url}/{uuid4()}", headers=headers).status_code == 404
    assert len(writes) == 1 and writes[0]["total_units"] == 212
