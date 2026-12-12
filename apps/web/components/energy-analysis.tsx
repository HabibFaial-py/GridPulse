"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  fetchForecast,
  runAnalysis,
  type Analysis,
  type Forecast,
} from "../lib/analysis-api";
import { ForecastResult, RiskResult } from "./analysis-results";

function Numeric({
  name,
  title,
  value,
  min = 0,
  max,
  step = "any",
  optional = false,
}: {
  name: string;
  title: string;
  value?: number;
  min?: number;
  max: number;
  step?: number | string;
  optional?: boolean;
}) {
  return (
    <label>
      {title}
      <input
        type="number"
        name={name}
        defaultValue={value}
        min={min}
        max={max}
        step={step}
        required={!optional}
        placeholder={optional ? "Preset default" : undefined}
      />
    </label>
  );
}

function outageSlots(value: string) {
  const slots = new Set<number>();
  function boundary(text: string) {
    if (!/^(?:[01]\d|2[0-3]):(?:00|30)$|^24:00$/.test(text))
      throw new Error(
        "Use half-hour outage boundaries, for example 11:00-12:00.",
      );
    const [h, m] = text.split(":").map(Number);
    return 2 * h + m / 30;
  }
  for (const window of value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const parts = window.split("-").map((s) => s.trim());
    if (parts.length !== 2)
      throw new Error("Separate outage windows with commas.");
    const a = boundary(parts[0]),
      b = boundary(parts[1]);
    if (b <= a) throw new Error("Each outage must end later on the same day.");
    for (let t = a; t < b; t++) slots.add(t);
  }
  return Array.from(slots);
}

