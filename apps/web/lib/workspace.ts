import { z } from "zod";
import { analysisSchema, type Analysis } from "./analysis-api";

export const defaultConfig = {
  mode: "live" as "live" | "synthetic" | "adjusted",
  adjusted_base: "live" as "live" | "synthetic",
  day_offset: 1,
  latitude: 24.8607,
  longitude: 67.0011,
  solar_multiplier: 1,
  demand_multiplier: 1,
  midnight_soc: 0.6,
  scheduled_outage_slots: [22, 23, 38, 39],
  solar: {
    rated_dc_kw: 6,
    inverter_ac_kw: 5,
    panel_azimuth_deg: 180,
    panel_tilt_deg: 25,
    system_loss_fraction: 0.15,
  },
  battery: {
    capacity_kwh: 10,
    chemistry: "lfp",
    initial_soc: 0.6,
    min_soc: 0.2,
    max_soc: 1,
    max_charge_kw: 3,
    max_discharge_kw: 3,
    charge_efficiency: 0.95,
    discharge_efficiency: 0.95,
  },
  load: {
    method: "manual" as "manual" | "smart",
    monthly_kwh: null as number | null,
    preset: "medium" as "small" | "medium" | "high",
    continuous_kw: null as number | null,
    fridge_kw: null as number | null,
    other_essential_kw: 0,
    lighting_kw: null as number | null,
    fans_kw: null as number | null,
    ac_kw: null as number | null,
    day_factor: 1,
    night_factor: 1,
    appliances: [
      {
        name: "Washing machine",
        power_kw: 0.55,
        slots: 2,
        first_slot: 18,
        end_slot: 32,
      },
      {
        name: "Water pump",
        power_kw: 0.75,
        slots: 1,
        first_slot: 22,
        end_slot: 30,
      },
    ],
  },
  tariff: {
    mode: "time_of_use" as "flat" | "time_of_use",
    peak_price: 52,
    off_peak_price: 35,
    export_price: 0,
    peak_slots: [36, 37, 38, 39, 40, 41, 42, 43],
  },
  risk: {
    count: 500,
    seed: 42,
    outage_probability: 0.35,
    duration_hours: 2,
    solar_uncertainty: 0.2,
    demand_uncertainty: 0.15,
    target_reliability: 0.98,
  },
  policy: {
    grid_limit_kw: 5,
    reserve_soc: 0.4,
    terminal_soc: null as number | null,
    allow_export: false,
    allow_grid_charging: false,
    export_price_per_kwh: null,
  },
};
export type Configuration = typeof defaultConfig;
export type Household = {
  id?: string;
  name: string;
  household_size: number;
  configuration: Configuration;
};
export const defaultHousehold: Household = {
  name: "My household",
  household_size: 4,
  configuration: defaultConfig,
};
export type Preferences = {
  display_name: string;
  timezone: string;
  day_offset: number;
  scenario_count: number;
  target_reliability: number;
  default_installation_id: string | null;
  notifications_enabled: boolean;
  notification_time: string;
  notification_channel: "telegram" | "email";
};
export const defaultPreferences: Preferences = {
  display_name: "",
  timezone: "Asia/Karachi",
  day_offset: 1,
  scenario_count: 500,
  target_reliability: 0.98,
  default_installation_id: null,
  notifications_enabled: false,
  notification_time: "08:00",
  notification_channel: "email",
};
export type Saved = {
  id: string;
  installation_id?: string;
  analysis_date: string;
  created_at: string;
  summary_metrics: { cost: number; reliability: number; solar_kwh: number };
  result?: Analysis;
  household?: Household;
};
type CloudAnalysis = {
  id: string;
  installation_id: string;
  analysis_date: string;
  created_at: string;
  summary_metrics: Saved["summary_metrics"];
  configuration_snapshot: Household;
  forecast_metadata: unknown;
  optimization_result: unknown;
  baseline_result: unknown;
  risk_result: unknown;
  recommendations: Record<string, unknown>;
};
export type Mode = "account" | "guest" | "unconfigured";
export const keys = {
  bills: "gridpulse.guest.v1.bills",
  house: "gridpulse.guest.v1.household",
  history: "gridpulse.guest.v1.history",
  replan: "gridpulse.guest.v1.remaining-plan",
  prefs: "gridpulse.guest.v1.preferences",
};

