"""Public API v1 routes."""

from fastapi import APIRouter, HTTPException, Request
from fastapi.responses import JSONResponse
from starlette.concurrency import run_in_threadpool

from gridpulse.api.errors import ErrorResponse, error_response
from gridpulse.domain.energy import ReferenceHousehold
from gridpulse.optimization.dispatch import InfeasibleDispatch, SolverUnavailable, optimize_dispatch
from gridpulse.optimization.models import DispatchPlan, DispatchPolicy
from gridpulse.simulation.reference import create_reference_household

router = APIRouter(prefix="/api/v1", tags=["Demo"])


@router.get("/demo/reference-household", summary="Read a synthetic Karachi reference day")
def reference_household() -> ReferenceHousehold:
    """Return illustrative configuration and 48 simulated half-hour intervals."""
    return create_reference_household()


@router.post(
    "/demo/optimize",
    response_model=DispatchPlan,
    responses={422: {"model": ErrorResponse}, 503: {"model": ErrorResponse}},
)
async def optimize_reference(
    policy: DispatchPolicy, request: Request
) -> DispatchPlan | JSONResponse:
    """Solve a synthetic reference day with the requested operating policy."""
    slots = request.app.state.analysis_slots
    if slots.locked():
        return error_response(503, "analysis_busy", "Analysis capacity is in use. Retry shortly.")
    try:
        async with slots:
            return await run_in_threadpool(optimize_dispatch, create_reference_household(), policy)
    except InfeasibleDispatch as exc:
        raise HTTPException(status_code=422, detail=str(exc)) from exc
    except SolverUnavailable as exc:
        return error_response(503, "solver_unavailable", str(exc))
