"use client";

import Link from "next/link";
import { useRef, useState, type FormEvent } from "react";
import { runAnalysis, type Analysis } from "../lib/analysis-api";
import { openRecord, useWorkspace } from "../lib/use-workspace";
import type { Household, Mode, Saved } from "../lib/workspace";
import { ForecastResult, RiskResult } from "./analysis-results";
import {
  HouseholdFields,
  formatWindows,
  parseWindows,
} from "./household-fields";
import { Schedule } from "./schedule";

export function Scenario({ mode }: { mode: Mode }) {
  const { state, error } = useWorkspace(mode);
  const [reference, setReference] = useState<Saved | null>(null);
  const [loading, setLoading] = useState(false),
    [warning, setWarning] = useState("");
  async function select(id: string) {
    if (loading) return;
    if (!id) {
      setReference(null);
      return;
    }
    setWarning("");
    setLoading(true);
    const entry = state?.history.find((r) => r.id === id);
    try {
      if (entry) setReference(await openRecord(entry, mode));
    } catch (cause) {
      setWarning(
        cause instanceof Error ? cause.message : "Unable to open this run.",
      );
    } finally {
      setLoading(false);
    }
  }
  const home =
    reference?.household ??
    state?.homes.find(
      (h) => h.id === state.preferences.default_installation_id,
    ) ??
    state?.homes[0];
  return (
    <section className="dashboard product">
      <h1>What-if simulator</h1>
      <p className="profile-meta">
        Explore a copy of a household configuration and compare it with a saved
        analysis.
      </p>
      {(error || warning) && <p role="alert">{error || warning}</p>}
      {state && !home && (
        <div className="card notice">
          Set up a household before simulating.{" "}
          <Link href="/onboarding">Start setup</Link>
        </div>
      )}
      {state && state.history.length > 0 && (
        <label className="inline-field">
          Reference analysis
          <select
            value={reference?.id ?? ""}
            disabled={loading}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">Choose a saved analysis</option>
            {state.history.map((r) => (
              <option value={r.id} key={r.id}>
                {r.analysis_date} · {new Date(r.created_at).toLocaleString()} ·{" "}
                {r.summary_metrics.cost.toFixed(2)} PKR
              </option>
            ))}
          </select>
        </label>
      )}
      {loading && <p role="status">Opening reference analysis…</p>}
      {home && (
        <ScenarioForm
          key={reference?.id ?? home.id}
          home={home}
          reference={reference?.result}
        />
      )}
    </section>
  );
}

function ScenarioForm({
  home,
  reference,
}: {
  home: Household;
  reference?: Analysis;
}) {
  const [draft, setDraft] = useState(home),
    [result, setResult] = useState<Analysis | null>(null);
  const [peak, setPeak] = useState(
    formatWindows(home.configuration.tariff.peak_slots),
  );
  const [outages, setOutages] = useState(
    formatWindows(home.configuration.scheduled_outage_slots),
  );
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const working = useRef(false);
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      const c = draft.configuration;
      setResult(
        await runAnalysis(
          {
            ...c,
            tariff: {
              ...c.tariff,
              peak_slots: c.tariff.mode === "flat" ? [] : parseWindows(peak),
            },
            scheduled_outage_slots: parseWindows(outages),
          },
          new AbortController().signal,
        ),
      );
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : "Simulation failed.");
    } finally {
      setBusy(false);
      working.current = false;
    }
  }
  return (
    <>
      <form className="card plan-form" onSubmit={submit}>
        <fieldset disabled={busy}>
          <legend>{draft.name}</legend>
          <label>
            Planning day
            <select
              value={draft.configuration.day_offset}
              onChange={(e) =>
                setDraft({
                  ...draft,
                  configuration: {
                    ...draft.configuration,
                    day_offset: +e.target.value,
                  },
                })
              }
            >
              <option value={0}>Today</option>
              <option value={1}>Tomorrow</option>
              {[2, 3, 4, 5].map((d) => (
                <option key={d} value={d}>
                  In {d} days
                </option>
              ))}
            </select>
          </label>
          {[
            ["Solar source and demand", 0],
            ["Battery", 2],
            ["Tariff, outages and uncertainty", 4],
          ].map(([name, i]) => (
            <details key={name} open={i === 0}>
              <summary>{name}</summary>
              <HouseholdFields
                step={Number(i)}
                household={draft}
                set={setDraft}
                peak={peak}
                setPeak={setPeak}
                outages={outages}
                setOutages={setOutages}
                scenario
              />
            </details>
          ))}
          <button className="primary-action">
            {busy ? "Simulating…" : "Run simulation"}
          </button>
        </fieldset>
      </form>
      {error && (
        <p className="card notice" role="alert">
          {error}
        </p>
      )}
      {result && (
        <>
          {reference && (
            <CompareScenario reference={reference} result={result} />
          )}
          <ForecastResult forecast={result.forecast} />
          <RiskResult analysis={result} />
          <Schedule analysis={result} />
        </>
      )}
    </>
  );
}

function CompareScenario({
  reference: r,
  result: a,
}: {
  reference: Analysis;
  result: Analysis;
}) {
  const delta = (v: number) =>
    new Intl.NumberFormat("en", {
      signDisplay: "exceptZero",
      maximumFractionDigits: 2,
    }).format(v);
  const rows = [
    [
      "Expected cost change",
      delta(a.optimized.expected_cost - r.optimized.expected_cost) + " PKR",
    ],
    [
      "Essential reliability change",
      delta(100 * (a.optimized.reliability - r.optimized.reliability)) +
        " percentage points",
    ],
    [
      "Peak-period import change",
      delta(a.optimized.peak_import_kwh - r.optimized.peak_import_kwh) + " kWh",
    ],
    [
      "Expected terminal energy change",
      delta(a.optimized.terminal_kwh - r.optimized.terminal_kwh) + " kWh",
    ],
    [
      "Battery throughput change",
      delta(
        a.optimized.battery_throughput_kwh - r.optimized.battery_throughput_kwh,
      ) + " kWh",
    ],
  ];
  return (
    <section className="plan-results card chart-card">
      <h2>Change from reference analysis</h2>
      <p className="profile-meta">
        Reference {r.forecast.valid_from.slice(0, 10)} · scenario{" "}
        {a.forecast.valid_from.slice(0, 10)}. Cost changes include differences
        in service, tariff and ending charge.
      </p>
      <dl className="review">
        {rows.map(([k, v]) => (
          <div key={k}>
            <dt>{k}</dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <h3>Appliance scheduling</h3>
      <ul>
        {a.plan.appliance_runs.map((run, i) => {
          const prior = r.plan.appliance_runs[i];
          return (
            <li key={i}>
              {run.name} · {prior ? prior.start.slice(11, 16) + " → " : ""}
              {run.start.slice(11, 16)} PKT
            </li>
          );
        })}
      </ul>
    </section>
  );
}
