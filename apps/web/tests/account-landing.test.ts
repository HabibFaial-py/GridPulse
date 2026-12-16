import { describe, expect, it, vi } from "vitest";
import { afterSignIn } from "../lib/supabase-server";

describe("the destination after sign-in", () => {
  it.each([
    { user: null, destination: "/login" },
    { user: { user_metadata: {} }, destination: "/welcome" },
    { user: { user_metadata: { gridpulse_welcome: { status: "completed" } } }, destination: "/dashboard" },
    { user: { user_metadata: { gridpulse_welcome: { status: "skipped" } } }, destination: "/dashboard" },
    { user: { user_metadata: { gridpulse_welcome: { status: "unknown" } } }, destination: "/welcome" },
  ])("opens $destination without requiring household data", async (row) => {
    const getUser = vi.fn().mockResolvedValue({ data: { user: row.user } });
    const client = { auth: { getUser } } as unknown as Parameters<typeof afterSignIn>[0];
    await expect(afterSignIn(client)).resolves.toBe(row.destination);
    expect(getUser).toHaveBeenCalledOnce();
  });
});
