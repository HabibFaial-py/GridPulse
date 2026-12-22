"use client";

import Link from "next/link";
import { useState } from "react";
import {
  CartesianGrid,
  Line,
  LineChart,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from "recharts";
import { cloud, keys, putLocal, type Mode, type Saved } from "../lib/workspace";
import { openRecord, useWorkspace } from "../lib/use-workspace";
import { ForecastResult, RiskResult } from "./analysis-results";
import { Schedule } from "./schedule";

export function History({ mode }: { mode: Mode }) {
  const { state, error: loadingError, setState } = useWorkspace(mode);
  const [filter, setFilter] = useState({
    installation: "",
    start: "",
    end: "",
  });
  const [results, setResults] = useState<Saved[] | null>(null),
    [selected, setSelected] = useState<Saved | null>(null);
  const [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  const [confirm, setConfirm] = useState("");
  const list = (results ?? state?.history ?? []).filter(
    (r) =>
      (!filter.installation || r.installation_id === filter.installation) &&
      (!filter.start || r.analysis_date >= filter.start) &&
      (!filter.end || r.analysis_date <= filter.end),
  );
  const trend = [...list]
    .reverse()
    .map((r) => ({
      date: r.analysis_date,
      cost: r.summary_metrics.cost,
      reliability: +(100 * r.summary_metrics.reliability).toFixed(2),
    }));
  async function work(job: () => Promise<void>) {
    setBusy(true);
    setError("");
    try {
      await job();
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to update history.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function serverFilter() {
    if (mode !== "account") return;
    const params = new URLSearchParams();
    if (filter.installation) params.set("installation_id", filter.installation);
    if (filter.start) params.set("start", filter.start);
    if (filter.end) params.set("end", filter.end);
    setResults(await cloud<Saved[]>("analyses?" + params));
  }
  async function remove(id: string) {
    if (!state) return;
    if (mode === "account") await cloud("analyses/" + id, "DELETE");
    const history =
      id === "all" ? [] : state.history.filter((r) => r.id !== id);
    if (mode !== "account") {
      putLocal(keys.history, history);
      if (id === "all") localStorage.removeItem(keys.replan);
    }
    setState({ ...state, history });
    setResults((current) => current?.filter((r) => r.id !== id) ?? null);
    if (selected?.id === id || id === "all") setSelected(null);
    setConfirm("");
  }
  return (
    <section className="dashboard product">
      <h1>Plan history</h1>
      <p className="profile-meta">
        {mode === "account"
          ? "Revisit a saved plan or compare days"
          : "Device-local history · up to eight guest analyses"}{" "}
        · historical estimates and simulations
      </p>
      {(error || loadingError) && (
        <p className="card notice" role="alert">
          {error || loadingError}
        </p>
      )}
      {!state && !loadingError && <p role="status">Loading saved analyses…</p>}
      {state && (
        <>
          <form
            className="card toolbar"
            onSubmit={(e) => {
              e.preventDefault();
              void work(serverFilter);
            }}
          >
            {mode === "account" && (
              <label>
                Home
                <select
                  value={filter.installation}
                  onChange={(e) =>
                    setFilter({ ...filter, installation: e.target.value })
                  }
                >
                  <option value="">All homes</option>
                  {state.homes.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              From
              <input
                type="date"
                value={filter.start}
                max={filter.end || undefined}
                onChange={(e) =>
                  setFilter({ ...filter, start: e.target.value })
                }
              />
            </label>
            <label>
              To
              <input
                type="date"
                value={filter.end}
                min={filter.start || undefined}
                onChange={(e) => setFilter({ ...filter, end: e.target.value })}
              />
            </label>
            {mode === "account" && (
              <button className="secondary-action" disabled={busy}>
                Apply filters
              </button>
            )}
            {mode !== "account" && state.history.length > 0 && (
              <button
                type="button"
                className="secondary-action"
                onClick={() => setConfirm("all")}
              >
                Clear local history
              </button>
            )}
          </form>
          {list.length === 0 ? (
            <p className="card notice">
              No saved plans here yet.{" "}
              <Link className="text-action" href="/schedule">Make a plan</Link>.
            </p>
          ) : (
            <>
              {list.length > 1 && (
                <details className="plan-disclosure">
                  <summary>Compare estimated cost and backup reliability</summary>
                  <div className="chart-plot">
                    <ResponsiveContainer width="100%" height="100%">
                      <LineChart data={trend}>
                        <CartesianGrid vertical={false} />
                        <XAxis dataKey="date" fontSize={11} />
                        <YAxis yAxisId="cost" fontSize={11} />
                        <YAxis
                          yAxisId="service"
                          orientation="right"
                          domain={[0, 100]}
                          unit="%"
                          fontSize={11}
                        />
                        <Tooltip />
                        <Line
                          yAxisId="cost"
                          dataKey="cost"
                          name="Cost (PKR)"
                          stroke="var(--grid-ink)"
                          isAnimationActive={false}
                        />
                        <Line
                          yAxisId="service"
                          dataKey="reliability"
                          name="Reliability (%)"
                          stroke="var(--green)"
                          isAnimationActive={false}
                        />
                      </LineChart>
                    </ResponsiveContainer>
                  </div>
                </details>
              )}
              <div className="record-list">
                {list.map((r) => (
                  <article key={r.id} className="card toolbar">
                    <div>
                      <strong>{r.analysis_date}</strong>
                      <p className="profile-note">
                        {r.household?.name ??
                          state.homes.find((h) => h.id === r.installation_id)
                            ?.name ??
                          "Saved installation"}{" "}
                        · {r.summary_metrics.cost.toFixed(2)} PKR ·{" "}
                        {(r.summary_metrics.reliability * 100).toFixed(1)}%
                        essential service
                      </p>
                    </div>
                    <button
                      disabled={busy}
                      className="secondary-action"
                      onClick={() =>
                        work(async () => setSelected(await openRecord(r, mode)))
                      }
                    >
                      Open plan
                    </button>
                    <button
                      disabled={busy}
                      className="secondary-action"
                      onClick={() => setConfirm(r.id)}
                    >
                      Delete
                    </button>
                  </article>
                ))}
              </div>
            </>
          )}
        </>
      )}
      {confirm && (
        <div className="card notice">
          <p>
            {confirm === "all"
              ? "Delete all device-local analyses?"
              : "Delete this saved analysis?"}
          </p>
          <div className="link-row">
            <button
              className="primary-action"
              disabled={busy}
              onClick={() => work(() => remove(confirm))}
            >
              Confirm deletion
            </button>
            <button className="secondary-action" onClick={() => setConfirm("")}>
              Cancel
            </button>
          </div>
        </div>
      )}
      {selected?.result && (
        <div className="result-block">
          <h2>
            {selected.household?.name ?? "Saved installation"} ·{" "}
            {selected.analysis_date}
          </h2>
          <ForecastResult forecast={selected.result.forecast} />
          <RiskResult analysis={selected.result} />
          <Schedule analysis={selected.result} />
        </div>
      )}
    </section>
  );
}
