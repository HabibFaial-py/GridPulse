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
import { goals } from "../lib/personalization";
import { formatWindows } from "./household-fields";
import { useWorkspaceSession } from "./workspace-session";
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
  const { draft, goal } = useWorkspaceSession();
  const [selected, setSelected] = useState(installation ?? "");
  const [loaded, setLoaded] = useState<Saved | null>(null);
  const [revision, setRevision] = useState<ReplanResult>();
  const [day, setDay] = useState(0);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const requestVersion = useRef(0);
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
    const version = requestVersion.current;
    if (saved)
      openRecord(saved, mode).then(
        (record) => {
          if (active && version === requestVersion.current) setLoaded(record);
        },
        (cause) => {
          if (active && version === requestVersion.current) setError(cause.message);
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
  const name = state?.preferences.display_name.trim();
  const heading = view === "dashboard"
    ? name ? "Hello, " + name : "Your home"
    : view === "schedule" ? "Energy plan" : "Outage risk";
  const capacity =
    record?.household?.configuration.battery.capacity_kwh ??
    home?.configuration.battery.capacity_kwh ??
    10;

  async function run(offset: number, synthetic = false) {
    if (!home || working.current) return;
    working.current = true;
    requestVersion.current++;
    setDay(offset);
    setRevision(undefined);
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
      open={!result && view !== "dashboard"}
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
                setLoaded(null);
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
        {home.configuration.mode !== "synthetic" && (
          <button className="text-action" disabled={busy} onClick={() => run(day, true)}>Plan with sample solar</button>
        )}
        <p className="profile-note">Uses your saved equipment and unverified electricity rates. Sample solar simulates a day without requesting weather.</p>
      </div>
    </details>
  );

  const opening = Boolean(saved && !record && !error);
  const forecast = result?.forecast;
  const current = activeDay?.slice(0, 10) === today;
  const source = forecast && {
    synthetic: "Sample solar day · simulated",
    live: "Live weather at calculation time",
    cached: "Cached weather forecast",
    stale: "Older cached forecast · weather update unavailable",
  }[forecast.status];
  const nextRun = result?.plan.appliance_runs
    .filter(run => Date.parse(run.start) > now)
    .sort((a, b) => Date.parse(a.start) - Date.parse(b.start))[0];
  const nextCut = result?.plan.intervals.find(slot => !slot.grid_available && Date.parse(slot.start) + 1_800_000 > now);
  const priority = goals.indexOf(goal);
  const suggestion = [
    "Check when grid power costs more and move flexible jobs outside those hours.",
    "Look for daylight hours when your panels could cover a washing cycle.",
    "Check how long the battery could keep your essentials running.",
    "Compare saved bills to see how many units you use each month.",
    "Try the simulated Karachi home to see how solar and backup work together.",
  ][priority];
  const planLink = "/schedule?analysis=" + encodeURIComponent(record?.id ?? "") +
    (home?.id ? "&installation=" + encodeURIComponent(home.id) : "");
  const advice = nextCut && (!nextRun || Date.parse(nextCut.start) <= Date.parse(nextRun.start))
    ? "Check your battery for the " + timeOf(nextCut.start) + " power cut"
    : nextRun ? "Run your " + nextRun.name.toLowerCase() + " at " + timeOf(nextRun.start)
    : current ? "Review the rest of your day" : "Plan for today";
  return (
    <section className="dashboard product">
      <h1>{heading}</h1>
      <p className="profile-meta">
        {home
          ? home.name +
            (displayedDate ? " · " + planDate(displayedDate) : "") +
            " · Karachi time"
          : state ? "Plan appliance use, battery charge and backup around the day ahead." : ""}
      </p>
      {(loadError || error) && (
        <div role="alert" className="notice card">
          <p>{loadError || error}</p>
          <button className="text-action" disabled={busy} onClick={() => window.location.reload()}>Reload saved details</button>{" "}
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
      {opening && <p role="status">Opening your saved plan…</p>}
      {state && !home && (
        <section className="outlook">
          <h2>{draft ? "Pick up where you left off" : "Start with your home"}</h2>
          <p>{draft ? draft.house.name + " · Step " + (draft.step + 1) + " of 3" :
            "Add solar and battery details to see an appliance schedule. You can explore bills, backup and the Energy Guide straight away."}</p>
          <div className="link-row">
            <Link className="primary-action" href="/onboarding">{draft ? "Resume setup" : "Set up my home"} <EnergyIcon name="arrow" /></Link>
            <Link href="/twin">Explore a simulated home</Link>
          </div>
        </section>
      )}
      {home && (
        <>
          {view === "dashboard" && !activeRevision && !opening && (
            <section className="outlook">
              <div>
                <p>{result ? dayLabel + " · " + source : "Home saved · No plan yet"}</p>
                <h2>{result ? advice : "Find the best time for appliances"}</h2>
                <p>{result ? "Estimated from your saved settings. Check actual conditions before acting." :
                  "Your " + home.configuration.solar.rated_dc_kw + " kW solar system and " +
                  home.configuration.battery.capacity_kwh + " kWh battery are ready for a plan."}</p>
                {!result && home.configuration.tariff.mode === "time_of_use" && (
                  <p>Peak hours in your settings · {formatWindows(home.configuration.tariff.peak_slots)}. Check these unverified hours against your bill.</p>
                )}
                <div className="link-row">
                  {current && record ? (
                    <Link className="primary-action" href={planLink}>View my plan <EnergyIcon name="arrow" /></Link>
                  ) : (
                    <button className="primary-action" disabled={busy} onClick={() => run(0)}>
                      {busy ? "Planning…" : "Make today’s plan"} <EnergyIcon name="arrow" />
                    </button>
                  )}
                  {record && !current && <Link href={planLink}>Open saved plan</Link>}
                  {!record && home.configuration.mode !== "synthetic" && (
                    <button disabled={busy} onClick={() => run(0, true)}>Use a sample solar day</button>
                  )}
                </div>
              </div>
              {forecast && result && (
                <dl>
                  <div><dt>Estimated solar</dt><dd>{energy(forecast.daily_kwh)}</dd></div>
                  <div><dt>Solar peak</dt><dd>{forecast.peak_start ? timeOf(forecast.peak_start) : "None"}</dd></div>
                  <div><dt>Grid cost · unverified rates</dt><dd>{money(result.plan.import_cost, result.plan.currency)}</dd></div>
                </dl>
              )}
            </section>
          )}
          {!result && !opening && planOptions}
          {busy && (
            <p className="status-surface" role="status">
              Working out appliance times and backup needs.{" "}
              {result && "The previous plan remains below."}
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
          {result && !activeRevision && view !== "dashboard" && (
            <p className="source-line">{dayLabel} · {source} · Estimated use and unverified prices</p>
          )}
          {result && view === "dashboard" && !activeRevision && (
            <BackupOutlook analysis={result} now={now} />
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
            <details className="plan-disclosure">
              <summary>Update charge, power cuts or appliance times</summary>
            <ReplanPanel
              key={home.id}
              configuration={home.configuration}
              prior={result}
              deviceLocal={mode !== "account"}
              priorCapacity={capacity}
              onResult={setRevision}
            />
            </details>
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
                ? "Uses a sample solar day."
                : "Uses modeled solar and estimated household demand."}{" "}
              Actions are advisory.
            </p>
          )}
        </>
      )}
      {view === "dashboard" && state && (
        <section className="shortcuts">
          <h2>{suggestion ? goal : "Explore your energy"}</h2>
          {suggestion && <p>{suggestion}</p>}
          <div>
            <Link className="shortcut" href="/outage"><EnergyIcon name="battery" />Check backup time<EnergyIcon name="arrow" /></Link>
            <Link className="shortcut" href="/bills"><EnergyIcon name="bill" />Scan a bill<EnergyIcon name="arrow" /></Link>
            <Link className="shortcut" href="/energy-guide"><EnergyIcon name="ask" />Ask the Energy Guide<EnergyIcon name="arrow" /></Link>
            <Link className="shortcut" href="/investment"><EnergyIcon name="sun" />Explore solar costs<EnergyIcon name="arrow" /></Link>
            <Link className="shortcut" href="/twin"><EnergyIcon name="grid" />See a simulated home<EnergyIcon name="arrow" /></Link>
            <Link className="shortcut" href={draft ? "/onboarding" : "/household"}><EnergyIcon name="home" />{draft ? "Resume setup" : "My household"}<EnergyIcon name="arrow" /></Link>
          </div>
        </section>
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
    (slot) => !slot.grid_available && Date.parse(slot.start) + 1_800_000 > now,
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
              : forecast_status === "cached" ? "Cached solar forecast" : "Weather-based solar"}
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
