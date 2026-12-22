"use client";

import type { Configuration, Household } from "../lib/workspace";

type NumberProps = {
  title: string;
  value: number | null;
  set: (value: number) => void;
  min?: number;
  max: number;
  step?: string | number;
  empty?: () => void;
};
export function Numbers({
  title,
  value,
  set,
  min = 0,
  max,
  step = "any",
  empty,
}: NumberProps) {
  return (
    <label>
      {title}
      <input
        type="number"
        min={min}
        max={max}
        step={step}
        required={!empty}
        value={value ?? ""}
        placeholder={empty ? "Preset default" : undefined}
        onChange={(e) => {
          if (e.target.value === "") {
            if (empty) empty();
          } else set(e.target.valueAsNumber);
        }}
      />
    </label>
  );
}

export function slotLabel(slot: number) {
  return (
    String(Math.floor(slot / 2)).padStart(2, "0") +
    ":" +
    (slot % 2 ? "30" : "00")
  );
}
export function formatWindows(values: number[]) {
  const slots = [...new Set(values)].sort((a, b) => a - b);
  const result: string[] = [];
  for (let i = 0; i < slots.length; i++) {
    const first = slots[i];
    while (i + 1 < slots.length && slots[i + 1] === slots[i] + 1) i++;
    result.push(slotLabel(first) + "-" + slotLabel(slots[i] + 1));
  }
  return result.join(", ");
}

export function parseWindows(value: string) {
  const slots = new Set<number>();
  function boundary(text: string) {
    if (!/^(?:(?:[01]\d|2[0-3]):(?:00|30)|24:00)$/.test(text))
      throw new Error("Use half-hour times, such as 18:00-22:00.");
    const [hours, minutes] = text.split(":").map(Number);
    return hours * 2 + minutes / 30;
  }
  for (const item of value
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean)) {
    const parts = item.split("-").map((s) => s.trim());
    if (parts.length !== 2)
      throw new Error("Separate outage or tariff windows with commas.");
    const start = boundary(parts[0]),
      end = boundary(parts[1]);
    if (end <= start)
      throw new Error("Each window must end later on the same day.");
    for (let slot = start; slot < end; slot++) slots.add(slot);
  }
  return [...slots].sort((a, b) => a - b);
}

export function DemandChoice({
  method = "manual",
  onChange,
  monthly,
  onMonthly,
}: {
  method?: Configuration["load"]["method"];
  onChange: (method: Configuration["load"]["method"]) => void;
  monthly?: number | null;
  onMonthly: (value: number | null) => void;
}) {
  return (
    <div className="setup-part">
      <label className="inline-field">
        Household electricity use
        <select
          value={method}
          onChange={(event) =>
            onChange(event.target.value === "smart" ? "smart" : "manual")
          }
        >
          <option value="manual">Use my household preset</option>
          <option value="smart">Estimate from monthly use (experimental)</option>
        </select>
      </label>
      <p className="setup-charge-note">
        {method === "smart"
          ? "Uses past electricity use from Pakistani homes. Your home may differ considerably. Your essential loads and scheduled appliances take priority. This replaces other fixed load estimates."
          : "Use household presets or enter your own appliance estimates in advanced setup."}
      </p>
      {method === "smart" && (
        <label className="inline-field">
          Total home use over 30 days (kWh, optional)
          <input
            type="number"
            min="0.1"
            max="6000"
            step="any"
              placeholder="Use the typical profile"
            value={monthly ?? ""}
            onChange={(event) =>
              onMonthly(event.target.value ? event.target.valueAsNumber : null)
            }
          />
          <span className="profile-note">
            Include power used from solar and batteries. Leave blank if your
            bill only shows grid imports.
          </span>
        </label>
      )}
    </div>
  );
}

