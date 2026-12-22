"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  runReplan,
  type Analysis,
  type ReplanResult,
} from "../lib/analysis-api";
import { energy, karachiDay, money, percent, timeOf } from "../lib/energy-view";
import {
  keys,
  putLocal,
  readLocal,
  type Configuration,
} from "../lib/workspace";
import { EnergyFlow } from "./energy-flow";
import { EnergyTimeline } from "./energy-timeline";
import { slotLabel } from "./household-fields";

type Grid = "as_planned" | "outage" | "available";
type State = "remaining" | "completed" | "running" | "skip";
type Edit = Configuration["load"]["appliances"][number] & {
  state: State;
  remaining: number;
  originalName: string;
};
type DevicePlan = {
  configuration: string;
  result: ReplanResult;
  changes: Edit[];
};

export function ReplanPanel({
  configuration,
  prior,
  deviceLocal = false,
  priorCapacity,
  onResult,
}: {
  configuration: Configuration;
  prior?: Analysis;
  deviceLocal?: boolean;
  priorCapacity?: number;
  onResult?: (result: ReplanResult | undefined) => void;
}) {
  const fingerprint = JSON.stringify(configuration);
  const [existing] = useState(() => {
    const saved = deviceLocal
      ? readLocal<DevicePlan | null>(keys.replan, null)
      : null;
    return saved?.configuration === fingerprint &&
      saved.result?.starts_at?.slice(0, 10) === karachiDay()
      ? saved
      : null;
  });
  const [open, setOpen] = useState(false);
  const [soc, setSoc] = useState("");
  const [grid, setGrid] = useState<Grid>("as_planned");
  const [gridHours, setGridHours] = useState(2);
  const [factor, setFactor] = useState(configuration.demand_multiplier);
  const [appliances, setAppliances] = useState<Edit[]>(
    existing?.changes ??
      configuration.load.appliances.map((a) => ({
        ...a,
        originalName: a.name,
        state: "remaining",
        remaining: 1,
      })),
  );
  const [result, setResult] = useState<ReplanResult | undefined>(
    existing?.result,
  );
  const [submitted, setSubmitted] = useState<Edit[]>(existing?.changes ?? []);
  useEffect(() => {
    onResult?.(result);
  }, [onResult, result]);
  const [relaxTerminal, setRelaxTerminal] = useState(false);
  const [sample, setSample] = useState(false);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const form = useRef<HTMLFormElement>(null);
  const edits = useRef<HTMLDetailsElement>(null);
  const charge = useRef<HTMLInputElement>(null);
  function reveal(action: "charge" | "outage" | "appliances") {
    setOpen(true);
    if (action === "outage") setGrid("outage");
    requestAnimationFrame(() => {
      if (action === "appliances" && edits.current) edits.current.open = true;
      form.current?.scrollIntoView({ block: "nearest" });
      if (action === "charge") charge.current?.focus({ preventScroll: true });
    });
  }
  function change(i: number, edit: Partial<Edit>) {
    setAppliances((rows) =>
      rows.map((row, index) => (index === i ? { ...row, ...edit } : row)),
    );
  }
  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working.current) return;
    working.current = true;
    setError("");
    setBusy(true);
    try {
      const rows = appliances.filter((a) => a.state !== "skip");
      const completed = rows.flatMap((a, i) =>
        a.state === "completed" ? [i] : [],
      );
      const running = rows.flatMap((a, i) =>
        a.state === "running" ? [{ index: i, slots_left: a.remaining }] : [],
      );
      const payload = {
        ...configuration,
        ...(sample && { mode: "synthetic" as const, solar_multiplier: 1 }),
        demand_multiplier: factor,
        load: {
          ...configuration.load,
          appliances: rows.map(
            ({ name, power_kw, slots, first_slot, end_slot }) => ({
              name,
              power_kw,
              slots,
              first_slot,
              end_slot,
            }),
          ),
        },
        policy: relaxTerminal
          ? {
              ...configuration.policy,
              terminal_soc: configuration.battery.min_soc,
            }
          : configuration.policy,
      };
      const revised = await runReplan({
        configuration: payload,
        reported_soc: +soc / 100,
        grid,
        grid_slots: Math.round(gridHours * 2),
        completed,
        running,
      });
      setResult(revised);
      setSubmitted(appliances);
      if (deviceLocal)
        putLocal(keys.replan, {
          configuration: fingerprint,
          result: revised,
          changes: appliances,
        });
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Unable to update the plan.",
      );
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  const sameDay =
    prior?.forecast.valid_from.slice(0, 10) === karachiDay()
      ? prior
      : undefined;
  return (
    <section className="card replan-panel" id="replan">
      <h2>Adjust the rest of today</h2>
      {result && (
        <p className="profile-note">
          A revised plan starts at {timeOf(result.starts_at)}.{" "}
          {deviceLocal && "Saved on this device for today."}
        </p>
      )}
      <div className="replan-quick">
        <button
          type="button"
          className="secondary-action"
          onClick={() => reveal("charge")}
        >
          Update battery charge
        </button>
        <button
          type="button"
          className="secondary-action"
          onClick={() => reveal("outage")}
        >
          Report an outage
        </button>
        <button
          type="button"
          className="secondary-action"
          onClick={() => reveal("appliances")}
        >
          Change appliance plan
        </button>
      </div>
      {open && (
        <form ref={form} onSubmit={submit}>
          <p className="profile-meta">
            Enter the charge you expect at the next half-hour. This plan starts
            there and preserves the saved household settings. The part of the
            current half-hour before that boundary is outside the plan.
          </p>
          <div className="plan-inputs">
            <label>
              Reported battery charge (%)
              <input
                ref={charge}
                required
                type="number"
                min={100 * configuration.battery.min_soc}
                max={100 * configuration.battery.max_soc}
                step="any"
                value={soc}
                onChange={(e) => setSoc(e.target.value)}
              />
            </label>
            <label>
              Grid after the boundary
              <select
                value={grid}
                onChange={(e) => setGrid(e.target.value as Grid)}
              >
                <option value="as_planned">Use scheduled availability</option>
                <option value="outage">Grid unavailable</option>
                <option value="available">Grid available</option>
              </select>
            </label>
            {grid !== "as_planned" && (
              <label>
                Duration from the boundary (hours)
                <input
                  required
                  type="number"
                  min={0.5}
                  max={24}
                  step={0.5}
                  value={gridHours}
                  onChange={(e) => setGridHours(+e.target.value)}
                />
              </label>
            )}
            <label>
              Remaining demand (× household estimate)
              <input
                required
                type="number"
                min={0.1}
                max={3}
                step="any"
                value={factor}
                onChange={(e) => setFactor(+e.target.value)}
              />
            </label>
          </div>
          <details ref={edits}>
            <summary>Appliance activity and allowed windows</summary>
            <p className="profile-note">
              Confirm completed activities yourself. An elapsed suggestion does
              not confirm that a cycle ran.
            </p>
            <div className="replan-appliances">
              {appliances.map((a, i) => (
                <div key={a.originalName}>
                  <strong>{a.name}</strong>
                  {sameDay?.plan.appliance_runs.find(
                    (run) => run.name === a.originalName,
                  ) && (
                    <p className="profile-note">
                      Previous plan started at{" "}
                      {timeOf(
                        sameDay.plan.appliance_runs.find(
                          (run) => run.name === a.originalName,
                        )!.start,
                      )}
                      .
                    </p>
                  )}
                  <div className="plan-inputs">
                    <label>
                      Status
                      <select
                        value={a.state}
                        onChange={(e) =>
                          change(i, { state: e.target.value as State })
                        }
                      >
                        <option value="remaining">Still to run</option>
                        <option value="completed">I completed it</option>
                        <option value="running">Running now</option>
                        <option value="skip">Skip today</option>
                      </select>
                    </label>
                    {a.state === "running" && (
                      <label>
                        Runtime left at the boundary (half-hours)
                        <input
                          required
                          type="number"
                          min={1}
                          max={a.slots}
                          value={a.remaining}
                          onChange={(e) =>
                            change(i, { remaining: +e.target.value })
                          }
                        />
                      </label>
                    )}
                    {a.state === "remaining" && (
                      <>
                        <label>
                          Runtime (half-hours)
                          <input
                            required
                            type="number"
                            min={1}
                            max={48}
                            value={a.slots}
                            onChange={(e) =>
                              change(i, { slots: +e.target.value })
                            }
                          />
                        </label>
                        <label>
                          Can start from
                          <select
                            value={a.first_slot}
                            onChange={(e) =>
                              change(i, { first_slot: +e.target.value })
                            }
                          >
                            {Array.from({ length: 48 }, (_, slot) => (
                              <option key={slot} value={slot}>
                                {slotLabel(slot)}
                              </option>
                            ))}
                          </select>
                        </label>
                        <label>
                          Must finish by
                          <select
                            value={a.end_slot}
                            onChange={(e) =>
                              change(i, { end_slot: +e.target.value })
                            }
                          >
                            {Array.from({ length: 48 }, (_, slot) => (
                              <option key={slot + 1} value={slot + 1}>
                                {slotLabel(slot + 1)}
                              </option>
                            ))}
                          </select>
                        </label>
                      </>
                    )}
                  </div>
                </div>
              ))}
            </div>
          </details>
          <details>
            <summary>End-of-day charge target</summary>
            <label>
              <input
                type="checkbox"
                checked={relaxTerminal}
                onChange={(e) => setRelaxTerminal(e.target.checked)}
              />{" "}
              Allow the battery to end at its physical minimum today
            </label>
            <p className="profile-note">
              The usual target can make a late plan infeasible. The physical
              minimum always applies.
            </p>
          </details>
          {configuration.mode !== "synthetic" && (
            <label className="outage-toggle">
              <input type="checkbox" checked={sample} onChange={event => setSample(event.target.checked)} />
              Use a sample solar day without live weather
            </label>
          )}
          <div className="link-row">
            <button className="primary-action" disabled={busy}>
              {busy ? "Recalculating…" : "Recalculate remaining plan"}
            </button>
            <button
              className="secondary-action"
              type="button"
              onClick={() => setOpen(false)}
            >
              Close inputs
            </button>
          </div>
        </form>
      )}
      {error && (
        <p className="notice" role="alert">
          {error}
        </p>
      )}
      {result && (
        <ReplanComparison
          key={result.starts_at}
          result={result}
          prior={sameDay}
          priorCapacity={priorCapacity ?? configuration.battery.capacity_kwh}
          capacity={configuration.battery.capacity_kwh}
          peakSlots={
            configuration.tariff.mode === "time_of_use"
              ? configuration.tariff.peak_slots
              : []
          }
          completed={submitted
            .filter((a) => a.state === "completed")
            .map((a) => a.name)}
        />
      )}
    </section>
  );
}

