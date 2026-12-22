"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  investmentOptions,
  runInvestment,
  type Investment,
} from "../lib/investment";
import { periodDays, type BillRecord } from "../lib/smartscan/bills";
import {
  cloud,
  defaultConfig,
  keys,
  readLocal,
  type Household,
  type Mode,
} from "../lib/workspace";
import { InvestmentResults } from "./investment-results";

type Equipment = {
  solar_kw: number;
  battery_kwh: number;
  inverter_kw: number;
  charge_kw: number;
  discharge_kw: number;
  outage_backup: boolean;
};
type Quote = Equipment & {
  label: string;
  equipment_pkr: number;
  installation_pkr: number;
  installer_reviewed: boolean;
};
const existingDefault = {
  solar_kw: 0,
  battery_kwh: 0,
  inverter_kw: 5,
  charge_kw: 3,
  discharge_kw: 3,
  outage_backup: false,
};
const newQuote = (index: number): Quote => ({
  ...existingDefault,
  solar_kw: 5,
  label: "Quote " + index,
  equipment_pkr: 0,
  installation_pkr: 0,
  installer_reviewed: false,
});
const financeDefault = {
  years: 15,
  discount: 10,
  grid_escalation: 6,
  export_escalation: 0,
  cost_escalation: 5,
  demand_growth: 1,
  maintenance_pkr: 0,
  fixed_grid_monthly_pkr: 0,
  battery_replacement_per_kwh: 0,
  inverter_replacement_pkr: 0,
  inverter_life: 12,
  pv_degradation: 0.5,
  existing_battery_health: 100,
  calendar_fade: 2,
  cycle_fade_per_1000: 8,
  replacement_threshold: 75,
  residual_fraction: 0,
};
const sensitivityDefaults = {
  conservative: {
    grid: 90,
    export: 70,
    solar: 90,
    growth_delta: 1,
    capital: 110,
    replacement: 120,
    outage_slots_delta: 2,
    outage_days_delta: 1,
  },
  favorable: {
    grid: 110,
    export: 115,
    solar: 108,
    growth_delta: -1,
    capital: 95,
    replacement: 90,
    outage_slots_delta: -1,
    outage_days_delta: -1,
  },
};
const sensitivityLabels = {
  grid: "Import price (% of base)",
  export: "Export price (% of base)",
  solar: "Solar output (% of base)",
  growth_delta: "Demand growth change (points)",
  capital: "Upfront cost (% of base)",
  replacement: "Battery replacement cost (% of base)",
  outage_slots_delta: "Outage length change (half-hours)",
  outage_days_delta: "Outage days change per week",
};
const financeFields: [
  keyof typeof financeDefault,
  string,
  number,
  number,
  number?,
][] = [
  ["years", "Analysis horizon (years)", 1, 30],
  ["discount", "Nominal discount rate (%)", 0, 50, 0.1],
  ["grid_escalation", "Annual import price change (%)", -20, 30, 0.1],
  ["export_escalation", "Annual export price change (%)", -20, 30, 0.1],
  ["cost_escalation", "Annual expense inflation (%)", -20, 30, 0.1],
  ["demand_growth", "Annual consumption growth (%)", -2, 4, 0.1],
  ["maintenance_pkr", "Year-one annual maintenance (PKR)", 0, 100e6],
  ["fixed_grid_monthly_pkr", "Monthly grid fixed charge (PKR)", 0, 100e6],
  [
    "battery_replacement_per_kwh",
    "Battery replacement (PKR per nominal kWh)",
    0,
    100e6,
  ],
  ["inverter_replacement_pkr", "Inverter replacement (PKR)", 0, 100e6],
  ["inverter_life", "Inverter life (years)", 1, 40],
  ["pv_degradation", "Annual panel degradation (%)", 0, 4, 0.1],
  [
    "existing_battery_health",
    "Existing battery health (% of nominal)",
    50,
    100,
    0.1,
  ],
  ["calendar_fade", "Annual battery calendar fade (points)", 0, 15, 0.1],
  [
    "cycle_fade_per_1000",
    "Battery fade per 1,000 equivalent cycles (points)",
    0,
    50,
    0.1,
  ],
  [
    "replacement_threshold",
    "Battery replacement threshold (% health)",
    50,
    95,
    0.1,
  ],
  ["residual_fraction", "End value (% of upfront cost)", 0, 100, 0.1],
];
const fractions = new Set([
  "discount",
  "grid_escalation",
  "export_escalation",
  "cost_escalation",
  "demand_growth",
  "pv_degradation",
  "existing_battery_health",
  "calendar_fade",
  "cycle_fade_per_1000",
  "replacement_threshold",
  "residual_fraction",
]);

