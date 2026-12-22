"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent, type Ref } from "react";
import { runAnalysis, type Analysis } from "../lib/analysis-api";
import { energy, money, percent, planDate, timeOf } from "../lib/energy-view";
import { openRecord, useWorkspace } from "../lib/use-workspace";
import {
  defaultHousehold,
  type Configuration,
  type Household,
  type Mode,
  type Saved,
} from "../lib/workspace";
import { ForecastResult, RiskResult } from "./analysis-results";
import {
  HouseholdFields,
  Numbers,
  formatWindows,
  parseWindows,
} from "./household-fields";
import { Schedule } from "./schedule";

const presets = [
  "Double the battery",
  "Half the sunlight",
  "Four-hour evening outage",
  "Higher grid prices",
  "Appliances in daylight",
  "Add 2 kW of solar",
] as const;
type Preset = (typeof presets)[number];

export function Scenario({ mode }: { mode: Mode }) {
  const { state, error } = useWorkspace(mode);
  const [saved, setSaved] = useState<Saved | null>(null);
  const [opening, setOpening] = useState(false);
  const [warning, setWarning] = useState("");
  async function select(id: string) {
    setWarning("");
    if (!id) {
      setSaved(null);
      return;
    }
    const record = state?.history.find((r) => r.id === id);
    if (!record) return;
    setOpening(true);
    try {
      setSaved(await openRecord(record, mode));
    } catch (cause) {
      setWarning(
        cause instanceof Error
          ? cause.message
          : "Unable to open this analysis.",
      );
    } finally {
      setOpening(false);
    }
  }
  const selectedHome = saved?.household ??
    state?.homes.find(
      (h) => h.id === state.preferences.default_installation_id,
    ) ??
    state?.homes[0];
  const home = selectedHome ?? {
    ...defaultHousehold,
    name: "Illustrative Karachi setup",
  };
  return (
    <section className="dashboard product">
      <h1>Compare scenarios</h1>
      <p className="profile-meta">
        What would a bigger battery or a longer power cut change? Compare estimates without changing your home.
      </p>
      {(error || warning) && (
        <p className="notice card" role="alert">
          {error || warning}
        </p>
      )}
      {state?.history.length ? (
        <label className="inline-field">
          Compare against
          <select
            value={saved?.id ?? ""}
            disabled={opening}
            onChange={(e) => select(e.target.value)}
          >
            <option value="">
              Recalculate an unchanged plan for the same day
            </option>
            {state.history.map((record) => (
              <option key={record.id} value={record.id}>
                {record.analysis_date} ·{" "}
                {new Date(record.created_at).toLocaleString("en-GB", {
                  timeZone: "Asia/Karachi",
                })}{" "}
                · {money(record.summary_metrics.cost)}
              </option>
            ))}
          </select>
        </label>
      ) : null}
      {opening && <p role="status">Opening saved comparison…</p>}
      {mode === "account" && (state || error) && !selectedHome ? (
        <div className="card notice">
          <p>{error ? "Your household could not be loaded." : "Set up your household before comparing energy scenarios."}</p>
          <Link href={error ? "/household" : "/onboarding"} className="primary-action">{error ? "Open my household" : "Set up my household"}</Link>
        </div>
      ) : state || error ? (
        <ScenarioForm
          key={saved?.id ?? home.id ?? "example"}
          home={home}
          reference={saved?.result}
        />
      ) : (
        <p role="status">Loading household settings…</p>
      )}
    </section>
  );
}

