"""Local historical acquisition and reproducible dispatch benchmark."""

import argparse
import csv
import json
import sys
from datetime import date, datetime, timedelta
from pathlib import Path
from time import monotonic

from gridpulse.forecasting.planning import ApplianceInput, LoadInput, PlanningTariff
from gridpulse.forecasting.replay import checked_profile
from gridpulse.integrations.historical_weather import (
    archive_path,
    cache_path,
    days,
    fetch,
    forecast_day,
    from_cache,
    weather_day,
)
from gridpulse.simulation.benchmark import assemble_benchmark
from gridpulse.simulation.historical import HistoricalFailure, Period, simulate
from gridpulse.simulation.investment import (
    CENTRAL,
    Equipment,
    InvestmentInput,
    Quote,
    configuration,
    outages_for,
    representative_periods,
)


def memory_mib():
    if sys.platform != "win32":
        import resource

        divisor = 1024**2 if sys.platform == "darwin" else 1024
        return round(resource.getrusage(resource.RUSAGE_SELF).ru_maxrss / divisor, 1)
    import ctypes
    from ctypes import wintypes

    class Counters(ctypes.Structure):
        _fields_ = [
            ("size", wintypes.DWORD),
            ("faults", wintypes.DWORD),
            ("peak", ctypes.c_size_t),
            ("other", ctypes.c_size_t * 7),
        ]

    counters = Counters()
    counters.size = ctypes.sizeof(counters)
    kernel = ctypes.windll.kernel32
    kernel.GetCurrentProcess.restype = wintypes.HANDLE
    ok = ctypes.windll.psapi.GetProcessMemoryInfo(
        wintypes.HANDLE(kernel.GetCurrentProcess()),
        ctypes.byref(counters),
        counters.size,
    )
    return round(counters.peak / 1024**2, 1) if ok else None


def measured_days(path, house):
    collected = {}
    with path.open(encoding="utf-8", newline="") as stream:
        for row in csv.DictReader(stream):
            if int(row["house"]) != house:
                continue
            moment = datetime.fromisoformat(row["time"])
            if moment.utcoffset() != timedelta(hours=5) or moment.minute not in {0, 30}:
                raise ValueError("Expected processed PRECON Karachi-clock half-hours.")
            slot = moment.hour * 2 + moment.minute // 30
            slots = collected.setdefault(moment.date(), {})
            if slot in slots:
                raise ValueError("Duplicate meter slot.")
            slots[slot] = float(row["kw"])
    return {
        day: checked_profile([slots[i] for i in range(48)])
        for day, slots in collected.items()
        if len(slots) == 48
    }


def research_inputs():
    system = Equipment(
        solar_kw=5,
        battery_kwh=8,
        inverter_kw=5,
        charge_kw=3,
        discharge_kw=3,
        outage_backup=True,
    )
    return InvestmentInput(
        load=LoadInput(
            method="smart",
            monthly_kwh=600,
            appliances=[
                ApplianceInput(name="Washer", power_kw=0.55, slots=2, first_slot=18, end_slot=30),
            ],
        ),
        essential_kw=0.4,
        budget_pkr=1_500_000,
        backup_hours=2,
        outage_days_per_week=7,
        outage_slots=4,
        maximum_solar_kw=6,
        existing=system,
        candidates=[
            Quote(**system.model_dump(), label="Same system", equipment_pkr=0),
        ],
        tariff=PlanningTariff(export_price=12),
    )


