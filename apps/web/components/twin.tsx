"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { twinSchema } from "../lib/workspace";
import { ForecastResult, RiskResult } from "./analysis-results";
import { Schedule } from "./schedule";
import { Overview } from "./workspace-dashboard";

export function Twin() {
  const [data, setData] = useState<z.infer<typeof twinSchema> | null>(null),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(true);
  const pending = useRef<AbortController | null>(null);
  const load = useCallback(async (refresh: boolean) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      const origin =
        process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";
      const response = await fetch(
        new URL("/api/v1/twin" + (refresh ? "?refresh=true" : ""), origin),
        {
          cache: "no-store",
          signal: AbortSignal.any([
            AbortSignal.timeout(110_000),
            controller.signal,
          ]),
        },
      );
      if (!response.ok)
        throw new Error("The Karachi Digital Twin is temporarily unavailable.");
      setData(twinSchema.parse(await response.json()));
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to load the Digital Twin.",
        );
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(() => load(false));
    return () => {
      const active = pending.current;
      pending.current = null;
      active?.abort();
    };
  }, [load]);
  return (
    <section className="dashboard product">
      <p className="eyebrow">Public simulation · Karachi, Pakistan</p>
      <h1>Karachi Digital Twin</h1>
      <p className="profile-meta">
        A simulated household with a 6 kW solar array, 5 kW inverter and 10 kWh
        battery. Household loads, tariffs and outage probabilities are
        illustrative.
      </p>
      <button
        className="secondary-action"
        disabled={busy}
        onClick={() => load(true)}
      >
        {busy
          ? "Loading analysis…"
          : data?.automatic
            ? "Check for latest update"
            : "Refresh reference analysis"}
      </button>
      {error && (
        <p className="card notice" role="alert">
          {error}
        </p>
      )}
      {data && (
        <>
          <p className="profile-note">
            Generated{" "}
            <time dateTime={data.generated_at}>
              {new Date(data.generated_at).toLocaleString("en-GB", {
                timeZone: "Asia/Karachi",
              })}{" "}
              PKT
            </time>{" "}
            · {data.cache_status} public result
            {data.automatic ? " · Scheduled hourly" : " · On-demand refresh"}
          </p>
          {data.cache_status === "stale" && (
            <p className="card notice">
              Showing the last available analysis for{" "}
              {data.analysis.forecast.valid_from.slice(0, 10)}.
            </p>
          )}
          {data.analysis.forecast.status === "synthetic" && (
            <p className="card notice">
              Weather was unavailable. This analysis uses the synthetic solar
              curve.
            </p>
          )}
          <Overview analysis={data.analysis} />
          <ForecastResult forecast={data.analysis.forecast} />
          <RiskResult analysis={data.analysis} />
          <Schedule analysis={data.analysis} />
          {data.history.length > 0 && (
            <section className="card chart-card plan-results">
              <h2>Recent simulated results</h2>
              <div
                className="profile-table"
                role="region"
                aria-label="Digital Twin history"
                tabIndex={0}
              >
                <table>
                  <thead>
                    <tr>
                      <th>Planning date</th>
                      <th>Generated (PKT)</th>
                      <th>Forecast</th>
                      <th>Solar (kWh)</th>
                      <th>Estimated cost (PKR)</th>
                      <th>Simulated reliability</th>
                    </tr>
                  </thead>
                  <tbody>
                    {data.history.map((row) => (
                      <tr key={row.generated_at}>
                        <th scope="row">{row.analysis_date}</th>
                        <td>
                          {new Date(row.generated_at).toLocaleString("en-GB", {
                            timeZone: "Asia/Karachi",
                          })}
                        </td>
                        <td>{row.freshness}</td>
                        <td>{row.summary.solar_kwh.toFixed(1)}</td>
                        <td>{row.summary.cost.toFixed(0)}</td>
                        <td>{(100 * row.summary.reliability).toFixed(1)}%</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </section>
          )}
        </>
      )}
    </section>
  );
}
