import { z } from "zod";
import { dispatchBodySchema, dispatchSchema } from "./dispatch-api";

const number = z.number();
const series = z.array(number).length(48);
const bands = z.array(z.array(number).length(49)).length(3);
export const forecastSchema = z.object({
  demand: z
    .object({
      date: z.iso.date(),
      source: z.enum(["manual", "PRECON"]),
      fallback: z.boolean(),
      kw: series,
      daily_kwh: number,
      peak_kw: number,
      lower_kw: series.nullish(),
      upper_kw: series.nullish(),
      version: z.string().nullish(),
      model: z.string().nullish(),
      assumption: z.string(),
    })
    .nullish(),
  mode: z.enum(["live", "adjusted", "synthetic"]),
  source: z.string(),
  status: z.enum(["live", "cached", "stale", "synthetic"]),
  valid_from: z.iso.datetime({ offset: true }),
  valid_until: z.iso.datetime({ offset: true }),
  retrieved_at: z.iso.datetime({ offset: true }).nullable(),
  age_seconds: number.nullable(),
  peak_start: z.iso.datetime({ offset: true }).nullable(),
  daily_kwh: number,
  peak_kw: number,
  solar_kw: series,
  essential_kw: series,
  fixed_kw: series,
  assumptions: z.string(),
  warnings: z.array(z.string()),
  peak_slots: z.array(z.number().int()).default([]),
  weather: z
    .object({ temperature_c: series, cloud_percent: series, wind_ms: series })
    .nullable(),
});
const metrics = z.object({
  reliability: number,
  sampling_interval: z.array(number).length(2),
  reserve_shortfall_probability: number,
  minimum_soc_probability: number,
  expected_unserved_kwh: number,
  expected_essential_unserved_kwh: number,
  expected_cost: number,
  cost_percentiles: z.array(number).length(3),
  soc_percentiles: bands,
  terminal_kwh: number,
  battery_throughput_kwh: number,
  peak_import_kwh: number,
  missed_appliance_minutes: number,
});
const recommendation = z.object({
  reserve_soc: number,
  reliability: number,
  expected_cost: number,
  target_met: z.boolean(),
  cost_delta: number,
  reliability_delta: number,
  messages: z.array(z.string()),
});
export const analysisSchema = z.object({
  forecast: forecastSchema,
  optimized: metrics,
  baseline: metrics,
  recommendation,
  risk_inputs: z.object({ count: number, seed: number }),
  simulation_ms: number,
  plan: dispatchSchema.extend({
    profile_kind: z.enum(["live", "adjusted", "synthetic"]),
  }),
  comparison: z.object({
    deterministic_baseline_cost: number.optional(),
    deterministic_cost_difference: number,
    expected_cost_difference: number,
    deterministic_comparable: z.boolean(),
    stochastic_comparable: z.boolean(),
  }),
  candidate_failures: z.array(
    z.object({ reserve_soc: number, reason: z.string() }),
  ),
});
export type Forecast = z.infer<typeof forecastSchema>;
export type Analysis = z.infer<typeof analysisSchema>;

async function post(path: string, payload: object, signal: AbortSignal) {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";
  const response = await fetch(new URL("/api/v1/" + path, base), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal: AbortSignal.any([signal, AbortSignal.timeout(110_000)]),
  });
  const json = await response.json();
  if (!response.ok) {
    const detail = z
      .object({ error: z.object({ message: z.string() }) })
      .safeParse(json);
    throw new Error(
      detail.success
        ? detail.data.error.message
        : "The analysis request failed.",
    );
  }
  return json;
}
export async function fetchForecast(payload: object, signal: AbortSignal) {
  return forecastSchema.parse(await post("forecast", payload, signal));
}
export async function runAnalysis(payload: object, signal: AbortSignal) {
  return analysisSchema.parse(await post("analysis", payload, signal));
}

const replanSchema = z
  .object({
    demand_warning: z.string().nullish(),
    starts_at: z.iso.datetime({ offset: true }),
    start_slot: z.number().int().min(1).max(47),
    plan: dispatchBodySchema.extend({
      profile_kind: z.enum(["live", "adjusted", "synthetic"]),
    }),
    forecast_status: forecastSchema.shape.status,
    forecast_retrieved_at: forecastSchema.shape.retrieved_at,
    essential_kw: z.array(number.nonnegative()),
    fixed_kw: z.array(number.nonnegative()),
    import_prices: z.array(number.nonnegative()),
    export_prices: z.array(number.nonnegative()),
    applied_grid_slots: z.number().int().min(0).max(47),
  })
  .refine(
    ({
      start_slot: start,
      plan,
      essential_kw,
      fixed_kw,
      import_prices,
      export_prices,
    }) =>
      [
        plan.intervals,
        essential_kw,
        fixed_kw,
        import_prices,
        export_prices,
      ].every((series) => series.length === 48 - start) &&
      plan.battery_energy_kwh.length === 49 - start,
  );
export type ReplanResult = z.infer<typeof replanSchema>;

export async function runReplan(payload: object, signal?: AbortSignal) {
  const timeout = AbortSignal.timeout(55_000);
  return replanSchema.parse(
    await post(
      "replan",
      payload,
      signal ? AbortSignal.any([signal, timeout]) : timeout,
    ),
  );
}

const emailPreviewSchema = z.object({
  subject: z.string(),
  text: z.string(),
  html: z.string(),
});
export type EmailPreview = z.infer<typeof emailPreviewSchema>;

export async function previewEmail(analysis: Analysis, created_at: string) {
  const { forecast, plan, optimized, recommendation, comparison } = analysis;
  return emailPreviewSchema.parse(
    await post(
      "copilot/preview",
      {
        forecast,
        plan,
        optimized,
        recommendation,
        comparison,
        created_at,
      },
      AbortSignal.timeout(12_000),
    ),
  );
}