def benchmark(
    start,
    end,
    *,
    archive_file,
    representative=False,
    run_milp=False,
    forecasts=False,
    observations=None,
    house=None,
    manual=False,
):
    begun = monotonic()
    archive = from_cache(archive_file)
    inputs = research_inputs()
    if manual:
        inputs = inputs.model_copy(
            update={
                "load": inputs.load.model_copy(
                    update={
                        "method": "manual",
                        "monthly_kwh": None,
                    }
                )
            }
        )
    system = inputs.existing
    periods = [Period(start, end)]
    complete_year = start.month == start.day == 1 and end == date(start.year, 12, 31)
    if representative and not complete_year:
        raise ValueError("Representative weights require a full calendar year.")
    if observations is not None:
        absent = [d for d in days(start, end) if d not in observations]
        if absent:
            raise ValueError(f"{len(absent)} requested days lack measurements, first {absent[0]}.")
    if representative:
        periods = representative_periods(start.year)

    def weather(day):
        return weather_day(archive, day)

    observed = observations.__getitem__ if observations is not None else None
    issued = None
    provenance = None
    if forecasts:
        cached_runs = {day: cache_path() / f"karachi-ifs-{day}.json" for day in days(start, end)}
        verified_runs = {day: forecast_day(path, day) for day, path in cached_runs.items()}
        issued = verified_runs.__getitem__
        provenance = [
            {
                key: from_cache(path)[key]
                for key in (
                    "model",
                    "start",
                    "run_initialized_at",
                    "assumed_available_at",
                    "retrieved_at",
                )
            }
            for path in cached_runs.values()
        ]

    def prior_load(load, day):
        if observations is not None:
            prior = day - timedelta(days=1)
            if prior not in observations:
                raise HistoricalFailure(f"Previous-day meter profile is missing for {prior}.")
            return load, observations[prior]
        return load, None

    strategies = [
        (
            "Grid only (different equipment)",
            system.model_copy(update={"solar_kw": 0, "battery_kwh": 0, "outage_backup": False}),
            "fixed",
        ),
        (
            "Solar only (different equipment)",
            system.model_copy(update={"battery_kwh": 0, "outage_backup": False}),
            "fixed",
        ),
        ("Fixed appliance starts", system, "fixed"),
        ("Rule-based dispatch", system, "rule"),
    ]
    if run_milp:
        strategies.append(("Daily MILP", system, "milp"))
        if forecasts and (observations is not None or manual):
            strategies.append(("PRECON planning with MILP", system, "precon_milp"))
    results = []
    for label, ratings, strategy in strategies:
        t = monotonic()
        try:
            result, seasonal = simulate(
                configuration(inputs, ratings, 1, 1, 1),
                periods,
                weather,
                strategy,
                observed=observed,
                forecast=issued,
                forecast_load=(
                    (
                        lambda load, day: (
                            load.model_copy(update={"method": "smart", "monthly_kwh": 600}),
                            None,
                        )
                    )
                    if strategy == "precon_milp"
                    else prior_load
                )
                if forecasts
                else None,
                outages=outages_for(inputs, CENTRAL),
            )
            results.append(
                {
                    "label": label,
                    "equipment": ratings.model_dump(),
                    **result.summary(),
                    "periods": seasonal,
                    "seconds": round(monotonic() - t, 3),
                }
            )
        except HistoricalFailure as exc:
            results.append(
                {"label": label, "error": str(exc), "seconds": round(monotonic() - t, 3)}
            )
    grid_reference = results[0].get("net_grid_cost")
    operating_reference = results[2].get("net_grid_cost")
    for row in results:
        if "net_grid_cost" in row:
            row["grid_reference_cost_difference"] = (
                row["net_grid_cost"] - grid_reference if grid_reference is not None else None
            )
            row["same_equipment_cost_difference"] = (
                row["net_grid_cost"] - operating_reference
                if operating_reference is not None and row["equipment"] == system.model_dump()
                else None
            )
    return {
        "start": start.isoformat(),
        "end": end.isoformat(),
        "days_per_strategy": sum((p.end - p.start).days + 1 for p in periods),
        "represented_days": (end - start).days + 1,
        "mode": "forecast_replay" if forecasts else "perfect_information_retrospective",
        "demand": (
            f"Measured held-out PRECON house {house}, city unspecified. "
            "Constructed pairing with Karachi weather."
            if observations is not None
            else "Manual profile assumptions; constructed scenario."
            if manual
            else "PRECON median scaled to 600 kWh per 30 days; constructed scenario."
        ),
        "weather": {k: v for k, v in archive.items() if k != "payload"},
        "forecast_runs": provenance,
        "results": results,
        "seconds": round(monotonic() - begun, 3),
        "process_peak_rss_mib": memory_mib(),
        "tariff": inputs.tariff.model_dump(),
        "outages": "Every day, 19:00–21:00 Karachi, assumed",
        "essential_kw": inputs.essential_kw,
        "appliances": [a.model_dump() for a in inputs.load.appliances],
    }


def main():
    cli = argparse.ArgumentParser(description=__doc__)
    cli.add_argument("action", choices=["fetch", "benchmark", "publish"])
    cli.add_argument("start", type=date.fromisoformat, nargs="?")
    cli.add_argument("end", type=date.fromisoformat, nargs="?")
    cli.add_argument("--archive", type=Path)
    cli.add_argument("--out", type=Path)
    cli.add_argument("--representative", action="store_true")
    cli.add_argument("--milp", action="store_true")
    cli.add_argument("--forecast", action="store_true")
    cli.add_argument("--manual", action="store_true")
    cli.add_argument("--precon-csv", type=Path)
    cli.add_argument("--house", type=int, choices=range(21, 32), default=21)
    options = cli.parse_args()
    if options.action == "publish":
        document = json.dumps(assemble_benchmark(cache_path()), indent=2, allow_nan=False)
        if options.out:
            options.out.write_text(document + "\n", encoding="utf-8")
        else:
            print(document)
        return
    if options.start is None or options.end is None:
        cli.error("Specify a start and end date.")
    if options.end < options.start:
        cli.error("End date precedes start date.")
    if options.action == "fetch":
        if options.forecast:
            for day in days(options.start, options.end):
                print(fetch(day, day, forecast=True))
        else:
            print(fetch(options.start, options.end))
        return
    observations = measured_days(options.precon_csv, options.house) if options.precon_csv else None
    result = benchmark(
        options.start,
        options.end,
        archive_file=options.archive or archive_path(options.start, options.end),
        representative=options.representative,
        run_milp=options.milp,
        forecasts=options.forecast,
        observations=observations,
        house=options.house,
        manual=options.manual,
    )
    output = json.dumps(result, indent=2, allow_nan=False)
    if options.out:
        options.out.write_text(output + "\n", encoding="utf-8")
    else:
        print(output)


if __name__ == "__main__":
    main()
