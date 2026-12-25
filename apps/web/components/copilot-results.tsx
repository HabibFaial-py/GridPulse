import Link from "next/link";
import { useState } from "react";

type Forecast = {
  source: string;
  status: string;
  valid_from: string;
  valid_until: string;
  retrieved_at: string | null;
};
type System = {
  capacity_kwh: number;
  charge_pct: number;
  inverter_kw: number;
  solar_kwp?: number;
};
type Source = {
  forecasts: Forecast[];
  assumptions: string[];
  solar_factor: number;
};
export type Calculation = Source &
  System & {
    starts_at: string;
    ends_at?: string;
    runtime_h?: number;
    requested_h?: number;
    full_service_pct?: number;
    essential_kwh?: number;
    extra_kw?: number;
    solar_kwh?: number;
    unmet_kwh: number;
    cost_pkr?: number;
    import_kwh?: number;
    battery_kwh?: number[];
    version?: string;
    demand_source?: string;
    runs?: { name: string; start: string; end: string; power_kw: number }[];
    minimum_pct: number;
    discharge_kw: number;
    completed?: number[];
    grid?: string;
    applied_slots?: number;
  };
type Demand = {
  date: string;
  source: string;
  version?: string;
  daily_kwh: number;
  kw: number[];
  assumption: string;
  lower_kw?: number[];
  upper_kw?: number[];
};
export type ResponseData = {
  id: string;
  answer: string;
  language: string;
  progress: string[];
  generated_at: string;
  expires_at: string;
  reference: boolean;
  provider: "gemini" | "local";
  results: {
    get_investment_benchmark?: {
      start: string;
      end: string;
      strategies: { strategy: string; grid_cost_pkr: number; essential_coverage: number | null }[];
    };
    get_household?: System;
    get_weather_forecast?: Source & {
      solar_kwh: number;
      high_c: number;
      cloud_pct: number;
      solar_kw: number[];
    };
    predict_household_demand?: { demand: Demand };
    optimize_energy_plan?: Calculation;
    replan_energy?: Calculation;
    simulate_outage?: Calculation;
    compare_scenarios?: {
      metric: "cost_pkr" | "unmet_kwh";
      options: (Calculation & { label: string; difference: number })[];
    };
    get_analysis_history?: {
      history: {
        day: string;
        solar_kwh: number;
        cost: number;
        reliability: number;
      }[];
    };
    propose_plan?: {
      original_kwh: number;
      can_update: boolean;
      result: "optimize_energy_plan" | "replan_energy";
    };
  };
};

const n = (value: number) => Number(value.toFixed(2)).toLocaleString("en");
const time = (s: string) => s.slice(11, 16);
const stamp = (s: string) => s.slice(0, 10) + " · " + time(s);

function Profile({
  series,
  title,
  unit,
  start = "00:00",
  demand,
}: {
  series: number[];
  title: string;
  unit: string;
  start?: string;
  demand?: Demand;
}) {
  const [index, setIndex] = useState(series.indexOf(Math.max(...series)));
  const maximum = Math.max(...series, 0.01);
  const minutes =
    Number(start.slice(0, 2)) * 60 + Number(start.slice(3, 5)) + index * 30;
  const label =
    String(Math.floor(minutes / 60)).padStart(2, "0") +
    ":" +
    (minutes % 60 ? "30" : "00");
  return (
    <figure className="agent-profile">
      <figcaption>
        {title}{" "}
        <strong>
          {label} · {n(series[index])} {unit}
        </strong>
      </figcaption>
      <div aria-hidden="true">
        {series.map((value, i) => (
          <i
            key={i}
            style={{
              height: Math.max(1, (value / maximum) * 100) + "%",
              background: i === index ? "var(--ink)" : undefined,
            }}
          />
        ))}
      </div>
      <input
        type="range"
        min="0"
        max={series.length - 1}
        value={index}
        aria-label={title + " time"}
        aria-valuetext={label + " " + n(series[index]) + " " + unit}
        onChange={(e) => setIndex(Number(e.target.value))}
      />
      {demand?.lower_kw && demand.upper_kw && (
        <p>
          Historical residual range at {label} · {n(demand.lower_kw[index])}–
          {n(demand.upper_kw[index])} kW
        </p>
      )}
    </figure>
  );
}

function Evidence({ row }: { row: Source }) {
  return (
    <>
      {row.forecasts.map((f) => (
        <p className="agent-note" key={f.valid_from}>
          {f.valid_from.slice(0, 10)} · {f.source}{" "}
          {f.status !== "synthetic" && <strong>· {f.status}</strong>}
          {f.retrieved_at && " · retrieved " + stamp(f.retrieved_at) + " UTC"}
          {row.solar_factor !== 1 &&
            " · solar scaled to " + n(row.solar_factor * 100) + "%"}
        </p>
      ))}
      <details>
        <summary>Assumptions and limits</summary>
        {row.assumptions.map((a) => (
          <p key={a}>{a}</p>
        ))}
      </details>
    </>
  );
}

