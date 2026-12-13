"use client";

import {
  Area,
  CartesianGrid,
  ComposedChart,
  Line,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import type { Analysis, Forecast } from "../lib/analysis-api";
import { ProfileChart } from "./profile-chart";

const percent = (value: number) => (100 * value).toFixed(1) + "%";
const time = (stamp: string) =>
  new Intl.DateTimeFormat("en-GB", {
    timeZone: "Asia/Karachi",
    hour: "2-digit",
    minute: "2-digit",
  }).format(new Date(stamp));
const label = (slot: number) =>
  String(Math.floor(slot / 2)).padStart(2, "0") + (slot % 2 ? ":30" : ":00");

export function ForecastResult({ forecast: f }: { forecast: Forecast }) {
  const points = f.solar_kw.map((solar, i) => ({
    time: label(i),
    solar,
    demand: f.essential_kw[i] + f.fixed_kw[i],
  }));
  const weather = f.weather;
  return (
    <section className="plan-results">
      <h2>Solar and household forecast</h2>
      {f.demand?.source === "PRECON" && (
        <details>
          <summary>How we estimated household use</summary>
          <p>
            Typical demand peaks around{" "}
            {label(f.demand.kw.indexOf(f.demand.peak_kw))} at{" "}
            {f.demand.peak_kw.toFixed(2)} kW before shifting appliances.
          </p>
          <p>{f.demand.assumption}</p>
          <p className="profile-note">
            {f.demand.source} · {f.demand.version} ·{" "}
            {f.demand.model?.replaceAll("_", " ")} · Weather affects the solar
            forecast only.
          </p>
        </details>
      )}
      <p className="profile-meta">
        {f.valid_from.slice(0, 10)} · Asia/Karachi · {f.mode} input · {f.source}{" "}
        ({f.status})
        {f.retrieved_at && (
          <>
            {" "}
            · Retrieved {f.retrieved_at.slice(0, 10)} {time(f.retrieved_at)} PKT
            · {Math.floor((f.age_seconds ?? 0) / 60)} min old at request
          </>
        )}
      </p>
      <dl className="metric-grid">
        <div className="card metric">
          <dt>Daily solar estimate</dt>
          <dd>
            {f.daily_kwh.toFixed(2)} <span>kWh</span>
          </dd>
        </div>
        <div className="card metric">
          <dt>Peak half-hour{f.peak_start && " · " + time(f.peak_start)}</dt>
          <dd>
            {f.peak_kw.toFixed(2)} <span>kW</span>
          </dd>
        </div>
        {weather && (
          <>
            <div className="card metric">
              <dt>Air temperature range</dt>
              <dd>
                {Math.min(...weather.temperature_c).toFixed(0)}–
                {Math.max(...weather.temperature_c).toFixed(0)} <span>°C</span>
              </dd>
            </div>
            <div className="card metric">
              <dt>Mean cloud cover</dt>
              <dd>
                {(
                  weather.cloud_percent.reduce((a, b) => a + b, 0) / 48
                ).toFixed(0)}{" "}
                <span>%</span>
              </dd>
            </div>
          </>
        )}
      </dl>
      <div className="chart-grid">
        <ProfileChart
          title="Forecast solar power"
          description={f.source + " · half-hour AC power"}
          color="var(--peak)"
          series="solar"
          points={points}
        />
        <ProfileChart
          title="Estimated fixed demand"
          description="Essential and discretionary loads · excludes scheduled appliances"
          color="var(--ink)"
          series="demand"
          points={points}
        />
      </div>
      <p className="profile-note">
        {f.warnings.join(" ")} {f.assumptions}{" "}
        {weather && (
          <a href="https://open-meteo.com/" className="underline">
            Weather data by Open-Meteo
          </a>
        )}
      </p>
    </section>
  );
}

export function RiskResult({ analysis: a }: { analysis: Analysis }) {
  const opt = a.optimized,
    base = a.baseline,
    rec = a.recommendation;
  const points = opt.soc_percentiles[1].map((v, i) => ({
    time: label(i),
    median: +(100 * v).toFixed(2),
    range: [
      +(100 * opt.soc_percentiles[0][i]).toFixed(2),
      +(100 * opt.soc_percentiles[2][i]).toFixed(2),
    ],
  }));
  const rows = [
    [
      "Essential demand fully served",
      percent(base.reliability),
      percent(opt.reliability),
    ],
    ["Expected grid cost (PKR)", base.expected_cost, opt.expected_cost],
    [
      "Expected unserved energy (kWh)",
      base.expected_unserved_kwh,
      opt.expected_unserved_kwh,
    ],
    [
      "Battery throughput (kWh)",
      base.battery_throughput_kwh,
      opt.battery_throughput_kwh,
    ],
    ["Peak-period imports (kWh)", base.peak_import_kwh, opt.peak_import_kwh],
    ["Final stored energy (kWh)", base.terminal_kwh, opt.terminal_kwh],
    [
      "Missed appliance minutes",
      base.missed_appliance_minutes,
      opt.missed_appliance_minutes,
    ],
  ];
  return (
    <section className="plan-results">
      <h2>Outage risk analysis</h2>
      <p className="profile-meta">
        {a.risk_inputs.count} simulated days · Seed {a.risk_inputs.seed} ·
        Paired simulation {a.simulation_ms.toFixed(0)} ms
      </p>
      <dl className="metric-grid">
        {[
          ["Essential demand fully served", percent(opt.reliability)],
          [
            "Reserve shortfall probability",
            percent(opt.reserve_shortfall_probability),
          ],
          ["Minimum charge reached", percent(opt.minimum_soc_probability)],
          [
            "Expected unserved essential energy",
            opt.expected_essential_unserved_kwh.toFixed(3) + " kWh",
          ],
        ].map(([k, v]) => (
          <div className="metric card" key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <p className="profile-note">
        95% sampling interval for essential service{" "}
        {opt.sampling_interval.map(percent).join(" – ")}. This interval assumes
        the selected outage and forecast-error model.
      </p>
      <div className="chart-grid">
        <section className="card chart-card">
          <h3>Battery charge uncertainty</h3>
          <p className="profile-note">
            P10–P90 band and median across simulated days
          </p>
          <div className="chart-plot">
            <ResponsiveContainer width="100%" height="100%">
              <ComposedChart data={points} margin={{ right: 18 }}>
                <CartesianGrid vertical={false} />
                <XAxis
                  dataKey="time"
                  ticks={["00:00", "06:00", "12:00", "18:00", "24:00"]}
                  fontSize={11}
                />
                <YAxis domain={[0, 100]} unit="%" width={47} fontSize={11} />
                <Tooltip />
                <Area
                  dataKey="range"
                  name="P10–P90 (%)"
                  fill="var(--battery)"
                  stroke="none"
                  isAnimationActive={false}
                />
                <Line
                  dataKey="median"
                  name="Median (%)"
                  stroke="var(--green)"
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
          </div>
        </section>
        <section className="card chart-card">
          <h3>Operating strategies</h3>
          <div className="profile-table">
            <table>
              <thead>
                <tr>
                  <th>Daily outcome</th>
                  <th>Baseline</th>
                  <th>Optimized</th>
                </tr>
              </thead>
              <tbody>
                {rows.map(([k, b, o]) => (
                  <tr key={k}>
                    <th scope="row">{k}</th>
                    <td>{typeof b === "number" ? b.toFixed(2) : b}</td>
                    <td>{typeof o === "number" ? o.toFixed(2) : o}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      </div>
      <div className="card chart-card result-block">
        <h3>Variable grid cost</h3>
        <p>
          Simulated P10 / median / P90 · PKR{" "}
          {opt.cost_percentiles.map((n) => n.toFixed(2)).join(" / ")}
        </p>
        <p>
          Deterministic optimized cost · PKR {a.plan.net_grid_cost.toFixed(2)}.
          Baseline less optimized · PKR{" "}
          {a.comparison.deterministic_cost_difference.toFixed(2)}.
        </p>
        <p>
          Expected baseline less optimized · PKR{" "}
          {a.comparison.expected_cost_difference.toFixed(2)}.
        </p>
        {!a.comparison.deterministic_comparable && (
          <p>
            Deterministic service or ending charge differs between strategies.
          </p>
        )}
        {!a.comparison.stochastic_comparable && (
          <p>
            Simulated service or ending charge differs. The cost difference
            includes those outcomes.
          </p>
        )}
      </div>
      <section className="card chart-card result-block">
        <h3>Reserve recommendation</h3>
        <ul className="list-disc pl-5">
          {rec.messages.map((m) => (
            <li key={m}>{m}</li>
          ))}
        </ul>
        <p>
          Compared with the selected reserve · {rec.cost_delta.toFixed(2)} PKR
          expected cost change · {(rec.reliability_delta * 100).toFixed(1)}{" "}
          percentage points essential service change.
        </p>
        {a.candidate_failures.map((c) => (
          <p key={c.reserve_soc}>
            Reserve {percent(c.reserve_soc)} unavailable. {c.reason}
          </p>
        ))}
        <h3>Selected policy · planned appliance runs</h3>
        {a.plan.appliance_runs.map((r, i) => (
          <p key={i}>
            {r.name} · {time(r.start)}–{time(r.end)} PKT
          </p>
        ))}
      </section>
    </section>
  );
}
