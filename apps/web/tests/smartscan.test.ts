import { describe, expect, it } from "vitest";
import { billSchema, insights, warnings } from "../lib/smartscan/bills";
import { billDraft, extract } from "../lib/smartscan/extract";
import { inspect } from "../lib/smartscan/image";

const billText = `K-Electric Electricity Bill
Billing Month: Dec-2026
Billing Period: 01-Nov-2026 to 01-Dec-2026
Due Date: 22-Dec-2026
Units Consumed: 212
Peak Units: 42
Off Peak Units: 170
Previous Meter Reading: 1,000.25
Current Meter Reading: 1,106.25
MMF: 2
Tariff Category: A-1
Sanctioned Load: 5 kW
Electricity Charges: PKR 10,000.50
Fixed Charges: 500.00
Taxes & Duties: 1,740.00
Fuel Charge Adjustment: (125.00)
Previous Due: 800.00
Payable Within Due Date: PKR 12,915.50
Payable After Due Date: PKR 13,611.00
Import Units: 250
Export Units: 38
Nov-2026 198 kWh
Oct-2026 226 kWh`;
const scan = (text: string) => extract([{ page: 1, method: "pdf", text }]);

describe("SmartScan document evidence", () => {
  it("reads aligned K-Electric summary boxes and ordinal due dates", () => {
    const result = scan(
      [
        "Bill Month July-25 Issue Date 27-July-25",
        "Amount Due   Current Month   Previous Dues   Due Date",
        "Rs. 6,591   179 Units = Rs. 5,456.70   Rs. 0   1st Aug 2025",
        "Electricity You Have Used   Bill Calculation",
        "Previous Reading   Current Reading   Units (kWh)",
        "1000   1179   179",
      ].join("\n"),
    );
    expect(result.fields.provider.value).toBe("K-Electric");
    expect(result.fields.billing_month.value).toBe("2025-07");
    expect(result.fields.due_date.value).toBe("2025-08-01");
    expect(result.fields.total_units.value).toBe("179");
    expect(result.fields.total_payable.value).toBe("6591");
    expect(result.fields.current_reading.value).toBe("1179");
  });
  it("keeps due amounts, readings, history and net flows distinct", () => {
    const result = scan(billText);
    expect(result.category).toBe("bill");
    expect(result.fields.total_payable.value).toBe("12915.5");
    expect(result.fields.energy_charges.value).toBe("10000.5");
    expect(result.fields.arrears.value).toBe("800");
    expect(result.fields.fuel_adjustment.value).toBe("-125");
    expect(result.fields.period_end.value).toBe("2026-12-01");
    expect(result.fields.import_units.value).toBe("250");
    expect(result.fields.export_units.value).toBe("38");
    expect(result.history.map((item) => item.month)).toEqual([
      "2026-11",
      "2026-10",
    ]);
    const draft = billSchema.parse(
      billDraft(
        Object.fromEntries(
          Object.entries(result.fields).map(([k, f]) => [k, f.value]),
        ),
        {
          installation_id: null,
          source: "scan",
          printed_history: result.history.map(({ month, units }) => ({
            month,
            units,
          })),
        },
      ),
    );
    expect(warnings(draft)).toEqual([]);
    expect(warnings({ ...draft, peak_units: 120 })).toHaveLength(1);
    expect(insights([draft])?.daily).toBeCloseTo(212 / 30);
    expect(insights([draft])?.effective).toBeCloseTo(12915.5 / 212);
    expect(
      insights([
        draft,
        {
          ...draft,
          billing_month: "2026-11",
          total_units: 200,
          total_payable: 10000,
        },
      ])?.unitsChange,
    ).toBe(6);
  });
  it("keeps ambiguous numbers blank and ignores unrelated text", () => {
    const result = scan(billText.replace("12,915.50", "I2,9I5.5O"));
    expect(result.fields.total_payable.warning).toBeTruthy();
    expect(result.fields.total_payable.value).toBe("");
    expect(scan("Serial: 309182\nCheck the attached document").category).toBe(
      "unknown",
    );
  });
  it("normalizes only matching equipment units", () => {
    const battery = scan(
      "Battery\nNominal voltage: 51.2 V\nRated capacity: 100 Ah\nMaximum charge current: 50 A",
    );
    expect(battery.category).toBe("battery");
    expect(battery.fields.amp_hours.value).toBe("100");
    expect(battery.fields.nominal_kwh).toBeUndefined();
    expect(battery.fields.charge_kw).toBeUndefined();
    const inverter = scan(
      "Hybrid inverter\nRated AC output: 5000 W\nRated apparent power: 6 kVA\nMaximum PV input power: 8 kW",
    );
    expect(inverter.category).toBe("inverter");
    expect(inverter.fields.rated_ac.value).toBe("5");
    expect(inverter.fields.apparent.value).toBe("6");
    expect(inverter.fields.max_pv.value).toBe("8");
    const panel = scan(
      "Photovoltaic module\nPmax: 0.55 kW\nVoc: 49.8 V\nIsc: 14.1 A",
    );
    expect(panel.category).toBe("panel");
    expect(panel.fields.panel_w.value).toBe("550");
    expect(panel.fields.panel_w.originalUnit).toBe("kW");
  });
  it("rejects unsupported and oversized images before decoding", () => {
    expect(() => inspect(new TextEncoder().encode("<svg>"))).toThrow(
      /valid JPG/,
    );
    const png = new Uint8Array(24);
    png.set([137, 80, 78, 71, 13, 10, 26, 10], 0);
    png.set([73, 72, 68, 82], 12);
    const view = new DataView(png.buffer);
    view.setUint32(16, 18000);
    view.setUint32(20, 12000);
    expect(() => inspect(png)).toThrow(/dimensions/);
  });
  it("reads extended WebP canvas dimensions and rejects animation", () => {
    const header = Buffer.from(
      "524946465493000057454250565038580a000000200000007b0300630100",
      "hex",
    );
    expect(inspect(header)).toEqual({ kind: "webp", width: 892, height: 356 });
    header[20] |= 2;
    expect(() => inspect(header)).toThrow(/still WebP/);
  });
});
