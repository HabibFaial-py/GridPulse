import { describe, expect, it, vi } from "vitest";
import { afterSignIn } from "../lib/supabase-server";

describe("the destination after sign-in", () => {
  it.each([
    { data: [], error: null, destination: "/onboarding" },
    { data: [{ id: "saved-home" }], error: null, destination: "/dashboard" },
    {
      data: null,
      error: { message: "Unavailable" },
      destination: "/dashboard",
    },
  ])("opens $destination for the household lookup", async (row) => {
    const limit = vi
      .fn()
      .mockResolvedValue({ data: row.data, error: row.error });
    const select = vi.fn().mockReturnValue({ limit });
    const from = vi.fn().mockReturnValue({ select });
    const client = { from } as unknown as Parameters<typeof afterSignIn>[0];

    await expect(afterSignIn(client)).resolves.toBe(row.destination);
    expect(from).toHaveBeenCalledWith("household_installations");
    expect(select).toHaveBeenCalledWith("id");
    expect(limit).toHaveBeenCalledWith(1);
  });
});
