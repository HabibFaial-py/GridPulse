"use client";

import Link from "next/link";
import { energy, money, percent, planDate, timeOf } from "../lib/energy-view";
import { useTwin } from "../lib/use-twin";
import { ForecastResult, RiskResult } from "./analysis-results";
import { DailyActions } from "./daily-actions";
import { DaySummary } from "./day-summary";
import { EnergyFlow } from "./energy-flow";
import { Schedule } from "./schedule";

export function Twin() {
  const { data, error, busy, load } = useTwin();
  const analysis = data?.analysis;
  const capacity = data?.system?.battery_kwh ?? null;
  return (
    <section className="dashboard product">
      <h1>Digital Twin</h1>
      <p className="profile-meta">
        See how a simulated Karachi household uses solar and battery power. Usage, power cuts and electricity rates are examples.
      </p>
      <div className="link-row">
        <Link href="/onboarding" className="primary-action">
          Create my energy plan
        </Link>
        <button
          className="secondary-action"
          disabled={busy}
          onClick={() => load(true)}
        >
          {busy
            ? "Loading reference plan…"
            : data?.automatic
              ? "Check for the latest update"
              : "Refresh analysis"}
        </button>
      </div>
      {error && (
        <p className="card notice" role="alert">
          {error}{" "}
          <Link className="text-action" href="/reference">Explore a sample day without weather</Link>
        </p>
      )}
      {busy && !data && (
        <p className="status-surface" role="status">
          Loading the forecast and optimizer result…
        </p>
      )}
      {data && analysis && (
        <>
          <p className="profile-note">
            {planDate(analysis.forecast.valid_from)} plan · Calculated{" "}
            {planDate(data.generated_at)} at {timeOf(data.generated_at)} Karachi
            time · {data.automatic ? "Scheduled updates" : "On-demand updates"}
          </p>
          {data.system && (
            <p className="profile-note">
              {data.system.solar_kw} kW solar · {data.system.inverter_kw} kW
              inverter · {energy(data.system.battery_kwh)} battery
            </p>
          )}
          {data.cache_status === "stale" && (
            <p className="notice card">
              Showing the last completed public plan while the next update is
              unavailable.
            </p>
          )}
          {analysis.forecast.status === "synthetic" && (
            <p className="notice card">
              Weather was unavailable for this plan. It uses a synthetic solar
              curve.
            </p>
          )}
          <p className="source-line">{energy(analysis.forecast.daily_kwh)} estimated solar · {analysis.forecast.status === "synthetic" ? "Sample solar day" : analysis.forecast.status === "live" ? "Weather at calculation time" : "Cached weather"}</p>
          <div className="today-layout">
            <DailyActions analysis={analysis} capacity={capacity} reference />
            <details><summary>Where the power goes</summary>
            <EnergyFlow
              key={data.generated_at}
              plan={analysis.plan}
              capacity={capacity}
              demand={analysis.forecast.essential_kw.map(
                (kw, i) => kw + analysis.forecast.fixed_kw[i],
              )}
            />
            </details>
          </div>
          <details><summary>Costs, backup and model details</summary>
          <DaySummary analysis={analysis} capacity={capacity} reference />
          <section className="compare-result">
            <h2>Optimized schedule and baseline</h2>
            <dl className="review">
              <div>
                <dt>Estimated optimized net grid cost</dt>
                <dd>{money(analysis.plan.net_grid_cost)}</dd>
              </div>
              {analysis.comparison.deterministic_baseline_cost !==
                undefined && (
                <div>
                  <dt>Estimated baseline net grid cost</dt>
                  <dd>
                    {money(analysis.comparison.deterministic_baseline_cost)}
                  </dd>
                </div>
              )}
              <div>
                <dt>Simulated essential-load coverage</dt>
                <dd>
                  {percent(analysis.baseline.reliability)} baseline ·{" "}
                  {percent(analysis.optimized.reliability)} optimized
                </dd>
              </div>
            </dl>
            <p className="profile-note">
              {analysis.comparison.deterministic_comparable
                ? "The cost comparison uses comparable deterministic service and terminal charge."
                : "The plans differ in service or terminal charge. Read the costs as separate estimates."}
            </p>
          </section>
          </details>
          <Schedule key={data.generated_at} analysis={analysis} reference />
          <details>
            <summary>
              Forecast, estimated demand and simulated outage risk
            </summary>
            <ForecastResult forecast={analysis.forecast} />
            <RiskResult analysis={analysis} />
          </details>
          {data.history.length > 0 && (
            <section className="card chart-card plan-results">
              <h2>Recent public plans</h2>
              <div
                className="profile-table"
                tabIndex={0}
                role="region"
                aria-label="Reference home history"
              >
                <table>
                  <thead>
                    <tr>
                      <th>Date</th>
                      <th>Forecast</th>
                      <th>Solar</th>
                      <th>Estimated net cost</th>
                      <th>Simulated coverage</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((row) => (
                      <tr key={row.generated_at}>
                        <th scope="row">{row.analysis_date}</th>
                        <td>{row.freshness}</td>
                        <td>{energy(row.summary.solar_kwh)}</td>
                        <td>{money(row.summary.cost)}</td>
                        <td>{percent(row.summary.reliability)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
          <div className="link-row">
            <Link className="text-action" href="/reference">
              Open the technical reference workbench
            </Link>
            <Link className="text-action" href="/what-if">
              Compare equipment scenarios
            </Link>
          </div>
        </>
      )}
    </section>
  );
}
