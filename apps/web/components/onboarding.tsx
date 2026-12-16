"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { runAnalysis } from "../lib/analysis-api";
import {
  cloud,
  defaultHousehold,
  guestEntry,
  keys,
  putLocal,
  readLocal,
  validation,
  type Household,
  type Mode,
  type Preferences,
  type Saved,
} from "../lib/workspace";
import { useWorkspace } from "../lib/use-workspace";
import { SetupScan } from "./smartscan/setup-scan";
import {
  HouseholdFields,
  DemandChoice,
  Numbers,
  formatWindows,
  parseWindows,
} from "./household-fields";

export const stages = [
  "Household",
  "Solar",
  "Battery",
  "Appliances",
  "Tariff and outages",
  "Review",
];

export function Setup({ mode, edit = false }: { mode: Mode; edit?: boolean }) {
  const { state, error } = useWorkspace(mode);
  const [selected, setSelected] = useState("");
  if (error) return <p role="alert">{error}</p>;
  if (!state)
    return (
      <p role="status" className="notice">
        Loading household settings…
      </p>
    );
  const home = edit
    ? (state.homes.find(
        (h) => h.id === (selected || state.preferences.default_installation_id),
      ) ?? state.homes[0])
    : undefined;
  if (edit && mode === "account" && !home) {
    return (
      <section className="dashboard product">
        <h1>My household</h1>
        <div className="card notice">
          <p>You have not saved a household yet. Add your equipment and electricity details to personalize your plans.</p>
          <Link className="primary-action" href="/onboarding">Set up my household</Link>
        </div>
      </section>
    );
  }
  const returningHome = !edit && mode !== "account" && state.homes[0];
  if (returningHome) {
    return (
      <section className="dashboard product">
        <h1>Continue with your saved home</h1>
        <div className="home-empty card">
          <h2>{returningHome.name}</h2>
          <p>Your household is saved in this browser.</p>
          <div className="link-row">
            <Link href="/dashboard" className="primary-action">Open my dashboard</Link>
            <Link href="/household" className="secondary-action">Edit my household</Link>
          </div>
        </div>
      </section>
    );
  }
  return (
    <section className="dashboard product setup-page">
      <h1>{edit ? "My household" : "Set up your household"}</h1>
      <p className="profile-meta">
        {edit ? "Update your equipment, electricity use and outage settings. " : "Start with your solar panels and battery. "}
        {mode === "account" ? "Save your household first, then calculate a plan whenever you are ready." : "Your plans and settings stay in this browser."}
      </p>
      {edit && state.homes.length > 1 && (
        <label className="inline-field">
          Installation
          <select
            value={home?.id}
            onChange={(e) => setSelected(e.target.value)}
          >
            {state.homes.map((h) => (
              <option key={h.id} value={h.id}>
                {h.name}
              </option>
            ))}
          </select>
        </label>
      )}
      <Wizard
        key={home?.id ?? "new"}
        home={home}
        mode={mode}
        edit={edit}
        preferences={state.preferences}
      />
    </section>
  );
}

