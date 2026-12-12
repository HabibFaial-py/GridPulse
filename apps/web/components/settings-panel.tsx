"use client";

import Link from "next/link";
import { useState, type FormEvent } from "react";
import {
  cloud,
  keys,
  putLocal,
  type Household,
  type Mode,
  type Preferences,
} from "../lib/workspace";
import { useWorkspace } from "../lib/use-workspace";
import { Numbers } from "./household-fields";
import { NotificationSettings } from "./notification-settings";

export function SettingsPanel({ mode }: { mode: Mode }) {
  const { state, error } = useWorkspace(mode);
  return (
    <section className="dashboard product">
      <h1>{mode === "account" ? "Account settings" : "Device preferences"}</h1>
      <p className="profile-meta">
        {mode === "account"
          ? "Account preferences are stored in Supabase."
          : "Preferences are stored in this browser."}{" "}
        <Link href="/household">Edit your household</Link>
      </p>
      {error ? (
        <p role="alert">{error}</p>
      ) : state ? (
        <SettingsForm
          mode={mode}
          initial={state.preferences}
          homes={state.homes}
        />
      ) : (
        <p role="status">Loading preferences…</p>
      )}
      {state && (
        <NotificationSettings
          mode={mode}
          homes={state.homes}
          preferences={state.preferences}
        />
      )}
    </section>
  );
}

function SettingsForm({
  mode,
  initial,
  homes,
}: {
  mode: Mode;
  initial: Preferences;
  homes: Household[];
}) {
  const [value, setValue] = useState(initial),
    [message, setMessage] = useState(""),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  function field(values: Partial<Preferences>) {
    setValue({ ...value, ...values });
    setMessage("");
  }
  async function save(e: FormEvent) {
    e.preventDefault();
    setBusy(true);
    setMessage("");
    setError("");
    try {
      new Intl.DateTimeFormat("en", { timeZone: value.timezone });
      if (mode === "account") await cloud("preferences", "PUT", value);
      else putLocal(keys.prefs, value);
      setMessage("Preferences saved.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to save preferences.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <form className="card plan-form" onSubmit={save}>
      <fieldset disabled={busy}>
        <legend>Workspace defaults</legend>
        <div className="plan-inputs">
          {mode === "account" && (
            <label>
              Display name
              <input
                value={value.display_name}
                maxLength={80}
                onChange={(e) => field({ display_name: e.target.value })}
              />
            </label>
          )}
          {homes.length > 0 && (
            <label>
              Default household
              <select
                value={value.default_installation_id ?? ""}
                onChange={(e) =>
                  field({ default_installation_id: e.target.value || null })
                }
              >
                <option value="">First household</option>
                {homes.map((h) => (
                  <option key={h.id} value={h.id}>
                    {h.name}
                  </option>
                ))}
              </select>
            </label>
          )}
          <label>
            Preferred timezone
            <input
              required
              maxLength={64}
              value={value.timezone}
              onChange={(e) => field({ timezone: e.target.value })}
            />
          </label>
          <label>
            Default planning day
            <select
              value={value.day_offset}
              onChange={(e) => field({ day_offset: +e.target.value })}
            >
              <option value={0}>Today</option>
              <option value={1}>Tomorrow</option>
            </select>
          </label>
          <Numbers
            title="Default scenario count"
            value={value.scenario_count}
            min={1}
            max={2000}
            step={1}
            set={(scenario_count) => field({ scenario_count })}
          />
          <Numbers
            title="Default reliability target (%)"
            value={+(100 * value.target_reliability).toFixed(4)}
            max={100}
            set={(n) => field({ target_reliability: n / 100 })}
          />
        </div>
        <p className="profile-note">
          These analysis defaults apply to new installations. Schedules use
          Karachi time.
        </p>
        <button className="primary-action">
          {busy ? "Saving…" : "Save preferences"}
        </button>
        {message && <p role="status">{message}</p>}
        {error && <p role="alert">{error}</p>}
      </fieldset>
    </form>
  );
}
