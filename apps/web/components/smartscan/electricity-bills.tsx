"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import {
  billFields,
  insights,
  warnings,
  type Bill,
  type BillRecord,
} from "../../lib/smartscan/bills";
import {
  cloud,
  keys,
  putLocal,
  readLocal,
  type Household,
  type Mode,
} from "../../lib/workspace";
import { BillReview } from "./bill-review";
import { Scanner } from "./scanner";

const guestLimit = 24;
const format = (value: number) =>
  new Intl.NumberFormat("en-PK", { maximumFractionDigits: 2 }).format(value);
const delta = (value: number | null) =>
  value == null ? "Unavailable" : (value > 0 ? "+" : "") + format(value) + "%";
const monthName = (month: string) =>
  new Intl.DateTimeFormat("en-PK", {
    month: "short",
    year: "numeric",
    timeZone: "UTC",
  }).format(new Date(month + "-01"));
const seriesKey = (b: Bill) => [b.installation_id ?? "", b.provider].join("|");

function BillInsights({ rows }: { rows: BillRecord[] }) {
  const stats = insights(rows);
  const [metric, setMetric] = useState<"units" | "payable">("units");
  if (!stats) return null;
  const max = Math.max(
    1,
    ...stats.trend.map((row) => Math.abs(row[metric] ?? 0)),
  );
  return (
    <section className="scan-insights card" aria-label="Bill insights">
      <div className="scan-heading">
        <div>
          <h2>{format(rows[0].total_units)} units on your latest bill</h2>
          <p>{stats.unitsChange == null ? "Add consecutive bills to compare use." :
            stats.unitsChange === 0 ? "The same usage as last month." :
            format(Math.abs(stats.unitsChange)) + "% " + (stats.unitsChange > 0 ? "more" : "less") + " than last month."}</p>
          <p className="profile-note">
            Latest bill {monthName(rows[0].billing_month)} · {rows[0].provider}
          </p>
        </div>
        <label>
          Show{" "}
          <select
            value={metric}
            onChange={(e) => setMetric(e.target.value as typeof metric)}
          >
            <option value="units">Consumption</option>
            <option value="payable">Amount payable</option>
          </select>
        </label>
      </div>
      <details>
        <summary>Monthly trend</summary>
      <ol
        className="scan-chart"
        aria-label={
          metric === "units" ? "Monthly consumption" : "Monthly payable amount"
        }
      >
        {stats.trend.map((row) => (
          <li key={row.month}>
            <span>
              {monthName(row.month)} {row.printed && <small>from bill</small>}
            </span>
            <span aria-hidden="true">
              <i
                style={{
                  width: (Math.abs(row[metric] ?? 0) / max) * 100 + "%",
                }}
              />
            </span>
            <strong>
              {row[metric] == null
                ? "—"
                : format(row[metric]) + (metric === "units" ? " kWh" : " PKR")}
            </strong>
          </li>
        ))}
      </ol>
      </details>
      <details className="plan-disclosure">
        <summary>Usage and cost breakdown</summary>
        <dl className="scan-stats">
          <div>
            <dt>Average saved month</dt>
            <dd>{format(stats.average)} kWh</dd>
          </div>
          <div>
            <dt>Latest daily average</dt>
            <dd>
              {stats.daily == null
                ? "Dates needed"
                : format(stats.daily) + " kWh/day"}
            </dd>
          </div>
          <div>
            <dt>Units vs. prior month</dt>
            <dd>{delta(stats.unitsChange)}</dd>
          </div>
          <div>
            <dt>Payable vs. prior month</dt>
            <dd>{delta(stats.costChange)}</dd>
          </div>
          <div>
            <dt>Latest billed expenditure per unit</dt>
            <dd>
              {stats.effective == null
                ? "Unavailable"
                : "PKR " + format(stats.effective) + "/kWh"}
            </dd>
          </div>
          <div>
            <dt>Latest time-of-use split</dt>
            <dd>
              {stats.peakShare == null
                ? "Unavailable"
                : format(stats.peakShare * 100) +
                  "% peak · " +
                  format(100 - stats.peakShare * 100) +
                  "% off-peak"}
            </dd>
          </div>
        </dl>
      </details>
      <p className="profile-note">
        Changes compare consecutive saved months. Amounts can include taxes,
        adjustments and arrears. Cost per unit is a bill average, not the official tariff.
      </p>
    </section>
  );
}