function ScenarioForm({
  home,
  reference,
}: {
  home: Household;
  reference?: Analysis;
}) {
  const [draft, setDraft] = useState(home);
  const [result, setResult] = useState<{
    comparison: Analysis;
    scenario: Analysis;
    config: Configuration;
  }>();
  const [peak, setPeak] = useState(
    formatWindows(home.configuration.tariff.peak_slots),
  );
  const [outages, setOutages] = useState(
    formatWindows(home.configuration.scheduled_outage_slots),
  );
  const [preset, setPreset] = useState<Preset | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const working = useRef(false);
  const resultHeading = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    if (result) {
      resultHeading.current?.scrollIntoView({ block: "start" });
      resultHeading.current?.focus({ preventScroll: true });
    }
  }, [result]);
  const c = draft.configuration;
  function update(changes: Partial<Configuration>) {
    setPreset(null);
    setDraft({ ...draft, configuration: { ...c, ...changes } });
  }
  function choose(next: Preset | null) {
    const base = home.configuration;
    const config = { ...base, day_offset: c.day_offset };
    if (next === "Double the battery")
      config.battery = {
        ...base.battery,
        capacity_kwh: Math.min(250, base.battery.capacity_kwh * 2),
      };
    if (next === "Half the sunlight")
      Object.assign(config, {
        mode: "adjusted",
        adjusted_base:
          base.mode === "synthetic" ? "synthetic" : base.adjusted_base,
        solar_multiplier: 0.5,
      });
    if (next === "Four-hour evening outage")
      config.scheduled_outage_slots = [
        ...new Set([
          ...base.scheduled_outage_slots,
          ...Array.from({ length: 8 }, (_, i) => 36 + i),
        ]),
      ];
    if (next === "Higher grid prices")
      config.tariff = {
        ...base.tariff,
        off_peak_price: Math.min(1000, base.tariff.off_peak_price * 1.25),
        peak_price: Math.min(1000, base.tariff.peak_price * 1.25),
      };
    if (next === "Appliances in daylight")
      config.load = {
        ...base.load,
        appliances: base.load.appliances.map((item) =>
          item.slots <= 18 ? { ...item, first_slot: 18, end_slot: 36 } : item,
        ),
      };
    if (next === "Add 2 kW of solar")
      config.solar = {
        ...base.solar,
        rated_dc_kw: Math.min(100, base.solar.rated_dc_kw + 2),
      };
    setPreset(next);
    setDraft({ ...home, configuration: config });
    setPeak(formatWindows(config.tariff.peak_slots));
    setOutages(formatWindows(config.scheduled_outage_slots));
  }
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (working.current) return;
    working.current = true;
    setBusy(true);
    setError("");
    try {
      const config = {
        ...c,
        tariff: {
          ...c.tariff,
          peak_slots: c.tariff.mode === "flat" ? [] : parseWindows(peak),
        },
        scheduled_outage_slots: parseWindows(outages),
      };
      const sig = AbortSignal.timeout(205_000);
      const source =
        config.mode === "adjusted" ? config.adjusted_base : config.mode;
      const comparison =
        reference ??
        (await runAnalysis(
          {
            ...home.configuration,
            day_offset: config.day_offset,
            ...(source === "synthetic" && {
              mode: "synthetic",
              solar_multiplier: 1,
            }),
          },
          sig,
        ));
      const scenario = await runAnalysis(config, sig);
      setResult({ comparison, scenario, config });
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to run this comparison.",
      );
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  return (
    <>
      <form className="card plan-form scenario-form" onSubmit={submit} onInvalidCapture={(event) => {
        let section = (event.target as HTMLElement).closest("details");
        while (section) {
          section.open = true;
          section = section.parentElement?.closest("details") ?? null;
        }
      }}>
        <fieldset disabled={busy}>
          <legend>{home.name}</legend>
          <p className="profile-note">Choose a change or edit the inputs. Each preset starts from the reference plan.</p>
          <div className="compare-presets" role="group" aria-label="Scenario presets">
            {presets.map((name) => (
              <button
                key={name}
                type="button"
                className="secondary-action"
                aria-pressed={preset === name}
                onClick={() => choose(name)}
              >
                {name}
              </button>
            ))}
          </div>
          <details className="scenario-inputs">
            <summary>Edit scenario inputs</summary>
            <div className="plan-inputs">
              <label>
                Analysis day
                <select
                  value={c.day_offset}
                  onChange={(e) => update({ day_offset: +e.target.value })}
                >
                  <option value={0}>Today</option>
                  <option value={1}>Tomorrow</option>
                  {[2, 3, 4, 5].map((day) => (
                    <option key={day} value={day}>
                      In {day} days
                    </option>
                  ))}
                </select>
              </label>
              <label>
                Solar source
                <select
                  value={c.mode === "adjusted" ? c.adjusted_base : c.mode}
                  onChange={(e) => {
                    const source = e.target.value as "live" | "synthetic";
                    update({
                      mode: c.solar_multiplier === 1 ? source : "adjusted",
                      adjusted_base: source,
                    });
                  }}
                >
                  <option value="live">Weather forecast</option>
                  <option value="synthetic">Simulated solar</option>
                </select>
              </label>
              <Numbers
                title="Sunlight (× forecast)"
                min={0}
                max={3}
                value={c.solar_multiplier}
                set={(solar_multiplier) => {
                  const source = c.mode === "adjusted" ? c.adjusted_base : c.mode;
                  update({
                    mode: solar_multiplier === 1 ? source : "adjusted",
                    adjusted_base: source,
                    solar_multiplier,
                  });
                }}
              />
              <Numbers
                title="Solar capacity (kW DC)"
                min={0.01}
                max={100}
                value={c.solar.rated_dc_kw}
                set={(rated_dc_kw) =>
                  update({ solar: { ...c.solar, rated_dc_kw } })
                }
              />
              <Numbers
                title="Battery capacity (kWh)"
                min={0.1}
                max={250}
                value={c.battery.capacity_kwh}
                set={(capacity_kwh) =>
                  update({ battery: { ...c.battery, capacity_kwh } })
                }
              />
              <Numbers
                title="Charge at midnight (%)"
                min={c.battery.min_soc * 100}
                max={c.battery.max_soc * 100}
                value={Math.round(c.midnight_soc * 1000) / 10}
                set={(value) =>
                  update({
                    midnight_soc: value / 100,
                    battery: { ...c.battery, initial_soc: value / 100 },
                  })
                }
              />
              <Numbers
                title="Household demand (× estimate)"
                min={0.1}
                max={3}
                value={c.demand_multiplier}
                set={(demand_multiplier) => update({ demand_multiplier })}
              />
              <label>
                Outage windows (Karachi time)
                <input
                  value={outages}
                  placeholder="18:00-22:00"
                  onChange={(e) => {
                    setOutages(e.target.value);
                    setPreset(null);
                  }}
                />
              </label>
            </div>
            <details>
              <summary>
                Inverter, reserve, tariffs, appliance windows and uncertainty
              </summary>
              {[
                [1, "Solar and inverter"],
                [2, "Battery limits and reserve"],
                [3, "Household demand and appliance windows"],
                [4, "Tariffs and outage assumptions"],
              ].map(([step, title]) => (
                <details key={title}>
                  <summary>{title}</summary>
                  <HouseholdFields
                    step={Number(step)}
                    household={draft}
                    set={(house) => {
                      setDraft(house);
                      setPreset(null);
                    }}
                    peak={peak}
                    setPeak={setPeak}
                    outages={outages}
                    setOutages={setOutages}
                    scenario
                  />
                </details>
              ))}
            </details>
          </details>
          <p className="profile-note">Solar source · {(c.mode === "adjusted" ? c.adjusted_base : c.mode) === "synthetic" ? "Sample solar day" : "Weather forecast"}. Prices are unverified.</p>
          <div className="link-row">
            <button className="primary-action">
              {busy ? "Calculating plans…" : "Run scenario comparison"}
            </button>
            <button type="button" className="text-action" onClick={() => choose(null)}>Reset inputs</button>
          </div>
        </fieldset>
      </form>
      {busy && (
        <p role="status" className="status-surface">
          Calculating appliance times, grid costs and backup for both plans.
        </p>
      )}
      {error && (
        <p className="card notice" role="alert">
          {error}
          {(c.mode === "adjusted" ? c.adjusted_base : c.mode) !== "synthetic" && (
            <button className="text-action" onClick={() => {
              update({ mode: c.solar_multiplier === 1 ? "synthetic" : "adjusted", adjusted_base: "synthetic" });
              setError("");
            }}>Use a sample solar day for the scenario</button>
          )}
        </p>
      )}
      {result && (
        <>
          <CompareScenario
            reference={result.comparison}
            result={result.scenario}
            baselineConfig={home.configuration}
            scenarioConfig={result.config}
            headingRef={resultHeading}
          />
          <details>
            <summary>Scenario weather and simulated risk</summary>
            <ForecastResult forecast={result.scenario.forecast} />
            <RiskResult analysis={result.scenario} />
          </details>
          <details>
            <summary>Scenario energy schedule</summary>
            <Schedule analysis={result.scenario} />
          </details>
        </>
      )}
      <p className="tool-help"><Link className="text-action" href="/energy-copilot?topic=compare">Compare with AI Copilot</Link></p>
    </>
  );
}

