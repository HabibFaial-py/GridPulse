"use client";

import Link from "next/link";
import { useId, useRef, useState, type FormEvent } from "react";
import { runReplan, type ReplanResult } from "../lib/analysis-api";
import { energy, endOf, percent, power, timeOf } from "../lib/energy-view";
import { useWorkspace } from "../lib/use-workspace";
import { defaultConfig, type Configuration, type Mode } from "../lib/workspace";
import { EnergyIcon } from "./energy-icon";

const appliances = [
  { name: "Fans", watts: 65, quantity: 2, enabled: true },
  { name: "Lights", watts: 10, quantity: 4, enabled: true },
  { name: "Refrigerator", watts: 120, quantity: 1, enabled: true },
  { name: "Wi-Fi router", watts: 12, quantity: 1, enabled: true },
  { name: "Television", watts: 90, quantity: 1, enabled: false },
  { name: "Air conditioner", watts: 1200, quantity: 1, enabled: false },
  { name: "Water pump", watts: 750, quantity: 1, enabled: false },
];

export function OutagePlanner({
  mode,
  calculator = false,
}: {
  mode: Mode;
  calculator?: boolean;
}) {
  const { state, error } = useWorkspace(mode);
  const selected =
    state?.homes.find(
      (house) => house.id === state.preferences.default_installation_id,
    ) ?? state?.homes[0];
  return (
    <section className="dashboard product">
      <h1>{calculator ? "Home energy calculators" : "Outage Planner"}</h1>
      <p className="profile-meta">
        Check how long your battery might cover the appliances you need and see
        what changes when you adjust the load.
      </p>
      {error && (
        <p role="alert" className="notice card">
          {error} You can still use the calculator below.
        </p>
      )}
      <OutageInputs
        key={selected?.id ?? "calculator"}
        configuration={selected?.configuration ?? defaultConfig}
        name={selected?.name}
        calculator={calculator}
      />
    </section>
  );
}

