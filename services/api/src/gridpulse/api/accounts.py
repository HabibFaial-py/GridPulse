"""Authenticated persistence routes. Supabase independently enforces row ownership."""

from datetime import date, time
from typing import Annotated, Literal
from uuid import UUID
from zoneinfo import ZoneInfo, ZoneInfoNotFoundError

from fastapi import APIRouter, Depends, Request, Response
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from pydantic import Field, StringConstraints, field_validator

from gridpulse.api.analysis import calculate
from gridpulse.domain.energy import EnergyModel
from gridpulse.forecasting.planning import AnalysisInput
from gridpulse.integrations.open_meteo import WeatherUnavailable
from gridpulse.jobs.copilot import compact_analysis, snapshot_parts
from gridpulse.optimization.dispatch import InfeasibleDispatch, SolverUnavailable
from gridpulse.repositories.supabase import CloudError

router = APIRouter(prefix="/api/v1/account", tags=["Account"])
bearer = HTTPBearer(auto_error=False)
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=80)]


class Installation(EnergyModel):
    name: Name
    household_size: Annotated[int, Field(ge=1, le=30)] = 4
    configuration: AnalysisInput


class Preferences(EnergyModel):
    display_name: Annotated[str, StringConstraints(strip_whitespace=True, max_length=80)] = ""
    timezone: Annotated[str, Field(min_length=1, max_length=64)] = "Asia/Karachi"
    default_installation_id: Annotated[UUID, Field(strict=False)] | None = None
    day_offset: Annotated[int, Field(ge=0, le=5)] = 1
    scenario_count: Annotated[int, Field(ge=1, le=2000)] = 500
    target_reliability: Annotated[float, Field(ge=0, le=1)] = 0.98
    notifications_enabled: bool = False
    notification_time: Annotated[time, Field(strict=False)] = time(8)
    notification_channel: Literal["telegram", "email"] = "telegram"

    @field_validator("timezone")
    @classmethod
    def real_timezone(cls, value):
        try:
            ZoneInfo(value)
        except (ValueError, ZoneInfoNotFoundError) as exc:
            raise ValueError("Use a valid IANA timezone") from exc
        return value


async def authenticated(
    request: Request, credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]
):
    if not credentials:
        raise CloudError(401, "Sign in to access cloud records.")
    repo = request.app.state.cloud
    if not repo.configured:
        raise CloudError(503, "Supabase accounts are not configured.")
    token = credentials.credentials
    return repo, token, await repo.user(token)


Account = Annotated[tuple, Depends(authenticated)]


def first(rows):
    if not rows:
        raise CloudError(404, "Record not found.")
    return rows[0]


@router.get("/installations")
async def installations(account: Account):
    repo, token, _ = account
    return await repo.data(
        "household_installations", token=token, params={"order": "created_at.asc", "limit": 100}
    )


@router.post("/installations", status_code=201)
async def create_installation(inputs: Installation, account: Account):
    repo, token, _ = account
    return first(
        await repo.data(
            "household_installations",
            token=token,
            method="POST",
            body=inputs.model_dump(mode="json"),
        )
    )


@router.patch("/installations/{installation_id}")
async def update_installation(installation_id: UUID, inputs: Installation, account: Account):
    repo, token, _ = account
    return first(
        await repo.data(
            "household_installations",
            token=token,
            method="PATCH",
            params={"id": f"eq.{installation_id}"},
            body=inputs.model_dump(mode="json"),
        )
    )


@router.post("/installations/{installation_id}/analyses", status_code=201)
async def save_analysis(
    installation_id: UUID,
    request: Request,
    account: Account,
    day_offset: Annotated[int, Field(ge=0, le=5)] | None = None,
    mode: Literal["live", "synthetic"] | None = None,
):
    repo, token, _ = account
    record = first(
        await repo.data(
            "household_installations",
            token=token,
            params={"id": f"eq.{installation_id}", "limit": 1},
        )
    )
    configuration = dict(record["configuration"])
    if day_offset is not None:
        configuration["day_offset"] = day_offset
    if mode:
        configuration.update(mode=mode, solar_multiplier=1)
    inputs = AnalysisInput.model_validate(configuration)
    try:
        result = compact_analysis(await calculate(inputs, request))
    except (WeatherUnavailable, SolverUnavailable) as exc:
        raise CloudError(503, str(exc)) from exc
    except InfeasibleDispatch as exc:
        raise CloudError(422, str(exc)) from exc
    body = snapshot_parts(record, configuration, result)
    return first(await repo.data("energy_analyses", token=token, method="POST", body=body))


@router.get("/analyses")
async def history(
    account: Account,
    installation_id: UUID | None = None,
    start: date | None = None,
    end: date | None = None,
):
    repo, token, _ = account
    params = [
        ("select", "id,installation_id,analysis_date,created_at,summary_metrics"),
        ("order", "created_at.desc,id.desc"),
        ("limit", "100"),
    ]
    if installation_id:
        params.append(("installation_id", f"eq.{installation_id}"))
    if start:
        params.append(("analysis_date", f"gte.{start.isoformat()}"))
    if end:
        params.append(("analysis_date", f"lte.{end.isoformat()}"))
    return await repo.data("energy_analyses", token=token, params=params)


@router.get("/analyses/{analysis_id}")
async def analysis_detail(analysis_id: UUID, account: Account):
    repo, token, _ = account
    return first(
        await repo.data(
            "energy_analyses", token=token, params={"id": f"eq.{analysis_id}", "limit": 1}
        )
    )


@router.delete("/analyses/{analysis_id}", status_code=204)
async def delete_analysis(analysis_id: UUID, account: Account):
    repo, token, _ = account
    first(
        await repo.data(
            "energy_analyses", token=token, method="DELETE", params={"id": f"eq.{analysis_id}"}
        )
    )
    return Response(status_code=204)


@router.get("/preferences")
async def preferences(account: Account):
    repo, token, _ = account
    profile = await repo.data("profiles", token=token, params={"limit": 1})
    prefs = await repo.data("user_preferences", token=token, params={"limit": 1})
    values = prefs[0] if prefs else {}
    return {
        "display_name": profile[0]["display_name"] if profile else "",
        **{k: v for k, v in values.items() if k in Preferences.model_fields},
        **values.get("analysis_preferences", {}),
    }


@router.put("/preferences")
async def save_preferences(inputs: Preferences, account: Account):
    repo, token, _ = account
    values = inputs.model_dump(mode="json")
    values["analysis_preferences"] = {
        key: values.pop(key) for key in ("day_offset", "scenario_count", "target_reliability")
    }
    await repo.data(
        "rpc/save_gridpulse_preferences",
        token=token,
        method="POST",
        body={f"p_{key}": value for key, value in values.items()},
    )
    return inputs