export function readLocal<T>(key: string, fallback: T): T {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : fallback;
  } catch {
    return fallback;
  }
}

export function putLocal<T>(key: string, value: T) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    throw new Error("This browser could not save device-local data.");
  }
}

export function guestEntry(household: Household, result: Analysis): Saved {
  return {
    id: crypto.randomUUID(),
    created_at: new Date().toISOString(),
    analysis_date: result.forecast.valid_from.slice(0, 10),
    household,
    result,
    summary_metrics: {
      cost: result.plan.net_grid_cost,
      reliability: result.optimized.reliability,
      solar_kwh: result.forecast.daily_kwh,
    },
  };
}

export function unpack(row: CloudAnalysis): Saved {
  return {
    id: row.id,
    installation_id: row.installation_id,
    analysis_date: row.analysis_date,
    created_at: row.created_at,
    summary_metrics: row.summary_metrics,
    household: { ...row.configuration_snapshot, id: row.installation_id },
    result: analysisSchema.parse({
      forecast: row.forecast_metadata,
      plan: row.optimization_result,
      baseline: row.baseline_result,
      optimized: row.risk_result,
      ...row.recommendations,
    }),
  };
}

export async function cloud<T>(
  path: string,
  method = "GET",
  body?: object,
): Promise<T> {
  let response: Response;
  try {
    response = await fetch("/api/cloud/" + path, {
      method,
      cache: "no-store",
      headers: { "Content-Type": "application/json" },
      body: body ? JSON.stringify(body) : undefined,
      signal: AbortSignal.timeout(115_000),
    });
  } catch {
    throw new Error("Could not reach your account. Check your connection and try again.");
  }
  if (response.status === 204) return undefined as T;
  // Hosting proxies can return HTML or an empty response during outages.
  // Do not surface a JSON parser error or raw infrastructure response.
  let data: unknown;
  try {
    data = await response.json();
  } catch {
    if (response.status === 401)
      throw new Error("Please sign in again.");
    throw new Error("The account service returned an unexpected response. Please try again.");
  }
  if (!response.ok) {
    const message = (data as { error?: { message?: unknown } } | null)?.error?.message;
    throw new Error(
      typeof message === "string" && message
        ? message
        : response.status === 401 ? "Please sign in again." : "Cloud request failed. Please try again.",
    );
  }
  return data as T;
}

export async function analysisDetail(id: string) {
  return unpack(await cloud<CloudAnalysis>("analyses/" + id));
}
export async function cloudRun(
  id: string,
  day?: number,
  mode?: Configuration["mode"],
) {
  const params = new URLSearchParams();
  if (day !== undefined) params.set("day_offset", String(day));
  if (mode) params.set("mode", mode);
  return unpack(
    await cloud<CloudAnalysis>(
      "installations/" + id + "/analyses?" + params,
      "POST",
    ),
  );
}

export async function validation(configuration: Configuration) {
  const origin =
    process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";
  const response = await fetch(
    new URL("/api/v1/configuration/validate", origin),
    {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(configuration),
      signal: AbortSignal.timeout(10_000),
    },
  );
  if (!response.ok) {
    const body = await response.json();
    throw new Error(body.error?.message || "Check household configuration.");
  }
}

export const twinSchema = z.object({
  analysis: analysisSchema,
  generated_at: z.string(),
  cache_status: z.enum(["cached", "stale", "generated"]),
  automatic: z.boolean().default(false),
  system: z
    .object({
      solar_kw: z.number(),
      inverter_kw: z.number(),
      battery_kwh: z.number().positive(),
    })
    .nullish(),
  history: z
    .array(
      z.object({
        generated_at: z.string(),
        analysis_date: z.string(),
        freshness: z.string(),
        summary: z.object({
          solar_kwh: z.number(),
          cost: z.number(),
          reliability: z.number(),
        }),
      }),
    )
    .default([]),
});
