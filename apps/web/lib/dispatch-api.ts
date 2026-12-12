import { z } from "zod";

const power = z.number().nonnegative();
const timestamp = z.iso.datetime({ offset: true });
const interval = z.object({
  start: timestamp,
  grid_available: z.boolean(),
  grid_import_kw: power,
  grid_export_kw: power,
  solar_available_kw: power,
  solar_to_load_kw: power,
  solar_to_battery_kw: power,
  solar_curtailed_kw: power,
  grid_to_battery_kw: power,
  battery_charge_kw: power,
  battery_discharge_kw: power,
  appliance_kw: power,
  unserved_essential_kw: power,
  unserved_nonessential_kw: power,
  reserve_shortfall_kwh: power,
});
const policySchema = z.object({
  grid_limit_kw: power,
  allow_export: z.boolean(),
  allow_grid_charging: z.boolean(),
  terminal_soc: z.number().min(0).max(1).nullable(),
  reserve_soc: z.number().min(0).max(1),
  export_price_per_kwh: power.nullable(),
});

export const dispatchBodySchema = z.object({
  status: z.literal("optimal"),
  profile_kind: z.literal("synthetic"),
  policy: policySchema,
  currency: z.string().regex(/^[A-Z]{3}$/),
  net_grid_cost: z.number(),
  import_cost: power,
  export_credit: power,
  imported_kwh: power,
  exported_kwh: power,
  unserved_essential_kwh: power,
  unserved_nonessential_kwh: power,
  battery_energy_kwh: z.array(power),
  appliance_runs: z.array(
    z.object({
      name: z.string(),
      start: timestamp,
      end: timestamp,
      power_kw: power,
    }),
  ),
  intervals: z.array(interval),
});
export const dispatchSchema = dispatchBodySchema.extend({
  battery_energy_kwh: z.array(power).length(49),
  intervals: z.array(interval).length(48),
});

export type DispatchPlan = z.infer<typeof dispatchSchema>;
export type DispatchPolicy = z.infer<typeof policySchema>;

export async function solveDispatch(
  policy: DispatchPolicy,
  signal: AbortSignal,
): Promise<DispatchPlan> {
  const origin =
    process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";
  const response = await fetch(new URL("/api/v1/demo/optimize", origin), {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(policy),
    signal: AbortSignal.any([signal, AbortSignal.timeout(25_000)]),
  });
  const body = await response.json();
  if (!response.ok) {
    const detail = z
      .object({ error: z.object({ message: z.string() }) })
      .safeParse(body);
    throw new Error(
      detail.success
        ? detail.data.error.message
        : "The optimization request failed.",
    );
  }
  const result = dispatchSchema.safeParse(body);
  if (!result.success)
    throw new Error("The API returned an incomplete dispatch plan.");
  return result.data;
}
