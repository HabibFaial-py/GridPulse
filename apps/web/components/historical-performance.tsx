"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  loadBenchmark,
  pkr,
  type HistoricalBenchmark,
} from "../lib/investment";
import { pct } from "./investment-results";

export function HistoricalPerformance() {
  const [data, setData] = useState<HistoricalBenchmark | null>(null);
  const [error, setError] = useState("");
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void loadBenchmark(controller.signal)
      .then(setData)
      .catch((cause: Error) => {
        if (!controller.signal.aborted) setError(cause.message);
      });
    return () => controller.abort();
  }, [attempt]);
  return (
    <div className="investment-page">
      <header className="investment-heading">
        <h1>Historical performance</h1>
        <p>
          See how the same Karachi household model performed under different
          operating strategies and weather inputs.
        </p>
        <Link className="text-action" href="/investment">
          Open Solar Investment Planner
        </Link>
      </header>
      {error && (
        <div role="alert" className="investment-alert">
          <p>{error}</p>
          <button
            type="button"
            className="secondary-action"
            onClick={() => {
              setError("");
              setAttempt(attempt + 1);
            }}
          >
            Retry benchmark
          </button>
        </div>
      )}
      {!data && !error && <p role="status">Loading computed benchmark…</p>}
      {data && (
        <div className="investment-benchmark">
          <section className="investment-panel">
            <h2>One year of Karachi weather</h2>
            <p>
              {data.annual.start} to {data.annual.end} ·{" "}
              {data.annual.days_per_strategy} days per strategy ·{" "}
              {data.annual.seconds} s offline.
            </p>
            <p>
              {data.annual.demand} {data.annual.essential_kw} kW of assumed
              essential load. {data.annual.outages}.
            </p>
            <p>
              Perfect-information retrospective. Daily MILP can see the full
              realized day. The solar-only and grid-only rows use different
              equipment. The remaining rows all use the 5 kWp, 8 kWh system.
            </p>
            <div className="investment-scroll">
              <table className="investment-table">
                <caption>Annual operating strategy results</caption>
                <thead>
                  <tr>
                    <th scope="col">Strategy</th>
                    <th scope="col">Grid energy expenditure</th>
                    <th scope="col">PV generation</th>
                    <th scope="col">PV self-consumption</th>
                    <th scope="col">Essential outage service</th>
                  </tr>
                </thead>
                <tbody>
                  {data.annual.results.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">
                        {row.label}
                        <small>
                          {row.equipment.solar_kw} kWp ·{" "}
                          {row.equipment.battery_kwh} kWh battery
                        </small>
                        {row.error && <small>{row.error}</small>}
                      </th>
                      <td>
                        {row.net_grid_cost == null
                          ? "—"
                          : pkr(row.net_grid_cost)}
                      </td>
                      <td>
                        {row.solar_kwh == null
                          ? "—"
                          : Math.round(row.solar_kwh).toLocaleString() + " kWh"}
                      </td>
                      <td>{pct(row.self_consumption)}</td>
                      <td>{pct(row.essential_coverage)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <p className="profile-note">
              Open-Meteo ERA5 reanalysis retrieved{" "}
              {data.annual.weather.retrieved_at.slice(0, 10)}. PV output is
              modeled. Tariffs and outages are assumed.
            </p>
            <a
              className="text-action"
              href="https://open-meteo.com/en/docs/historical-weather-api"
            >
              Open-Meteo archive documentation
            </a>
          </section>
          <section className="investment-panel">
            <h2>What 12 days approximate</h2>
            <p>
              Four weighted 3-day blocks approximate the full year. Block
              boundaries start at minimum battery charge. Errors below are for
              this household and weather year.
            </p>
            <div className="investment-scroll">
              <table className="investment-table">
                <caption>Representative result minus annual result</caption>
                <thead>
                  <tr>
                    <th scope="col">Strategy</th>
                    <th scope="col">Grid expenditure error</th>
                    <th scope="col">Solar generation error</th>
                    <th scope="col">Essential service change</th>
                  </tr>
                </thead>
                <tbody>
                  {data.approximation.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">{row.label}</th>
                      <td>
                        {row.cost_error_pct == null
                          ? "—"
                          : row.cost_error_pct.toFixed(1) + "%"}
                      </td>
                      <td>
                        {row.solar_error_pct == null
                          ? "—"
                          : row.solar_error_pct.toFixed(1) + "%"}
                      </td>
                      <td>
                        {row.essential_coverage_delta_points == null
                          ? "—"
                          : row.essential_coverage_delta_points.toFixed(2) +
                            " points"}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="investment-panel">
            <h2>Replay with archived forecasts</h2>
            <p>
              {data.forecast.start} to {data.forecast.end}. Karachi ERA5 and
              modeled demand supplied the realized conditions. Planning used
              individual ECMWF model runs with a 12-hour availability allowance
              after initialization. The window is too short to establish
              operational savings.
            </p>
            <div className="investment-scroll">
              <table className="investment-table">
                <caption>
                  Forecast replay energy expenditure and service
                </caption>
                <thead>
                  <tr>
                    <th scope="col">Strategy</th>
                    <th scope="col">Grid energy expenditure</th>
                    <th scope="col">Essential outage service</th>
                  </tr>
                </thead>
                <tbody>
                  {data.forecast.results.map((row) => (
                    <tr key={row.label}>
                      <th scope="row">
                        {row.label}
                        {row.error && <small>{row.error}</small>}
                      </th>
                      <td>
                        {row.net_grid_cost == null
                          ? "—"
                          : pkr(row.net_grid_cost)}
                      </td>
                      <td>{pct(row.essential_coverage)}</td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </section>
          <section className="investment-panel">
            <h2>Replay with measured demand</h2>
            <p>
              {data.measured_experiment.start} to {data.measured_experiment.end} ·{" "}
              {data.measured_experiment.days_per_strategy} days per strategy.{" "}
              {data.measured_experiment.demand}
            </p>
          </section>
        </div>
      )}
    </div>
  );
}
