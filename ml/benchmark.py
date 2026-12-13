"""Run with the service environment to measure incremental allocations and latency."""

import statistics
import timeit
import tracemalloc
from datetime import date

from gridpulse.forecasting.demand import demand_for_day, load_profile
from gridpulse.forecasting.planning import LoadInput

if __name__ == "__main__":
    load = LoadInput(method="smart")

    def run():
        return demand_for_day(date(2026, 12, 13), load, 1.0, 0.925)

    load_profile.cache_clear()
    tracemalloc.start()
    result = run()
    _, peak = tracemalloc.get_traced_memory()
    tracemalloc.stop()
    assert result[2]["source"] == "PRECON"
    elapsed = timeit.repeat(run, number=1000, repeat=7)
    print(f"First call peak traced allocations {peak} bytes")
    print(
        f"Median warm 48-slot allocation and forecast {statistics.median(elapsed) * 1000:.2f} us"
    )
