"""One explicit provider round per request. Only closed vocabulary enters Brief."""

from dataclasses import dataclass
from typing import Protocol


@dataclass(frozen=True)
class Call:
    name: str
    args: dict
    identifier: str | None = None


@dataclass(frozen=True)
class Brief:
    concepts: list[str]
    axis: str | None
    previous_task: str | None
    language: str


class Provider(Protocol):
    async def step(self, brief: Brief, feedback: list[tuple[Call, dict]]) -> list[Call]: ...