export function HouseholdFields({
  step,
  household,
  set,
  peak,
  outages,
  setPeak,
  setOutages,
  scenario = false,
  advanced = false,
}: {
  step: number;
  household: Household;
  set: (value: Household) => void;
  peak: string;
  outages: string;
  setPeak: (value: string) => void;
  setOutages: (value: string) => void;
  scenario?: boolean;
  advanced?: boolean;
}) {
  const c = household.configuration;
  function change(values: Partial<Configuration>) {
    set({ ...household, configuration: { ...c, ...values } });
  }
  function battery(values: Partial<Configuration["battery"]>) {
    change({ battery: { ...c.battery, ...values } });
  }
  function solar(values: Partial<Configuration["solar"]>) {
    change({ solar: { ...c.solar, ...values } });
  }
  function tariff(values: Partial<Configuration["tariff"]>) {
    change({ tariff: { ...c.tariff, ...values } });
  }
  function load(values: Partial<Configuration["load"]>) {
    change({ load: { ...c.load, ...values } });
  }
  function risk(values: Partial<Configuration["risk"]>) {
    change({ risk: { ...c.risk, ...values } });
  }
  function policy(values: Partial<Configuration["policy"]>) {
    change({ policy: { ...c.policy, ...values } });
  }
  if (step === 0)
    return (
      <div className="plan-inputs">
        {!scenario && !advanced && (
          <>
            <label>
              Installation name
              <input
                type="text"
                required
                maxLength={80}
                value={household.name}
                onChange={(e) => set({ ...household, name: e.target.value })}
              />
            </label>
            <Numbers
              title="Household size"
              value={household.household_size}
              set={(value) => set({ ...household, household_size: value })}
              min={1}
              max={30}
              step={1}
            />
          </>
        )}
        {!advanced && <label>
          Consumption preset
          <select
            value={c.load.preset}
            onChange={(e) =>
              load({
                preset: e.target.value as Configuration["load"]["preset"],
              })
            }
          >
            <option value="small">Small household</option>
            <option value="medium">Medium household</option>
            <option value="high">High consumption</option>
          </select>
        </label>}
        <Numbers
          title="Latitude (°)"
          value={c.latitude}
          set={(latitude) => change({ latitude })}
          min={-89}
          max={89}
        />
        <Numbers
          title="Longitude (°)"
          value={c.longitude}
          set={(longitude) => change({ longitude })}
          min={-180}
          max={180}
        />
        <label>
          Solar source
          <select
            value={c.mode}
            onChange={(e) =>
              change({
                mode: e.target.value as Configuration["mode"],
                solar_multiplier: 1,
              })
            }
          >
            <option value="live">Live weather forecast</option>
            <option value="synthetic">Synthetic solar curve</option>
            {scenario && <option value="adjusted">Adjusted solar curve</option>}
          </select>
        </label>
        {scenario && c.mode === "adjusted" && (
          <>
            <label>
              Adjusted solar source
              <select
                value={c.adjusted_base}
                onChange={(e) =>
                  change({
                    adjusted_base: e.target
                      .value as Configuration["adjusted_base"],
                  })
                }
              >
                <option value="live">Weather forecast</option>
                <option value="synthetic">Synthetic</option>
              </select>
            </label>
            <Numbers
              title="Solar multiplier"
              value={c.solar_multiplier}
              set={(solar_multiplier) => change({ solar_multiplier })}
              max={3}
            />
          </>
        )}
        {scenario && (
          <Numbers
            title="Demand multiplier"
            value={c.demand_multiplier}
            set={(demand_multiplier) => change({ demand_multiplier })}
            min={0.1}
            max={3}
          />
        )}
      </div>
    );
  if (step === 1)
    return (
      <>
        <div className="link-row">
          <button
            type="button"
            className="secondary-action"
            onClick={() => solar({ rated_dc_kw: 3, inverter_ac_kw: 3 })}
          >
            3 kW preset
          </button>
          <button
            type="button"
            className="secondary-action"
            onClick={() => solar({ rated_dc_kw: 6, inverter_ac_kw: 5 })}
          >
            6 kW preset
          </button>
        </div>
        <div className="plan-inputs">
          <Numbers
            title="Solar array (kW DC)"
            value={c.solar.rated_dc_kw}
            set={(rated_dc_kw) => solar({ rated_dc_kw })}
            min={0.1}
            max={100}
          />
          <Numbers
            title="Inverter limit (kW AC)"
            value={c.solar.inverter_ac_kw}
            set={(inverter_ac_kw) => solar({ inverter_ac_kw })}
            min={0.1}
            max={100}
          />
          <Numbers
            title="Orientation (° clockwise from north)"
            value={c.solar.panel_azimuth_deg}
            set={(panel_azimuth_deg) => solar({ panel_azimuth_deg })}
            max={359.99}
          />
          <Numbers
            title="Panel tilt (°)"
            value={c.solar.panel_tilt_deg}
            set={(panel_tilt_deg) => solar({ panel_tilt_deg })}
            max={90}
          />
          <Numbers
            title="Pre-inverter losses (%)"
            value={+(c.solar.system_loss_fraction * 100).toFixed(5)}
            set={(v) => solar({ system_loss_fraction: v / 100 })}
            max={99}
          />
        </div>
      </>
    );
  if (step === 2)
    return (
      <>
        <p className="profile-note">
          Starting charge refers to midnight on the planning date. Use your
          equipment specifications for charge limits.
        </p>
        <div className="plan-inputs">
          <Numbers
            title="Battery capacity (kWh)"
            value={c.battery.capacity_kwh}
            set={(capacity_kwh) => battery({ capacity_kwh })}
            min={0.1}
            max={250}
          />
          <label>
            Chemistry
            <select
              value={c.battery.chemistry}
              onChange={(e) => battery({ chemistry: e.target.value })}
            >
              <option value="lfp">Lithium iron phosphate</option>
              <option value="nmc">Lithium NMC</option>
              <option value="lead_acid">Lead-acid</option>
              <option value="other">Other</option>
            </select>
          </label>
          <Numbers
            title="Starting charge (%)"
            value={+(c.midnight_soc * 100).toFixed(5)}
            set={(v) =>
              change({
                midnight_soc: v / 100,
                battery: { ...c.battery, initial_soc: v / 100 },
              })
            }
            max={100}
          />
          {(
            [
              ["min_soc", "Minimum charge"],
              ["max_soc", "Maximum charge"],
              ["charge_efficiency", "Charge efficiency"],
              ["discharge_efficiency", "Discharge efficiency"],
            ] as const
          ).map(([key, title]) => (
            <Numbers
              key={key}
              title={title + " (%)"}
              value={+(c.battery[key] * 100).toFixed(5)}
              set={(v) => battery({ [key]: v / 100 })}
              min={key.endsWith("efficiency") ? 1 : 0}
              max={100}
            />
          ))}
          <Numbers
            title="Charge power (kW)"
            value={c.battery.max_charge_kw}
            set={(max_charge_kw) => battery({ max_charge_kw })}
            min={0.1}
            max={100}
          />
          <Numbers
            title="Discharge power (kW)"
            value={c.battery.max_discharge_kw}
            set={(max_discharge_kw) => battery({ max_discharge_kw })}
            min={0.1}
            max={100}
          />
          <Numbers
            title="Preferred backup reserve (%)"
            value={+(c.policy.reserve_soc * 100).toFixed(5)}
            set={(v) => policy({ reserve_soc: v / 100 })}
            max={100}
          />
          <Numbers
            title="Minimum final charge (%)"
            value={
              c.policy.terminal_soc === null
                ? null
                : +(c.policy.terminal_soc * 100).toFixed(5)
            }
            set={(v) => policy({ terminal_soc: v / 100 })}
            empty={() => policy({ terminal_soc: null })}
            max={100}
          />
        </div>
      </>
    );
  if (step === 3)
    return (
      <>
        <DemandChoice
          method={c.load.method}
          onChange={(method) => load({ method })}
          monthly={c.load.monthly_kwh}
          onMonthly={(monthly_kwh) => load({ monthly_kwh })}
        />
        {c.load.method === "smart" && (
          <p className="profile-note">
            Lights, fans, air conditioning and fixed demand multipliers apply to
            manual mode and fallback only.
          </p>
        )}
        <div className="plan-inputs">
          {(
            [
              ["continuous_kw", "Essential continuous"],
              ["fridge_kw", "Refrigerator"],
              ["other_essential_kw", "Other essential"],
              ["lighting_kw", "Lights"],
              ["fans_kw", "Fans"],
              ["ac_kw", "Air conditioning"],
            ] as const
          ).map(([key, title]) => (
            <Numbers
              key={key}
              title={title + " power (kW)"}
              value={c.load[key]}
              set={(v) => load({ [key]: v })}
              empty={() =>
                load({ [key]: key === "other_essential_kw" ? 0 : null })
              }
              max={15}
            />
          ))}
          <Numbers
            title="Daytime fixed demand multiplier"
            value={c.load.day_factor}
            set={(day_factor) => load({ day_factor })}
            max={3}
          />
          <Numbers
            title="Nighttime fixed demand multiplier"
            value={c.load.night_factor}
            set={(night_factor) => load({ night_factor })}
            max={3}
          />
        </div>
        <h3>Flexible appliances</h3>
        {c.load.appliances.map((appliance, i) => {
          function edit(values: Partial<typeof appliance>) {
            load({
              appliances: c.load.appliances.map((a, j) =>
                j === i ? { ...a, ...values } : a,
              ),
            });
          }
          return (
            <div key={i} className="appliance-editor">
              <div className="plan-inputs">
                <label>
                  Appliance name
                  <input
                    value={appliance.name}
                    required
                    maxLength={60}
                    onChange={(e) => edit({ name: e.target.value })}
                  />
                </label>
                <Numbers
                  title="Running power (kW)"
                  value={appliance.power_kw}
                  min={0.01}
                  max={15}
                  set={(power_kw) => edit({ power_kw })}
                />
                <Numbers
                  title="Runtime (half-hours)"
                  value={appliance.slots}
                  min={1}
                  max={48}
                  step={1}
                  set={(slots) => edit({ slots })}
                />
                <label>
                  Window starts
                  <select
                    value={appliance.first_slot}
                    onChange={(e) => edit({ first_slot: +e.target.value })}
                  >
                    {Array.from({ length: 48 }, (_, t) => (
                      <option value={t} key={t}>
                        {slotLabel(t)}
                      </option>
                    ))}
                  </select>
                </label>
                <label>
                  Window ends
                  <select
                    value={appliance.end_slot}
                    onChange={(e) => edit({ end_slot: +e.target.value })}
                  >
                    {Array.from({ length: 48 }, (_, t) => (
                      <option value={t + 1} key={t}>
                        {slotLabel(t + 1)}
                      </option>
                    ))}
                  </select>
                </label>
              </div>
              <button
                className="secondary-action"
                type="button"
                onClick={() =>
                  load({
                    appliances: c.load.appliances.filter((_, j) => j !== i),
                  })
                }
              >
                Remove appliance
              </button>
            </div>
          );
        })}
        {c.load.appliances.length < 6 && (
          <button
            type="button"
            className="secondary-action"
            onClick={() =>
              load({
                appliances: [
                  ...c.load.appliances,
                  {
                    name: "Appliance",
                    power_kw: 0.5,
                    slots: 1,
                    first_slot: 18,
                    end_slot: 34,
                  },
                ],
              })
            }
          >
            Add appliance
          </button>
        )}
      </>
    );
  return (
    <>
      <p className="profile-note">
        Tariff inputs are illustrative. Prices represent variable energy charges
        in PKR.
      </p>
      <div className="plan-inputs">
        <label>
          Tariff
          <select
            value={c.tariff.mode}
            onChange={(e) =>
              tariff({
                mode: e.target.value as Configuration["tariff"]["mode"],
              })
            }
          >
            <option value="time_of_use">Time of use</option>
            <option value="flat">Flat rate</option>
          </select>
        </label>
        <Numbers
          title={
            c.tariff.mode === "flat"
              ? "Flat price (PKR/kWh)"
              : "Off-peak price (PKR/kWh)"
          }
          value={c.tariff.off_peak_price}
          set={(off_peak_price) => tariff({ off_peak_price })}
          max={1000}
        />
        {c.tariff.mode === "time_of_use" && (
          <>
            <Numbers
              title="Peak price (PKR/kWh)"
              value={c.tariff.peak_price}
              set={(peak_price) => tariff({ peak_price })}
              max={1000}
            />
            <label>
              Peak tariff windows
              <input
                type="text"
                value={peak}
                onChange={(e) => setPeak(e.target.value)}
                maxLength={600}
              />
            </label>
          </>
        )}
        <Numbers
          title="Export credit (PKR/kWh)"
          value={c.tariff.export_price}
          set={(export_price) => tariff({ export_price })}
          max={1000}
        />
        <Numbers
          title="Grid connection limit (kW)"
          value={c.policy.grid_limit_kw}
          set={(grid_limit_kw) => policy({ grid_limit_kw })}
          max={100}
        />
        <label>
          Scheduled outage windows
          <input
            type="text"
            value={outages}
            onChange={(e) => setOutages(e.target.value)}
            maxLength={600}
          />
        </label>
        <Numbers
          title="Chance of an unexpected outage (%)"
          value={+(c.risk.outage_probability * 100).toFixed(5)}
          set={(v) => risk({ outage_probability: v / 100 })}
          max={100}
        />
        <Numbers
          title="Mean unexpected outage length (hours)"
          value={c.risk.duration_hours}
          set={(duration_hours) => risk({ duration_hours })}
          min={0.5}
          max={24}
        />
        <Numbers
          title="Solar forecast uncertainty (%)"
          value={+(c.risk.solar_uncertainty * 100).toFixed(5)}
          set={(v) => risk({ solar_uncertainty: v / 100 })}
          max={100}
        />
        <Numbers
          title="Demand uncertainty (%)"
          value={+(c.risk.demand_uncertainty * 100).toFixed(5)}
          set={(v) => risk({ demand_uncertainty: v / 100 })}
          max={100}
        />
        <Numbers
          title="Scenarios"
          value={c.risk.count}
          min={1}
          max={2000}
          step={1}
          set={(count) => risk({ count })}
        />
        <Numbers
          title="Essential service target (%)"
          value={+(c.risk.target_reliability * 100).toFixed(5)}
          max={100}
          set={(v) => risk({ target_reliability: v / 100 })}
        />
      </div>
      <div className="link-row">
        <label>
          <input
            type="checkbox"
            checked={c.policy.allow_grid_charging}
            onChange={(e) => policy({ allow_grid_charging: e.target.checked })}
          />{" "}
          Allow grid charging
        </label>
        <label>
          <input
            type="checkbox"
            checked={c.policy.allow_export}
            onChange={(e) => policy({ allow_export: e.target.checked })}
          />{" "}
          Allow solar export
        </label>
      </div>
    </>
  );
}