function EditBill({
  bill,
  homes,
  save,
}: {
  bill: BillRecord;
  homes: Household[];
  save: (bill: Bill) => Promise<void>;
}) {
  const [values, setValues] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      Object.entries(bill).map(([key, value]) => [
        key,
        value == null ? "" : String(value),
      ]),
    ),
  );
  return (
    <BillReview
      initial={bill}
      homes={homes}
      save={save}
      review={{
        result: {
          category: "bill",
          fields: {},
          history: [],
          methods: [],
          warnings: [],
        },
        values,
        set: (key, value) => setValues((old) => ({ ...old, [key]: value })),
        scanned: false,
      }}
    />
  );
}

export function ElectricityBills({ mode }: { mode: Mode }) {
  const account = mode === "account";
  const [rows, setRows] = useState<BillRecord[]>();
  const [homes, setHomes] = useState<Household[]>([]);
  const [scan, setScan] = useState(false);
  const [error, setError] = useState("");
  const [status, setStatus] = useState("");
  const [series, setSeries] = useState("");
  const [editing, setEditing] = useState("");
  const [remove, setRemove] = useState("");
  const [busy, setBusy] = useState(false);
  const [reload, setReload] = useState(0);
  const [more, setMore] = useState(false);
  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const loaded = account
          ? await Promise.all([
              cloud<BillRecord[]>("bills"),
              cloud<Household[]>("installations"),
            ])
          : ([
              readLocal<BillRecord[]>(keys.bills, []),
              [] as Household[],
            ] as const);
        if (active) {
          setRows(loaded[0]);
          setHomes(loaded[1]);
          setMore(account && loaded[0].length === 120);
        }
      } catch (cause) {
        if (active)
          setError(
            cause instanceof Error ? cause.message : "Could not load bills.",
          );
      }
    }
    void load();
    return () => {
      active = false;
    };
  }, [account, reload]);
  const ordered = [...(rows ?? [])].sort((a, b) =>
    b.billing_month.localeCompare(a.billing_month),
  );
  const label = (b: Bill) =>
    (homes.find((h) => h.id === b.installation_id)?.name ?? "Unassigned") +
    " · " +
    b.provider;
  const groups = new Map(ordered.map((b) => [seriesKey(b), label(b)]));
  const group = groups.has(series) ? series : groups.keys().next().value;
  const filtered = ordered.filter((b) => seriesKey(b) === group);

  async function save(bill: Bill, id?: string) {
    if (!rows) throw new Error("Wait for the bills to load, or retry loading.");
    if (!account) {
      const stored = readLocal<BillRecord[]>(keys.bills, []);
      if (
        stored.some(
          (r) =>
            r.id !== id &&
            seriesKey(r) === seriesKey(bill) &&
            r.billing_month === bill.billing_month,
        )
      )
        throw new Error(
          "A bill already exists for this provider and month. Edit the saved bill.",
        );
      if (!id && stored.length >= guestLimit)
        throw new Error(
          "This device can store 24 bills. Remove one before adding another.",
        );
      const next = [
        { ...bill, id: id ?? crypto.randomUUID() },
        ...stored.filter((r) => r.id !== id),
      ];
      putLocal(keys.bills, next);
      setRows(next);
    } else {
      const row = await cloud<BillRecord>(
        id ? "bills/" + id : "bills",
        id ? "PATCH" : "POST",
        bill,
      );
      setRows((old) => [
        { ...bill, id: row.id },
        ...(old ?? []).filter((r) => r.id !== id),
      ]);
    }
    setSeries(seriesKey(bill));
    setEditing("");
    setScan(false);
    setStatus("Bill saved.");
  }
  async function deleteBill(id: string) {
    setBusy(true);
    setError("");
    try {
      if (account) await cloud("bills/" + id, "DELETE");
      else
        putLocal(
          keys.bills,
          readLocal<BillRecord[]>(keys.bills, []).filter((b) => b.id !== id),
        );
      setRows((old) => old?.filter((b) => b.id !== id));
      setRemove("");
      setStatus("Bill removed.");
    } catch (cause) {
      setError(
        cause instanceof Error ? cause.message : "Could not remove the bill.",
      );
    } finally {
      setBusy(false);
    }
  }
  async function loadOlder() {
    setBusy(true);
    setError("");
    try {
      const next = await cloud<BillRecord[]>(
        "bills?offset=" + (rows?.length ?? 0),
      );
      setRows((old) => [
        ...(old ?? []),
        ...next.filter(
          (row) => !old?.some((existing) => existing.id === row.id),
        ),
      ]);
      setMore(next.length === 120);
    } catch {
      setError("Could not load older bills.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <section className="dashboard product scan-page">
      <header className="scan-heading">
        <div>
          <h1>Electricity bills</h1>
          <p className="profile-meta">
            See how your electricity use and payments change month to month.
          </p>
        </div>
        <button
          type="button"
          className={scan || editing ? "text-action" : "primary-action"}
          disabled={!rows}
          aria-expanded={scan}
          onClick={() => {
            setScan(!scan);
            setEditing("");
            setStatus("");
          }}
        >
          {scan ? "Close SmartScan" : "Scan or add a bill"}
        </button>
      </header>
      <p className="profile-note">
        {account
          ? "Only confirmed details are saved to your account."
          : "Save up to 24 bills in this browser."}{" "}
        Original files and extracted text stay on this device.
      </p>
      {status && (
        <p role="status" className="scan-status">
          {status}
        </p>
      )}
      {error && (
        <div className="notice card" role="alert">
          <p>{error}</p>
          <button
            className="secondary-action"
            onClick={() => {
              setError("");
              setReload((n) => n + 1);
            }}
          >
            Reload bills
          </button>
        </div>
      )}
      {scan && (
        <Scanner
          billOnly
          render={(review) => (
            <BillReview review={review} homes={homes} save={save} />
          )}
        />
      )}
      {!rows && !error && (
        <p className="notice" role="status">
          Loading bills…
        </p>
      )}
      {rows?.length === 0 && !scan && (
        <div className="notice card">
          <h2>Have a bill handy?</h2>
          <p>
            Choose “Scan or add a bill” to take a photo, upload a PDF or type the details. Check the units and amount before saving.
          </p>
        </div>
      )}
      {filtered.length > 0 && (
        <>
          <div className="scan-heading scan-history-heading">
            <h2>Bill history</h2>
            {groups.size > 1 && <label>
              Household and provider
              <select
                value={group}
                onChange={(e) => {
                  setSeries(e.target.value);
                  setEditing("");
                  setRemove("");
                }}
              >
                {[...groups].map(([key, name]) => (
                  <option value={key} key={key}>
                    {name}
                  </option>
                ))}
              </select>
            </label>}
          </div>
          <BillInsights rows={filtered} />
          <ol className="scan-records">
            {filtered.map((bill) => (
              <li key={bill.id} className="card">
                <div className="scan-heading">
                  <div>
                    <h3>{monthName(bill.billing_month)}</h3>
                    <p>
                      {format(bill.total_units)} kWh ·{" "}
                      {bill.total_payable == null
                        ? "Amount unavailable"
                        : "PKR " + format(bill.total_payable)}
                    </p>
                  </div>
                  <div className="scan-actions">
                    <button
                      className="secondary-action"
                      type="button"
                      onClick={() => {
                        setEditing(editing === bill.id ? "" : bill.id);
                        setScan(false);
                      }}
                    >
                      {editing === bill.id ? "Close edit" : "Edit"}
                    </button>
                    <button
                      className="secondary-action"
                      type="button"
                      onClick={() => setRemove(bill.id)}
                    >
                      Delete
                    </button>
                  </div>
                </div>
                {remove === bill.id && (
                  <div className="scan-actions">
                    <span>Delete this saved bill?</span>
                    <button
                      type="button"
                      className="secondary-action"
                      disabled={busy}
                      onClick={() => deleteBill(bill.id)}
                    >
                      Confirm delete
                    </button>
                    <button
                      type="button"
                      className="secondary-action"
                      onClick={() => setRemove("")}
                    >
                      Cancel
                    </button>
                  </div>
                )}
                {editing === bill.id ? (
                  <EditBill
                    bill={bill}
                    homes={homes}
                    save={(value) => save(value, bill.id)}
                  />
                ) : (
                  <details>
                    <summary>Bill details</summary>
                    <dl className="scan-stats">
                      {Object.entries(billFields).map(
                        ([key, [field, unit]]) => {
                          const value = bill[key as keyof typeof billFields];
                          return value == null ? null : (
                            <div key={key}>
                              <dt>{field}</dt>
                              <dd>
                                {typeof value === "number"
                                  ? format(value)
                                  : value}{" "}
                                {unit}
                              </dd>
                            </div>
                          );
                        },
                      )}
                    </dl>
                    {warnings(bill).map((note) => (
                      <p className="scan-warning" key={note}>
                        {note}
                      </p>
                    ))}
                  </details>
                )}
              </li>
            ))}
          </ol>
          {more && (
            <button
              type="button"
              className="secondary-action"
              onClick={loadOlder}
              disabled={busy}
            >
              Load older bills
            </button>
          )}
          <p className="profile-note">
            <Link href="/household">
              Use a saved whole-home bill in My Home
            </Link>{" "}
            to review a demand estimate before applying it.
          </p>
        </>
      )}
    </section>
  );
}
