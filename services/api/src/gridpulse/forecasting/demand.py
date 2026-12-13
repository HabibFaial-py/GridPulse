"""Whole-home forecasts and allocation to the planner's separate load channels."""

import json
from datetime import date
from functools import lru_cache
from pathlib import Path

import numpy as np

ARTIFACT = Path(__file__).with_name("demand.json")


@lru_cache(maxsize=1)
def load_profile():
    data = json.loads(ARTIFACT.read_bytes())
    if (
        data["version"] != "precon-v2.1"
        or data["dataset"] != "precon"
        or data["schema"] != ["slot_0_47"]
        or data["selected"] != "interval_median"
    ):
        raise ValueError("Incompatible demand artifact")
    profiles, low, high = (np.asarray(data[k], dtype=float) for k in ("kw", "low", "high"))
    if (
        profiles.shape != (48,)
        or low.shape != (48,)
        or high.shape != (48,)
        or any(not np.isfinite(a).all() for a in (profiles, low, high))
        or profiles.min() < 0
        or profiles.sum() < 0.01
        or profiles.max() > 50
        or low.max() > 0
        or high.min() < 0
        or high.max() > 100
    ):
        raise ValueError("Invalid demand profile")
    return profiles, low, high, data["version"], data["selected"]


def predict(day: date, monthly_kwh=None):
    """The selected median uses the same local half-hour shape for every date."""
    central, low, high, version, model = load_profile()
    scale = monthly_kwh / (15 * central.sum()) if monthly_kwh else 1
    return (
        central * scale,
        np.maximum(central + low, 0) * scale,
        (central + high) * scale,
        version,
        model,
    )


def allocate(total, essential, flexible_kwh):
    """Use the remaining daily budget in proportion to above-essential demand."""
    remaining = total.sum() - essential.sum() - 2 * flexible_kwh
    if remaining < 0:
        return None
    shape = np.maximum(total - essential, 0)
    return shape * (remaining / shape.sum()) if shape.sum() else shape


def demand_for_day(day, load, multiplier, flexible_kwh):
    essential, fixed = load.estimate()
    essential *= multiplier
    fixed *= multiplier
    reason = None
    if load.method == "smart":
        try:
            central, low, high, version, model = predict(day, load.monthly_kwh)
            total = central * multiplier
            residual = allocate(total, essential, flexible_kwh)
            if residual is not None:
                return (
                    essential,
                    residual,
                    dict(
                        date=day,
                        source="PRECON",
                        version=version,
                        model=model,
                        fallback=False,
                        kw=total.tolist(),
                        daily_kwh=float(total.sum() / 2),
                        peak_kw=float(total.max()),
                        lower_kw=(low * multiplier).tolist(),
                        upper_kw=(high * multiplier).tolist(),
                        assumption=("Scaled to your 30-day usage. " if load.monthly_kwh else "")
                        + "Population estimate before appliance scheduling. "
                        "Essential and flexible energy are reserved within the daily total. "
                        "Ranges reflect historical residuals and can miss actual demand.",
                    ),
                )
            reason = "Your essential loads and appliances exceed the population estimate."
        except (OSError, ValueError, KeyError, TypeError, IndexError, OverflowError):
            reason = "The smart demand model is unavailable."
    base = essential + fixed
    return (
        essential,
        fixed,
        dict(
            date=day,
            source="manual",
            fallback=bool(reason),
            kw=base.tolist(),
            daily_kwh=float(base.sum() / 2),
            peak_kw=float(base.max()),
            assumption=((reason + " Using manual estimates. ") if reason else "")
            + "Manual profile excludes separately scheduled appliances.",
        ),
    )
