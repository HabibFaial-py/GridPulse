"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, type FormEvent } from "react";
import { locations } from "../lib/personalization";
import { useWorkspaceSession } from "./workspace-session";
import {
  cloud,
  defaultHousehold,
  keys,
  putLocal,
  validation,
  type Household,
  type Mode,
  type Preferences,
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

const stages = ["Home", "Equipment", "Review"];

export function Setup({ mode, edit = false }: { mode: Mode; edit?: boolean }) {
  const { state, error } = useWorkspace(mode);
  const [selected, setSelected] = useState("");
  if (error) return <p role="alert">{error} <button className="text-action" onClick={() => window.location.reload()}>Try again</button></p>;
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
        {edit ? "Change your home details, equipment or power cuts." : "Start with estimates. You can adjust them at any time."}
      </p>
      {edit && mode === "account" && <Link className="text-action" href="/onboarding">Add another home</Link>}
      {edit && state.homes.length > 1 && (
        <label className="inline-field">
          Choose a home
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
  const session = useWorkspaceSession();
  const { saveDraft } = session;
  const draft = edit ? undefined : session.draft;
  const [house, setHouse] = useState<Household>(() => {
    const location = locations.find(item => item.city === session.city) ?? locations[0];
    const base = defaultHousehold.configuration;
    return home ?? draft?.house ?? {
      ...defaultHousehold,
      name: "My home",
      configuration: {
        ...base,
        latitude: location.latitude,
        longitude: location.longitude,
        day_offset: preferences.day_offset,
        scheduled_outage_slots: [],
        risk: { ...base.risk, count: preferences.scenario_count, target_reliability: preferences.target_reliability },
      },
    };
  });
  const c = house.configuration;
  const [step, setStep] = useState(draft?.step ?? 0);
  const [equipment, setEquipment] = useState(edit ? "Both" : draft?.equipment ?? "");
  const [peak, setPeak] = useState(draft?.peak ?? formatWindows(c.tariff.peak_slots));
  const [outages, setOutages] = useState(draft?.outages ?? formatWindows(c.scheduled_outage_slots));
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const working = useRef(false);
  const heading = useRef<HTMLHeadingElement>(null);
  const city = locations.find(item => item.latitude === c.latitude && item.longitude === c.longitude);
  const reference = step === 1 && equipment && equipment !== "Both";
  useEffect(() => {
    if (!edit) saveDraft({ house, step, equipment, peak, outages });
  }, [edit, saveDraft, house, step, equipment, peak, outages]);

  function move(next: number) {
    setError("");
    setStep(next);
    heading.current?.focus({ preventScroll: true });
    heading.current?.scrollIntoView({ block: "start" });
  }
  function change(values: Partial<Household["configuration"]>) {
    setHouse({ ...house, configuration: { ...c, ...values } });
  }
  function advanced(index: number, title: string) {
    return (
      <details>
        <summary>{title}</summary>
        <HouseholdFields step={index} household={house} set={setHouse}
          peak={peak} setPeak={setPeak} outages={outages} setOutages={setOutages} advanced />
      </details>
    );
  }
  async function advance(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (working.current || reference) return;
    setError("");
    try {
      if (!house.name.trim()) throw new Error("Give your home a name.");
      if (step === 1) {
        if (equipment !== "Both") throw new Error("Choose your equipment to continue.");
        if (c.battery.min_soc >= c.battery.max_soc || c.midnight_soc < c.battery.min_soc ||
            c.midnight_soc > c.battery.max_soc)
          throw new Error("Starting charge must fit between the minimum and maximum charge.");
        if (c.policy.terminal_soc !== null && c.policy.terminal_soc > c.battery.max_soc)
          throw new Error("Final charge exceeds the battery maximum.");
      }
      if (step < 2) {
        move(step + 1);
        return;
      }
      if (c.load.appliances.some(a => a.first_slot + a.slots > a.end_slot))
        throw new Error("Each appliance runtime must fit inside its operating window.");
      const peakSlots = c.tariff.mode === "flat" ? [] : parseWindows(peak);
      if (c.tariff.mode === "time_of_use" && (!peakSlots.length || c.tariff.peak_price < c.tariff.off_peak_price))
        throw new Error("Enter peak hours and a price at least as high as off-peak.");
      const payload = {
        name: house.name.trim(),
        household_size: house.household_size,
        configuration: {
          ...c,
          scheduled_outage_slots: parseWindows(outages),
          tariff: { ...c.tariff, peak_slots: peakSlots },
        },
      };
      working.current = true;
      setBusy(true);
      if (mode === "account") {
        const saved = await cloud<Household>(
          home?.id ? "installations/" + home.id : "installations",
          home?.id ? "PATCH" : "POST",
          payload,
        );
        if (!saved.id) throw new Error("Check your saved households before retrying.");
        if (!edit) saveDraft();
        // Refresh workspace data after the cloud mutation.
        // eslint-disable-next-line @next/next/no-location-assign-relative-destination
        window.location.assign("/dashboard?installation=" + encodeURIComponent(saved.id));
      } else {
        await validation(payload.configuration);
        putLocal(keys.house, payload);
        saveDraft();
        router.push("/dashboard");
      }
    } catch (cause) {
      working.current = false;
      setBusy(false);
      setError(cause instanceof Error ? cause.message : "Unable to save. Check your connection and try again.");
    }
  }

  return (
    <>
      <ol className="journey" aria-label="Setup progress">
        {stages.map((stage, index) => (
          <li key={stage} aria-current={step === index ? "step" : undefined}>
            <button type="button" disabled={busy || index >= step} onClick={() => move(index)}>
              {index + 1}. {stage}
            </button>
          </li>
        ))}
      </ol>
      <div className="card setup-sheet">
        <h2 ref={heading} tabIndex={-1}>
          {["Who lives here?", "What powers your home?", "Does this look right?"][step]}
        </h2>
        {step === 1 && equipment === "Both" && (
          <details className="setup-import">
            <summary>SmartScan a bill or equipment label</summary>
            <SetupScan configuration={c} mode={mode} installation={home?.id} apply={change} />
          </details>
        )}
        <form className="plan-form" onSubmit={advance} onInvalidCapture={event => {
          const section = (event.target as HTMLElement).closest("details");
          if (section) section.open = true;
        }}>
          <fieldset disabled={busy} key={step}>
            {step === 0 && (
              <>
                <p>Use your nearest city for solar weather. All schedules follow Pakistan time.</p>
                {!edit && !session.city && <p className="profile-note">Karachi is the starting example. Choose your city or set coordinates in Advanced settings.</p>}
                <div className="plan-inputs">
                  <label>City
                    <select value={city?.city ?? ""} onChange={event => {
                      const place = locations.find(item => item.city === event.target.value);
                      if (place) change({ latitude: place.latitude, longitude: place.longitude });
                    }}>
                      {!city && <option value="">Custom coordinates</option>}
                      {locations.map(place => <option key={place.city}>{place.city}</option>)}
                    </select>
                  </label>
                  <label>Home name
                    <input required maxLength={80} value={house.name}
                      onChange={event => setHouse({ ...house, name: event.target.value })} />
                  </label>
                  <Numbers title="People at home" value={house.household_size} min={1} max={30} step={1}
                    set={household_size => setHouse({ ...house, household_size })} />
                </div>
                <fieldset className="choices">
                  <legend>Typical electricity use</legend>
                  {(["small", "medium", "high"] as const).map((preset, index) => (
                    <label key={preset}>
                      <input type="radio" name="usage" checked={c.load.preset === preset}
                        onChange={() => change({ load: { ...c.load, preset } })} />
                      {["Light", "Typical", "Heavy"][index]}
                    </label>
                  ))}
                </fieldset>
                <details open={c.load.method === "smart"}>
                  <summary>Use monthly units instead (optional)</summary>
                  <DemandChoice method={c.load.method} monthly={c.load.monthly_kwh}
                    onMonthly={monthly_kwh => change({ load: { ...c.load, monthly_kwh } })}
                    onChange={method => change({ load: { ...c.load, method } })} />
                </details>
                {advanced(0, "Advanced settings · coordinates and forecast")}
              </>
            )}
            {step === 1 && (
              <>
                <fieldset className="choices">
                  <legend>Do you have solar panels and a battery?</legend>
                  {["Both", "Solar only", "Battery only", "Neither"].map(choice => (
                    <label key={choice}>
                      <input type="radio" required name="equipment" checked={equipment === choice}
                        onChange={() => setEquipment(choice)} />
                      {choice}
                    </label>
                  ))}
                </fieldset>
                {reference && (
                  <div className="reference-note">
                    <h3>Explore a simulated Karachi home</h3>
                    <p>Personal plans need both panels and a battery. Try the Digital Twin with sample equipment, or use your own bills without saving a household.</p>
                    <div className="link-row">
                      <Link href="/twin" className="primary-action">Explore Digital Twin</Link>
                      <Link href="/bills" className="text-action">My bills</Link>
                      {equipment === "Battery only" && <Link href="/outage" className="text-action">Estimate backup</Link>}
                    </div>
                  </div>
                )}
                {equipment === "Both" && (
                  <>
                    <p>{edit ? "Check your saved ratings." : "These are editable estimates. Match them to the labels on your system."}</p>
                    <div className="plan-inputs">
                      <Numbers title="Solar panels (kW)" value={c.solar.rated_dc_kw} min={0.1} max={100}
                        set={rated_dc_kw => change({ solar: { ...c.solar, rated_dc_kw } })} />
                      <Numbers title="Battery size (kWh)" value={c.battery.capacity_kwh} min={0.1} max={250}
                        set={capacity_kwh => change({ battery: { ...c.battery, capacity_kwh } })} />
                      <Numbers title="Charge at midnight (%)" value={+(c.midnight_soc * 100).toFixed(5)}
                        min={c.battery.min_soc * 100} max={c.battery.max_soc * 100}
                        set={value => change({ midnight_soc: value / 100, battery: { ...c.battery, initial_soc: value / 100 } })} />
                    </div>
                    {advanced(1, "Advanced settings · panels and inverter")}
                    {advanced(2, "Advanced settings · battery and reserve")}
                  </>
                )}
              </>
            )}
            {step === 2 && (
              <>
                <div className="reference-note">
                  <h3>{house.name} · {city?.city ?? "Custom location"} · {house.household_size} people</h3>
                  <p>{c.solar.rated_dc_kw} kW solar · {c.solar.inverter_ac_kw} kW inverter · {c.battery.capacity_kwh} kWh battery at {Math.round(c.midnight_soc * 100)}% at midnight.</p>
                  <p>{c.load.method === "smart" ? c.load.monthly_kwh ? c.load.monthly_kwh + " units per month" : "Estimated monthly use" : "Usage preset · " + c.load.preset} · {c.mode === "synthetic" ? "Sample solar day" : c.mode === "adjusted" ? "Adjusted " + c.adjusted_base + " solar" : "Weather forecast requested"}.</p>
                  <p>Unverified rates per unit · PKR {c.tariff.off_peak_price}{c.tariff.mode === "time_of_use" && " off-peak, PKR " + c.tariff.peak_price + " peak (" + peak + ")"}.</p>
                </div>
                <fieldset className="choices">
                  <legend>Appliances to schedule</legend>
                  {defaultHousehold.configuration.load.appliances.map(appliance => {
                    const included = c.load.appliances.some(item => item.name === appliance.name);
                    return (
                      <label key={appliance.name}>
                        <input type="checkbox" checked={included} onChange={() => {
                          const appliances = included ? c.load.appliances.filter(item => item.name !== appliance.name) : [...c.load.appliances, appliance];
                          change({ load: { ...c.load, appliances } });
                        }} />
                        {appliance.name}
                      </label>
                    );
                  })}
                </fieldset>
                <p>Scheduled loads · {c.load.appliances.map(item => item.name).join(", ") || "None"}. Lights, fans and fridge use are estimated separately.</p>
                <label>Expected power cuts (optional)
                  <input placeholder="18:00-20:00" maxLength={600} value={outages} onChange={event => setOutages(event.target.value)} />
                  <span className="profile-note">Use half-hour times. Separate multiple periods with commas.</span>
                </label>
                {advanced(3, "Advanced settings · appliance use and timing")}
                {advanced(4, "Advanced settings · rates and outages")}
                <label className="gp-confirm-inputs">
                  <input type="checkbox" required />
                  I’ve checked the equipment, prices and estimates.
                </label>
              </>
            )}
            {error && <p role="alert" className="notice">{error}</p>}
            <div className="link-row">
              {step > 0 && <button type="button" className="secondary-action" onClick={() => move(step - 1)}>Back</button>}
              {!reference && <button type="submit" className="primary-action">
                {busy ? "Saving…" : step === 2 ? "Save my home" : "Continue"}
              </button>}
              {!edit && !busy && <Link href="/dashboard" className="text-action">Finish later</Link>}
            </div>
          </fieldset>
        </form>
      </div>
      {!edit && <p className="profile-note">You can resume while this workspace stays open. Refreshing clears unsaved details.</p>}
    </>
  );
}