function NumberField({
  label,
  value,
  change,
  min = 0,
  max,
  step = 1,
}: {
  label: string;
  value: number;
  change: (v: number) => void;
  min?: number;
  max?: number;
  step?: number;
}) {
  return (
    <label>
      {label}
      <input
        type="number"
        inputMode="decimal"
        min={min}
        max={max}
        step={step}
        value={Number.isNaN(value) ? "" : value}
        onChange={(e) => change(e.target.valueAsNumber)}
        required
      />
    </label>
  );
}

function EquipmentFields({
  value,
  change,
  backupChange,
}: {
  value: Equipment;
  change: (key: Exclude<keyof Equipment, "outage_backup">, v: number) => void;
  backupChange: (enabled: boolean) => void;
}) {
  return (
    <div className="investment-fields">
      <NumberField
        label="Total solar (kWp)"
        value={value.solar_kw}
        change={(v) => change("solar_kw", v)}
        max={25}
        step={0.1}
      />
      <NumberField
        label="Total nominal battery (kWh)"
        value={value.battery_kwh}
        change={(v) => change("battery_kwh", v)}
        max={60}
        step={0.1}
      />
      <NumberField
        label="Inverter AC limit (kW)"
        value={value.inverter_kw}
        change={(v) => change("inverter_kw", v)}
        min={0.1}
        max={25}
        step={0.1}
      />
      {value.battery_kwh > 0 && (
        <>
          <NumberField
            label="Battery charge limit (kW)"
            value={value.charge_kw}
            change={(v) => change("charge_kw", v)}
            min={0.1}
            max={value.inverter_kw}
            step={0.1}
          />
          <NumberField
            label="Battery discharge limit (kW)"
            value={value.discharge_kw}
            change={(v) => change("discharge_kw", v)}
            min={0.1}
            max={value.inverter_kw}
            step={0.1}
          />
        </>
      )}
      {(value.solar_kw > 0 || value.battery_kwh > 0) && (
        <label className="investment-check">
          <input
            type="checkbox"
            checked={value.outage_backup}
            onChange={(e) => backupChange(e.target.checked)}
          />
          This system can supply essential circuits when the grid is down
        </label>
      )}
    </div>
  );
}