function ReplanComparison({
  result,
  prior,
  capacity,
  priorCapacity,
  peakSlots,
  completed,
}: {
  result: ReplanResult;
  prior?: Analysis;
  capacity: number;
  priorCapacity: number;
  peakSlots: number[];
  completed: string[];
}) {
  const { plan, starts_at, start_slot, import_prices, export_prices } = result;
  const oldPlan = prior?.plan;
  const original = oldPlan?.intervals.slice(start_slot);
  const comparablePrices = prior && !prior.plan.policy.allow_export;
  const priorCost = original?.reduce(
    (total, row, i) =>
      total +
      0.5 *
        (row.grid_import_kw * import_prices[i] -
          row.grid_export_kw * export_prices[i]),
    0,
  );
  const minimum = Math.min(...plan.battery_energy_kwh);
  const oldMin = oldPlan
    ? Math.min(...oldPlan.battery_energy_kwh.slice(start_slot))
    : null;
  const oldRuns =
    oldPlan?.appliance_runs.filter(
      (a) => Date.parse(a.end) > Date.parse(starts_at),
    ) ?? [];
  const names = [
    ...new Set([
      ...oldRuns.map((a) => a.name),
      ...plan.appliance_runs.map((a) => a.name),
      ...completed,
    ]),
  ];
  const demand = result.essential_kw.map((n, i) => n + result.fixed_kw[i]);
  return (
    <section className="result-block" aria-label="Revised plan">
      <div className="status-surface">
        <h3>Revised plan from {timeOf(starts_at)} Karachi time</h3>
        <p>
          {result.forecast_status === "stale"
            ? "Stale cached weather"
            : result.forecast_status === "synthetic"
              ? "Sample solar day"
              : result.forecast_status === "cached" ? "Cached forecast" : "Weather-based solar"}{" "}
          · starts at {percent(plan.battery_energy_kwh[0] / capacity)} reported
          charge.
        </p>
        {result.forecast_retrieved_at && (
          <p className="profile-note">
            Weather retrieved at {timeOf(result.forecast_retrieved_at)} Karachi
            time.
          </p>
        )}
        {plan.unserved_essential_kwh > 0.00001 && (
          <p>
            Essential demand shortfall of {energy(plan.unserved_essential_kwh)}{" "}
            in the revised plan.
          </p>
        )}
        {plan.unserved_nonessential_kwh > 0.00001 && (
          <p>
            Other fixed demand shortfall of{" "}
            {energy(plan.unserved_nonessential_kwh)} in the revised plan.
          </p>
        )}
      </div>
      <dl className="review">
        <div>
          <dt>
            Remaining net grid cost
            {comparablePrices ? " (repriced at current tariff)" : ""}
          </dt>
          <dd>
            {comparablePrices &&
              priorCost !== undefined &&
              money(priorCost, plan.currency) + " → "}
            {money(plan.net_grid_cost, plan.currency)}
          </dd>
        </div>
        <div>
          <dt>Lowest remaining battery charge</dt>
          <dd>
            {oldMin !== null && percent(oldMin / priorCapacity) + " → "}
            {percent(minimum / capacity)}
          </dd>
        </div>
        <div>
          <dt>End-of-day battery charge</dt>
          <dd>
            {oldPlan &&
              percent(oldPlan.battery_energy_kwh.at(-1)! / priorCapacity) +
                " → "}
            {percent(plan.battery_energy_kwh.at(-1)! / capacity)}
          </dd>
        </div>
      </dl>
      {prior && (
        <p className="profile-note">
          Previous → revised, over the same remaining intervals. Cost can change
          with starting charge, served load, forecast and runtime.
        </p>
      )}
      {names.length > 0 && (
        <ul className="action-list">
          {names.map((name) => {
            const previous = oldRuns.find((a) => a.name === name);
            const revised = plan.appliance_runs.find((a) => a.name === name);
            return (
              <li key={name}>
                <strong>{name}</strong>
                <span>
                  {completed.includes(name)
                    ? "Completed by you"
                    : revised
                      ? timeOf(revised.start) + "–" + timeOf(revised.end)
                      : "Removed from remaining plan"}
                </span>
                {previous && (
                  <p>
                    Previously planned for {timeOf(previous.start)}–
                    {timeOf(previous.end)}.
                  </p>
                )}
              </li>
            );
          })}
        </ul>
      )}
      <div className="today-layout">
        <EnergyFlow
          key={starts_at}
          plan={plan}
          capacity={capacity}
          demand={demand}
          start={0}
        />
        <EnergyTimeline
          key={starts_at}
          plan={plan}
          demand={demand}
          startSlot={start_slot}
          peakSlots={peakSlots}
        />
      </div>
    </section>
  );
}
