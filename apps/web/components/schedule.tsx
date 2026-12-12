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
}: {
  analysis: Analysis;
  reference?: boolean;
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
    <section className="plan-results">
      <h2>Daily checklist</h2>
      <p className="profile-meta">
        {forecast.valid_from.slice(0, 10)} · Karachi time · advisory plan
      </p>
      <ol className="action-list">
        {futureRuns.map((run) => (
          <li key={run.name + run.start}>
            <strong>Run {run.name.toLowerCase()}</strong>
            <span>
              {timeOf(run.start)}–{timeOf(run.end)}
            </span>
            <p>{run.power_kw.toFixed(2)} kW scheduled appliance power</p>
          </li>
        ))}
        {!futureRuns.length && (
          <li>
            <strong>No remaining appliance starts on this plan</strong>
            <p>The timeline still shows all modeled intervals for this date.</p>
          </li>
        )}
      </ol>
      <div className="plan-results">
        <EnergyTimeline
          plan={plan}
          demand={forecast.essential_kw.map(
            (kw, i) => kw + forecast.fixed_kw[i],
          )}
          peakSlots={forecast.peak_slots}
        />
      </div>
      <details className="card chart-card">
        <summary>Charging windows, tariffs and planned reserves</summary>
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
                {timeOf(a.start)}–{timeOf(a.end)}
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
      <p className="profile-note">
        {forecast.warnings.join(" ")} Day-ahead setpoints describe recommended
        actions. Hardware control remains manual.
      </p>
      {(plan.unserved_essential_kwh > 0.000001 ||
        plan.unserved_nonessential_kwh > 0.000001) && (
        <p className="notice card" role="status">
          Forecast supply leaves{" "}
          {(
            plan.unserved_essential_kwh + plan.unserved_nonessential_kwh
          ).toFixed(2)}{" "}
          kWh of fixed demand unserved.
        </p>
      )}
      <details className="card chart-card profile-table">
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
