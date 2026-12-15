import { useRef, useState } from "react";
import {
  billFields,
  billSchema,
  providers,
  warnings,
  type Bill,
  type BillKey,
} from "../../lib/smartscan/bills";
import { billDraft } from "../../lib/smartscan/extract";
import type { Household } from "../../lib/workspace";
import { ReviewField } from "./fields";
import type { ReviewProps } from "./scanner";

const mainKeys = ["billing_month", "total_units", "total_payable"] as const;
const detailGroups: { title: string; keys: BillKey[] }[] = [
  { title: "Billing dates", keys: ["period_start", "period_end", "due_date"] },
  {
    title: "Meter readings and tariff",
    keys: [
      "peak_units",
      "off_peak_units",
      "import_units",
      "export_units",
      "previous_reading",
      "current_reading",
      "multiplier",
      "tariff_category",
      "sanctioned_kw",
    ],
  },
  {
    title: "Charge breakdown",
    keys: [
      "energy_charges",
      "fixed_charges",
      "taxes",
      "surcharges",
      "fuel_adjustment",
      "arrears",
    ],
  },
];
type HistoryRow = {
  month: string;
  units: string;
  page?: number;
  evidence?: string;
};
export function BillReview({
  review,
  initial,
  homes = [],
  save,
}: {
  review: ReviewProps;
  initial?: Bill;
  homes?: Household[];
  save: (bill: Bill) => Promise<void>;
}) {
  const { result, values, set, scanned } = review;
  const [home, setHome] = useState(initial?.installation_id ?? "");
  const [history, setHistory] = useState<HistoryRow[]>(
    (initial?.printed_history ?? result.history).map((row) => ({
      ...row,
      units: String(row.units),
    })),
  );
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const details = useRef<Record<string, HTMLDetailsElement | null>>({});
  const normalizedHistory = history.map((row) => ({
    month: row.month,
    units: row.units.trim() ? Number(row.units) : NaN,
  }));
  const draft = billDraft(values, {
    installation_id: home || null,
    source: initial?.source ?? (scanned ? "scan" : "manual"),
    printed_history: normalizedHistory,
  });
  const hints = warnings(draft as Partial<Bill>);
  const field = (key: BillKey) => (
    <ReviewField
      key={key}
      label={billFields[key][0]}
      unit={billFields[key][1]}
      type={
        key === "billing_month"
          ? "month"
          : /period_|due_date/.test(key)
            ? "date"
            : "text"
      }
      value={values[key] ?? ""}
      evidence={result.fields[key]}
      set={(value) => set(key, value)}
    />
  );
  async function submit() {
    setError("");
    const parsed = billSchema.safeParse(draft);
    if (!parsed.success) {
      const issue = parsed.error.issues[0];
      const key = issue.path[0];
      const groupName =
        key === "printed_history"
          ? "history"
          : detailGroups.find(({ keys }) =>
              keys.some((fieldKey) => fieldKey === key),
            )?.title;
      const group = groupName && details.current[groupName];
      if (group) {
        group.open = true;
        group.querySelector("summary")?.focus();
      }
      setError(
        (billFields[key as BillKey]?.[0] ?? "Printed history or bill details") +
          " · " +
          issue.message,
      );
      return;
    }
    setBusy(true);
    try {
      await save(parsed.data);
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "The bill could not be saved.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <fieldset className="scan-bill-fields" disabled={busy}>
      <div className="scan-fields">
        <label>
          Electricity provider
          <select
            value={values.provider || "Other"}
            onChange={(e) => set("provider", e.target.value)}
          >
            {providers.map((provider) => (
              <option key={provider}>{provider}</option>
            ))}
          </select>
        </label>
        {homes.length > 0 && (
          <label>
            Household
            <select value={home} onChange={(e) => setHome(e.target.value)}>
              <option value="">Unassigned</option>
              {homes.map((h) => (
                <option key={h.id} value={h.id}>
                  {h.name}
                </option>
              ))}
            </select>
          </label>
        )}
        {mainKeys.map(field)}
      </div>
      {detailGroups.map(({ title, keys }) => {
        const filled = keys.filter((key) => values[key]?.trim()).length;
        return (
          <details
            key={title}
            ref={(node) => {
              details.current[title] = node;
            }}
          >
            <summary>
              {title}{filled > 0 && ` (${filled} filled)`}
            </summary>
            <div className="scan-fields">{keys.map(field)}</div>
          </details>
        );
      })}
      <details
        ref={(node) => {
          details.current.history = node;
        }}
      >
        <summary>Usage history printed on the bill ({history.length})</summary>
        {history.map((row, index) => (
          <div className="scan-history-row" key={index}>
            <label>
              Month
              <input
                type="month"
                value={row.month}
                onChange={(e) =>
                  setHistory((old) =>
                    old.map((r, i) =>
                      i === index ? { ...r, month: e.target.value } : r,
                    ),
                  )
                }
              />
            </label>
            <label>
              Units (kWh)
              <input
                type="number"
                min="0"
                step="any"
                value={row.units}
                onChange={(e) =>
                  setHistory((old) =>
                    old.map((r, i) =>
                      i === index ? { ...r, units: e.target.value } : r,
                    ),
                  )
                }
              />
            </label>
            <button
              type="button"
              className="secondary-action"
              onClick={() =>
                setHistory((old) => old.filter((_, i) => i !== index))
              }
            >
              Remove
            </button>
            {row.evidence && (
              <p className="profile-note">
                Page {row.page} · {row.evidence}
              </p>
            )}
          </div>
        ))}
        <button
          type="button"
          className="secondary-action"
          disabled={history.length >= 13}
          onClick={() =>
            setHistory((old) => [...old, { month: "", units: "" }])
          }
        >
          Add month
        </button>
      </details>
      {hints.map((hint) => (
        <p role="status" key={hint} className="scan-warning">
          {hint}
        </p>
      ))}
      {error && (
        <p className="scan-warning" role="alert">
          {error}
        </p>
      )}
      <p className="profile-note">
        Check the bill month and total units before saving. Only the values in
        this review are stored.
      </p>
      <button type="button" className="primary-action" onClick={submit}>
        {busy ? "Saving…" : "Confirm and save bill"}
      </button>
    </fieldset>
  );
}
