"use client";

import { useState } from "react";
import { periodDays, type Bill } from "../../lib/smartscan/bills";
import {
  equipmentFields,
  equipmentKeys,
  parseNumber,
} from "../../lib/smartscan/extract";
import {
  cloud,
  keys,
  readLocal,
  validation,
  type Configuration,
  type Mode,
} from "../../lib/workspace";
import { ReviewField } from "./fields";
import { Scanner, type ReviewProps } from "./scanner";

export function billScale(units: number, days: number) {
  return units > 0 && days > 0 && days <= 62
    ? Math.round(((units * 30) / days) * 100) / 100
    : null;
}
const chemistryMap: Record<string, Configuration["battery"]["chemistry"]> = {
  lifepo4: "lfp",
  lfp: "lfp",
  "lithium iron phosphate": "lfp",
  nmc: "nmc",
  "lead acid": "lead_acid",
  "lead-acid": "lead_acid",
  agm: "lead_acid",
  gel: "lead_acid",
};

function ConfirmDraft({
  current,
  apply,
  review,
  pvLimit,
  savedBill = false,
}: {
  current: Configuration;
  apply: (next: Configuration, limit?: number) => void;
  review: ReviewProps;
  pvLimit?: number;
  savedBill?: boolean;
}) {
  const [quantity, setQuantity] = useState("");
  const [identical, setIdentical] = useState(false);
  const [whole, setWhole] = useState(false);
  const [ratings, setRatings] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const { result, values, set } = review;
  const type = result.category;
  const get = (key: string) => parseNumber(values[key] ?? "");
  const count = Number(quantity);
  const countOK = Number.isInteger(count) && count >= 1 && count <= 400;
  const dc = get("panel_w"),
    v = get("nominal_v"),
    ah = get("amp_hours"),
    printed = get("nominal_kwh");
  const computed =
    v != null && v > 0 && ah != null && ah > 0 ? (v * ah) / 1000 : undefined;
  const disagreement = !!(
    printed &&
    computed &&
    Math.abs(printed - computed) > Math.max(0.03, printed * 0.05)
  );
  const unitCapacity = printed ?? computed;
  const dates = {
    period_start: values.period_start ?? null,
    period_end: values.period_end ?? null,
  };
  const days = periodDays(dates);
  const scaled =
    days && get("total_units") != null
      ? billScale(get("total_units")!, days)
      : null;
  const solarOrNet =
    (get("export_units") ?? 0) > 0 ||
    (values.import_units && values.export_units);
  const changes: [string, number | string | null, number | string][] = [];
  let problem = "";
  let limit = pvLimit;
  const next = {
    ...current,
    solar: { ...current.solar },
    battery: { ...current.battery },
    load: { ...current.load },
  };
  if (type === "bill" && whole && scaled) {
    if (solarOrNet)
      problem =
        "Import/export billing cannot establish whole-home consumption. Keep the existing demand input.";
    else {
      next.load = { ...next.load, method: "smart", monthly_kwh: scaled };
      changes.push(
        ["30-day demand estimate (kWh)", current.load.monthly_kwh, scaled],
        ["Demand method", current.load.method, "smart"],
      );
    }
  }
  if (type === "panel" && dc && countOK) {
    next.solar.rated_dc_kw = Number(((dc * count) / 1000).toFixed(4));
    changes.push([
      "Solar array DC capacity (kWp)",
      current.solar.rated_dc_kw,
      next.solar.rated_dc_kw,
    ]);
  }
  if (type === "inverter") {
    const ac = get("rated_ac");
    limit = get("max_pv") ?? limit;
    if (ac) {
      next.solar.inverter_ac_kw = ac;
      changes.push([
        "Rated inverter AC output (kW)",
        current.solar.inverter_ac_kw,
        ac,
      ]);
    }
  }
  if (type === "battery") {
    if (disagreement)
      problem =
        "Printed energy and voltage × ampere-hours disagree. Verify both or clear the incorrect field.";
    if (unitCapacity && countOK && (count === 1 || identical)) {
      next.battery.capacity_kwh = Number((unitCapacity * count).toFixed(4));
      changes.push([
        "Nominal battery capacity (kWh)",
        current.battery.capacity_kwh,
        next.battery.capacity_kwh,
      ]);
    }
    const chemistry =
      chemistryMap[(values.chemistry ?? "").trim().toLowerCase()];
    if (chemistry) {
      next.battery.chemistry = chemistry;
      changes.push(["Battery chemistry", current.battery.chemistry, chemistry]);
    }
    if (ratings) {
      for (const [name, key] of [
        ["charge_kw", "max_charge_kw"],
        ["discharge_kw", "max_discharge_kw"],
      ] as const) {
        const value = get(name);
        if (value) {
          next.battery[key] = value;
          changes.push([
            key === "max_charge_kw"
              ? "Charge limit (kW)"
              : "Discharge limit (kW)",
            current.battery[key],
            value,
          ]);
        }
      }
    }
  }
  if (
    limit &&
    next.solar.rated_dc_kw > limit &&
    (type === "panel" || type === "inverter")
  )
    problem =
      "The planned DC array exceeds the documented inverter PV input. Verify both ratings before applying.";
  if (
    next.solar.rated_dc_kw > 100 ||
    next.solar.inverter_ac_kw > 100 ||
    next.battery.capacity_kwh > 250 ||
    (scaled && whole && scaled > 6000)
  )
    problem =
      "The proposed rating or demand exceeds GridPulse’s household planning limits.";
  if (changes.some(([, , value]) => typeof value === "number" && value <= 0))
    problem = "Applied ratings and usage must be positive.";
  if (
    type === "battery" &&
    unitCapacity &&
    (!countOK || (count > 1 && !identical))
  )
    problem =
      "Confirm the installed battery quantity and configuration before applying.";
  async function confirm() {
    setBusy(true);
    setError("");
    try {
      await validation(next);
      apply(next, limit);
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not validate the proposed configuration.",
      );
    } finally {
      setBusy(false);
    }
  }

  const fields =
    type === "bill"
      ? ([
          ["total_units", ["Total billed units", "kWh"]],
          ["period_start", ["Billing period start", ""]],
          ["period_end", ["Billing period end", ""]],
          ["import_units", ["Grid imports", "kWh"]],
          ["export_units", ["Grid exports", "kWh"]],
        ] as const)
      : type === "unknown"
        ? []
        : equipmentKeys[type].map(
            (key) => [key, equipmentFields[key]] as const,
          );
  return (
    <fieldset disabled={busy} className="scan-bill-fields">
      <div className="scan-fields">
        {fields.map(([key, [label, unit]]) => (
          <ReviewField
            key={key}
            label={label}
            unit={unit}
            value={values[key] ?? ""}
            readOnly={savedBill}
            type={key.startsWith("period_") ? "date" : "text"}
            set={(value) => set(key, value)}
            evidence={result.fields[key]}
          />
        ))}
      </div>
      {(type === "battery" || type === "panel") && (
        <label>
          Installed {type === "battery" ? "battery" : "panel"} quantity
          <input
            type="number"
            min={1}
            max={400}
            value={quantity}
            onChange={(e) => {
              setQuantity(e.target.value);
              setIdentical(false);
            }}
          />
        </label>
      )}
      {type === "battery" && computed != null && (
        <p>
          Voltage × capacity gives {Number(computed.toFixed(3))} kWh nominal per
          unit.
        </p>
      )}
      {type === "battery" && count > 1 && (
        <label>
          <input
            type="checkbox"
            checked={identical}
            onChange={(e) => setIdentical(e.target.checked)}
          />{" "}
          I confirmed these are identical units in this installation with a
          summed nominal capacity.
        </label>
      )}
      {type === "battery" && (
        <p>
          Nominal energy is separate from usable energy. Maximum current on a
          label does not establish a continuous operating limit.
        </p>
      )}
      {type === "battery" && (get("charge_kw") || get("discharge_kw")) && (
        <label>
          <input
            type="checkbox"
            checked={ratings}
            onChange={(e) => setRatings(e.target.checked)}
          />{" "}
          I verified these kW limits apply continuously to the installed battery
          system.
        </label>
      )}
      {type === "bill" && (
        <>
          <p>
            Grid imports alone miss rooftop solar and battery use. Only import a
            bill when its units represent the household’s entire electricity use
            for the stated period.
          </p>
          <label>
            <input
              type="checkbox"
              disabled={!!solarOrNet}
              checked={whole}
              onChange={(e) => setWhole(e.target.checked)}
            />{" "}
            These units represent whole-home use, with no solar, other supply or
            net-metering adjustment.
          </label>
          {!scaled && (
            <p className="profile-note">
              Add billed units and both period dates to estimate a 30-day total.
            </p>
          )}
        </>
      )}
      {changes.length > 0 && (
        <div className="scan-changes">
          <h3>Changes to your draft</h3>
          {changes.map(([name, old, value]) => (
            <p key={name}>
              <strong>{name}</strong> · {old ?? "Unset"} → {value}
            </p>
          ))}
          <p className="profile-note">
            These changes take effect when you save the household. Remaining
            limits and tariff assumptions stay editable.
          </p>
        </div>
      )}
      {(problem || error) && (
        <p role="alert" className="scan-warning">
          {problem || error}
        </p>
      )}
      <button
        type="button"
        className="primary-action"
        disabled={busy || !!problem || changes.length === 0}
        onClick={confirm}
      >
        {busy ? "Validating…" : "Confirm and use in setup"}
      </button>
    </fieldset>
  );
}

