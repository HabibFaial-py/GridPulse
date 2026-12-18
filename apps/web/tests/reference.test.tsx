import { renderToStaticMarkup } from "react-dom/server";
import { afterEach, describe, expect, it, vi } from "vitest";
import { HouseholdProfile, ReferenceDashboard } from "../components/reference-dashboard";
import { fetchReferenceHousehold, referenceSchema } from "../lib/reference-api";

function sampleResponse() {
  const day = "2025-06-15";
  return {
    household_id: "test-house",
    profile_kind: "synthetic",
    profile_date: day,
    solar: {
      rated_dc_kw: 7.5, inverter_ac_kw: 6.5, system_loss_fraction: 0.15,
      panel_azimuth_deg: null, panel_tilt_deg: null,
    },
    battery: {
      capacity_kwh: 14, max_charge_kw: 3, max_discharge_kw: 3, charge_efficiency: 0.95,
      discharge_efficiency: 0.95, min_soc: 0.2, max_soc: 1, initial_soc: 0.68, chemistry: "lfp",
    },
    household: {
      timezone: "Asia/Karachi", essential_load_kw: 0.4, flexible_appliances: [],
      location: { city: "Karachi", country_code: "PK", latitude_deg: 24.86, longitude_deg: 67 },
    },
    tariff: {
      currency: "PKR", mode: "flat", peak_import_price_per_kwh: 10, off_peak_import_price_per_kwh: 10,
      effective_date: day, source: "Test assumptions", illustrative: true, verified: false,
      verified_on: null, export_price_per_kwh: null,
    },
    intervals: Array.from({ length: 48 }, (_, index) => ({
      start: `${day}T${String(Math.floor(index / 2)).padStart(2, "0")}:${index % 2 ? "30" : "00"}:00+05:00`,
      duration_minutes: 30, solar_generation_kw: index === 24 ? 3 : 0,
      essential_demand_kw: 0.4, other_fixed_demand_kw: 0.7, grid_available: true,
      import_price_per_kwh: 10, export_price_per_kwh: 0,
    })),
  };
}

afterEach(() => vi.unstubAllGlobals());

describe("reference API", () => {
  it("fetches and validates the reference endpoint", async () => {
    const payload = sampleResponse();
    const request = vi.fn().mockResolvedValue(Response.json(payload));
    vi.stubGlobal("fetch", request);
    expect(await fetchReferenceHousehold()).toEqual(payload);
    expect(request.mock.calls[0][0].pathname).toBe("/api/v1/demo/reference-household");
  });

  it("rejects mislabeled or malformed data", async () => {
    const payload = sampleResponse();
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ ...payload, profile_kind: "live" })));
    await expect(fetchReferenceHousehold()).rejects.toThrow("invalid household profile");
    expect(referenceSchema.safeParse({ ...payload, intervals: payload.intervals.slice(1) }).success).toBe(false);
  });

  it("rejects a broken timeline and invalid battery state", () => {
    const payload = sampleResponse();
    payload.intervals[18].start = payload.intervals[17].start;
    payload.battery.initial_soc = 0.1;
    const result = referenceSchema.safeParse(payload);
    expect(result.success).toBe(false);
    if (!result.success) expect(result.error.issues.map((issue) => issue.path[0])).toEqual(["intervals", "battery"]);
  });

  it("returns an empty result for HTTP 204", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 204 })));
    await expect(fetchReferenceHousehold()).resolves.toBeNull();
  });

  it("rejects HTTP failures", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 503 })));
    await expect(fetchReferenceHousehold()).rejects.toThrow("temporarily unavailable");
  });
});

describe("reference dashboard", () => {
  it("labels the demonstration while loading", () => {
    const html = renderToStaticMarkup(<ReferenceDashboard />);
    expect(html).toContain("Synthetic data");
    expect(html).toContain("Loading reference profile");
  });

  it("renders API capacities, local times and fixed demand totals", () => {
    const reference = referenceSchema.parse(sampleResponse());
    const html = renderToStaticMarkup(<HouseholdProfile reference={reference} />);
    expect(html).toContain("7.5 <span>kW DC");
    expect(html).toContain("14 <span>kWh");
    expect(html).toContain("68 <span>%");
    expect(html).toContain("6.5 <span>kW AC");
    expect(html).toContain("Solar generation");
    expect(html).toContain("Household demand");
    expect(html).toContain("15 June 2025");
    expect(html).toContain("23:30");
    expect(html).toContain("1.100");
    expect(html).toContain("illustrative");
  });
});
