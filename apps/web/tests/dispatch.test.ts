import { afterEach, expect, it, vi } from "vitest";
import { solveDispatch, type DispatchPolicy } from "../lib/dispatch-api";

const policy: DispatchPolicy = {
  reserve_soc: 0.7, terminal_soc: 0.6, grid_limit_kw: 2, allow_export: true,
  allow_grid_charging: false, export_price_per_kwh: 12,
};

afterEach(() => vi.unstubAllGlobals());

it("sends the edited policy and surfaces a solver refusal", async () => {
  const request = vi.fn().mockResolvedValue(Response.json(
    { error: { code: "http_error", message: "Terminal target is infeasible." } }, { status: 422 },
  ));
  vi.stubGlobal("fetch", request);
  await expect(solveDispatch(policy, new AbortController().signal)).rejects.toThrow("Terminal target is infeasible.");
  const [url, init] = request.mock.calls[0];
  expect(url.pathname).toBe("/api/v1/demo/optimize");
  expect(init.method).toBe("POST");
  expect(JSON.parse(init.body)).toEqual(policy);
});

it("rejects incomplete results before displaying a plan", async () => {
  vi.stubGlobal("fetch", vi.fn().mockResolvedValue(Response.json({ status: "optimal", intervals: [] })));
  await expect(solveDispatch(policy, new AbortController().signal)).rejects.toThrow("incomplete dispatch plan");
});
