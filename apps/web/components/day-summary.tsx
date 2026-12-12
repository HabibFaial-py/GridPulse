import type { Analysis } from "../lib/analysis-api";
import { energy, karachiDay, percent, timeOf } from "../lib/energy-view";
import { usePlanningClock } from "../lib/use-planning-clock";

export function DaySummary({
  analysis,
  capacity,
  reference = false,
}: {
  analysis: Analysis;
  capacity: number | null;
  reference?: boolean;
}) {
  const { forecast, plan, optimized } = analysis;
  const now = usePlanningClock();
  const current = reference
    ? -1
    : plan.intervals.findIndex(
        (row) =>
          Date.parse(row.start) <= now &&
          Date.parse(row.start) + 1_800_000 > now,
      );
  const outage = plan.intervals.find(
    (row) => !row.grid_available && (reference || Date.parse(row.start) >= now),
  );
  const past =
    !reference && forecast.valid_from.slice(0, 10) < karachiDay(new Date(now));
  return (
    <dl className="today-summary">
      <div>
        <dt>Solar for the day</dt>
        <dd>
          {energy(forecast.daily_kwh)}
          <small>
            {forecast.status === "synthetic"
              ? "Synthetic solar curve"
              : forecast.status === "stale"
                ? "Stale weather forecast"
                : forecast.status === "cached"
                  ? "Cached weather forecast"
                  : "Weather-based estimate"}
          </small>
        </dd>
      </div>
      <div>
        <dt>
          {current >= 0
            ? "Planned charge at " + timeOf(plan.intervals[current].start)
            : "Assumed starting charge"}
        </dt>
        <dd>
          {capacity
            ? percent(plan.battery_energy_kwh[Math.max(current, 0)] / capacity)
            : energy(plan.battery_energy_kwh[Math.max(current, 0)])}
          <small>{current >= 0 ? "Model estimate" : "At midnight"}</small>
        </dd>
      </div>
      <div>
        <dt>{reference ? "First planned outage" : "Next planned outage"}</dt>
        <dd>
          {outage ? timeOf(outage.start) : past ? "Plan ended" : "None shown"}
          <small>
            {percent(optimized.reliability)} simulated essential-load coverage
          </small>
        </dd>
      </div>
    </dl>
  );
}
