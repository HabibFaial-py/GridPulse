import type { Analysis } from "../lib/analysis-api";
import { formatWindows, slotLabel } from "./household-fields";
import { EnergyTimeline } from "./energy-timeline";
import { usePlanningClock } from "../lib/use-planning-clock";

const pkt = new Intl.DateTimeFormat("en-GB", {
  timeZone: "Asia/Karachi",
  hour: "2-digit",
  minute: "2-digit",
});
export const timeOf = (timestamp: string) => pkt.format(new Date(timestamp));

export function Schedule({
  analysis,
  reference = false,
  showDate = true,
}: {
  analysis: Analysis;
  reference?: boolean;
  showDate?: boolean;
}) {
  const { plan, forecast } = analysis;
  const rows = plan.intervals;
  const now = usePlanningClock();
  const futureRuns = plan.appliance_runs
    .filter((run) => reference || Date.parse(run.start) > now)
    .sort((a, b) => a.start.localeCompare(b.start));
  const active = (predicate: (row: (typeof rows)[number]) => boolean) =>
    formatWindows(rows.flatMap((row, i) => (predicate(row) ? [i] : []))) ||
    "None";
  const outages = rows.flatMap((row, i) =>
    !row.grid_available && (!i || rows[i - 1].grid_available) ? [i] : [],
  );
  const actions = [
    ["Charge battery", active((r) => r.battery_charge_kw > 0.01)],
    ["Discharge battery", active((r) => r.battery_discharge_kw > 0.01)],
    ["Import electricity", active((r) => r.grid_import_kw > 0.01)],
    ["Scheduled outages", active((r) => !r.grid_available)],
    ["Peak tariff", formatWindows(forecast.peak_slots) || "None"],
  ];
  return (
    <section className="plan-results schedule-checklist">
      <h2>When to run your appliances</h2>
      {showDate && <p className="profile-meta">{forecast.valid_from.slice(0, 10)} · Karachi time</p>}
      <ol className="action-list">
        {futureRuns.map((run) => (
          <li key={run.name + run.start}>
            <strong>Run {run.name.toLowerCase()}</strong>
            <span>
              {timeOf(run.start)}–{timeOf(run.end)}
            </span>
          </li>
        ))}
        {!futureRuns.length && (
          <li>
            <strong>No more appliances are scheduled to start on this plan.</strong>
          </li>
        )}
      </ol>
      <p className="profile-note">
        {forecast.warnings.join(" ")} This plan gives recommendations. You control your equipment.
      </p>
      {(plan.unserved_essential_kwh > 0.000001 ||
        plan.unserved_nonessential_kwh > 0.000001) && (
        <p className="notice card" role="status">
          The plan estimates {(
            plan.unserved_essential_kwh + plan.unserved_nonessential_kwh
          ).toFixed(2)} kWh of household demand may go without power.
        </p>
      )}
      <details className="plan-disclosure">
        <summary>Energy timeline</summary>
        <EnergyTimeline
          plan={plan}
          demand={forecast.essential_kw.map(
            (kw, i) => kw + forecast.fixed_kw[i],
          )}
          peakSlots={forecast.peak_slots}
        />
      </details>
      <details className="plan-disclosure">
        <summary>Battery, grid prices and appliance power</summary>
        <dl className="review">
          {actions.map(([k, v]) => (
            <div key={k}>
              <dt>{k}</dt>
              <dd>{v}</dd>
            </div>
          ))}
          {plan.appliance_runs.map((a, i) => (
            <div key={i}>
              <dt>{a.name}</dt>
              <dd>
                {timeOf(a.start)}–{timeOf(a.end)} · {a.power_kw.toFixed(2)} kW
              </dd>
            </div>
          ))}
          {outages.map((t) => (
            <div key={t}>
              <dt>Stored energy before the {slotLabel(t)} outage</dt>
              <dd>{plan.battery_energy_kwh[t].toFixed(2)} kWh</dd>
            </div>
          ))}
        </dl>
      </details>
      <details className="plan-disclosure profile-table">
        <summary>Half-hour schedule</summary>
        <div role="region" tabIndex={0} aria-label="Daily schedule details">
          <table>
            <thead>
              <tr>
                {[
                  "Start",
                  "Grid",
                  "Tariff",
                  "Import kW",
                  "Charge kW",
                  "Discharge kW",
                  "Battery kWh",
                  "Appliance kW",
                ].map((k) => (
                  <th key={k}>{k}</th>
                ))}
              </tr>
            </thead>
            <tbody>
              {rows.map((r, t) => (
                <tr key={r.start}>
                  <th scope="row">{slotLabel(t)}</th>
                  <td>{r.grid_available ? "Available" : "Outage"}</td>
                  <td>
                    {forecast.peak_slots.includes(t) ? "Peak" : "Standard"}
                  </td>
                  <td>{r.grid_import_kw.toFixed(2)}</td>
                  <td>{r.battery_charge_kw.toFixed(2)}</td>
                  <td>{r.battery_discharge_kw.toFixed(2)}</td>
                  <td>{plan.battery_energy_kwh[t + 1].toFixed(2)}</td>
                  <td>{r.appliance_kw.toFixed(2)}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
