from typing import Annotated, Literal
from uuid import UUID

from pydantic import Field

from gridpulse.domain.energy import EnergyModel


class Turn(EnergyModel):
    request_id: Annotated[UUID, Field(strict=False)] | None = None
    message: str = Field(min_length=1, max_length=500, pattern=r"\S")
    language: Literal["auto", "en", "ur", "roman"] = "auto"
    previous: Annotated[UUID, Field(strict=False)] | None = None
    installation_id: Annotated[UUID, Field(strict=False)] | None = None
    gemini: bool = False
    eligible: bool = False
    synthetic: bool = False
    # Only these explicit UI controls can attest a remaining-day report.
    charge: int | None = Field(None, ge=0, le=100)
    completed: list[Annotated[int, Field(ge=0, le=5)]] = Field(default_factory=list, max_length=6)
    grid: Literal["as_planned", "outage", "available"] = "as_planned"


class Scenario(EnergyModel):
    capacity: float | None = Field(None, ge=1, le=250)
    soc: float | None = Field(None, ge=0, le=1)
    ac: int = Field(0, ge=0, le=3)
    fans: int = Field(0, ge=0, le=8)
    extra_kw: float = Field(0, ge=0, le=10)
    start: int = Field(38, ge=0, le=47)
    slots: int = Field(8, ge=1, le=48)
    cloudy: bool = False
    day: int = Field(1, ge=0, le=5)


class Empty(EnergyModel):
    pass


class Compare(EnergyModel):
    dimension: Literal["battery", "ac", "weather", "duration", "day", "window"]


class Confirm(EnergyModel):
    action: Literal["save_plan", "update_capacity"]
    confirmed: bool