function Wizard({
  home,
  edit,
  mode,
  preferences,
}: {
  home?: Household;
  edit: boolean;
  mode: Mode;
  preferences: Preferences;
}) {
  const router = useRouter();
  const [house, setHouse] = useState<Household>(
    home ?? {
      ...defaultHousehold,
      configuration: {
        ...defaultHousehold.configuration,
        day_offset: preferences.day_offset,
        scheduled_outage_slots: [],
        risk: {
          ...defaultHousehold.configuration.risk,
          count: preferences.scenario_count,
          target_reliability: preferences.target_reliability,
        },
      },
    },
  );
  const [quick, setQuick] = useState(!edit);
  const [confirmedInputs, setConfirmedInputs] = useState(false);
  const [quickOutage, setQuickOutage] = useState(false);
  const [quickStart, setQuickStart] = useState("18:00");
  const [quickEnd, setQuickEnd] = useState("20:00");
  const [offerSample, setOfferSample] = useState(false);
  const [step, setStep] = useState(0),
    [error, setError] = useState(""),
    [busy, setBusy] = useState(false);
  const working = useRef(false);
  const savedId = useRef(home?.id);
  const [peak, setPeak] = useState(
    formatWindows(house.configuration.tariff.peak_slots),
  );
  const [outages, setOutages] = useState(
    formatWindows(house.configuration.scheduled_outage_slots),
  );
  async function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working.current) return;
    setError("");
    setOfferSample(false);
    let planning = false;
    try {
      if (step === 2) {
        const c = house.configuration;
        if (
          c.battery.min_soc >= c.battery.max_soc ||
          c.midnight_soc < c.battery.min_soc ||
          c.midnight_soc > c.battery.max_soc
        )
          throw new Error(
            "Starting charge must fit between the minimum and maximum charge.",
          );
        if (
          c.policy.terminal_soc !== null &&
          c.policy.terminal_soc > c.battery.max_soc
        )
          throw new Error("Final charge exceeds the battery maximum.");
      }
      if (
        step === 3 &&
        house.configuration.load.appliances.some(
          (a) => a.first_slot + a.slots > a.end_slot,
        )
      )
        throw new Error(
          "Each appliance runtime must fit inside its operating window.",
        );
      if (step === 4) {
        const peakSlots =
          house.configuration.tariff.mode === "flat" ? [] : parseWindows(peak);
        if (
          house.configuration.tariff.mode === "time_of_use" &&
          (!peakSlots.length ||
            house.configuration.tariff.peak_price <
              house.configuration.tariff.off_peak_price)
        )
          throw new Error(
            "Provide a peak window and a price at least as high as off-peak.",
          );
        setHouse({
          ...house,
          configuration: {
            ...house.configuration,
            scheduled_outage_slots: parseWindows(outages),
            tariff: { ...house.configuration.tariff, peak_slots: peakSlots },
          },
        });
      }
      if (!quick && step < 5) {
        setStep(step + 1);
        return;
      }
      working.current = true;
      setBusy(true);
      const payload = {
        name: house.name.trim(),
        household_size: house.household_size,
        configuration: quick
          ? {
              ...house.configuration,
              scheduled_outage_slots: quickOutage
                ? parseWindows(quickStart + "-" + quickEnd)
                : [],
            }
          : house.configuration,
      };
      if (!payload.name) throw new Error("Give this installation a name.");
      if (quick && !confirmedInputs) throw new Error("Review and confirm your household estimates first.");
      if (mode === "account") {
        const id = savedId.current;
        const saved = await cloud<Household>(
          id ? "installations/" + id : "installations",
          id ? "PATCH" : "POST",
          payload,
        );
        if (!saved.id) throw new Error("The saved household could not be identified. Reload your account before retrying.");
        savedId.current = saved.id;
        // Saving must succeed independently of weather and solver availability.
        // A fresh navigation reads the just-saved household instead of a prefetched route.
        // Intentional full reload after a cloud mutation; do not reuse a stale prefetched workspace.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/dashboard?installation=" + encodeURIComponent(saved.id));
      } else {
        await validation(payload.configuration);
        putLocal(keys.house, payload);
        if (!edit) {
          planning = true;
          const result = await runAnalysis(
            payload.configuration,
            new AbortController().signal,
          );
          putLocal(
            keys.history,
            [
              guestEntry(payload, result),
              ...readLocal<Saved[]>(keys.history, []),
            ].slice(0, 8),
          );
        }
        router.push("/dashboard");
      }
    } catch (cause) {
      if (
        cause instanceof TypeError ||
        (cause instanceof Error && cause.name === "TimeoutError")
      ) {
        setError(
          "GridPulse couldn’t reach the planning service. Check your connection and try again.",
        );
      } else {
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to save this household.",
        );
        setOfferSample(planning && house.configuration.mode === "live");
      }
    } finally {
      working.current = false;
      setBusy(false);
    }
  }
  const c = house.configuration;
  const fields = {
    household: house,
    set: setHouse,
    peak,
    setPeak,
    outages,
    setOutages,
  };
  function change(values: Partial<Household["configuration"]>) {
    setHouse({ ...house, configuration: { ...c, ...values } });
  }
  function toggleAppliance(appliance: (typeof c.load.appliances)[number]) {
    const included = c.load.appliances.some(
      (item) => item.name === appliance.name,
    );
    change({
      load: {
        ...c.load,
        appliances: included
          ? c.load.appliances.filter((item) => item.name !== appliance.name)
          : [...c.load.appliances, appliance],
      },
    });
  }
  const smartScan = (
    <details className="setup-import">
      <summary>Use a bill or equipment label</summary>
      <SetupScan
        configuration={c}
        mode={mode}
        installation={home?.id}
        apply={change}
      />
    </details>
  );
  if (quick)
    return (
      <div className="setup-compact">
        <form className="card plan-form" onSubmit={advance} onInvalidCapture={(event) => {
          const group = (event.target as HTMLElement).closest("details");
          for (let section = group; section; section = section.parentElement?.closest("details") ?? null) {
            section.open = true;
          }
        }}>
          <fieldset disabled={busy}>
            <legend>Solar and battery</legend>
            <p className="setup-intro">
              Enter your own equipment ratings. Presets are starting estimates, not measured data.
            </p>
            <div
              className="setup-presets"
              role="group"
              aria-label="Equipment presets"
            >
              {[
                { name: "Compact", solar: 3, inverter: 3, battery: 5 },
                { name: "Typical", solar: 6, inverter: 5, battery: 10 },
                { name: "Larger", solar: 8, inverter: 6, battery: 15 },
              ].map((preset) => (
                <button
                  key={preset.name}
                  className="secondary-action"
                  type="button"
                  aria-pressed={
                    c.solar.rated_dc_kw === preset.solar &&
                    c.battery.capacity_kwh === preset.battery
                  }
                  onClick={() =>
                    change({
                      solar: {
                        ...c.solar,
                        rated_dc_kw: preset.solar,
                        inverter_ac_kw: preset.inverter,
                      },
                      battery: { ...c.battery, capacity_kwh: preset.battery },
                    })
                  }
                >
                  {preset.name}
                </button>
              ))}
            </div>
            <div className="plan-inputs">
              <Numbers
                title="Solar panel capacity (kW)"
                value={c.solar.rated_dc_kw}
                min={0.01}
                max={100}
                set={(rated_dc_kw) =>
                  change({ solar: { ...c.solar, rated_dc_kw } })
                }
              />
              <Numbers
                title="Battery capacity (kWh)"
                value={c.battery.capacity_kwh}
                min={0.1}
                max={250}
                set={(capacity_kwh) =>
                  change({ battery: { ...c.battery, capacity_kwh } })
                }
              />
              <Numbers
                title="Starting charge at midnight (%)"
                value={Math.round(c.midnight_soc * 1000) / 10}
                min={c.battery.min_soc * 100}
                max={c.battery.max_soc * 100}
                set={(value) =>
                  change({
                    midnight_soc: value / 100,
                    battery: { ...c.battery, initial_soc: value / 100 },
                  })
                }
              />
            </div>
            <p className="setup-charge-note">
              Use the charge you expect at midnight. To use your current charge, open Backup.
            </p>
            <p className="profile-note">
              Equipment limits and prices start as editable assumptions.
            </p>
            <details className="setup-part" open>
              <summary>Electricity use, appliances and power cuts</summary>
              <DemandChoice
                method={c.load.method}
                monthly={c.load.monthly_kwh}
                onMonthly={(monthly_kwh) =>
                  change({ load: { ...c.load, monthly_kwh } })
                }
                onChange={(method) => change({ load: { ...c.load, method } })}
              />
              <section className="setup-part">
                <h2>Appliances to schedule</h2>
                <div className="plan-options">
                  {defaultHousehold.configuration.load.appliances.map(
                    (appliance) => (
                      <label key={appliance.name}>
                        <input
                          type="checkbox"
                          checked={c.load.appliances.some(
                            (item) => item.name === appliance.name,
                          )}
                          onChange={() => toggleAppliance(appliance)}
                        />{" "}
                        {appliance.name}
                      </label>
                    ),
                  )}
                </div>
                <p className="setup-charge-note">
                  Everyday use from lights, fans and the fridge starts with a
                  household estimate you can edit.
                </p>
              </section>
              <section className="setup-part">
                <h2>Expected power cut</h2>
                <label className="outage-toggle">
                  <input
                    type="checkbox"
                    checked={quickOutage}
                    onChange={(event) => setQuickOutage(event.target.checked)}
                  />{" "}
                  I know when the grid is expected to go off
                </label>
                {quickOutage && (
                  <div className="plan-inputs">
                    <label>
                      From
                      <input
                        type="time"
                        step={1800}
                        required
                        value={quickStart}
                        onChange={(event) => setQuickStart(event.target.value)}
                      />
                    </label>
                    <label>
                      Until
                      <input
                        type="time"
                        step={1800}
                        required
                        value={quickEnd}
                        onChange={(event) => setQuickEnd(event.target.value)}
                      />
                    </label>
                  </div>
                )}
              </section>
              <details open>
                <summary>Home name and typical usage</summary>
                <div className="plan-inputs">
                  <label>
                    Home name
                    <input
                      required
                      maxLength={80}
                      value={house.name}
                      onChange={(event) =>
                        setHouse({ ...house, name: event.target.value })
                      }
                    />
                  </label>
                  <label>
                    Typical electricity use
                    <select
                      value={c.load.preset}
                      onChange={(event) =>
                        change({
                          load: {
                            ...c.load,
                            preset: event.target.value as typeof c.load.preset,
                          },
                        })
                      }
                    >
                      <option value="small">Light use</option>
                      <option value="medium">Typical use</option>
                      <option value="high">Heavy use</option>
                    </select>
                  </label>
                </div>
              </details>
            </details>
            <label className="gp-confirm-inputs">
              <input type="checkbox" required checked={confirmedInputs} onChange={(event) => setConfirmedInputs(event.target.checked)} />
              <span>I have reviewed the equipment and electricity estimates for my home.</span>
            </label>
            <div className="link-row">
              <button className="primary-action">
                {busy ? "Saving household…" : "Save household and open dashboard"}
              </button>
              <button
                type="button"
                className="text-action"
                onClick={() => {
                  if (quickOutage) setOutages(quickStart + "-" + quickEnd);
                  setQuick(false);
                  setStep(0);
                  setError("");
                }}
              >
                Advanced setup
              </button>
            </div>
          </fieldset>
        </form>
        {smartScan}
        {error && (
          <div className="notice card" role="alert">
            <p>{error}</p>
            {offerSample && (
              <button
                className="secondary-action"
                onClick={() => {
                  change({ mode: "synthetic" });
                  setError("");
                }}
              >
                Use a sample solar day
              </button>
            )}
          </div>
        )}
        {c.mode === "synthetic" && (
          <p className="profile-note">
            This plan uses a sample solar day.{" "}
            <button
              type="button"
              className="text-action"
              onClick={() => change({ mode: "live" })}
            >
              Use weather forecast
            </button>
          </p>
        )}
      </div>
    );
  return (
    <>
      <p className="profile-note setup-progress">Step {step + 1} of {stages.length}</p>
      <ol className="steps setup-stages" aria-label="Setup sections">
        {stages.map((name, i) => (
          <li key={name} aria-current={i === step ? "step" : undefined}>
            {name}
          </li>
        ))}
      </ol>
      <form className="card plan-form" onSubmit={advance}>
        <fieldset disabled={busy}>
          <legend>{stages[step]}</legend>
          {step < 5 ? (
            <HouseholdFields step={step} {...fields} />
          ) : (
            <dl className="review">
              <div>
                <dt>Installation</dt>
                <dd>
                  {house.name} · {house.household_size} residents
                </dd>
              </div>
              <div>
                <dt>Solar and inverter</dt>
                <dd>
                  {c.solar.rated_dc_kw} kW DC · {c.solar.inverter_ac_kw} kW AC ·{" "}
                  {c.mode}
                </dd>
              </div>
              <div>
                <dt>Battery</dt>
                <dd>
                  {c.battery.capacity_kwh} kWh ·{" "}
                  {Math.round(c.midnight_soc * 100)}% at midnight ·{" "}
                  {Math.round(c.policy.reserve_soc * 100)}% preferred reserve
                </dd>
              </div>
              <div>
                <dt>Demand and tariff</dt>
                <dd>
                  {c.load.method === "smart" ? "Smart" : c.load.preset}{" "}
                  estimated load · {c.load.appliances.length} flexible
                  appliances ·{" "}
                  {c.tariff.mode === "flat" ? "Flat rate" : "Time of use"}
                </dd>
              </div>
              <div>
                <dt>Scheduled outages</dt>
                <dd>{outages || "None"}</dd>
              </div>
            </dl>
          )}
          <div className="link-row">
            {!edit && (
              <button
                type="button"
                className="secondary-action"
                onClick={() => {
                  setQuick(true);
                  setStep(0);
                  setError("");
                }}
              >
                Back to quick setup
              </button>
            )}
            {step > 0 && (
              <button
                type="button"
                className="secondary-action"
                onClick={() => {
                  setStep(step - 1);
                  setError("");
                }}
              >
                Back
              </button>
            )}
            <button className="primary-action">
              {busy
                ? "Saving household…"
                : step < 5
                  ? "Continue"
                  : edit
                    ? "Save household"
                    : "Save household and open dashboard"}
            </button>
          </div>
        </fieldset>
      </form>
      {smartScan}
      {error && (
        <div className="card notice" role="alert">
          <p>{error}</p>
          {offerSample && (
            <button
              className="secondary-action"
              onClick={() => {
                setHouse({
                  ...house,
                  configuration: { ...c, mode: "synthetic" },
                });
                setError("");
              }}
            >
              Use synthetic solar and retry
            </button>
          )}
        </div>
      )}
    </>
  );
}