function OutageInputs({
  configuration,
  name,
  calculator,
}: {
  configuration: Configuration;
  name?: string;
  calculator: boolean;
}) {
  const [loads, setLoads] = useState(appliances);
  const [battery, setBattery] = useState(configuration.battery.capacity_kwh);
  const [start, setStart] = useState(
    Math.round(configuration.midnight_soc * 100),
  );
  const [floor, setFloor] = useState(
    Math.round(configuration.battery.min_soc * 100),
  );
  const [efficiency, setEfficiency] = useState(
    configuration.battery.discharge_efficiency * 100,
  );
  const [inverter, setInverter] = useState(configuration.solar.inverter_ac_kw);
  const [batteryPower, setBatteryPower] = useState(
    configuration.battery.max_discharge_kw,
  );
  const [duration, setDuration] = useState(4);
  const [solar, setSolar] = useState(0);
  const [edited, setEdited] = useState(false);
  const [busy, setBusy] = useState(false);
  const [fault, setFault] = useState("");
  const [forecast, setForecast] = useState<{
    result: ReplanResult;
    capacity: number;
    duration: number;
    floor: number;
  }>();
  const running = useRef(false);
  const load = loads.reduce(
    (sum, item) =>
      sum + (item.enabled ? (item.watts * item.quantity) / 1000 : 0),
    0,
  );
  const solarServed = Math.min(solar, inverter, load);
  const usable =
    (((battery * Math.max(0, start - floor)) / 100) * efficiency) / 100;
  const fromBattery = Math.max(0, load - solarServed);
  const canPower =
    fromBattery <=
    Math.min(batteryPower, Math.max(0, inverter - solarServed)) + 1e-8;
  const hours = fromBattery > 1e-8 ? usable / fromBattery : null;
  const simplePath = Array.from(
    { length: 25 },
    (_, i) =>
      (battery *
        Math.max(
          floor,
          start -
            (((100 * duration * i) / 24) * fromBattery) /
              ((battery * efficiency) / 100),
        )) /
      100,
  );
  const invalid =
    floor >= 100 || start < floor || battery <= 0 || efficiency <= 0;
  const decisive = invalid
    ? "Check charge limits"
    : load === 0
      ? "Choose appliances"
      : !canPower
        ? "Load exceeds available power"
        : hours === null
          ? "Solar covers this load"
          : hours.toFixed(1) + " h estimated";
  const outcome =
    invalid || !load
      ? ""
      : !canPower
        ? "The battery and inverter cannot serve the selected load at this power."
        : hours === null
          ? "At this constant solar power, the battery does not need to discharge."
          : hours >= duration
            ? "Backup covers the selected duration under these assumptions."
            : "Backup reaches the minimum charge before this outage ends.";

  function update(
    index: number,
    key: "enabled" | "quantity" | "watts",
    value: boolean | number,
  ) {
    setLoads((rows) =>
      rows.map((row, i) => (i === index ? { ...row, [key]: value } : row)),
    );
  }

  async function simulate(event: FormEvent) {
    event.preventDefault();
    if (running.current) return;
    setFault("");
    if (
      !edited ||
      invalid ||
      load <= 0 ||
      load > 15 ||
      start > configuration.battery.max_soc * 100 ||
      floor >= configuration.battery.max_soc * 100 ||
      inverter <= 0
    ) {
      setFault(
        "Confirm your starting charge and use a positive load up to 15 kW within the configured battery and inverter limits.",
      );
      return;
    }
    running.current = true;
    setBusy(true);
    try {
      const updatedBattery = {
        ...configuration.battery,
        capacity_kwh: battery,
        min_soc: floor / 100,
        max_discharge_kw: batteryPower,
        discharge_efficiency: efficiency / 100,
        initial_soc: start / 100,
      };
      const result = await runReplan({
        configuration: {
          ...configuration,
          day_offset: 0,
          mode: "live",
          solar_multiplier: 1,
          demand_multiplier: 1,
          solar: { ...configuration.solar, inverter_ac_kw: inverter },
          battery: updatedBattery,
          midnight_soc: start / 100,
          load: {
            ...configuration.load,
            continuous_kw: load,
            fridge_kw: 0,
            other_essential_kw: 0,
            lighting_kw: 0,
            fans_kw: 0,
            ac_kw: 0,
            appliances: [],
          },
          policy: { ...configuration.policy, terminal_soc: floor / 100 },
        },
        reported_soc: start / 100,
        grid: "outage",
        grid_slots: Math.round(duration * 2),
      });
      setForecast({ result, capacity: battery, duration, floor });
    } catch (cause) {
      setFault(
        cause instanceof Error
          ? cause.message
          : "Unable to calculate weather-aware backup.",
      );
    } finally {
      running.current = false;
      setBusy(false);
    }
  }

  return (
    <form onSubmit={simulate}>
      <div className="outage-layout">
        <div>
          <section className="card chart-card">
            <h2>What needs to stay on?</h2>
            <p className="profile-note">
              Editable typical power estimates. Use average running power for
              this estimate and keep any essential equipment selected.
            </p>
            <div className="appliance-controls">
              {loads.map((item, index) => (
                <div className="appliance-line" key={item.name}>
                  <label>
                    <input
                      type="checkbox"
                      checked={item.enabled}
                      onChange={(e) =>
                        update(index, "enabled", e.target.checked)
                      }
                    />
                    {item.name}
                  </label>
                  <label>
                    <span className="appliance-unit">Quantity</span>
                    <input
                      aria-label={item.name + " quantity"}
                      type="number"
                      min={1}
                      max={30}
                      step={1}
                      value={item.quantity}
                      onChange={(e) =>
                        update(index, "quantity", +e.target.value)
                      }
                    />
                  </label>
                  <label>
                    <span className="appliance-unit">Watts each</span>
                    <input
                      aria-label={item.name + " watts each"}
                      type="number"
                      min={1}
                      max={20000}
                      value={item.watts}
                      onChange={(e) => update(index, "watts", +e.target.value)}
                    />
                  </label>
                </div>
              ))}
            </div>
          </section>
          <section className="card chart-card plan-results">
            <h2>Battery and outage</h2>
            <p className="profile-note">
              {name
                ? "Equipment defaults from " +
                  name +
                  ". Starting charge is an estimate until you enter or confirm it."
                : "Editable reference equipment and charge estimates."}
            </p>
            <div className="plan-inputs">
              <NumberField
                label="Starting charge (%)"
                value={start}
                onChange={(value) => {
                  setStart(value);
                  setEdited(true);
                }}
                max={100}
              />
              <NumberField
                label="Expected outage (hours)"
                value={duration}
                onChange={setDuration}
                min={0.5}
                max={24}
                step={0.5}
              />
              <NumberField
                label="Battery capacity (kWh)"
                value={battery}
                onChange={setBattery}
                min={0.1}
                max={250}
              />
              <NumberField
                label="Minimum charge (%)"
                value={floor}
                onChange={setFloor}
                max={99}
              />
              <NumberField
                label="Constant solar available (kW)"
                value={solar}
                onChange={setSolar}
                max={100}
              />
            </div>
            <details>
              <summary>Battery and inverter limits</summary>
              <div className="plan-inputs">
                <NumberField
                  label="Discharge efficiency (%)"
                  min={1}
                  max={100}
                  value={efficiency}
                  onChange={setEfficiency}
                />
                <NumberField
                  label="Battery discharge limit (kW)"
                  max={100}
                  value={batteryPower}
                  onChange={setBatteryPower}
                />
                <NumberField
                  label="Inverter limit (kW)"
                  min={0.01}
                  max={100}
                  value={inverter}
                  onChange={setInverter}
                />
              </div>
            </details>
          </section>
        </div>
        <div>
          <section
            className="backup-result"
            aria-label="Instant backup estimate"
          >
            <h2>
              <EnergyIcon name="battery" className="inline-block mr-2" />
              Instant backup estimate
            </h2>
            <strong className="backup-time" aria-live="polite">
              {decisive}
            </strong>
            <p>{outcome}</p>
            <BatteryMeter start={start} floor={floor} />
            <dl className="review">
              <div>
                <dt>Selected load</dt>
                <dd>{power(load)}</dd>
              </div>
              <div>
                <dt>Usable battery energy at AC output</dt>
                <dd>{energy(usable)}</dd>
              </div>
              <div>
                <dt>Charge after {duration} h</dt>
                <dd>
                  {invalid || !canPower
                    ? "Unavailable"
                    : percent(simplePath.at(-1)! / battery)}
                </dd>
              </div>
            </dl>
            {!invalid && canPower && load > 0 && (
              <Depletion
                capacity={battery}
                values={simplePath}
                floor={floor}
                label={"At " + duration + " h"}
              />
            )}
            <p className="profile-note">
              Assumes constant load and solar, with no charging from surplus.
              Starting surges, ageing and temperature can reduce actual backup.
              Keep switch-off comparisons to discretionary appliances.
            </p>
          </section>
          {calculator ? (
            <p className="link-row">
              <Link href="/outage" className="primary-action">
                Plan an outage with weather
              </Link>
              <Link href="/onboarding" className="text-action">
                Set up my home
              </Link>
            </p>
          ) : (
            <section className="card chart-card plan-results">
              <h2>Use today’s solar forecast</h2>
              <p className="profile-meta">
                Simulate the selected load from the next Karachi half-hour with
                modeled solar. This uses the battery and inverter limits above.
              </p>
              <label>
                <input
                  type="checkbox"
                  checked={edited}
                  onChange={(e) => setEdited(e.target.checked)}
                />{" "}
                Use this starting charge at the next half-hour
              </label>
              <div className="link-row">
                <button className="primary-action" disabled={busy}>
                  {busy
                    ? "Modeling the outage…"
                    : "Run weather-aware outage plan"}
                </button>
              </div>
              {fault && (
                <p className="notice" role="alert">
                  {fault}
                </p>
              )}
              {forecast && <ForecastBackup {...forecast} />}
              <p className="profile-note">
                For randomized outage scenarios from your last full-day plan,
                open{" "}
                <Link className="text-action" href="/risk">
                  Outage risk
                </Link>
                .
              </p>
            </section>
          )}
        </div>
      </div>
    </form>
  );
}

