"use client";

import { useRouter } from "next/navigation";
import { useRef, useState, type FormEvent } from "react";
import { runAnalysis } from "../lib/analysis-api";
import {
  cloud,
  cloudRun,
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
import {
  HouseholdFields,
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
  return (
    <section className="dashboard product">
      <h1>{edit ? "My Home" : "Create my energy plan"}</h1>
      <p className="profile-meta">
        {mode === "account"
          ? "Account storage"
          : "Guest mode · configuration and analysis history are stored on this device"}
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
              scheduled_outage_slots: parseWindows(outages),
            }
          : house.configuration,
      };
      if (!payload.name) throw new Error("Give this installation a name.");
      if (mode === "account") {
        const id = savedId.current;
        const saved = await cloud<Household>(
          id ? "installations/" + id : "installations",
          id ? "PATCH" : "POST",
          payload,
        );
        savedId.current = saved.id;
        if (!edit) await cloudRun(saved.id!);
        router.push("/dashboard?installation=" + saved.id);
      } else {
        await validation(payload.configuration);
        putLocal(keys.house, payload);
        if (!edit) {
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
      setError(
        cause instanceof Error
          ? cause.message
          : "Unable to save this household.",
      );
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
  if (quick)
    return (
      <div className="setup-compact">
        <form className="card plan-form" onSubmit={advance}>
          <fieldset disabled={busy}>
            <legend>Start with the basics</legend>
            <p className="profile-note">
              Karachi weather and editable demand, equipment limits and prices
              are used as starting estimates. Add outage windows if you know
              them.
            </p>
            <div className="plan-inputs">
              <label>
                Home name
                <input
                  required
                  maxLength={80}
                  value={house.name}
                  onChange={(e) => setHouse({ ...house, name: e.target.value })}
                />
              </label>
              <label>
                Typical electricity use
                <select
                  value={c.load.preset}
                  onChange={(e) =>
                    change({
                      load: {
                        ...c.load,
                        preset: e.target.value as typeof c.load.preset,
                      },
                    })
                  }
                >
                  <option value="small">Light use</option>
                  <option value="medium">Typical use</option>
                  <option value="high">Heavy use</option>
                </select>
              </label>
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
                title="Estimated charge at midnight (%)"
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
              <label>
                Known outage windows{" "}
                <input
                  value={outages}
                  placeholder="Optional, e.g. 18:00-20:00"
                  onChange={(e) => setOutages(e.target.value)}
                />
              </label>
            </div>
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
                    Schedule {appliance.name.toLowerCase()}
                  </label>
                ),
              )}
            </div>
            <p className="profile-note">
              kW measures instantaneous power. kWh measures battery storage. You
              can enter a current charge separately when adjusting the rest of
              today.
            </p>
            <div className="link-row">
              <button className="primary-action">
                {busy ? "Creating your energy plan…" : "Create energy plan"}
              </button>
              <button
                type="button"
                className="secondary-action"
                onClick={() => {
                  setQuick(false);
                  setStep(0);
                  setError("");
                }}
              >
                Use detailed setup
              </button>
            </div>
          </fieldset>
        </form>
        {error && (
          <div className="notice card" role="alert">
            <p>{error}</p>
            {c.mode === "live" && (
              <button
                className="secondary-action"
                onClick={() => {
                  change({ mode: "synthetic" });
                  setError("");
                }}
              >
                Switch to synthetic solar
              </button>
            )}
          </div>
        )}
        {c.mode === "synthetic" && (
          <p className="profile-note">
            The plan will use synthetic solar.{" "}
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
      <ol className="steps" aria-label="Onboarding progress">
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
                  {c.load.preset} estimated load · {c.load.appliances.length}{" "}
                  flexible appliances ·{" "}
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
                ? "Saving and calculating…"
                : step < 5
                  ? "Continue"
                  : edit
                    ? "Save household"
                    : "Save and generate analysis"}
            </button>
          </div>
        </fieldset>
      </form>
      {error && (
        <div className="card notice" role="alert">
          <p>{error}</p>
          {step === 5 && c.mode === "live" && (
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
