import { describe, expect, it } from "vitest";
import { estimateManualBackup } from "../lib/manual-backup";

const input = { capacity: 10, charge: 80, reserve: 20, efficiency: 95, inverter: 5, discharge: 3, load: 1 };
describe("manual backup estimate", () => {
  it("uses actual charge, reserve, efficiency and load", () => {
    const result = estimateManualBackup(input);
    expect(result.kind).toBe("ready");
    if (result.kind === "ready") {
      expect(result.usable).toBeCloseTo(5.7);
      expect(result.hours).toBeCloseTo(5.7);
    }
  });
  it("checks both battery and inverter power limits", () => {
    expect(estimateManualBackup({ ...input, load: 4 })).toEqual({ kind: "overload" });
    expect(estimateManualBackup({ ...input, inverter: 0.5 })).toEqual({ kind: "overload" });
  });
  it("rejects missing, zero and inconsistent inputs", () => {
    for (const patch of [{ capacity: NaN }, { load: 0 }, { charge: 10 }, { efficiency: 101 }]) {
      expect(estimateManualBackup({ ...input, ...patch })).toEqual({ kind: "invalid" });
    }
  });
  it("returns no runtime at minimum reserve", () => {
    expect(estimateManualBackup({ ...input, charge: 20 })).toEqual({ kind: "ready", usable: 0, hours: 0 });
  });
});