function ForecastBackup({
  result,
  duration,
  capacity,
  floor,
}: {
  result: ReplanResult;
  duration: number;
  capacity: number;
  floor: number;
}) {
  const outage = result.plan.intervals.slice(0, result.applied_grid_slots);
  const unmet = outage.reduce(
    (sum, row) => sum + row.unserved_essential_kw * 0.5,
    0,
  );
  const first = outage.find((row) => row.unserved_essential_kw > 0.00001);
  const stored = result.plan.battery_energy_kwh.slice(0, outage.length + 1);
  return (
    <div className="status-surface" role="status">
      <h3>
        {unmet > 0.00001
          ? "Forecast shows a backup shortfall"
          : "The plan serves the modeled outage"}
      </h3>
      <p>
        {timeOf(result.starts_at)}–{endOf(outage.at(-1)!.start)} ·{" "}
        {result.forecast_status === "stale"
          ? "Stale cached solar forecast"
          : "Weather-based solar"}
      </p>
      <p>
        {first
          ? "First modeled unmet interval at " +
            timeOf(first.start) +
            ". " +
            energy(unmet) +
            " total unmet."
          : "Every selected load is served in these modeled intervals."}
      </p>
      {outage.length / 2 < duration && (
        <p>
          Only {outage.length / 2} h remain before midnight. The rest of your
          outage is outside this forecast run.
        </p>
      )}
      <Depletion
        capacity={capacity}
        values={stored}
        floor={floor}
        label="Forecast outage end"
      />
    </div>
  );
}