export function SetupScan({
  configuration,
  mode,
  installation,
  apply,
}: {
  configuration: Configuration;
  mode: Mode;
  installation?: string;
  apply: (configuration: Configuration) => void;
}) {
  const [open, setOpen] = useState(false);
  const [notice, setNotice] = useState("");
  const [limit, setLimit] = useState<number>();
  const [records, setRecords] = useState<Bill[]>([]);
  const [selected, setSelected] = useState("");
  const [expanded, setExpanded] = useState(false);
  function useDraft(next: Configuration, pvLimit?: number) {
    apply(next);
    setLimit(pvLimit);
    setOpen(false);
    setSelected("");
    setNotice(
      "Confirmed values are in your draft. Review and save the household when ready.",
    );
  }
  async function load() {
    setExpanded(true);
    try {
      const bills =
        mode === "account"
          ? await cloud<Bill[]>("bills")
          : readLocal<Bill[]>(keys.bills, []);
      setRecords(
        bills.filter(
          (b) =>
            b.installation_id === null || b.installation_id === installation,
        ),
      );
    } catch {
      setNotice(
        "Could not load saved bills. You can still scan or enter values manually.",
      );
    }
  }
  const bill = selected ? records[Number(selected)] : undefined;
  return (
    <div className="setup-smartscan">
      <div className="scan-actions">
        <button
          type="button"
          className="secondary-action"
          aria-expanded={open}
          onClick={() => {
            setOpen(!open);
            setSelected("");
          }}
        >
          {open ? "Close scanner" : "Scan my equipment or bill"}
        </button>
        {!expanded && (
          <button type="button" className="secondary-action" onClick={load}>
            Use a saved bill
          </button>
        )}
      </div>
      {notice && (
        <p role="status" className="profile-note">
          {notice}
        </p>
      )}
      {expanded &&
        (!records.length ? (
          <p className="profile-note">No available bills for this household.</p>
        ) : (
          <label>
            Saved bill
            <select
              value={selected}
              onChange={(e) => {
                setOpen(false);
                setSelected(e.target.value);
              }}
            >
              <option value="">Choose a bill</option>
              {records.map((record, index) => (
                <option key={index} value={index}>
                  {record.billing_month} · {record.provider} ·{" "}
                  {record.total_units} kWh
                </option>
              ))}
            </select>
          </label>
        ))}
      {bill && (
        <ConfirmDraft
          key={selected}
          savedBill
          current={configuration}
          apply={useDraft}
          pvLimit={limit}
          review={{
            result: {
              category: "bill",
              fields: {},
              history: [],
              methods: [],
              warnings: [],
            },
            scanned: false,
            set: () => {},
            values: Object.fromEntries(
              Object.entries(bill).map(([key, value]) => [
                key,
                String(value ?? ""),
              ]),
            ),
          }}
        />
      )}
      {open && (
        <Scanner
          render={(review) => (
            <ConfirmDraft
              current={configuration}
              review={review}
              apply={useDraft}
              pvLimit={limit}
            />
          )}
        />
      )}
    </div>
  );
}
