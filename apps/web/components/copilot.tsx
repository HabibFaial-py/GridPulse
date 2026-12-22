"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import {
  runAnalysis,
  previewEmail,
  type EmailPreview,
} from "../lib/analysis-api";
import { openRecord, useWorkspace } from "../lib/use-workspace";
import {
  cloudRun,
  guestEntry,
  keys,
  putLocal,
  readLocal,
  type Mode,
  type Saved,
} from "../lib/workspace";

export function Copilot({ mode, days }: { mode: Mode; days: string[] }) {
  const { state, error: loadError } = useWorkspace(mode);
  const [selected, setSelected] = useState("");
  const [pending, setPending] = useState<number | null>(null);
  const [message, setMessage] = useState<EmailPreview | null>(null);
  const [error, setError] = useState("");
  const [recent, setRecent] = useState<Saved[]>([]);
  const locked = useRef(false);
  const house =
    state?.homes.find(
      (h) => h.id === (selected || state.preferences.default_installation_id),
    ) ?? state?.homes[0];

  const runs = [...recent, ...(state?.history ?? [])];
  function saved(offset: number) {
    return runs.find(
      (r) =>
        r.analysis_date === days[offset] &&
        (mode === "account"
          ? r.installation_id === house?.id
          : r.household?.name === house?.name),
    );
  }

  async function action(offset: number, record?: Saved, synthetic = false) {
    if (!house || locked.current) return;
    locked.current = true;
    setPending(offset);
    setError("");
    setMessage(null);
    try {
      let entry;
      if (record) entry = await openRecord(record, mode);
      else if (mode === "account" && house.id)
        entry = await cloudRun(
          house.id,
          offset,
          synthetic ? "synthetic" : undefined,
        );
      else {
        const input = {
          ...house.configuration,
          day_offset: offset,
          ...(synthetic
            ? { mode: "synthetic" as const, solar_multiplier: 1 }
            : {}),
        };
        const data = await runAnalysis(input, new AbortController().signal);
        entry = guestEntry({ ...house, configuration: input }, data);
        putLocal(
          keys.history,
          [entry, ...readLocal<Saved[]>(keys.history, [])].slice(0, 8),
        );
      }
      if (!entry.result) throw new Error("This analysis has no saved result.");
      if (!record) setRecent((prev) => [entry, ...prev]);
      setMessage(await previewEmail(entry.result, entry.created_at));
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The Copilot request failed.",
      );
    } finally {
      locked.current = false;
      setPending(null);
    }
  }
  return (
    <section className="dashboard product">
      <div className="copilot-heading">
        <h1>Daily Briefing</h1>
        <Link className="secondary-action" href="/energy-copilot">Ask AI Copilot</Link>
      </div>
      <p className="profile-meta">
        Preview your daily energy email. Each plan uses your saved midnight
        charge estimate.
      </p>
      {!state && !loadError && <p role="status">Loading household…</p>}
      {(loadError || error) && (
        <p className="card notice" role="alert">
          {loadError || error}
        </p>
      )}
      {state && !house && (
        <div className="card notice">
          <Link className="primary-action" href="/onboarding">
            Configure your household
          </Link>
        </div>
      )}
      {house && (
        <>
          <label className="inline-field">
            Household
            <select
              value={house.id}
              disabled={pending !== null}
              onChange={(e) => {
                setSelected(e.target.value);
                setMessage(null);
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
          <div className="chart-grid">
            {[0, 1].map((offset) => {
              const existing = saved(offset);
              return (
                <article key={offset} className="card chart-card">
                  <h2>{offset === 0 ? "Today" : "Tomorrow"}</h2>
                  <p className="profile-meta">{days[offset]} · Karachi time</p>
                  {existing ? (
                    <p>
                      {existing.summary_metrics.solar_kwh.toFixed(1)} kWh
                      estimated solar ·{" "}
                      {(100 * existing.summary_metrics.reliability).toFixed(1)}%
                      simulated essential service
                    </p>
                  ) : (
                    <p>Generate a plan for this day.</p>
                  )}
                  {existing && (
                    <p className="profile-note">
                      Latest analysis{" "}
                      {new Date(existing.created_at).toLocaleString("en-GB", {
                        timeZone: "Asia/Karachi",
                      })}{" "}
                      PKT
                    </p>
                  )}
                  <div className="link-row">
                    {existing && (
                      <button
                        className="secondary-action"
                        disabled={pending !== null}
                        onClick={() => action(offset, existing)}
                      >
                        Preview {offset ? "tomorrow" : "today"}
                      </button>
                    )}
                    <button
                      className="primary-action"
                      disabled={pending !== null}
                      onClick={() => action(offset)}
                    >
                      {pending === offset
                        ? "Preparing…"
                        : offset
                          ? "Plan tomorrow"
                          : "Plan today"}
                    </button>
                    {error && house.configuration.mode === "live" && (
                      <button
                        className="secondary-action"
                        disabled={pending !== null}
                        onClick={() => action(offset, undefined, true)}
                      >
                        Use a sample solar day
                      </button>
                    )}
                  </div>
                </article>
              );
            })}
          </div>
        </>
      )}
      {message && (
        <section className="card notice">
          <h2>Email preview</h2>
          <p className="profile-note">
            {mode === "account"
              ? "Automatic delivery is managed in notification settings."
              : "Guest preview · Sign in to receive email."}
          </p>
          <iframe
            title={message.subject}
            sandbox=""
            srcDoc={message.html}
            className="email-preview"
          />
          <details>
            <summary>Plain-text email</summary>
            <pre className="message-preview">{message.text}</pre>
          </details>
        </section>
      )}
      <p className="link-row">
        <Link href="/settings#email-notifications" className="secondary-action">
          Notification settings
        </Link>
      </p>
    </section>
  );
}