function Depletion({
  capacity,
  values,
  floor,
  label,
}: {
  capacity: number;
  values: number[];
  floor: number;
  label: string;
}) {
  const height = (kwh: number) =>
    64 - (Math.min(capacity, Math.max(0, kwh)) / capacity) * 60;
  const points = values
    .map((value, i) =>
      [(i / Math.max(1, values.length - 1)) * 300, height(value)].join(","),
    )
    .join(" ");
  return (
    <figure className="depletion-chart">
      <svg
        viewBox="0 0 300 68"
        role="img"
        aria-label={
          "Battery charge from " +
          percent(values[0] / capacity) +
          " to " +
          percent(values.at(-1)! / capacity)
        }
      >
        <path
          d={"M0 " + height((floor / 100) * capacity) + "h300"}
          className="depletion-floor"
        />
        <polyline points={points} fill="none" className="depletion-line" />
      </svg>
      <figcaption>
        <span>Start {percent(values[0] / capacity)}</span>
        <span>
          {label} {percent(values.at(-1)! / capacity)}
        </span>
      </figcaption>
    </figure>
  );
}

function BatteryMeter({ start, floor }: { start: number; floor: number }) {
  return (
    <div
      role="img"
      aria-label={
        "Starting charge " + start + "%, minimum charge " + floor + "%"
      }
    >
      <div className="backup-meter" aria-hidden="true">
        <span style={{ width: start + "%" }} />
        <i style={{ left: floor + "%" }} />
      </div>
      <div className="backup-meter-label" aria-hidden="true">
        <small>Minimum {floor}%</small>
        <small>Start {start}%</small>
      </div>
    </div>
  );
}

function NumberField({
  label,
  value,
  onChange,
  min = 0,
  max,
  step = "any",
}: {
  label: string;
  value: number;
  onChange: (value: number) => void;
  min?: number;
  max: number;
  step?: number | "any";
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        required
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) =>
          onChange(Math.max(min, Math.min(max, +e.target.value)))
        }
      />
    </label>
  );
}

export function CostCalculator() {
  const rangeId = useId();
  const [watts, setWatts] = useState(65);
  const [hours, setHours] = useState(8);
  const [price, setPrice] = useState(35);
  const used = (watts * hours) / 1000;
  return (
    <section className="dashboard product">
      <div className="card chart-card">
        <h2>What does one appliance cost to run?</h2>
        <div className="compare-presets">
          {appliances.map((item) => (
            <button
              className="secondary-action"
              type="button"
              key={item.name}
              onClick={() => setWatts(item.watts)}
            >
              {item.name}
            </button>
          ))}
        </div>
        <div className="plan-inputs">
          <NumberField
            label="Appliance power (W)"
            max={100000}
            value={watts}
            onChange={setWatts}
          />
          <NumberField
            label="Hours each day"
            max={24}
            value={hours}
            onChange={setHours}
          />
          <NumberField
            label="Electricity price (PKR/kWh)"
            max={1000}
            value={price}
            onChange={setPrice}
          />
        </div>
        <label htmlFor={rangeId}>Adjust daily use</label>
        <input
          id={rangeId}
          className="cost-range"
          type="range"
          min={0}
          max={24}
          step={0.5}
          value={hours}
          aria-valuetext={hours + " hours"}
          onChange={(e) => setHours(+e.target.value)}
        />
        <dl className="today-summary">
          <div>
            <dt>Daily energy</dt>
            <dd>{used.toFixed(2)} kWh</dd>
          </div>
          <div>
            <dt>Daily cost</dt>
            <dd>PKR {(used * price).toFixed(0)}</dd>
          </div>
          <div>
            <dt>30-day estimate</dt>
            <dd>PKR {(used * price * 30).toFixed(0)}</dd>
          </div>
        </dl>
        <p className="profile-note">
          Energy equals watts × hours ÷ 1,000. Cost uses your entered energy
          price and excludes taxes and fixed charges.
        </p>
      </div>
    </section>
  );
}
