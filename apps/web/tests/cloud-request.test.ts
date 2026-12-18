import { afterEach, describe, expect, it, vi } from "vitest";
import { cloud } from "../lib/workspace";

afterEach(() => vi.unstubAllGlobals());

describe("account cloud requests", () => {
  it("preserves structured API errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(
      Response.json({ error: { message: "Record not found." } }, { status: 404 }),
    ));
    await expect(cloud("bills")).rejects.toThrow("Record not found.");
  });

  it("handles unstructured infrastructure failures without parser errors", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("<html>Unavailable</html>", { status: 502 })));
    await expect(cloud("bills")).rejects.toThrow("The account service returned an unexpected response.");
  });

  it("prompts users to sign in when an empty unauthorized response is received", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(null, { status: 401 })));
    await expect(cloud("bills")).rejects.toThrow("Please sign in again.");
  });

  it("provides a helpful error when the request cannot reach the server", async () => {
    vi.stubGlobal("fetch", vi.fn().mockRejectedValue(new TypeError("network failed")));
    await expect(cloud("bills")).rejects.toThrow("Could not reach your account.");
  });

  it("preserves successful JSON and no-content responses", async () => {
    const fetchMock = vi.fn()
      .mockResolvedValueOnce(Response.json([{ id: "fixture" }]))
      .mockResolvedValueOnce(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    await expect(cloud("bills")).resolves.toEqual([{ id: "fixture" }]);
    await expect(cloud("delete", "POST", { confirmation: "DELETE" })).resolves.toBeUndefined();
  });
});