function CompareScenario({
  reference: r,
  result: a,
  baselineConfig,
  scenarioConfig,
  headingRef,
}: {
  reference: Analysis;
  result: Analysis;
  baselineConfig: Configuration;
  scenarioConfig: Configuration;
  headingRef: Ref<HTMLHeadingElement>;
}) {
  const utilization = (x: Analysis) => {
    if (x.forecast.daily_kwh <= 0.001) return "No solar";
    const used =
      0.5 *
      x.plan.intervals.reduce(
        (sum, row) => sum + row.solar_to_load_kw + row.solar_to_battery_kw,
        0,
      );
    return percent(Math.min(1, used / x.forecast.daily_kwh));
  };
  const runtime = (x: Analysis, cfg: Configuration) => {
    const load = Math.max(...x.forecast.essential_kw);
    const cap = Math.min(
      cfg.solar.inverter_ac_kw,
      cfg.battery.max_discharge_kw,
    );
    if (load <= 0.001) return "No essential load";
    if (load > cap) return "Load exceeds power limit";
    return (
      (
        ((cfg.midnight_soc - cfg.battery.min_soc) *
          cfg.battery.capacity_kwh *
          cfg.battery.discharge_efficiency) /
        load
      ).toFixed(1) + " h"
    );
  };
  const delta = (n: number) =>
    new Intl.NumberFormat("en", {
      signDisplay: "exceptZero",
      maximumFractionDigits: 2,
    }).format(n);
  const rows = [
    [
      "Estimated grid cost",
      money(r.optimized.expected_cost),
      money(a.optimized.expected_cost),
      delta(a.optimized.expected_cost - r.optimized.expected_cost) + " PKR",
    ],
    [
      "Simulated chance of serving all essentials",
      percent(r.optimized.reliability),
      percent(a.optimized.reliability),
      delta(100 * (a.optimized.reliability - r.optimized.reliability)) + " pp",
    ],
    [
      "Grid electricity used at peak prices",
      energy(r.optimized.peak_import_kwh),
      energy(a.optimized.peak_import_kwh),
      delta(a.optimized.peak_import_kwh - r.optimized.peak_import_kwh) + " kWh",
    ],
    [
      "Battery-only backup at peak essential load¹",
      runtime(r, baselineConfig),
      runtime(a, scenarioConfig),
      "—",
    ],
    ["Solar used on-site", utilization(r), utilization(a), "—"],
    [
      "Expected battery energy at midnight",
      energy(r.optimized.terminal_kwh),
      energy(a.optimized.terminal_kwh),
      delta(a.optimized.terminal_kwh - r.optimized.terminal_kwh) + " kWh",
    ],
    [
      "Expected battery throughput",
      energy(r.optimized.battery_throughput_kwh),
      energy(a.optimized.battery_throughput_kwh),
      delta(
        a.optimized.battery_throughput_kwh - r.optimized.battery_throughput_kwh,
      ) + " kWh",
    ],
    [
      "Essential electricity demand unserved",
      energy(r.optimized.expected_essential_unserved_kwh),
      energy(a.optimized.expected_essential_unserved_kwh),
      delta(
        a.optimized.expected_essential_unserved_kwh -
          r.optimized.expected_essential_unserved_kwh,
      ) + " kWh",
    ],
  ];
  const names = [
    ...new Set([
      ...r.plan.appliance_runs.map((item) => item.name),
      ...a.plan.appliance_runs.map((item) => item.name),
    ]),
  ];
  const windowOf = (result: Analysis, name: string) => {
    const item = result.plan.appliance_runs.find((run) => run.name === name);
    return item ? timeOf(item.start) + "–" + timeOf(item.end) : "Unscheduled";
  };
  const costChange = Math.round(a.optimized.expected_cost - r.optimized.expected_cost);
  return (
    <section className="plan-results compare-result">
      <h2 ref={headingRef} tabIndex={-1}>How the plan changes</h2>
      <p className="status-surface">
        {costChange === 0
          ? "Estimated grid cost is about the same."
          : `${money(Math.abs(costChange))} ${costChange < 0 ? "less" : "more"} in estimated grid cost.`}{" "}
        Simulated chance of serving all essentials goes from {percent(r.optimized.reliability)} to {percent(a.optimized.reliability)}.
      </p>
      <p className="profile-meta">
        Reference {planDate(r.forecast.valid_from)} ({r.forecast.source}) ·
        Scenario {planDate(a.forecast.valid_from)} ({a.forecast.source}).
        Differences can reflect weather, service, tariffs and ending charge.
      </p>
      <div
        className="profile-table"
        role="region"
        aria-label="Scenario comparison"
        tabIndex={0}
      >
        <table>
          <thead>
            <tr>
              <th scope="col">Estimate</th>
              <th scope="col">Reference</th>
              <th scope="col">Scenario</th>
              <th scope="col">Change</th>
            </tr>
          </thead>
          <tbody>
            {rows.map(([label, before, after, difference]) => (
              <tr key={label}>
                <th scope="row">{label}</th>
                <td>{before}</td>
                <td>{after}</td>
                <td>{difference}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <p className="profile-note">
        ¹ Constant load, no solar, starting at the assumed midnight charge.
        Backup time is an arithmetic estimate.
      </p>
      {names.length > 0 && (
        <section className="plan-results">
          <h3>Appliance windows</h3>
          <dl className="review">
            {names.map((name) => (
              <div key={name}>
                <dt>{name}</dt>
                <dd>
                  {windowOf(r, name)} → {windowOf(a, name)}
                </dd>
              </div>
            ))}
          </dl>
        </section>
      )}
    </section>
  );
}
