"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { runAnalysis, type Analysis } from "../lib/analysis-api";
import {
  cloudRun,
  guestEntry,
  keys,
  putLocal,
  readLocal,
  type Mode,
  type Saved,
} from "../lib/workspace";
import { openRecord, useWorkspace } from "../lib/use-workspace";
import { ForecastResult, RiskResult } from "./analysis-results";
import { Schedule } from "./schedule";

type View = "dashboard" | "schedule" | "risk";

export function WorkspaceDashboard({
  mode,
  view,
  installation,
}: {
  mode: Mode;
  view: View;
  installation?: string;
}) {
  const { state, error: loadError } = useWorkspace(mode);
  const [selected, setSelected] = useState(installation ?? "");
  const [loaded, setLoaded] = useState<Saved | null>(null);
  const [day, setDay] = useState<number | null>(null);
  const [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const working = useRef(false);
  const home =
    state?.homes.find(
      (h) => h.id === (selected || state.preferences.default_installation_id),
    ) ?? state?.homes[0];
  const saved = state?.history.find(
    (r) => mode !== "account" || r.installation_id === home?.id,
  );
  useEffect(() => {
    let active = true;
    if (saved)
      openRecord(saved, mode).then(
        (r) => {
          if (active) setLoaded(r);
        },
        (e) => {
          if (active) setError(e.message);
        },
      );
    return () => {
      active = false;
    };
  }, [saved, mode]);
  const record =
    loaded && (mode !== "account" || loaded.installation_id === home?.id)
      ? loaded
      : null;
  const result = record?.result;
  const offset = day ?? home?.configuration.day_offset ?? 1;
  async function run(synthetic = false) {
    if (!home || working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      if (mode === "account" && home.id)
        setLoaded(
          await cloudRun(home.id, offset, synthetic ? "synthetic" : undefined),
        );
      else {
        const configuration = {
          ...home.configuration,
          day_offset: offset,
          ...(synthetic
            ? { mode: "synthetic" as const, solar_multiplier: 1 }
            : {}),
        };
        const analysis = await runAnalysis(
          configuration,
          new AbortController().signal,
        );
        const entry = guestEntry({ ...home, configuration }, analysis);
        setLoaded(entry);
        putLocal(
          keys.history,
          [entry, ...readLocal<Saved[]>(keys.history, [])].slice(0, 8),
        );
      }
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to calculate this plan.",
      );
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return (
    <section className="dashboard product">
      <p className="eyebrow">
        {mode === "account"
          ? "Account workspace"
          : "Guest workspace · device-local storage"}
      </p>
      <h1>
        {view === "dashboard"
          ? "Energy dashboard"
          : view === "schedule"
            ? "Energy schedule"
            : "Risk analysis"}
      </h1>
      {(loadError || error) && (
        <div role="alert" className="notice card">
          <p>{loadError || error}</p>
          {error &&
            home?.configuration.mode === "live" &&
            view === "dashboard" && (
              <button
                className="secondary-action"
                disabled={busy}
                onClick={() => run(true)}
              >
                Run with synthetic solar
              </button>
            )}
        </div>
      )}
      {!state && !loadError && (
        <p role="status" className="notice">
          Loading your workspace…
        </p>
      )}
      {state && !home && (
        <div className="card notice">
          <h2>Configure your first household</h2>
          <p>Add your equipment and tariff to produce a daily plan.</p>
          <Link href="/onboarding" className="primary-action">
            Start household setup
          </Link>
        </div>
      )}
      {home && (
        <>
          <div className="toolbar card">
            {state!.homes.length > 1 ? (
              <label>
                Installation
                <select
                  value={home.id}
                  disabled={busy}
                  onChange={(e) => {
                    setSelected(e.target.value);
                    setDay(null);
                    setError("");
                  }}
                >
                  {state!.homes.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </label>
            ) : (
              <strong>{home.name}</strong>
            )}
            {view === "dashboard" ? (
              <>
                <label>
                  Planning day
                  <select
                    value={offset}
                    disabled={busy}
                    onChange={(e) => setDay(+e.target.value)}
                  >
                    <option value="0">Today</option>
                    <option value="1">Tomorrow</option>
                    {[2, 3, 4, 5].map((n) => (
                      <option value={n} key={n}>
                        In {n} days
                      </option>
                    ))}
                  </select>
                </label>
                <button
                  className="primary-action"
                  disabled={busy}
                  onClick={() => run()}
                >
                  {busy ? "Calculating…" : "Run analysis"}
                </button>
                <Link className="secondary-action" href="/household">
                  Edit household
                </Link>
              </>
            ) : (
              <Link className="secondary-action" href="/dashboard">
                Open dashboard
              </Link>
            )}
          </div>
          {busy && (
            <p role="status" className="notice">
              Calculating solar, dispatch and outage risk…
            </p>
          )}
          {!result && !busy && (
            <p className="card notice">
              Run a household analysis from the dashboard to create a plan.
            </p>
          )}
          {result && (
            <>
              <p className="profile-meta">
                Selected analysis {record.analysis_date} · estimated from the
                saved configuration at the time of analysis.
              </p>
              {view === "dashboard" && (
                <>
                  <Overview analysis={result} />
                  <ForecastResult forecast={result.forecast} />
                  <RiskResult analysis={result} />
                  <Schedule analysis={result} />
                </>
              )}
              {view === "schedule" && <Schedule analysis={result} />}
              {view === "risk" && <RiskResult analysis={result} />}
            </>
          )}
        </>
      )}
    </section>
  );
}

export function Overview({ analysis: a }: { analysis: Analysis }) {
  const { plan, optimized, comparison } = a;
  const cards = [
    ["Grid import cost", plan.import_cost.toFixed(2) + " " + plan.currency],
    [
      "Estimated baseline cost difference",
      comparison.deterministic_comparable
        ? comparison.deterministic_cost_difference.toFixed(2) +
          " " +
          plan.currency
        : "Different service or ending charge",
    ],
    [
      "Expected peak-period import",
      optimized.peak_import_kwh.toFixed(2) + " kWh",
    ],
    [
      "Final planned battery energy",
      plan.battery_energy_kwh[48].toFixed(2) + " kWh",
    ],
  ];
  return (
    <dl className="metric-grid overview">
      {cards.map(([k, v]) => (
        <div className="card metric" key={k}>
          <dt>{k}</dt>
          <dd>{v}</dd>
        </div>
      ))}
    </dl>
  );
}
