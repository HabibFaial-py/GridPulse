"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import {
  runAnalysis,
  type Analysis,
  type ReplanResult,
} from "../lib/analysis-api";
import {
  energy,
  karachiDay,
  money,
  percent,
  planDate,
  timeOf,
} from "../lib/energy-view";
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
import { usePlanningClock } from "../lib/use-planning-clock";
import { ForecastResult, RiskResult } from "./analysis-results";
import { DailyActions } from "./daily-actions";
import { DaySummary } from "./day-summary";
import { EnergyFlow } from "./energy-flow";
import { EnergyIcon } from "./energy-icon";
import { ReplanPanel } from "./replan-panel";
import { Schedule } from "./schedule";

type View = "dashboard" | "schedule" | "risk";

export function WorkspaceDashboard({
  mode,
  view,
  installation,
  analysisId,
}: {
  mode: Mode;
  view: View;
  installation?: string;
  analysisId?: string;
}) {
  const { state, error: loadError } = useWorkspace(mode);
  const [selected, setSelected] = useState(installation ?? "");
  const [loaded, setLoaded] = useState<Saved | null>(null);
  const [revision, setRevision] = useState<ReplanResult>();
  const [day, setDay] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const now = usePlanningClock();
  const today = karachiDay(new Date(now));
  const home =
    state?.homes.find(
      (h) => h.id === (selected || state.preferences.default_installation_id),
    ) ?? state?.homes[0];
  const records = state?.history.filter(
    (record) => mode !== "account" || record.installation_id === home?.id,
  );
  const saved =
    records?.find((record) => record.id === analysisId) ??
    records?.find((record) => record.analysis_date === today) ??
    records?.[0];
  useEffect(() => {
    let active = true;
    if (saved)
      openRecord(saved, mode).then(
        (record) => {
          if (active) setLoaded(record);
        },
        (cause) => {
          if (active) setError(cause.message);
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
  const activeDay = result?.forecast.valid_from;
  const activeRevision =
    revision &&
    karachiDay(new Date(revision.starts_at)) === today &&
    ((!analysisId && day === 0) ||
      !activeDay ||
      activeDay.slice(0, 10) === today)
      ? revision
      : undefined;
  const displayedDate = activeRevision?.starts_at ?? activeDay;
  const currentSlot =
    result?.plan.intervals.findIndex(
      ({ start }) =>
        Date.parse(start) <= now && Date.parse(start) + 1_800_000 > now,
    ) ?? -1;
  const tomorrowIsActive =
    displayedDate?.slice(0, 10) === karachiDay(new Date(now + 86_400_000));
  const dayLabel = activeRevision
    ? "Today’s energy plan"
    : tomorrowIsActive
      ? "Tomorrow’s plan"
      : activeDay && activeDay.slice(0, 10) !== today
        ? "Saved plan"
        : result
          ? "Today’s energy plan"
          : "Home";
  const heading =
    view === "dashboard"
      ? dayLabel
      : view === "schedule"
        ? "My Plan"
        : "Outage risk";
  const capacity =
    record?.household?.configuration.battery.capacity_kwh ??
    home?.configuration.battery.capacity_kwh ??
    10;

  async function run(offset: number, synthetic = false) {
    if (!home || working.current) return;
    working.current = true;
    setDay(offset);
    setBusy(true);
    setError("");
    try {
      if (mode === "account" && home.id) {
        setLoaded(
          await cloudRun(home.id, offset, synthetic ? "synthetic" : undefined),
        );
      } else {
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
        putLocal(
          keys.history,
          [entry, ...readLocal<Saved[]>(keys.history, [])].slice(0, 8),
        );
        setLoaded(entry);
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

  const planOptions = home && (
    <details
      className="home-plan-options"
      open={!result}
    >
      <summary>
        {result
          ? "Change the date or recalculate"
          : "Choose a planning day"}
      </summary>
      <div className="toolbar card analysis-toolbar">
        {state!.homes.length > 1 && (
          <label>
            Household
            <select
              value={home.id}
              disabled={busy}
              onChange={(e) => {
                setSelected(e.target.value);
                setError("");
                setRevision(undefined);
              }}
            >
              {state!.homes.map((house) => (
                <option key={house.id} value={house.id}>
                  {house.name}
                </option>
              ))}
            </select>
          </label>
        )}
        <label className="plan-day-picker">
          Day to plan
          <select
            value={day}
            disabled={busy}
            onChange={(e) => setDay(+e.target.value)}
          >
            <option value={0}>Today</option>
            <option value={1}>Tomorrow</option>
            {[2, 3, 4, 5].map((offset) => (
              <option key={offset} value={offset}>
                In {offset} days
              </option>
            ))}
          </select>
        </label>
        <button
          className="primary-action"
          disabled={busy}
          onClick={() => run(day)}
        >
          {busy ? "Planning…" : "Make a plan"}
        </button>
        <button
          className="secondary-action"
          disabled={busy}
          onClick={() => run(tomorrowIsActive ? 0 : 1)}
        >
          {tomorrowIsActive ? "Plan today" : "Explore tomorrow"}
        </button>
      </div>
    </details>
  );

  return (
    <section className="dashboard product">
      <h1>{heading}</h1>
      <p className="profile-meta">
        {home
          ? home.name +
            (displayedDate ? " · " + planDate(displayedDate) : "") +
            " · Karachi time"
          : "Plan appliance use, battery charge and backup around the day ahead."}
      </p>
      {(loadError || error) && (
        <div role="alert" className="notice card">
          <p>{loadError || error}</p>
          {error && home?.configuration.mode !== "synthetic" && (
            <button
              className="secondary-action"
              disabled={busy}
              onClick={() => run(day, true)}
            >
              Use a sample solar day
            </button>
          )}
        </div>
      )}
      {!state && !loadError && (
        <p role="status" className="notice">
          Loading your household…
        </p>
      )}
      {state && !home && (
        <section className="home-empty card">
          <p className="gp-eyebrow">YOUR ENERGY WORKSPACE</p>
          <h2>{view === "dashboard" ? (state.preferences.display_name.trim() ? "Welcome, " + state.preferences.display_name.trim() : "Welcome to GridPulse") : view === "schedule" ? "Build your first energy plan" : "Understand your outage risk"}</h2>
          <p className="profile-meta">
            {view === "dashboard"
              ? "Explore your tools now. Add your household when you are ready for personalized energy forecasts and backup plans."
              : view === "schedule"
                ? "Plan when to run appliances and charge your battery using your own equipment and solar estimates."
                : "Estimate how your household handles power cuts using your own battery and electricity settings."}
          </p>
          <div className="link-row">
            <Link href="/onboarding" className="primary-action">
              Add my household <EnergyIcon name="arrow" />
            </Link>
 
          </div>
          <p className="profile-note">
            {mode === "account"
              ? "Your household is saved to your account."
              : "Guest plans and household details stay on this device."}
          </p>
 
        </section>
      )}
      {state && !home && view === "dashboard" && (
        <section className="gp-overview" aria-label="Explore your tools">
          <h2>What would you like to do?</h2>
          <div className="gp-task-grid">
            <Link href="/schedule"><EnergyIcon name="plan" /><strong>Plan energy</strong><span>Schedule appliances around solar and tariffs</span></Link>
            <Link href="/outage"><EnergyIcon name="battery" /><strong>Check backup</strong><span>Understand how long your battery could last</span></Link>
            <Link href="/bills"><EnergyIcon name="grid" /><strong>Scan a bill</strong><span>Upload or enter your electricity bill</span></Link>
            <Link href="/energy-guide"><EnergyIcon name="sun" /><strong>Ask the Energy Guide</strong><span>Explore reviewed electricity and solar sources</span></Link>
            <Link href="/investment"><EnergyIcon name="sun" /><strong>Evaluate solar</strong><span>Explore equipment and investment assumptions</span></Link>
            <Link href="/what-if"><EnergyIcon name="sliders" /><strong>Compare scenarios</strong><span>See how changing equipment affects your plan</span></Link>
          </div>
        </section>
      )}
      {home && (
        <>
          {view === "dashboard" && (
            <section className="gp-overview" aria-label="Your energy summary">
              <div className="gp-overview-top">
                <div><p className="gp-eyebrow">YOUR HOUSEHOLD</p><h2>{home.name}</h2><p>Manage your energy using your saved equipment and electricity settings.</p></div>
                <Link href="/household" className="secondary-action">Edit household</Link>
              </div>
              <div className="gp-metrics">
                <div><span>Solar capacity</span><strong>{home.configuration.solar.rated_dc_kw} kW</strong></div>
                <div><span>Battery capacity</span><strong>{home.configuration.battery.capacity_kwh} kWh</strong></div>
                <div><span>{result ? "Forecast solar for saved plan" : "Household size"}</span><strong>{result ? energy(result.forecast.daily_kwh) : home.household_size + " people"}</strong></div>
              </div>
              <div className="gp-task-grid">
                <Link href="/schedule"><EnergyIcon name="plan" /><strong>Plan energy</strong><span>Schedule appliances</span></Link>
                <Link href="/outage"><EnergyIcon name="battery" /><strong>Check backup</strong><span>Estimate runtime</span></Link>
                <Link href="/bills"><EnergyIcon name="grid" /><strong>Scan a bill</strong><span>Manage electricity bills</span></Link>
                <Link href="/energy-guide"><EnergyIcon name="sun" /><strong>Energy chatbot</strong><span>Ask about bills and solar</span></Link>
              </div>
            </section>
          )}
          {!result && planOptions}
          {busy && (
            <p className="status-surface" role="status">
              Working out appliance times and backup needs.{" "}
              {result && "The previous plan remains below."}
            </p>
          )}
          {!result && !busy && (
            <p className="notice card">
              Make a plan to see when to run appliances and prepare for outages.
            </p>
          )}
          {view === "dashboard" && activeRevision && (
            <RevisedDay
              revision={activeRevision}
              now={now}
              capacity={home.configuration.battery.capacity_kwh}
            />
          )}
          {activeRevision?.demand_warning && (
            <p role="status" className="notice card">
              {activeRevision.demand_warning}
            </p>
          )}
          {!activeRevision && result?.forecast.demand?.fallback && (
            <p role="status" className="notice card">
              {result.forecast.demand.assumption}
            </p>
          )}
          {result && view === "dashboard" && !activeRevision && (
            <>
              {result.forecast.status === "stale" && (
                <p className="notice card" role="status">
                  Weather updates are unavailable. This plan uses the last
                  cached forecast.
                </p>
              )}
              {result.forecast.status === "synthetic" && (
                <p className="notice card" role="status">
                  This plan uses a sample solar day. Actual weather can change
                  appliance windows and backup needs.
                </p>
              )}
              <div className="home-decision">
                <div className="home-actions">
                  <DailyActions analysis={result} capacity={capacity} simple />
                  <div className="link-row">
                    {activeDay?.slice(0, 10) !== today && (
                      <button className="primary-action" disabled={busy} onClick={() => run(0)}>
                        {busy ? "Planning…" : "Plan today"}
                      </button>
                    )}
                    <Link
                      className={activeDay?.slice(0, 10) === today ? "primary-action" : "text-action"}
                      href={
                        "/schedule?analysis=" +
                        encodeURIComponent(record.id) +
                        (home.id
                          ? "&installation=" + encodeURIComponent(home.id)
                          : "")
                      }
                    >
                      See my full plan
                    </Link>
                  </div>
                </div>
                <BackupOutlook analysis={result} now={now} />
              </div>
            </>
          )}
          {view === "schedule" && activeRevision && (
            <div className="status-surface">
              <strong>
                Revised schedule from {timeOf(activeRevision.starts_at)} Karachi
                time
              </strong>
              <p>
                Use the revised timeline and appliance activity for the rest of
                today.
              </p>
              <a className="text-action" href="#replan">
                Open the revised timeline
              </a>
            </div>
          )}
          {result &&
            view === "schedule" &&
            (activeRevision ? (
              <details>
                <summary>
                  View saved schedule for {planDate(result.forecast.valid_from)}
                </summary>
                <Schedule key={record.id} analysis={result} showDate={false} />
              </details>
            ) : (
              <Schedule key={record.id} analysis={result} showDate={false} />
            ))}
          {result && view === "risk" && <RiskResult analysis={result} />}
          {result && planOptions}
          {view !== "risk" && (
            <ReplanPanel
              key={home.id}
              configuration={home.configuration}
              prior={result}
              deviceLocal={mode !== "account"}
              priorCapacity={capacity}
              onResult={setRevision}
            />
          )}
          {result && view === "dashboard" && (
            <>
              <details className="home-advanced">
                <summary>
                  {activeRevision
                    ? "Saved analysis for " +
                      planDate(result.forecast.valid_from)
                    : "Plan details, charts and outage risk"}
                </summary>
                <DaySummary analysis={result} capacity={capacity} />
                <Overview analysis={result} />
                <EnergyFlow
                  key={record.id}
                  plan={result.plan}
                  capacity={capacity}
                  start={currentSlot >= 0 ? currentSlot : undefined}
                  demand={result.forecast.essential_kw.map(
                    (kw, i) => kw + result.forecast.fixed_kw[i],
                  )}
                />
                <ForecastResult forecast={result.forecast} />
                <RiskResult analysis={result} />
              </details>
            </>
          )}
          {result && (
            <p className="profile-note">
              Analysis calculated{" "}
              {new Date(record.created_at).toLocaleString("en-GB", {
                timeZone: "Asia/Karachi",
              })}{" "}
              Karachi time.{" "}
              {result.forecast.status === "synthetic"
                ? "Uses a synthetic solar profile."
                : "Uses modeled solar and estimated household demand."}{" "}
              Actions are advisory.
            </p>
          )}
        </>
      )}
      <p className="tool-help">
        <Link className="text-action" href={view === "schedule" ? "/energy-copilot?topic=plan" : "/energy-copilot"}>Ask AI Copilot</Link>
      </p>
    </section>
  );
}

function BackupOutlook({ analysis, now }: { analysis: Analysis; now: number }) {
  const { plan, optimized } = analysis;
  const pendingOutage = plan.intervals.find(
    (slot) => !slot.grid_available && Date.parse(slot.start) >= now,
  );
  const shortfall = optimized.expected_essential_unserved_kwh > 0.0001;
  return (
    <section className="home-outlook">
      <h2>Backup outlook</h2>
      {analysis.forecast.demand?.source === "PRECON" && (
        <p>
          Smart estimate · About {energy(analysis.forecast.demand.daily_kwh)}{" "}
          for the day, based on other Pakistani homes. Your usage may differ
          considerably.
        </p>
      )}
      <p className="outlook-status">
        {pendingOutage
          ? "Outage in the plan at " + timeOf(pendingOutage.start)
          : "No upcoming outage in this plan"}
      </p>
      <p>
        {shortfall
          ? "Some simulated outages leave essential appliances without power."
          : "The simulation covers essential appliances in its outage scenarios."}
      </p>
      <p>
        Estimated cost of grid electricity{" "}
        <strong>{money(plan.import_cost, plan.currency)}</strong> for this day
        using your entered prices.
      </p>
      <Link className="text-action" href="/outage">
        Check my backup
      </Link>
    </section>
  );
}

function RevisedDay({
  revision,
  now,
  capacity,
}: {
  revision: ReplanResult;
  now: number;
  capacity: number;
}) {
  const { plan, starts_at, forecast_status, essential_kw, fixed_kw } = revision;
  const nextOutage = plan.intervals.find(
    (row) => !row.grid_available && Date.parse(row.start) + 1_800_000 > now,
  );
  const runs = plan.appliance_runs.filter((run) => Date.parse(run.start) > now);
  const current = Math.max(
    0,
    plan.intervals.findIndex(
      (row) =>
        Date.parse(row.start) <= now && Date.parse(row.start) + 1_800_000 > now,
    ),
  );
  return (
    <div className="today-layout">
      <section className="action-panel">
        <h2>Revised plan for today</h2>
        <p className="profile-note">
          Starts at {timeOf(starts_at)} with{" "}
          {percent(plan.battery_energy_kwh[0] / capacity)} reported charge ·{" "}
          {forecast_status === "synthetic"
            ? "Synthetic solar"
            : forecast_status === "stale"
              ? "Stale cached solar forecast"
              : "Weather-based solar"}
          .
        </p>
        <ul className="action-list">
          {nextOutage && (
            <li>
              <strong>Check backup for the modeled outage</strong>
              <span>{timeOf(nextOutage.start)}</span>
              <p>
                Battery planned at{" "}
                {percent(
                  plan.battery_energy_kwh[plan.intervals.indexOf(nextOutage)] /
                    capacity,
                )}{" "}
                when this interval starts.
              </p>
            </li>
          )}
          {runs.map((run) => (
            <li key={run.name}>
              <strong>Run {run.name.toLowerCase()}</strong>
              <span>
                {timeOf(run.start)}–{timeOf(run.end)}
              </span>
            </li>
          ))}
          {!runs.length && (
            <li>
              <strong>No upcoming appliance starts</strong>
              <p>
                See the plan comparison for activity you confirmed or carried
                forward.
              </p>
            </li>
          )}
          {plan.unserved_essential_kwh > 0.00001 && (
            <li>
              <strong>Essential demand may be unmet</strong>
              <span>{energy(plan.unserved_essential_kwh)}</span>
            </li>
          )}
        </ul>
        <div className="link-row">
          <a className="text-action" href="#replan">
            Compare or revise this plan
          </a>
          <Link className="text-action" href="/schedule">
            Open My Plan
          </Link>
          <Link className="text-action" href="/outage">
            Check backup runtime
          </Link>
        </div>
      </section>
      <EnergyFlow
        key={starts_at}
        plan={plan}
        demand={essential_kw.map((kw, i) => kw + fixed_kw[i])}
        capacity={capacity}
        start={current}
        title="Revised household energy flow"
      />
    </div>
  );
}

export function Overview({ analysis }: { analysis: Analysis }) {
  const { plan, optimized, comparison } = analysis;
  const cards = [
    ["Estimated grid import cost", money(plan.import_cost, plan.currency)],
    [
      "Net cost vs. baseline",
      comparison.deterministic_comparable
        ? money(comparison.deterministic_cost_difference, plan.currency)
        : "Different service or ending charge",
    ],
    ["Peak-period imports", energy(optimized.peak_import_kwh)],
    [
      "Expected essential demand unmet",
      energy(optimized.expected_essential_unserved_kwh),
    ],
  ];
  return (
    <dl className="metric-grid overview">
      {cards.map(([label, value]) => (
        <div className="metric" key={label}>
          <dt>{label}</dt>
          <dd>{value}</dd>
        </div>
      ))}
    </dl>
  );
}
