import Link from "next/link";
import type { Analysis } from "../lib/analysis-api";
import { usePlanningClock } from "../lib/use-planning-clock";
import { energy, karachiDay, percent, timeOf } from "../lib/energy-view";

export function DailyActions({
  analysis,
  capacity,
  reference = false,
  simple = false,
}: {
  analysis: Analysis;
  capacity: number | null;
  reference?: boolean;
  simple?: boolean;
}) {
  const { forecast, plan, optimized, recommendation } = analysis;
  const now = usePlanningClock();
  const date = forecast.valid_from.slice(0, 10);
  const today = karachiDay(new Date(now));
  const isToday = date === today;
  const elapsed = (start: string) => !reference && Date.parse(start) <= now;
  const upcoming = plan.intervals.findIndex(
    (row, i) =>
      !row.grid_available &&
      (i === 0 || plan.intervals[i - 1].grid_available) &&
      !elapsed(row.start),
  );
  const runs = plan.appliance_runs
    .filter((run) => !elapsed(run.start))
    .sort((a, b) => a.start.localeCompare(b.start));
  const current = plan.intervals.findIndex(
    (row) =>
      isToday &&
      Date.parse(row.start) <= now &&
      now < Date.parse(row.start) + 1_800_000,
  );
  const solarAtPeak = forecast.peak_start
    ? timeOf(forecast.peak_start)
    : "No modeled generation";
  const onGrid = current < 0 || plan.intervals[current].grid_available;
  return (
    <section className="action-panel">
      <h2>{reference ? "The reference plan" : "Your next steps"}</h2>
      <ol className="action-list">
        {!reference && !onGrid && (
          <li>
            <strong>Check grid availability</strong>
            <span>Now</span>
            <p>
              The saved schedule marks this interval as offline. Update the plan
              if conditions have changed.
            </p>
          </li>
        )}
        {upcoming >= 0 && (
          <li>
            <strong>Check charge before the outage</strong>
            <span>{timeOf(plan.intervals[upcoming].start)}</span>
            <p>
              The plan estimates{" "}
              {capacity
                ? percent(plan.battery_energy_kwh[upcoming] / capacity) +
                  (simple
                    ? ""
                    : " · " + energy(plan.battery_energy_kwh[upcoming]))
                : energy(plan.battery_energy_kwh[upcoming])}{" "}
              charge when that outage starts.
            </p>
          </li>
        )}
        {runs.slice(0, 3).map((run) => {
          const slot = plan.intervals.find((row) => row.start === run.start);
          return (
            <li key={run.name + run.start}>
              <strong>Run {run.name.toLowerCase()}</strong>
              <span>
                {timeOf(run.start)}–{timeOf(run.end)}
              </span>
              <p>
                {slot && slot.solar_to_load_kw > 0.02
                  ? "The plan uses solar to serve some household demand in this window."
                  : "This window fits the times you set for the appliance."}
              </p>
            </li>
          );
        })}
        {optimized.expected_essential_unserved_kwh > 0.0001 && (
          <li>
            <strong>Review your outage backup</strong>
            {!simple && (
              <span>
                {energy(optimized.expected_essential_unserved_kwh)} expected
                unmet
              </span>
            )}
            <p>
              Some modeled outages leave essential demand unserved.{" "}
              {simple ? null : reference ? (
                "Try your own load in the outage calculator."
              ) : (
                <Link href="/outage" className="text-action">
                  Check my backup
                </Link>
              )}
            </p>
          </li>
        )}
        {!runs.length &&
          upcoming < 0 &&
          optimized.expected_essential_unserved_kwh <= 0.0001 && (
            <li>
              <strong>
                {reference || date >= today
                  ? "No flexible appliance starts remaining on this plan"
                  : "This plan has ended"}
              </strong>
              <p>
                {reference
                  ? "Inspect the energy schedule below."
                  : "Run a plan for a new day or update your remaining appliance needs."}
              </p>
            </li>
          )}
      </ol>
      {!simple && (
        <dl className="review">
          <div>
            <dt>Strongest solar interval</dt>
            <dd>{solarAtPeak}</dd>
          </div>
          <div>
            <dt>Recommended reserve</dt>
            <dd>
              {percent(recommendation.reserve_soc)}
              {!recommendation.target_met && (
                <small className="block text-xs font-semibold">
                  Modeled coverage target unmet
                </small>
              )}
            </dd>
          </div>
        </dl>
      )}
      <details>
        <summary>Why these recommendations?</summary>
        <ul className="list-disc pl-5 text-sm">
          {recommendation.messages.map((message) => (
            <li key={message}>{message}</li>
          ))}
        </ul>
      </details>
    </section>
  );
}
