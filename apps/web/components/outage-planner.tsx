"use client";

import Link from "next/link";
import { useId, useRef, useState, type FormEvent } from "react";
import { runReplan, type ReplanResult } from "../lib/analysis-api";
import {
  energy,
  endOf,
  formatRuntime,
  percent,
  power,
  timeOf,
} from "../lib/energy-view";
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
      <div className="copilot-heading">
      <h1>
        {calculator
          ? "Home energy calculators"
          : "How long will my battery last?"}
      </h1>
      {!calculator && <Link className="secondary-action" href="/energy-copilot?topic=backup">Ask AI Copilot about backup</Link>}
      </div>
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
  const chargeId = useId();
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
  const usable =
    (((battery * Math.max(0, start - floor)) / 100) * efficiency) / 100;
  function estimate(selectedLoad: number) {
    const solarServed = Math.min(solar, inverter, selectedLoad);
    const fromBattery = Math.max(0, selectedLoad - solarServed);
    return {
      fromBattery,
      canPower:
        fromBattery <=
        Math.min(batteryPower, Math.max(0, inverter - solarServed)) + 1e-8,
      hours: fromBattery > 1e-8 ? usable / fromBattery : null,
    };
  }
  const { fromBattery, canPower, hours } = estimate(load);
  const discretionary = loads.filter((item) =>
    ["Television", "Air conditioner", "Water pump"].includes(item.name),
  );
  const runningOptional = discretionary.filter((item) => item.enabled);
  const optionalLoad = runningOptional.reduce(
    (sum, item) => sum + (item.watts * item.quantity) / 1000,
    0,
  );
  const usingDiscretionary = optionalLoad > 0;
  const television = discretionary.find((item) => item.name === "Television")!;
  const comparisonLoad = usingDiscretionary
    ? Math.max(0, load - optionalLoad)
    : load + (television.watts * television.quantity) / 1000;
  const alternate = estimate(comparisonLoad);
  const comparison =
    comparisonLoad < 1e-8
      ? "no selected load"
      : !alternate.canPower
        ? "load exceeds available power"
        : alternate.hours === null
          ? "solar covers the load"
          : formatRuntime(alternate.hours);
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
          : "About " + formatRuntime(hours);
  const outcome =
    invalid || !load
      ? ""
      : !canPower
        ? "The battery and inverter cannot serve the selected load at this power."
        : hours === null
          ? "At this constant solar power, the battery does not need to discharge."
          : hours >= duration
            ? "Enough for the selected " +
              duration +
              "-hour outage under these assumptions."
            : "Battery reaches its minimum before the selected " +
              duration +
              "-hour outage ends.";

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
            method: "manual",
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
      <div className="backup-simple">
        <section
          className="card chart-card backup-setup"
          aria-labelledby="backup-controls"
        >
          <h2 id="backup-controls">Set your charge and choose what stays on</h2>
          <p>
            {name
              ? "Battery defaults from " + name + ". "
              : "Using an editable example battery. "}
            Enter the charge your inverter shows now.
          </p>
          <div className="backup-charge">
            <label htmlFor={chargeId}>
              Current battery charge <strong>{start}%</strong>
            </label>
            <input
              id={chargeId}
              type="range"
              min={0}
              max={100}
              value={start}
              aria-valuetext={start + " percent"}
              onChange={(event) => {
                setStart(+event.target.value);
                setEdited(true);
              }}
            />
          </div>
          <p className="backup-quick-estimate">
            <strong>{decisive}</strong> <span>estimated backup</span>
          </p>
          <div
            className="backup-switches"
            role="group"
            aria-label="Appliances to power"
          >
            {loads.map((item, index) => (
              <label key={item.name}>
                <input
                  type="checkbox"
                  checked={item.enabled}
                  onChange={(event) =>
                    update(index, "enabled", event.target.checked)
                  }
                />
                {item.name}
              </label>
            ))}
          </div>
          <p>
            Appliance power uses typical estimates. Edit them in Equipment and
            forecast below.
          </p>
        </section>

        <section className="backup-result" aria-label="Instant backup estimate">
          <h2>
            <EnergyIcon name="battery" className="inline-block mr-2" /> Instant
            backup estimate
          </h2>
          <strong className="backup-time" aria-live="polite">
            {decisive}
          </strong>
          <p>{outcome}</p>
          <BatteryMeter start={start} floor={floor} />
          {!invalid && load > 0 && (
            <p className="backup-compare">
              {usingDiscretionary
                ? "Without " +
                  new Intl.ListFormat("en", {
                    style: "long",
                    type: "conjunction",
                  }).format(
                    runningOptional.map((item) => item.name.toLowerCase()),
                  ) +
                  " · "
                : "With the television added · "}
              <strong>{comparison}</strong>
            </p>
          )}
          <p className="profile-note">
            This estimate assumes steady appliance use
            {solar ? " and steady solar power" : " and zero solar power"}.
            Equipment condition, temperature and startup surges can change
            actual runtime.
          </p>
        </section>
      </div>

      <details className="card chart-card outage-advanced">
        <summary>Equipment and forecast</summary>
        <h2>Battery and outage settings</h2>
        <div className="plan-inputs">
          <NumberField
            label="Battery capacity (kWh)"
            value={battery}
            onChange={setBattery}
            min={0.1}
            max={250}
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
        <h3>Appliance power and quantity</h3>
        <div className="appliance-controls">
          {loads.map((item, index) => (
            <div className="appliance-line" key={item.name}>
              <span>{item.name}</span>
              <label>
                <span className="appliance-unit">Quantity</span>
                <input
                  aria-label={item.name + " quantity"}
                  type="number"
                  min={1}
                  max={30}
                  step={1}
                  value={item.quantity}
                  onChange={(event) =>
                    update(
                      index,
                      "quantity",
                      Math.max(1, Math.min(30, +event.target.value)),
                    )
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
                  onChange={(event) =>
                    update(
                      index,
                      "watts",
                      Math.max(1, Math.min(20000, +event.target.value)),
                    )
                  }
                />
              </label>
            </div>
          ))}
        </div>
        {!invalid && canPower && load > 0 && (
          <section className="plan-results">
            <h3>Projected battery charge</h3>
            <p>
              {power(load)} selected load · {energy(usable)} usable battery
              energy
            </p>
            <Depletion
              capacity={battery}
              values={simplePath}
              floor={floor}
              label={"At " + duration + " h"}
            />
          </section>
        )}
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
          <section className="plan-results">
            <h2>Use today’s solar forecast</h2>
            <p className="profile-meta">
              Model an outage from the next Karachi half-hour using the selected
              load and equipment limits.
            </p>
            <label className="outage-toggle">
              <input
                type="checkbox"
                checked={edited}
                onChange={(event) => setEdited(event.target.checked)}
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
              Review randomized scenarios from your full-day plan in{" "}
              <Link className="text-action" href="/risk">
                Outage risk
              </Link>
              .
            </p>
          </section>
        )}
      </details>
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
