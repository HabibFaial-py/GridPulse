"""Offline replay of whole-home profiles using the normal dispatch constraints."""

from datetime import date, timedelta

import numpy as np

from gridpulse.forecasting.demand import allocate
from gridpulse.forecasting.planning import AnalysisInput, build_day
from gridpulse.optimization.dispatch import optimize_dispatch


def previous_day(day: date, observations: dict[date, list[float]]) -> np.ndarray:
    """Historical benchmark at local midnight with a complete preceding day."""
    return checked_profile(observations[day - timedelta(days=1)])


def checked_profile(values):
    profile = np.asarray(values, dtype=float)
    if profile.shape != (48,) or not np.isfinite(profile).all() or (profile < 0).any():
        raise ValueError("Expected 48 finite nonnegative half-hour powers")
    return profile.copy()


def replay_day(request: AnalysisInput, day: date, whole_home_kw, weather=None):
    """Replay measured or predicted total kW with the caller's equipment and tariff."""
    home, _ = build_day(request, day, weather, "synthetic" if weather is None else "cached")
    essential = np.array([s.essential_demand_kw for s in home.intervals])
    flexible = sum(
        a.power_kw * a.required_runtime_minutes / 60 for a in home.household.flexible_appliances
    )
    residual = allocate(checked_profile(whole_home_kw), essential, flexible)
    if residual is None:
        raise ValueError("Selected loads exceed the supplied whole-home energy")
    intervals = tuple(
        slot.model_copy(update={"other_fixed_demand_kw": float(kw)})
        for slot, kw in zip(home.intervals, residual, strict=True)
    )
    return optimize_dispatch(home.model_copy(update={"intervals": intervals}), request.policy)