export function InvestmentPlanner({ mode }: { mode: Mode }) {
  const [step, setStep] = useState(0);
  const [year, setYear] = useState<number | null | undefined>(undefined);
  const [weather, setWeather] = useState<"" | "era5" | "illustrative">("");
  const [method, setMethod] = useState<"smart" | "manual">("smart");
  const [monthly, setMonthly] = useState(600);
  const [essential, setEssential] = useState(0.4);
  const [load, setLoad] = useState(defaultConfig.load);
  const [existing, setExisting] = useState(existingDefault);
  const [maxSolar, setMaxSolar] = useState(6);
  const [budget, setBudget] = useState(1200000);
  const [backup, setBackup] = useState(2);
  const [coverage, setCoverage] = useState(95);
  const [duration, setDuration] = useState(2);
  const [outageDays, setOutageDays] = useState(7);
  const [hour, setHour] = useState(19);
  const [priority, setPriority] = useState("balanced");
  const [gridLimit, setGridLimit] = useState(5);
  const [gridCharging, setGridCharging] = useState(false);
  const [tariff, setTariff] = useState(defaultConfig.tariff);
  const [finance, setFinance] = useState(financeDefault);
  const [sensitivity, setSensitivity] = useState(sensitivityDefaults);
  const [quotes, setQuotes] = useState([newQuote(1)]);
  const [sampleQuotes, setSampleQuotes] = useState(false);
  const [bills, setBills] = useState<BillRecord[] | null>(null);
  const [billID, setBillID] = useState("");
  const [wholeHome, setWholeHome] = useState(false);
  const [source, setSource] = useState(
    "Household inputs are editable planning assumptions.",
  );
  const [costSource, setCostSource] = useState(
    "Illustrative tariff assumptions. Replace them with your own rates.",
  );
  const [origin, setOrigin] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Investment | null>(null);
  const heading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    void investmentOptions()
      .then(({ historical_year }) => {
        setYear(historical_year);
        if (historical_year) setWeather((value) => value || "era5");
      })
      .catch(() => setYear(null));
  }, []);

  function go(next: number) {
    setError("");
    if (next < 2) setResult(null);
    setStep(next);
    requestAnimationFrame(() => {
      window.scrollTo({ top: 0 });
      heading.current?.focus({ preventScroll: true });
    });
  }

  async function importHousehold() {
    setError("");
    try {
      const saved =
        mode === "account"
          ? (await cloud<Household[]>("installations"))[0]
          : readLocal<Household | null>(keys.house, null);
      if (!saved)
        throw new Error("Save a household in My Home before importing it.");
      const config = saved.configuration;
      const [day, fixed] = [
        config.load.continuous_kw ?? 0.14,
        config.load.fridge_kw ?? 0.18,
      ];
      const imported = {
        solar_kw: config.solar.rated_dc_kw,
        battery_kwh: config.battery.capacity_kwh,
        inverter_kw: config.solar.inverter_ac_kw,
        charge_kw: config.battery.max_charge_kw,
        discharge_kw: config.battery.max_discharge_kw,
        outage_backup: false,
      };
      setEssential(
        Number(
          (day + fixed * 0.55 + config.load.other_essential_kw).toFixed(2),
        ),
      );
      setLoad(config.load);
      setMethod(config.load.method);
      if (config.load.monthly_kwh) setMonthly(config.load.monthly_kwh);
      setExisting(imported);
      setMaxSolar(Math.max(maxSolar, imported.solar_kw));
      setQuotes([{ ...newQuote(1), ...imported }]);
      setSampleQuotes(false);
      setTariff(config.tariff);
      setGridLimit(config.policy.grid_limit_kw);
      setGridCharging(config.policy.allow_grid_charging);
      setCostSource(
        "Tariff assumptions imported from My Home. Review before running.",
      );
      setSource(
        "Equipment, loads and appliances imported from " + saved.name + ". Review ratings and outage assumptions below.",
      );
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not load household settings.",
      );
    }
  }

  async function loadBills() {
    setError("");
    try {
      const records =
        mode === "account"
          ? await cloud<BillRecord[]>("bills")
          : readLocal<BillRecord[]>(keys.bills, []);
      setBills(
        records.filter(
          (bill) =>
            periodDays(bill) && !bill.export_units && bill.import_units == null,
        ),
      );
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not load bills.",
      );
    }
  }

  function applyBill() {
    const bill = bills?.find((entry) => entry.id === billID);
    const days = bill && periodDays(bill);
    if (!bill || !days || !wholeHome) return;
    const use = Math.round((bill.total_units * 30) / days);
    if (use < 1 || use > 6000) {
      setError("This bill falls outside the modeled consumption range.");
      return;
    }
    setMethod("smart");
    setMonthly(use);
    setSource(
      "30-day use calculated from the selected bill after your whole-home confirmation.",
    );
    setError("");
  }

  function setQuote(index: number, values: Partial<Quote>) {
    setQuotes((previous) =>
      previous.map((quote, i) =>
        index === i ? { ...quote, ...values } : quote,
      ),
    );
  }

  function examples() {
    setQuotes([
      {
        ...newQuote(1),
        label: "Solar only",
        equipment_pkr: 580000,
        installation_pkr: 70000,
      },
      {
        ...newQuote(2),
        label: "Solar and 5 kWh",
        battery_kwh: 5,
        outage_backup: true,
        equipment_pkr: 820000,
        installation_pkr: 80000,
      },
      {
        ...newQuote(3),
        label: "Solar and 10 kWh",
        battery_kwh: 10,
        outage_backup: true,
        equipment_pkr: 1090000,
        installation_pkr: 100000,
      },
    ]);
    setFinance((f) => ({
      ...f,
      maintenance_pkr: 10000,
      battery_replacement_per_kwh: 42000,
      inverter_replacement_pkr: 130000,
    }));
    setSampleQuotes(true);
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (step === 0) {
      go(1);
      return;
    }
    if (step !== 1 || busy) return;
    setError("");
    setBusy(true);
    try {
      const forecastFinance = Object.fromEntries(
        Object.entries(finance).map(([key, value]) => [
          key,
          fractions.has(key) ? value / 100 : value,
        ]),
      );
      const assumptions = (
        caseValues: typeof sensitivityDefaults.conservative,
      ) =>
        Object.fromEntries(
          Object.entries(caseValues).map(([key, value]) => [
            key,
            key.startsWith("outage_") ? value : value / 100,
          ]),
        );
      const payload = {
        weather,
        load: {
          ...load,
          method,
          monthly_kwh: method === "smart" ? monthly : null,
        },
        essential_kw: essential,
        budget_pkr: budget,
        backup_hours: backup,
        min_essential_coverage: coverage / 100,
        priority,
        outage_slots: duration * 2,
        outage_days_per_week: outageDays,
        outage_start_slot: hour * 2,
        maximum_solar_kw: maxSolar,
        grid_limit_kw: gridLimit,
        allow_grid_charging: gridCharging,
        existing,
        candidates: quotes,
        tariff,
        finance: forecastFinance,
        conservative: assumptions(sensitivity.conservative),
        favorable: assumptions(sensitivity.favorable),
      };
      const analysis = await runInvestment(payload);
      setResult(analysis);
      setOrigin(
        [
          source,
          costSource,
          sampleQuotes
            ? "Illustrative equipment and lifecycle prices were loaded and may have been edited."
            : "Prices entered for this analysis.",
        ].join(" "),
      );
      go(2);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not complete the investment analysis.",
      );
    } finally {
      setBusy(false);
    }
  }

  const labels = [
    "Household",
    "Budget and backup",
    "Configurations",
    "Details and report",
  ];
  return (
    <div className="investment-page">
      <header className="investment-heading">
        <h1>Is solar worth it for my home?</h1>
        <p>
          Compare upfront costs, electricity use and backup using Karachi weather.
          Starting values are editable estimates. Check rates and equipment quotes before deciding.
        </p>
        <Link href="/historical-performance" className="text-action">
          Historical performance and methods
        </Link>
      </header>
      <ol className="investment-steps" aria-label="Planner steps">
        {labels.map((label, index) => (
          <li key={label} aria-current={step === index ? "step" : undefined}>
            <button
              type="button"
              disabled={
                busy || (index > 1 && !result) || (index === 1 && step === 0)
              }
              onClick={() => go(index)}
            >
              {label}
            </button>
          </li>
        ))}
      </ol>
      <h2 ref={heading} tabIndex={-1}>
        {
          [
            "Tell us about your household",
            "Set your budget and backup requirements",
            "Review suitable configurations",
            "Explore the comparison and report",
          ][step]
        }
      </h2>
      {error && (
        <p role="alert" className="investment-alert">
          {error}
        </p>
      )}
      {step < 2 && (
        <form onSubmit={submit} className="investment-form">
          <fieldset disabled={busy} className="investment-panel">
            {step === 0 ? (
              <>
                <div className="link-row">
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={importHousehold}
                  >
                    Use saved household
                  </button>
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={loadBills}
                  >
                    Find a SmartScan bill
                  </button>
                </div>
                {bills &&
                  (bills.length ? (
                    <div className="investment-subpanel">
                      <label>
                        Bill to use
                        <select
                          value={billID}
                          onChange={(e) => {
                            setBillID(e.target.value);
                            setWholeHome(false);
                          }}
                        >
                          <option value="">Select a bill</option>
                          {bills.map((bill) => (
                            <option key={bill.id} value={bill.id}>
                              {bill.provider} · {bill.billing_month} ·{" "}
                              {bill.total_units} kWh
                            </option>
                          ))}
                        </select>
                      </label>
                      <label className="investment-check">
                        <input
                          type="checkbox"
                          checked={wholeHome}
                          onChange={(e) => setWholeHome(e.target.checked)}
                        />
                        These units cover all household electricity use,
                        including any energy supplied on site.
                      </label>
                      <button
                        type="button"
                        className="secondary-action"
                        disabled={!billID || !wholeHome}
                        onClick={applyBill}
                      >
                        Apply 30-day use
                      </button>
                    </div>
                  ) : (
                    <p role="status">
                      No bill with usable period dates and without import or
                      export readings was found.
                    </p>
                  ))}
                <p className="profile-note" role="status">
                  {source}
                </p>
                <div className="investment-fields">
                  <label>
                    Demand profile
                    <select
                      value={method}
                      onChange={(e) =>
                        setMethod(
                          e.target.value === "manual" ? "manual" : "smart",
                        )
                      }
                    >
                      <option value="smart">Estimate from sample households (PRECON)</option>
                      <option value="manual">
                        Manual household assumptions
                      </option>
                    </select>
                  </label>
                  {method === "smart" ? (
                    <NumberField
                      label="Whole-home electricity in 30 days (kWh)"
                      value={monthly}
                      change={setMonthly}
                      min={1}
                      max={6000}
                    />
                  ) : (
                    <label>
                      Manual profile
                      <select
                        value={load.preset}
                        onChange={(e) =>
                          setLoad({
                            ...load,
                            preset: e.target.value as typeof load.preset,
                          })
                        }
                      >
                        <option value="small">Smaller household</option>
                        <option value="medium">Medium household</option>
                        <option value="high">Higher demand</option>
                      </select>
                    </label>
                  )}
                  <NumberField
                    label="Combined essential load (kW)"
                    value={essential}
                    change={setEssential}
                    min={0.05}
                    max={15}
                    step={0.01}
                  />
                  <label>
                    Weather basis
                    <select
                      required
                      value={weather}
                      onChange={(e) => setWeather(e.target.value as typeof weather)}
                    >
                      <option value="" disabled>Select a weather basis</option>
                      <option value="illustrative">
                        Illustrative solar profile
                      </option>
                      <option value="era5" disabled={!year}>
                        {year
                          ? year + " Karachi ERA5 reanalysis"
                          : "Karachi ERA5 cache unavailable"}
                      </option>
                    </select>
                  </label>
                </div>
                <p className="profile-note">
                  Add the watts for lights, fans, refrigeration and other
                  devices you want powered together, then divide by 1,000.
                  Essential load is held at that level during the comparison.
                </p>
                <details>
                  <summary>
                    Flexible appliances ({load.appliances.length})
                  </summary>
                  <p className="profile-note">
                    Within the PRECON estimate, these cycles use part of your
                    stated whole-home total.
                  </p>
                  {load.appliances.map((appliance, index) => (
                    <div className="investment-subpanel" key={index}>
                      <strong>{appliance.name}</strong>
                      <div className="investment-fields">
                        <NumberField
                          label="Run power (kW)"
                          value={appliance.power_kw}
                          min={0.01}
                          max={15}
                          step={0.01}
                          change={(value) =>
                            setLoad({
                              ...load,
                              appliances: load.appliances.map((item, i) =>
                                i === index
                                  ? { ...item, power_kw: value }
                                  : item,
                              ),
                            })
                          }
                        />
                        <NumberField
                          label="Run length (half-hours)"
                          value={appliance.slots}
                          min={1}
                          max={appliance.end_slot - appliance.first_slot}
                          change={(value) =>
                            setLoad({
                              ...load,
                              appliances: load.appliances.map((item, i) =>
                                i === index ? { ...item, slots: value } : item,
                              ),
                            })
                          }
                        />
                      </div>
                      <button
                        type="button"
                        className="text-action"
                        onClick={() =>
                          setLoad({
                            ...load,
                            appliances: load.appliances.filter(
                              (_, i) => i !== index,
                            ),
                          })
                        }
                      >
                        Remove {appliance.name}
                      </button>
                    </div>
                  ))}
                  {load.appliances.length < 6 && (
                    <button
                      type="button"
                      className="secondary-action"
                      onClick={() =>
                        setLoad({
                          ...load,
                          appliances: [
                            ...load.appliances,
                            {
                              name: "Flexible appliance",
                              power_kw: 0.5,
                              slots: 1,
                              first_slot: 16,
                              end_slot: 34,
                            },
                          ],
                        })
                      }
                    >
                      Add a flexible appliance
                    </button>
                  )}
                </details>
                <details
                  open={existing.solar_kw > 0 || existing.battery_kwh > 0}
                >
                  <summary>Existing equipment</summary>
                  <EquipmentFields
                    value={existing}
                    change={(key, value) =>
                      setExisting({ ...existing, [key]: value })
                    }
                    backupChange={(outage_backup) =>
                      setExisting({ ...existing, outage_backup })
                    }
                  />
                </details>
                <button className="primary-action" type="submit">
                  Continue to budget
                </button>
              </>
            ) : (
              <>
                <div className="investment-fields">
                  <NumberField
                    label="Installation budget (PKR)"
                    value={budget}
                    change={setBudget}
                    max={100e6}
                  />
                  <NumberField
                    label="Target uninterrupted backup (hours)"
                    value={backup}
                    change={setBackup}
                    max={8}
                    step={0.5}
                  />
                  <NumberField
                    label="Minimum essential energy served in outages (%)"
                    value={coverage}
                    change={setCoverage}
                    max={100}
                  />
                  <label>
                    Rank feasible options by
                    <select
                      value={priority}
                      onChange={(e) => setPriority(e.target.value)}
                    >
                      <option value="balanced">Balance costs and backup</option>
                      <option value="lifetime">Lowest lifetime cost</option>
                      <option value="backup">Strongest backup</option>
                    </select>
                  </label>
                  <NumberField
                    label="Outage days per week"
                    value={outageDays}
                    change={setOutageDays}
                    max={7}
                  />
                  <NumberField
                    label="Expected outage length (hours)"
                    value={duration}
                    change={setDuration}
                    max={12}
                    step={0.5}
                  />
                  <NumberField
                    label="Outage start (24-hour Karachi time)"
                    value={hour}
                    change={setHour}
                    max={23.5}
                    step={0.5}
                  />
                  <NumberField
                    label="Confirmed maximum total solar (kWp)"
                    value={maxSolar}
                    change={setMaxSolar}
                    min={existing.solar_kw}
                    max={25}
                    step={0.1}
                  />
                </div>
                <h3>Equipment quotes</h3>
                <p className="profile-note">
                  Enter final equipment ratings and the price of the upgrade. A
                  quote needs installer confirmation to qualify for ranking.
                </p>
                {existing.solar_kw === 0 && existing.battery_kwh === 0 && (
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={examples}
                  >
                    Load illustrative quotes
                  </button>
                )}
                {sampleQuotes && (
                  <p role="status" className="profile-note">
                    Example prices and ratings are illustrative. Replace them
                    before making a purchase decision.
                  </p>
                )}
                {quotes.map((quote, index) => (
                  <section
                    aria-label={quote.label || "Equipment quote"}
                    className="investment-subpanel"
                    key={index}
                  >
                    <label>
                      Quote name
                      <input
                        value={quote.label}
                        required
                        maxLength={48}
                        onChange={(e) =>
                          setQuote(index, { label: e.target.value })
                        }
                      />
                    </label>
                    <EquipmentFields
                      value={quote}
                      change={(key, value) =>
                        setQuote(index, {
                          [key]: value,
                          installer_reviewed: false,
                        })
                      }
                      backupChange={(outage_backup) =>
                        setQuote(index, {
                          outage_backup,
                          installer_reviewed: false,
                        })
                      }
                    />
                    <div className="investment-fields">
                      <NumberField
                        label="Equipment price (PKR)"
                        value={quote.equipment_pkr}
                        change={(v) => setQuote(index, { equipment_pkr: v })}
                        max={100e6}
                      />
                      <NumberField
                        label="Installation price (PKR)"
                        value={quote.installation_pkr}
                        change={(v) => setQuote(index, { installation_pkr: v })}
                        max={100e6}
                      />
                    </div>
                    <label className="investment-check">
                      <input
                        type="checkbox"
                        checked={quote.installer_reviewed}
                        onChange={(e) =>
                          setQuote(index, {
                            installer_reviewed: e.target.checked,
                          })
                        }
                      />
                      {sampleQuotes
                        ? "Assume compatibility for this example"
                        : "Installer has verified equipment compatibility"}
                    </label>
                    {quotes.length > 1 && (
                      <button
                        type="button"
                        className="text-action"
                        onClick={() =>
                          setQuotes(quotes.filter((_, i) => index !== i))
                        }
                      >
                        Remove quote
                      </button>
                    )}
                  </section>
                ))}
                {quotes.length < 4 && (
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={() => {
                      const number =
                        [1, 2, 3, 4, 5].find((number) =>
                          quotes.every(
                            (quote) => quote.label !== "Quote " + number,
                          ),
                        ) ?? 5;
                      setQuotes([
                        ...quotes,
                        {
                          ...newQuote(number),
                          solar_kw: Math.max(5, existing.solar_kw),
                          battery_kwh: existing.battery_kwh,
                        },
                      ]);
                    }}
                  >
                    Add equipment quote
                  </button>
                )}
                <details>
                  <summary>Tariff and grid connection</summary>
                  <p className="profile-note">
                    {costSource} Taxes and electricity-bill adjustments are
                    excluded.
                  </p>
                  <div className="investment-fields">
                    <label>
                      Tariff type
                      <select
                        value={tariff.mode}
                        onChange={(e) =>
                          setTariff({
                            ...tariff,
                            mode:
                              e.target.value === "flat"
                                ? "flat"
                                : "time_of_use",
                          })
                        }
                      >
                        <option value="flat">Flat rate</option>
                        <option value="time_of_use">Peak and off-peak</option>
                      </select>
                    </label>
                    <NumberField
                      label={
                        tariff.mode === "flat"
                          ? "Flat import rate (PKR/kWh)"
                          : "Off-peak import rate (PKR/kWh)"
                      }
                      value={tariff.off_peak_price}
                      change={(value) =>
                        setTariff({ ...tariff, off_peak_price: value })
                      }
                      max={1000}
                      step={0.01}
                    />
                    {tariff.mode === "time_of_use" && (
                      <NumberField
                        label="Peak import rate (PKR/kWh)"
                        value={tariff.peak_price}
                        change={(value) =>
                          setTariff({ ...tariff, peak_price: value })
                        }
                        max={1000}
                        min={tariff.off_peak_price}
                        step={0.01}
                      />
                    )}
                    <NumberField
                      label="Export compensation (PKR/kWh)"
                      value={tariff.export_price}
                      change={(value) =>
                        setTariff({ ...tariff, export_price: value })
                      }
                      max={1000}
                      step={0.01}
                    />
                    <NumberField
                      label="Grid connection limit (kW)"
                      value={gridLimit}
                      change={setGridLimit}
                      min={0.1}
                      max={25}
                      step={0.1}
                    />
                  </div>
                  {tariff.mode === "time_of_use" && (
                    <label>
                      Peak half-hour slots (0 = 00:00, 38 = 19:00)
                      <input
                        type="text"
                        defaultValue={tariff.peak_slots.join(", ")}
                        key={tariff.mode + "-" + origin}
                        onBlur={(e) =>
                          setTariff({
                            ...tariff,
                            peak_slots: e.target.value
                              .split(/[, ]+/)
                              .filter(Boolean)
                              .map(Number),
                          })
                        }
                        required
                      />
                    </label>
                  )}
                  <label className="investment-check">
                    <input
                      type="checkbox"
                      checked={gridCharging}
                      onChange={(e) => setGridCharging(e.target.checked)}
                    />{" "}
                    Allow grid charging
                  </label>
                </details>
                <details>
                  <summary>Finance and battery life</summary>
                  <p className="profile-note">
                    Rates use nominal rupees. Zero maintenance or replacement
                    cost means no expense is included.
                  </p>
                  <div className="investment-fields">
                    {financeFields.map(([key, label, min, max, increment]) => (
                      <NumberField
                        key={key}
                        label={label}
                        value={finance[key]}
                        min={min}
                        max={max}
                        step={increment}
                        change={(value) =>
                          setFinance({ ...finance, [key]: value })
                        }
                      />
                    ))}
                  </div>
                </details>
                <details>
                  <summary>Sensitivity assumptions</summary>
                  <p className="profile-note">
                    These cases test different assumptions. They do not assign
                    probabilities to outcomes.
                  </p>
                  {(["conservative", "favorable"] as const).map((name) => (
                    <div className="investment-subpanel" key={name}>
                      <h4>
                        {name === "conservative" ? "Conservative" : "Favorable"}
                      </h4>
                      <div className="investment-fields">
                        {(
                          Object.keys(
                            sensitivityLabels,
                          ) as (keyof typeof sensitivityLabels)[]
                        ).map((key) => {
                          const range = {
                            grid: [25, 200],
                            export: [0, 200],
                            solar: [60, 140],
                            growth_delta: [-2, 2],
                            capital: [50, 200],
                            replacement: [50, 200],
                            outage_slots_delta: [-4, 4],
                            outage_days_delta: [-3, 3],
                          }[key];
                          return (
                            <NumberField
                              key={key}
                              label={sensitivityLabels[key]}
                              min={range[0]}
                              max={range[1]}
                              value={sensitivity[name][key]}
                              change={(value) =>
                                setSensitivity({
                                  ...sensitivity,
                                  [name]: {
                                    ...sensitivity[name],
                                    [key]: value,
                                  },
                                })
                              }
                            />
                          );
                        })}
                      </div>
                    </div>
                  ))}
                </details>
                <div className="link-row">
                  <button
                    type="button"
                    className="secondary-action"
                    onClick={() => go(0)}
                  >
                    Back to household
                  </button>
                  <button type="submit" className="primary-action">
                    {busy
                      ? "Simulating configurations…"
                      : "Compare configurations"}
                  </button>
                </div>
                {busy && (
                  <p role="status">
                    Running seasonal dispatch for your quotes and sensitivity
                    cases.
                  </p>
                )}
              </>
            )}
          </fieldset>
        </form>
      )}
      {step >= 2 && result && (
        <InvestmentResults
          result={result}
          detailed={step === 3}
          origin={origin}
          onDetail={() => go(3)}
          onBack={() => go(2)}
          onReviewQuotes={() => go(1)}
        />
      )}
    </div>
  );
}