export function EnergyAnalysis() {
  const [mode, setMode] = useState("live"),
    [custom, setCustom] = useState(false);
  const [forecast, setForecast] = useState<Forecast | null>(null),
    [analysis, setAnalysis] = useState<Analysis | null>(null);
  const [busy, setBusy] = useState(""),
    [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  useEffect(() => () => pending.current?.abort(), []);
  function clear() {
    setForecast(null);
    setAnalysis(null);
    setError("");
  }
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (pending.current) return;
    const form = new FormData(e.currentTarget);
    const action =
      ((e.nativeEvent as SubmitEvent).submitter as HTMLButtonElement | null)
        ?.value || "analysis";
    const n = (k: string) => Number(form.get(k));
    const controller = new AbortController();
    pending.current = controller;
    clear();
    setBusy(action);
    try {
      const devices = Object.fromEntries(
        ["continuous_kw", "fridge_kw", "lighting_kw", "fans_kw", "ac_kw"].map(
          (k) => [k, form.get(k) ? n(k) : null],
        ),
      );
      const body = {
        mode,
        adjusted_base: form.get("base") || "live",
        solar_multiplier: mode === "adjusted" ? n("solar_multiplier") : 1,
        day_offset: n("day"),
        latitude: n("lat"),
        longitude: n("lon"),
        refresh: action === "forecast",
        midnight_soc: n("initial") / 100,
        scheduled_outage_slots: outageSlots(String(form.get("outages"))),
        policy: {
          reserve_soc: n("reserve") / 100,
          terminal_soc: n("terminal") / 100,
          grid_limit_kw: n("grid"),
          allow_export: form.has("export"),
          export_price_per_kwh: n("credit"),
          allow_grid_charging: form.has("charge"),
        },
        load: {
          preset: form.get("preset"),
          ...devices,
          other_essential_kw: n("other_essential_kw"),
          day_factor: n("day_factor"),
          night_factor: n("night_factor"),
          appliances: custom
            ? ["Washer", "Pump"]
                .filter((k) => form.has(k))
                .map((k) => ({
                  name: k,
                  power_kw: n(k + "Power"),
                  slots: n(k + "Slots"),
                  first_slot: n(k + "Start"),
                  end_slot: n(k + "End"),
                }))
            : null,
        },
        risk: {
          count: n("count"),
          seed: n("seed"),
          outage_probability: n("prob") / 100,
          duration_hours: n("duration"),
          solar_uncertainty: n("solar_error") / 100,
          demand_uncertainty: n("load_error") / 100,
          target_reliability: n("target") / 100,
        },
      };
      if (action === "forecast")
        setForecast(await fetchForecast(body, controller.signal));
      else {
        const result = await runAnalysis(body, controller.signal);
        setAnalysis(result);
        setForecast(result.forecast);
      }
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(cause instanceof Error ? cause.message : "Request failed.");
    } finally {
      pending.current = null;
      if (!controller.signal.aborted) setBusy("");
    }
  }
  return (
    <section className="dashboard intelligence">
      <p className="eyebrow">Karachi · day-ahead planning</p>
      <h1>Energy outlook</h1>
      <p className="profile-meta">
        Estimate solar production and compare household strategies under
        uncertain outages.
      </p>
      <form className="card plan-form" onSubmit={submit} onChange={clear}>
        <fieldset disabled={!!busy}>
          <legend className="sr-only">Forecast and simulation settings</legend>
          <div className="plan-inputs">
            <label>
              Planning day
              <select name="day" defaultValue="1">
                <option value="0">Today · full day</option>
                <option value="1">Tomorrow</option>
                {[2, 3, 4, 5].map((d) => (
                  <option key={d} value={d}>
                    In {d} days
                  </option>
                ))}
              </select>
            </label>
            <label>
              Solar input
              <select
                name="mode"
                value={mode}
                onChange={(e) => setMode(e.target.value)}
              >
                <option value="live">Live weather forecast</option>
                <option value="synthetic">Synthetic reference</option>
                <option value="adjusted">User-adjusted scenario</option>
              </select>
            </label>
            <label>
              Consumption preset
              <select name="preset" defaultValue="medium">
                <option value="small">Small household</option>
                <option value="medium">Medium household</option>
                <option value="high">High consumption</option>
              </select>
            </label>
            {mode === "adjusted" && (
              <>
                <label>
                  Scenario source
                  <select name="base">
                    <option value="live">Live weather</option>
                    <option value="synthetic">Synthetic reference</option>
                  </select>
                </label>
                <Numeric
                  name="solar_multiplier"
                  title="Solar multiplier"
                  max={3}
                  value={1}
                />
              </>
            )}
          </div>
          <details>
            <summary>Location, loads and flexible appliances</summary>
            <div className="plan-inputs">
              <Numeric
                name="lat"
                title="Latitude (degrees)"
                min={-89}
                max={89}
                value={24.8607}
              />
              <Numeric
                name="lon"
                title="Longitude (degrees)"
                min={-180}
                max={180}
                value={67.0011}
              />
              {[
                ["continuous_kw", "Continuous essential"],
                ["fridge_kw", "Refrigerator running"],
                ["lighting_kw", "Lighting"],
                ["fans_kw", "Fans"],
                ["ac_kw", "Air conditioning"],
              ].map(([k, title]) => (
                <Numeric
                  key={k}
                  name={k}
                  title={title + " power (kW)"}
                  max={15}
                  optional
                />
              ))}
              <Numeric
                name="other_essential_kw"
                title="Other continuous essential appliances (kW)"
                value={0}
                max={15}
              />
              <Numeric
                name="day_factor"
                title="Daytime fixed-load multiplier"
                value={1}
                max={3}
              />
              <Numeric
                name="night_factor"
                title="Nighttime fixed-load multiplier"
                value={1}
                max={3}
              />
            </div>
            <label>
              <input
                type="checkbox"
                checked={custom}
                onChange={(e) => setCustom(e.target.checked)}
              />{" "}
              Customize flexible appliances
            </label>
            {custom &&
              ["Washer", "Pump"].map((k, i) => (
                <div key={k}>
                  <label>
                    <input type="checkbox" name={k} defaultChecked /> Schedule{" "}
                    {k.toLowerCase()}
                  </label>
                  <div className="plan-inputs">
                    <Numeric
                      name={k + "Power"}
                      title="Running power (kW)"
                      min={0.01}
                      max={15}
                      value={i ? 0.75 : 0.55}
                    />
                    <Numeric
                      name={k + "Slots"}
                      title="Runtime (half-hours)"
                      min={1}
                      max={48}
                      step={1}
                      value={i ? 1 : 2}
                    />
                    <Numeric
                      name={k + "Start"}
                      title="First slot (0 = midnight)"
                      max={47}
                      step={1}
                      value={i ? 12 : 18}
                    />
                    <Numeric
                      name={k + "End"}
                      title="End boundary (48 = midnight)"
                      min={1}
                      max={48}
                      step={1}
                      value={32}
                    />
                  </div>
                </div>
              ))}
          </details>
          <details>
            <summary>Battery and grid policy</summary>
            <div className="plan-inputs">
              <Numeric
                name="initial"
                title="Charge at start of day (%)"
                min={20}
                max={100}
                value={60}
              />
              <Numeric
                name="terminal"
                title="Minimum final charge (%)"
                min={20}
                max={100}
                value={60}
              />
              <Numeric
                name="reserve"
                title="Preferred reserve (%)"
                min={20}
                max={100}
                value={40}
              />
              <Numeric
                name="grid"
                title="Grid connection (kW)"
                max={100}
                value={5}
              />
              <Numeric
                name="credit"
                title="Illustrative export credit (PKR/kWh)"
                max={1000}
                value={0}
              />
            </div>
            <div className="plan-options">
              <label>
                <input type="checkbox" name="charge" /> Allow grid charging
              </label>
              <label>
                <input type="checkbox" name="export" /> Allow solar export
              </label>
            </div>
          </details>
          <details>
            <summary>Outage and uncertainty assumptions</summary>
            <p className="profile-note">
              Illustrative scenario assumptions for this location. Scheduled
              outages apply in every simulation.
            </p>
            <label>
              Scheduled outages in Karachi time
              <input
                name="outages"
                type="text"
                defaultValue="11:00-12:00, 19:00-20:00"
              />
            </label>
            <div className="plan-inputs">
              <Numeric
                name="prob"
                title="Unexpected outage probability for the selected day (%)"
                max={100}
                value={35}
              />
              <Numeric
                name="duration"
                title="Mean outage duration (hours)"
                min={0.5}
                max={24}
                value={2}
              />
              <Numeric
                name="solar_error"
                title="Solar uncertainty (%)"
                max={100}
                value={20}
              />
              <Numeric
                name="load_error"
                title="Demand uncertainty (%)"
                max={100}
                value={15}
              />
              <Numeric
                name="target"
                title="Essential-service target (%)"
                max={100}
                value={98}
              />
              <Numeric
                name="count"
                title="Scenarios"
                min={1}
                max={2000}
                step={1}
                value={500}
              />
              <Numeric
                name="seed"
                title="Random seed"
                max={4294967295}
                step={1}
                value={42}
              />
            </div>
          </details>
          <div className="plan-options">
            <button type="submit" value="analysis" className="primary-action">
              Run analysis
            </button>
            <button type="submit" value="forecast" className="secondary-action">
              Refresh forecast
            </button>
          </div>
        </fieldset>
      </form>
      {busy && (
        <p role="status" className="notice card">
          {busy === "analysis"
            ? "Calculating dispatch, outage risk and reserve alternatives…"
            : "Retrieving the selected forecast…"}
        </p>
      )}
      {error && (
        <div role="alert" className="notice card">
          {error}
          {mode !== "synthetic" && (
            <button
              className="secondary-action"
              onClick={() => {
                clear();
                setMode("synthetic");
              }}
            >
              Select synthetic reference
            </button>
          )}
        </div>
      )}
      {forecast && <ForecastResult forecast={forecast} />}
      {analysis && <RiskResult analysis={analysis} />}
    </section>
  );
}