export function CalculationView({ row }: { row: Calculation }) {
  return (
    <section className="agent-calc">
      {row.runtime_h !== undefined ? (
        <>
          <p>
            {stamp(row.starts_at)}–{row.ends_at && time(row.ends_at)} PKT ·{" "}
            {row.requested_h} h outage
          </p>
          <div className="agent-facts">
            <strong>{row.runtime_h} h covered</strong>
            <strong>{n(row.unmet_kwh)} kWh unmet</strong>
          </div>
          <p>Full service in {row.full_service_pct} of 100 simulations</p>
          <p>
            Essentials {n(row.essential_kwh!)} kWh · Extra load{" "}
            {n(row.extra_kw!)} kW · Solar available {n(row.solar_kwh!)} kWh
          </p>
        </>
      ) : (
        <>
          <p>
            From {stamp(row.starts_at)} PKT · {row.version || row.demand_source}{" "}
            demand
          </p>
          {row.completed && (
            <p>
              {row.completed.length} completed · Grid{" "}
              {row.grid?.replaceAll("_", " ")}{" "}
              {row.applied_slots ? "for " + row.applied_slots / 2 + " h" : ""}
            </p>
          )}
          {row.runs?.map((run, i) => (
            <div key={i} className="agent-run">
              <strong>{run.name}</strong>
              <span>
                {time(run.start)}–{time(run.end)} · {n(run.power_kw)} kW
              </span>
            </div>
          ))}
          <div className="agent-facts">
            <strong>PKR {n(row.cost_pkr!)} grid cost</strong>
            <span>{n(row.import_kwh!)} kWh imported</span>
          </div>
          <p>Unverified tariff · {n(row.unmet_kwh)} kWh unmet</p>
          {row.battery_kwh && (
            <Profile
              series={row.battery_kwh}
              title="Stored energy"
              unit="kWh"
              start={time(row.starts_at)}
            />
          )}
        </>
      )}
      <p>
        {row.capacity_kwh} kWh battery · {n(row.charge_pct)}% at start ·{" "}
        {n(row.minimum_pct)}% floor · {row.discharge_kw} kW discharge limit ·{" "}
        {row.inverter_kw} kW inverter
      </p>
      <Evidence row={row} />
    </section>
  );
}

export function Results({ data }: { data: ResponseData }) {
  const [pick, setPick] = useState(0);
  const r = data.results;
  const weather = r.get_weather_forecast,
    d = r.predict_household_demand?.demand,
    h = r.get_household,
    c = r.compare_scenarios;
  const row = r.optimize_energy_plan || r.replan_energy;
  const previous = r.get_analysis_history?.history;
  const benchmark = r.get_investment_benchmark;
  return (
    <>
      <p className="agent-note">
        {data.progress.join(" · ")} · {time(data.generated_at)} PKT
      </p>
      <h2
        dir="auto"
        lang={
          data.language === "ur"
            ? "ur"
            : data.language === "roman"
              ? "ur-Latn"
              : "en"
        }
      >
        {data.answer}
      </h2>
      {benchmark && <section>
        <p>{benchmark.start} to {benchmark.end} · retrospective estimate for the reference system.</p>
        <ul>{benchmark.strategies.map((entry) => <li key={entry.strategy}>
          {entry.strategy} · PKR {n(entry.grid_cost_pkr)} · {entry.essential_coverage == null ? "No modeled outage" : n(entry.essential_coverage * 100) + "% essential energy served"}
        </li>)}</ul>
        <Link href="/historical-performance">See benchmark assumptions</Link>
      </section>}
      {h && (
        <p>
          {h.capacity_kwh} kWh battery at {n(h.charge_pct)}% at midnight ·{" "}
          {h.solar_kwp} kWp solar · {h.inverter_kw} kW inverter
        </p>
      )}
      {weather && (
        <section>
          <strong>
            {n(weather.solar_kwh)} kWh solar · {n(weather.cloud_pct)}% mean
            cloud cover · {n(weather.high_c)} °C high
          </strong>
          <Profile title="Solar power" series={weather.solar_kw} unit="kW" />
          <Evidence row={weather} />
        </section>
      )}
      {d && (
        <section>
          <strong>
            {n(d.daily_kwh)} kWh estimated use · {d.date} ·{" "}
            {d.version || d.source}
          </strong>
          <Profile title="Demand" series={d.kw} unit="kW" demand={d} />
          <p>{d.assumption}</p>
        </section>
      )}
      {c && (
        <>
          <div className="agent-compare">
            <p>
              {c.metric === "cost_pkr"
                ? "Grid cost (PKR)"
                : "Unmet demand (kWh)"}{" "}
              · Change from first option
            </p>
            {c.options.map((option, i) => {
              const metric = option[c.metric]!;
              const max = Math.max(
                ...c.options.map((o) => Math.abs(o[c.metric]!)),
                0.001,
              );
              return (
                <button
                  key={option.label}
                  aria-pressed={i === pick}
                  onClick={() => setPick(i)}
                >
                  <span>{option.label}</span>
                  <span>
                    <i
                      style={{ width: (Math.abs(metric) / max) * 100 + "%" }}
                    />
                  </span>
                  <span>
                    {n(metric)}{" "}
                    {i > 0 &&
                      " (" +
                        (option.difference > 0 ? "+" : "") +
                        n(option.difference) +
                        ")"}
                  </span>
                </button>
              );
            })}
          </div>
          <CalculationView key={pick} row={c.options[pick]} />
        </>
      )}
      {row && <CalculationView row={row} />}
      {r.simulate_outage && !c && <CalculationView row={r.simulate_outage} />}
      {previous &&
        (previous.length ? (
          previous.map((p, i) => (
            <p key={i}>
              {p.day} · PKR {n(p.cost)} modeled cost · {n(p.solar_kwh)} kWh
              solar · {n(p.reliability * 100)}% simulated essential reliability
            </p>
          ))
        ) : (
          <p>No saved analyses for this home.</p>
        ))}
    </>
  );
}
