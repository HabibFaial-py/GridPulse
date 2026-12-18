import { requestApiJson } from "./api-json";
import { z } from "zod";

const nonnegative = z.number().nonnegative();
const positive = z.number().positive();
const fraction = z.number().min(0).max(1);
const efficiency = fraction.positive();

const interval = z.object({
  start: z.iso.datetime({ offset: true }),
  duration_minutes: z.literal(30),
  solar_generation_kw: nonnegative,
  essential_demand_kw: nonnegative,
  other_fixed_demand_kw: nonnegative,
  grid_available: z.boolean(),
  import_price_per_kwh: nonnegative,
  export_price_per_kwh: nonnegative,
});

export const referenceSchema = z.object({
  household_id: z.string().min(1),
  profile_kind: z.literal("synthetic"),
  profile_date: z.iso.date(),
  solar: z.object({
    rated_dc_kw: positive,
    inverter_ac_kw: positive,
    system_loss_fraction: fraction.lt(1),
    panel_azimuth_deg: nonnegative.lt(360).nullable(),
    panel_tilt_deg: nonnegative.max(90).nullable(),
  }),
  battery: z.object({
    capacity_kwh: positive,
    max_charge_kw: positive,
    max_discharge_kw: positive,
    charge_efficiency: efficiency,
    discharge_efficiency: efficiency,
    min_soc: fraction,
    max_soc: fraction,
    initial_soc: fraction,
    chemistry: z.enum(["lfp", "nmc", "lead_acid", "other"]),
  }),
  household: z.object({
    timezone: z.literal("Asia/Karachi"),
    location: z.object({
      city: z.string().min(1),
      country_code: z.string().regex(/^[A-Z]{2}$/),
      latitude_deg: z.number().min(-90).max(90),
      longitude_deg: z.number().min(-180).max(180),
    }),
    essential_load_kw: nonnegative,
    flexible_appliances: z.array(z.object({
      name: z.string().min(1),
      power_kw: positive,
      required_runtime_minutes: z.number().int().min(1).max(1440),
      operating_windows: z.array(z.object({
        start_minute: z.number().int().min(0).max(1439),
        end_minute: z.number().int().min(1).max(1440),
      }).refine((window) => window.start_minute < window.end_minute)).min(1),
    })),
  }),
  tariff: z.object({
    currency: z.string().regex(/^[A-Z]{3}$/),
    mode: z.enum(["flat", "time_of_use"]),
    peak_import_price_per_kwh: nonnegative,
    off_peak_import_price_per_kwh: nonnegative,
    export_price_per_kwh: nonnegative.nullable(),
    effective_date: z.iso.date(),
    source: z.string().min(1),
    illustrative: z.literal(true),
    verified: z.literal(false),
    verified_on: z.null(),
  }),
  intervals: z.array(interval).length(48),
}).superRefine((reference, context) => {
  const midnight = Date.parse(reference.profile_date + "T00:00:00+05:00");
  if (reference.intervals.some((entry, index) =>
    Date.parse(entry.start) !== midnight + index * 30 * 60_000 ||
    entry.solar_generation_kw > reference.solar.inverter_ac_kw
  )) {
    context.addIssue({ code: "custom", path: ["intervals"], message: "Invalid reference timeline" });
  }

  const { min_soc, max_soc, initial_soc } = reference.battery;
  if (min_soc >= max_soc || initial_soc < min_soc || initial_soc > max_soc) {
    context.addIssue({ code: "custom", path: ["battery"], message: "Invalid state of charge" });
  }
});

export type ReferenceHousehold = z.infer<typeof referenceSchema>;

export async function fetchReferenceHousehold(signal?: AbortSignal): Promise<ReferenceHousehold | null> {
  const baseUrl = process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";
  const endpoint = new URL("/api/v1/demo/reference-household", baseUrl);
  const timeout = AbortSignal.timeout(12_000);
  const body = await requestApiJson(endpoint, {
    headers: { Accept: "application/json" },
    signal: signal ? AbortSignal.any([signal, timeout]) : timeout,
    cache: "no-store",
  }, { callerSignal: signal, allowNoContent: true, failureMessage: "The reference profile is unavailable." });
  if (body === undefined) return null;

  const result = referenceSchema.safeParse(body);
  if (!result.success) throw new Error("Reference API returned an invalid household profile");
  return result.data;
}
