import { z } from "zod";

const numeric = z.number();
const energy = z.object({
  solar_kwh: numeric,
  demand_kwh: numeric,
  imported_kwh: numeric,
  exported_kwh: numeric,
  net_grid_cost: numeric,
  unmet_essential_kwh: numeric,
  unmet_kwh: numeric,
  battery_throughput_kwh: numeric,
  backed_hours: numeric,
  outage_hours: numeric,
  essential_coverage: numeric.nullable(),
  self_consumption: numeric.nullable(),
  minimum_event_backup_hours: numeric.nullable(),
});

const scenario = z.object({
  capital_pkr: numeric,
  energy,
  seasonal: z.array(energy.extend({ label: z.string(), weight: numeric })),
  financial: z.object({
    annual_savings_pkr: numeric,
    total_ownership_cost_pkr: numeric,
    net_present_value_pkr: numeric,
    simple_payback_years: numeric.nullable(),
    discounted_payback_years: numeric.nullable(),
    irr: numeric.nullable(),
    cumulative_cash_flow_pkr: z.array(numeric),
    annual_cost_pkr: z.array(numeric),
    battery_replacement_years: z.array(numeric),
    year_one_equivalent_full_cycles: numeric,
    final_year_starting_battery_health: numeric,
  }),
});

const candidate = z.object({
  label: z.string(),
  reference: z.boolean(),
  capital_pkr: numeric,
  usable_battery_kwh: numeric,
  equipment: z.object({
    solar_kw: numeric,
    battery_kwh: numeric,
    inverter_kw: numeric,
    outage_backup: z.boolean(),
    installer_reviewed: z.boolean().optional(),
  }),
  shortfalls: z.array(z.string()),
  scenarios: z.record(z.string(), scenario),
});

const investment = z.object({
  model: z.string(),
  generated_at: z.string(),
  year: numeric,
  weather: z
    .object({ source: z.string(), model: z.string(), retrieved_at: z.string() })
    .nullable(),
  experiment: z.string(),
  demand: z.string(),
  elapsed_ms: numeric,
  assumptions: z.object({
    budget_pkr: numeric,
    essential_kw: numeric,
    backup_hours: numeric,
    min_essential_coverage: numeric,
    outage_start_slot: numeric,
    outage_slots: numeric,
    outage_days_per_week: numeric,
    grid_limit_kw: numeric,
    allow_grid_charging: z.boolean(),
    load: z.object({
      monthly_kwh: numeric.nullable(),
      preset: z.string(),
      appliances: z
        .array(
          z.object({
            name: z.string(),
            power_kw: numeric,
            slots: numeric,
          }),
        )
        .nullable(),
    }),
    tariff: z.object({
      mode: z.string(),
      peak_price: numeric,
      off_peak_price: numeric,
      export_price: numeric,
      peak_slots: z.array(numeric),
    }),
    finance: z.record(z.string(), numeric),
    conservative: z.record(z.string(), numeric),
    favorable: z.record(z.string(), numeric),
  }),
  periods: z.array(
    z.object({
      label: z.string(),
      start: z.string(),
      end: z.string(),
      weight: numeric,
    }),
  ),
  candidates: z.array(candidate),
  selections: z.record(z.string(), z.string()),
  pareto: z.array(z.string()),
});

export type Investment = z.infer<typeof investment>;
export type Candidate = z.infer<typeof candidate>;
export type Scenario = z.infer<typeof scenario>;
export const pkr = (value: number) =>
  "PKR " +
  new Intl.NumberFormat("en-PK", { maximumFractionDigits: 0 }).format(value);

async function request(path: string, signal: AbortSignal, payload?: object) {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";
  const response = await fetch(new URL("/api/v1/investment/" + path, base), {
    method: payload ? "POST" : "GET",
    headers: payload ? { "Content-Type": "application/json" } : undefined,
    body: payload ? JSON.stringify(payload) : undefined,
    signal,
    cache: "no-store",
  });
  const data = await response.json();
  if (!response.ok)
    throw new Error(
      data.error?.message || "Could not complete the investment analysis.",
    );
  return data;
}

export async function investmentOptions() {
  return z
    .object({ historical_year: numeric.nullable() })
    .parse(await request("options", AbortSignal.timeout(8000)));
}

export async function runInvestment(payload: object) {
  return investment.parse(
    await request("analyses", AbortSignal.timeout(55_000), payload),
  );
}

const benchmark = z.object({
  annual: z.object({
    start: z.string(),
    end: z.string(),
    days_per_strategy: numeric,
    seconds: numeric,
    process_peak_rss_mib: numeric.nullable(),
    demand: z.string(),
    essential_kw: numeric,
    outages: z.string(),
    weather: z.object({
      model: z.string(),
      source: z.string(),
      retrieved_at: z.string(),
    }),
    results: z.array(
      z.object({
        label: z.string(),
        equipment: z.object({ solar_kw: numeric, battery_kwh: numeric }),
        net_grid_cost: numeric.optional(),
        solar_kwh: numeric.optional(),
        self_consumption: numeric.nullish(),
        essential_coverage: numeric.nullish(),
        unmet_essential_kwh: numeric.optional(),
        error: z.string().optional(),
      }),
    ),
  }),
  approximation: z.array(
    z.object({
      label: z.string(),
      cost_error_pct: numeric.nullable(),
      solar_error_pct: numeric.nullable(),
      essential_coverage_delta_points: numeric.nullable(),
    }),
  ),
  forecast: z.object({
    start: z.string(),
    end: z.string(),
    seconds: numeric,
    demand: z.string(),
    results: z.array(
      z.object({
        label: z.string(),
        net_grid_cost: numeric.optional(),
        essential_coverage: numeric.nullish(),
        error: z.string().optional(),
      }),
    ),
  }),
  measured_experiment: z.object({
    start: z.string(),
    end: z.string(),
    demand: z.string(),
    days_per_strategy: numeric,
  }),
});

export type HistoricalBenchmark = z.infer<typeof benchmark>;

export async function loadBenchmark(signal: AbortSignal) {
  return benchmark.parse(await request("benchmark", signal));
}
