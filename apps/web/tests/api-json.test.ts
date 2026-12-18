import { afterEach, describe, expect, it, vi } from "vitest";
import { requestApiJson } from "../lib/api-json";
import { runAnalysis } from "../lib/analysis-api";
import { solveDispatch, type DispatchPolicy } from "../lib/dispatch-api";
import { investmentOptions } from "../lib/investment";
import { fetchReferenceHousehold } from "../lib/reference-api";
import { defaultConfig, validation } from "../lib/workspace";

afterEach(() => vi.unstubAllGlobals());

describe("energy API transport failures", () => {
  const url = "https://energy.example/api";

  it("delivers valid JSON and explicit no-content results", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json({ ok: true }))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(requestApiJson(url, {})).resolves.toEqual({ ok: true });
    await expect(requestApiJson(url, {}, { allowNoContent: true })).resolves.toBeUndefined();
  });

  it("preserves structured errors, including provider limits", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({ error: { message: "Gemini rate limit reached. Try local mode." } }, { status: 429 }),
    ));
    await expect(requestApiJson(url, {})).rejects.toThrow("Gemini rate limit reached. Try local mode.");
  });

  it.each([502, 503, 504])("handles HTML HTTP %i without exposing parser errors", async (status) => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>Gateway error</html>", { status })));
    await expect(requestApiJson(url, {})).rejects.toThrow("temporarily unavailable");
  });

  it("handles malformed success responses", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>Unexpected</html>")));
    await expect(requestApiJson(url, {})).rejects.toThrow("unexpected response");
  });

  it("handles empty 429 and 401 responses", async () => {
    const stub = vi.fn()
      .mockResolvedValueOnce(new Response(null, { status: 429 }))
      .mockResolvedValueOnce(new Response(null, { status: 401 }));
    vi.stubGlobal("fetch", stub);
    await expect(requestApiJson(url, {})).rejects.toThrow("Too many requests");
    await expect(requestApiJson(url, {}, { unauthorizedMessage: "Please sign in again." }))
      .rejects.toThrow("Please sign in again.");
  });

  it("handles a network rejection and timeout without leaking implementation details", async () => {
    const controller = new AbortController();
    controller.abort(new DOMException("raw timeout detail", "TimeoutError"));
    const stub = vi.fn()
      .mockRejectedValueOnce(new TypeError("Failed to fetch"))
      .mockRejectedValueOnce(controller.signal.reason);
    vi.stubGlobal("fetch", stub);
    await expect(requestApiJson(url, {})).rejects.toThrow("temporarily unavailable");
    await expect(requestApiJson(url, { signal: controller.signal }, { callerSignal: controller.signal }))
      .rejects.toThrow("took too long");
  });

  it("preserves deliberate caller cancellation", async () => {
    const controller = new AbortController();
    controller.abort();
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(controller.signal.reason));
    await expect(requestApiJson(url, { signal: controller.signal }, { callerSignal: controller.signal }))
      .rejects.toBe(controller.signal.reason);
  });

  it("handles a timeout while consuming a response body", async () => {
    const controller = new AbortController();
    const response = Response.json({});
    vi.spyOn(response, "json").mockImplementation(async () => {
      controller.abort(new DOMException("Raw timeout", "TimeoutError"));
      throw controller.signal.reason;
    });
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(response));
    await expect(requestApiJson(url, { signal: controller.signal })).rejects.toThrow("took too long");
  });

  it("applies the same handling at core public feature boundaries", async () => {
    vi.stubGlobal("fetch", vi.fn().mockImplementation(async () => new Response("<html>Bad gateway</html>", { status: 502 })));
    const signal = new AbortController().signal;
    const checks = [
      () => runAnalysis({}, signal),
      () => solveDispatch({} as DispatchPolicy, signal),
      () => investmentOptions(),
      () => fetchReferenceHousehold(signal),
      () => validation(defaultConfig),
    ];
    for (const check of checks) await expect(check()).rejects.toThrow("temporarily unavailable");
  });
});
