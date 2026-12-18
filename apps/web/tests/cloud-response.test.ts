import { describe, expect, it } from "vitest";
import { cloudResponse } from "../lib/cloud-response";

describe("private cloud proxy responses", () => {
  it("converts an upstream HTML error into a private JSON envelope", async () => {
    const upstream = new Response("<html>internal hosting page</html>", { status: 503 });
    const response = cloudResponse(upstream);
    expect(response.status).toBe(502);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("content-type")).toContain("application/json");
    expect(await response.json()).toEqual({ error: { message: "The account API is temporarily unavailable. Please try again." } });
  });

  it("rejects a successful but non-JSON upstream response", async () => {
    const response = cloudResponse(new Response("not JSON", { status: 200 }));
    expect(response.status).toBe(502);
    expect(await response.text()).not.toContain("not JSON");
  });

  it("preserves an authorized JSON result and no-content deletion", async () => {
    const response = cloudResponse(Response.json([{ id: "test" }]));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([{ id: "test" }]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const deleted = cloudResponse(new Response(null, { status: 204 }));
    expect(deleted.status).toBe(204);
    expect(deleted.body).toBeNull();
  });

  it("preserves an upstream rate-limit error and retry interval", async () => {
    const response = cloudResponse(Response.json({ error: { message: "Try again." } }, {
      status: 429,
      headers: { "Retry-After": "60" },
    }));
    expect(response.status).toBe(429);
    expect(response.headers.get("retry-after")).toBe("60");
    expect(await response.json()).toEqual({ error: { message: "Try again." } });
  });
});
