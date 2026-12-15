"""Published aggregate results from the offline historical experiment."""

import json
from functools import lru_cache
from pathlib import Path


@lru_cache(maxsize=1)
def published_benchmark():
    return json.loads(Path(__file__).with_name("historical_benchmark.json").read_bytes())


def public_operating_comparison():
    annual = published_benchmark()["annual"]
    rows = [
        {
            "strategy": row["label"],
            "grid_cost_pkr": row["net_grid_cost"],
            "essential_coverage": row["essential_coverage"],
        }
        for row in annual["results"]
        if row["equipment"]["battery_kwh"] == 8 and "net_grid_cost" in row
    ]
    return {"start": annual["start"], "end": annual["end"], "strategies": rows}


def assemble_benchmark(directory: Path):
    def load(name):
        batch = json.loads((directory / f"{name}-v24.json").read_bytes())
        for row in batch["results"]:
            row.pop("periods", None)
        return batch

    annual = load("annual")
    representative = load("representative")
    approximation = []
    for full, sample in zip(annual["results"], representative["results"], strict=True):
        if full["label"] != sample["label"]:
            raise ValueError("Full and representative benchmark strategies must match.")
        row = {"label": full["label"]}
        for name, key in (
            ("cost_error_pct", "net_grid_cost"),
            ("solar_error_pct", "solar_kwh"),
        ):
            baseline, estimate = full.get(key), sample.get(key)
            row[name] = (
                100 * (estimate - baseline) / abs(baseline)
                if baseline and estimate is not None
                else None
            )
        baseline, estimate = full.get("essential_coverage"), sample.get("essential_coverage")
        row["essential_coverage_delta_points"] = (
            100 * (estimate - baseline) if baseline is not None and estimate is not None else None
        )
        approximation.append(row)
    return {
        "annual": annual,
        "representative": representative,
        "approximation": approximation,
        "forecast": load("forecast"),
        "measured_experiment": load("precon"),
    }
