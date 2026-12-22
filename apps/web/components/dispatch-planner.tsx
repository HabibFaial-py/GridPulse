"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { CartesianGrid, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from "recharts";
import { solveDispatch, type DispatchPlan } from "../lib/dispatch-api";
import type { ReferenceHousehold } from "../lib/reference-api";

const time = new Intl.DateTimeFormat("en-GB", { timeZone: "Asia/Karachi", hour: "2-digit", minute: "2-digit" });
const localTime = (stamp: string) => time.format(new Date(stamp));

export function DispatchPlanner({ reference }: { reference: ReferenceHousehold }) {
  const [result, setResult] = useState<DispatchPlan | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [allowExport, setAllowExport] = useState(false);
  const request = useRef<AbortController | null>(null);
  useEffect(() => () => request.current?.abort(), []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (request.current) return;
    const values = new FormData(event.currentTarget);
    const controller = new AbortController();
    request.current = controller;
    setBusy(true);
    setResult(null);
    setError("");
    try {
      const plan = await solveDispatch({
        grid_limit_kw: Number(values.get("grid")), reserve_soc: Number(values.get("reserve")) / 100,
        terminal_soc: Number(values.get("terminal")) / 100, allow_export: allowExport,
        allow_grid_charging: values.has("charge"),
        export_price_per_kwh: allowExport ? Number(values.get("credit")) : null,
      }, controller.signal);
      if (!controller.signal.aborted) setResult(plan);
    } catch (cause) {
      if (!controller.signal.aborted) setError(cause instanceof Error ? cause.message : "Could not solve this scenario.");
    } finally {
      request.current = null;
      if (!controller.signal.aborted) setBusy(false);
    }
  }

  const { battery, tariff } = reference;
  return (
    <section className="planner" aria-labelledby="plan-title">
      <h2 id="plan-title">Day-ahead dispatch</h2>
      <p className="profile-meta">Set the battery targets and grid limits for this synthetic day.</p>
      <form className="card plan-form" onSubmit={submit} onChange={() => { setResult(null); setError(""); }}>
        <fieldset disabled={busy}>
          <legend className="sr-only">Dispatch policy</legend>
          <div className="plan-inputs">
            <label>Grid connection (kW)<input name="grid" type="number" min="0" step="any" defaultValue={5} required /></label>
            <label>Preferred reserve (%)<input name="reserve" type="number" min="0" max="100" step="any" defaultValue={40} required /></label>
            <label>Minimum final charge (%)<input name="terminal" type="number" min={battery.min_soc * 100}
              max={battery.max_soc * 100} step="any" defaultValue={battery.initial_soc * 100} required /></label>
          </div>
          <div className="plan-options">
            <label><input type="checkbox" name="charge" /> Allow grid charging</label>
            <label><input type="checkbox" checked={allowExport} onChange={e => setAllowExport(e.target.checked)} /> Allow solar exports</label>
          </div>
          {allowExport && <label className="credit">Illustrative export credit ({tariff.currency}/kWh)
            <input type="number" name="credit" min="0" step="any" required defaultValue={tariff.export_price_per_kwh ?? 0} />
          </label>}
          <button className="primary-action" type="submit">{busy ? "Calculating…" : "Calculate dispatch"}</button>
        </fieldset>
      </form>
      {busy && <p role="status">Solving the 48 half-hour intervals…</p>}
      {error && <p role="alert" className="notice card">{error}</p>}
      {result && <DispatchResults plan={result} capacity={battery.capacity_kwh} />}
    </section>
  );
}

function DispatchResults({ plan, capacity }: { plan: DispatchPlan; capacity: number }) {
  const soc = plan.battery_energy_kwh.map((energy, index) => ({
    time: index === 48 ? "24:00" : localTime(plan.intervals[index].start),
    percent: Number((100 * energy / capacity).toFixed(2)),
  }));
  const metrics = [
    ["Net grid cost", plan.net_grid_cost, plan.currency],
    ["Grid import", plan.imported_kwh, "kWh"],
    ["Grid export", plan.exported_kwh, "kWh"],
    ["Unserved essential load", plan.unserved_essential_kwh, "kWh"],
    ["Unserved other fixed load", plan.unserved_nonessential_kwh, "kWh"],
  ] as const;
  return (
    <div className="plan-results">
      <h3>Optimized reference day</h3>
      <p className="profile-note">Grid cost uses the illustrative tariff and excludes solver penalties.</p>
      <dl className="metric-grid">{metrics.map(([label, value, unit]) =>
        <div className="metric card" key={label}><dt>{label}</dt><dd>{value.toFixed(2)} <span>{unit}</span></dd></div>)}</dl>
      <div className="chart-grid">
        <section className="chart-card card">
          <h3>Battery state of charge</h3>
          <p className="profile-note">Dashed line shows the preferred reserve.</p>
          <div className="chart-plot"><ResponsiveContainer width="100%" height="100%">
            <LineChart data={soc} margin={{ right: 20, top: 8 }}>
              <CartesianGrid vertical={false} /><XAxis dataKey="time" ticks={["00:00","06:00","12:00","18:00","24:00"]} fontSize={11} />
              <YAxis domain={[0,100]} unit="%" width={48} fontSize={11} /><Tooltip />
              <ReferenceLine y={100 * plan.policy.reserve_soc} stroke="var(--chart-solar, #9b5d14)" strokeDasharray="4 4" />
              <Line dataKey="percent" name="State of charge" unit="%" stroke="var(--chart-demand, #13735e)" strokeWidth={2.5} dot={false} isAnimationActive={false} />
            </LineChart>
          </ResponsiveContainer></div>
        </section>
        <section className="chart-card card"><h3>Appliance schedule</h3>
          <p className="profile-note">Local operating times in Karachi.</p>
          <ul>{plan.appliance_runs.map((run, i) => <li key={i} className="appliance-run">
            <strong>{run.name}</strong><span>{localTime(run.start)} – {localTime(run.end)}</span>
          </li>)}</ul>
        </section>
      </div>
      <details className="profile-table card chart-card"><summary>View half-hour dispatch</summary>
        <div role="region" aria-label="Half-hour dispatch" tabIndex={0}><table>
          <thead><tr>{["Start", "Grid", "Import kW", "Export kW", "PV to load kW", "PV curtailed kW", "Charge kW", "Discharge kW", "End energy kWh", "Reserve shortfall kWh"].map(col => <th key={col}>{col}</th>)}</tr></thead>
          <tbody>{plan.intervals.map((slot, i) => <tr key={slot.start}>
            <th scope="row">{localTime(slot.start)}</th><td>{slot.grid_available ? "On" : "Outage"}</td>
            {[slot.grid_import_kw, slot.grid_export_kw, slot.solar_to_load_kw, slot.solar_curtailed_kw,
              slot.battery_charge_kw, slot.battery_discharge_kw, plan.battery_energy_kwh[i+1],
              slot.reserve_shortfall_kwh].map((value, j) => <td key={j}>{value.toFixed(3)}</td>)}
          </tr>)}</tbody>
        </table></div>
      </details>
    </div>
  );
}
