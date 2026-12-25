"""Public local retrieval and opt-in assembly for verified Gemini evaluators."""

import asyncio
import sqlite3
from datetime import datetime
from typing import Annotated, Self

from fastapi import APIRouter, Request, Response
from pydantic import StringConstraints, model_validator
from starlette.concurrency import run_in_threadpool

from gridpulse.api.accounts import Account
from gridpulse.api.agent import capabilities
from gridpulse.domain.energy import EnergyModel
from gridpulse.forecasting.weather import KARACHI
from gridpulse.knowledge.retrieval import TEMPLATES, Template, answer, apply_selection
from gridpulse.repositories.supabase import CloudError

router = APIRouter(prefix="/api/v1", tags=["Energy Guide"])
Question = Annotated[str, StringConstraints(strip_whitespace=True, min_length=3, max_length=360)]


class PublicQuestion(EnergyModel):
    question: Question | None = None
    template: Template | None = None

    @model_validator(mode="after")
    def choose_input(self) -> Self:
        if (self.question is None) == (self.template is None):
            raise ValueError("Provide a question or a suggested question.")
        return self


class ApprovedQuestion(EnergyModel):
    template: Template
    eligible: bool


async def local_result(*, question=None, template=None):
    try:
        return await asyncio.wait_for(
            run_in_threadpool(
                answer,
                question=question,
                template=template,
                on=datetime.now(KARACHI).date(),
            ),
            timeout=1,
        )
    except (OSError, sqlite3.Error, ValueError, TimeoutError) as exc:
        raise CloudError(503, "The Energy Guide index is temporarily unavailable.") from exc


@router.post("/guide/search")
async def search(inputs: PublicQuestion, response: Response):
    response.headers["Cache-Control"] = "no-store"
    return await local_result(question=inputs.question, template=inputs.template)


@router.post("/account/guide/answer")
async def approved_answer(
    inputs: ApprovedQuestion, request: Request, account: Account, response: Response
):
    response.headers["Cache-Control"] = "private, no-store"
    state = request.app.state
    repo, _, user = account
    result = await local_result(template=inputs.template)
    if not state.settings.guide_gemini_enabled or result["mode"] != "retrieval":
        return result
    if not inputs.eligible or not capabilities(state.settings, user)["gemini"]:
        return {
            **result,
            "provider_notice": "Showing locally reviewed notes. Gemini evaluation is unavailable.",
        }
    if state.agent_slots.locked():
        return {**result, "provider_notice": "Gemini is busy. Showing locally reviewed notes."}
    async with state.agent_slots:
        try:
            async with asyncio.timeout(10):
                reserved = await repo.rpc(
                    "reserve_copilot",
                    {
                        "p_user": str(user),
                        "p_personal": state.settings.copilot_daily_user_limit,
                        "p_global": state.settings.copilot_daily_global_limit,
                    },
                )
                if reserved is not True:
                    return {
                        **result,
                        "provider_notice": "Daily Gemini limit reached. Showing reviewed notes.",
                    }
                public_notes = [
                    {"id": part["citation_id"], "text": part["text"]} for part in result["answer"]
                ]
                provider = state.provider_factory(state.settings)
                selected = await provider.select_guide_notes(
                    TEMPLATES[inputs.template][0], public_notes
                )
        except CloudError as exc:
            reason = "rate limited" if exc.status == 429 else "unavailable"
            return {
                **result,
                "provider_notice": f"Gemini is {reason}. Showing locally reviewed notes.",
            }
        except (TimeoutError, OSError):
            return {
                **result,
                "provider_notice": "Gemini is unavailable. Showing locally reviewed notes.",
            }
    verified = apply_selection(result, selected)
    if verified["mode"] != "gemini":
        return {
            **result,
            "provider_notice": "Gemini citations could not be verified. Showing reviewed notes.",
        }
    return verified
