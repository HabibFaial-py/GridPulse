import { z } from "zod";

export const providers = [
  "K-Electric",
  "LESCO",
  "IESCO",
  "MEPCO",
  "Other",
] as const;
export const billFields = {
  billing_month: ["Billing month", ""],
  period_start: ["Billing period start", ""],
  period_end: ["Billing period end", ""],
  due_date: ["Due date", ""],
  total_units: ["Total billed units", "kWh"],
  peak_units: ["Peak units", "kWh"],
  off_peak_units: ["Off-peak units", "kWh"],
  import_units: ["Grid imports", "kWh"],
  export_units: ["Grid exports", "kWh"],
  previous_reading: ["Previous meter reading", "kWh"],
  current_reading: ["Current meter reading", "kWh"],
  multiplier: ["Meter multiplying factor", ""],
  tariff_category: ["Tariff category", ""],
  sanctioned_kw: ["Sanctioned load", "kW"],
  energy_charges: ["Current energy charges", "PKR"],
  fixed_charges: ["Fixed charges", "PKR"],
  taxes: ["Taxes and duties", "PKR"],
  surcharges: ["Surcharges", "PKR"],
  fuel_adjustment: ["Fuel cost adjustment", "PKR"],
  arrears: ["Arrears / previous dues", "PKR"],
  total_payable: ["Payable by due date", "PKR"],
} as const;
const month = z
  .string()
  .regex(/^20\d\d-(0[1-9]|1[0-2])$/, "Use a billing month from 2000 to 2099.");
const units = z.number().min(0).max(1e8);
const amount = z.number().min(-1e8).max(1e8);
export const billSchema = z
  .strictObject({
    installation_id: z.uuid().nullable(),
    provider: z.enum(providers),
    billing_month: month,
    period_start: z.iso.date().nullable(),
    period_end: z.iso.date().nullable(),
    due_date: z.iso.date().nullable(),
    tariff_category: z
      .string()
      .regex(/^[A-Z][A-Z0-9()/ -]{0,19}$/)
      .nullable(),
    sanctioned_kw: z.number().positive().max(10000).nullable(),
    multiplier: z.number().positive().max(10000).nullable(),
    total_units: units,
    peak_units: units.nullable(),
    off_peak_units: units.nullable(),
    import_units: units.nullable(),
    export_units: units.nullable(),
    current_reading: units.nullable(),
    previous_reading: units.nullable(),
    energy_charges: amount.nullable(),
    fixed_charges: amount.nullable(),
    taxes: amount.nullable(),
    surcharges: amount.nullable(),
    fuel_adjustment: amount.nullable(),
    arrears: amount.nullable(),
    total_payable: amount.nullable(),
    currency: z.literal("PKR"),
    source: z.enum(["scan", "manual"]),
    printed_history: z.array(z.strictObject({ month, units })).max(13),
  })
  .superRefine((bill, ctx) => {
    if (
      bill.period_start &&
      bill.period_end &&
      bill.period_start >= bill.period_end
    )
      ctx.addIssue({
        code: "custom",
        path: ["period_end"],
        message: "Billing period end must follow its start.",
      });
    if (bill.due_date && bill.period_end && bill.due_date < bill.period_end)
      ctx.addIssue({
        code: "custom",
        path: ["due_date"],
        message: "Due date cannot precede the billing period end.",
      });
    const months = bill.printed_history.map((row) => row.month);
    if (
      new Set(months).size !== months.length ||
      months.some((m) => m >= bill.billing_month)
    )
      ctx.addIssue({
        code: "custom",
        path: ["printed_history"],
        message: "Use distinct historical months before the billing month.",
      });
  });
export type Bill = z.infer<typeof billSchema>;
export type BillRecord = Bill & { id: string };
export type BillKey = keyof typeof billFields;

export function periodDays(bill: Pick<Bill, "period_start" | "period_end">) {
  if (!bill.period_start || !bill.period_end) return null;
  const days =
    (Date.parse(bill.period_end) - Date.parse(bill.period_start)) / 86400000;
  return days > 0 ? days : null;
}

export function warnings(bill: Partial<Bill>) {
  const messages: string[] = [];
  if (
    bill.peak_units != null &&
    bill.off_peak_units != null &&
    bill.total_units != null &&
    Math.abs(bill.peak_units + bill.off_peak_units - bill.total_units) > 1
  )
    messages.push(
      "Peak and off-peak units differ from total billed units. Check whether the bill uses a net or adjusted total.",
    );
  if (
    bill.current_reading != null &&
    bill.previous_reading != null &&
    bill.total_units != null &&
    bill.export_units == null
  ) {
    const difference = bill.current_reading - bill.previous_reading;
    if (difference < 0)
      messages.push(
        "Current reading is below previous reading. Check meter changes or rollover.",
      );
    else if (
      bill.multiplier != null &&
      Math.abs(difference * bill.multiplier - bill.total_units) > 1
    )
      messages.push(
        "Meter difference × printed multiplying factor differs from billed units. Check adjustments and the readings.",
      );
    else if (
      bill.multiplier == null &&
      Math.abs(difference - bill.total_units) > 1
    )
      messages.push(
        "Readings differ from billed units. Look for a multiplying factor, meter change or adjustment.",
      );
  }
  return messages;
}

export function insights(bills: Bill[]) {
  const ordered = [...bills].sort((a, b) =>
    b.billing_month.localeCompare(a.billing_month),
  );
  const latest = ordered[0];
  if (!latest) return null;
  const index = (month: string) =>
    Number(month.slice(0, 4)) * 12 + Number(month.slice(5));
  const previous = ordered.find(
    (b) => index(b.billing_month) === index(latest.billing_month) - 1,
  );
  const percent = (
    value: number | null,
    baseline: number | null | undefined,
  ) =>
    value == null || baseline == null || baseline <= 0
      ? null
      : (100 * (value - baseline)) / baseline;
  const days = periodDays(latest);
  const split = (latest.peak_units ?? 0) + (latest.off_peak_units ?? 0);
  const trend = new Map(
    latest.printed_history.map((item) => [
      item.month,
      { ...item, printed: true, payable: null as number | null },
    ]),
  );
  for (const bill of ordered)
    trend.set(bill.billing_month, {
      month: bill.billing_month,
      units: bill.total_units,
      printed: false,
      payable: bill.total_payable,
    });
  return {
    average:
      ordered.reduce((sum, b) => sum + b.total_units, 0) / ordered.length,
    daily: days ? latest.total_units / days : null,
    unitsChange: percent(latest.total_units, previous?.total_units),
    costChange: percent(latest.total_payable, previous?.total_payable),
    effective:
      latest.total_units > 0 && latest.total_payable != null
        ? latest.total_payable / latest.total_units
        : null,
    peakShare:
      latest.peak_units != null && latest.off_peak_units != null && split > 0
        ? latest.peak_units / split
        : null,
    trend: [...trend.values()]
      .sort((a, b) => a.month.localeCompare(b.month))
      .slice(-13),
  };
}
