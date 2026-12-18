import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { NextRequest } from "next/server";
import { GET as callback } from "../app/auth/callback/route";
import { GET as cloudGet, DELETE as cloudDelete } from "../app/api/cloud/[...path]/route";
import { saveWelcome } from "../app/auth/welcome-actions";

const mock = vi.hoisted(() => ({
  server: vi.fn(),
  afterSignIn: vi.fn(),
  redirect: vi.fn((path: string) => { throw new Error("redirect:" + path); }),
}));
vi.mock("../lib/supabase-server", () => ({
  supabaseServer: mock.server,
  afterSignIn: mock.afterSignIn,
}));
vi.mock("next/navigation", () => ({ redirect: mock.redirect }));

const origin = "https://gridpulse.example";
const user = { id: "synthetic-user" };
const profile = {
  select: vi.fn(),
  eq: vi.fn(),
  maybeSingle: vi.fn(),
  update: vi.fn(),
  insert: vi.fn(),
};
const auth = {
  getUser: vi.fn(),
  getSession: vi.fn(),
  signOut: vi.fn(),
  exchangeCodeForSession: vi.fn(),
  verifyOtp: vi.fn(),
  updateUser: vi.fn(),
};
const client = { auth, from: vi.fn() };
const upstream = vi.fn();
const context = (path: string) => ({ params: Promise.resolve({ path: [path] }) });

beforeEach(() => {
  vi.resetAllMocks();
  vi.stubEnv("NEXT_PUBLIC_SITE_URL", origin);
  vi.stubEnv("NEXT_PUBLIC_API_BASE_URL", "https://api.example");
  vi.stubGlobal("fetch", upstream);
  mock.server.mockResolvedValue(client);
  mock.redirect.mockImplementation((path: string) => { throw new Error("redirect:" + path); });
  mock.afterSignIn.mockResolvedValue("/welcome");
  auth.getUser.mockResolvedValue({ data: { user } });
  auth.getSession.mockResolvedValue({ data: { session: { user, access_token: "synthetic-token" } } });
  auth.signOut.mockResolvedValue({ error: null });
  auth.exchangeCodeForSession.mockResolvedValue({ error: null });
  auth.verifyOtp.mockResolvedValue({ error: null });
  auth.updateUser.mockResolvedValue({ error: null });
  client.from.mockReturnValue(profile);
  profile.select.mockReturnValue(profile);
  profile.eq.mockReturnValue(profile);
  profile.maybeSingle.mockResolvedValue({ data: null, error: null });
  profile.insert.mockResolvedValue({ error: null });
});

afterEach(() => {
  vi.unstubAllEnvs();
  vi.unstubAllGlobals();
});

describe("hosted auth callback contract (mocked provider)", () => {
  it("exchanges a signup code and redirects to welcome without caching", async () => {
    const response = await callback(new NextRequest(origin + "/auth/callback?code=synthetic-code"));
    expect(auth.exchangeCodeForSession).toHaveBeenCalledWith("synthetic-code");
    expect(response.headers.get("location")).toBe(origin + "/welcome");
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(response.headers.get("referrer-policy")).toBe("no-referrer");
  });

  it("redirects recovery to the reset form", async () => {
    const response = await callback(new NextRequest(origin + "/auth/callback?token_hash=synthetic-hash&type=recovery"));
    expect(auth.verifyOtp).toHaveBeenCalledWith({ token_hash: "synthetic-hash", type: "recovery" });
    expect(response.headers.get("location")).toBe(origin + "/auth/reset");
    expect(mock.afterSignIn).not.toHaveBeenCalled();
  });

  it("redirects failed code exchange to login", async () => {
    auth.exchangeCodeForSession.mockResolvedValue({ error: new Error("expired") });
    const response = await callback(new NextRequest(origin + "/auth/callback?code=expired"));
    expect(response.headers.get("location")).toBe(origin + "/login?message=verification");
    expect(mock.afterSignIn).not.toHaveBeenCalled();
  });
});

describe("welcome action (mocked provider)", () => {
  it("writes only the authenticated profile and then redirects after completing welcome", async () => {
    const form = new FormData();
    form.set("name", "Synthetic test");
    form.set("country", "Pakistan");
    form.set("age", "Prefer not to say");
    form.set("referral", "GitHub");
    form.set("id", "foreign-id");
    await expect(saveWelcome("", form)).rejects.toThrow("redirect:/dashboard");
    expect(profile.eq).toHaveBeenCalledWith("id", user.id);
    expect(profile.insert).toHaveBeenCalledWith({ id: user.id, display_name: "Synthetic test" });
    expect(auth.updateUser).toHaveBeenCalledWith({ data: { gridpulse_welcome: {
      status: "completed", age_range: "Prefer not to say", country: "Pakistan", referral: "GitHub",
    } } });
  });

  it("rejects an invalid age before any profile writes", async () => {
    const form = new FormData();
    form.set("age", "invalid");
    expect(await saveWelcome("", form)).toMatch(/Check your profile/);
    expect(client.from).not.toHaveBeenCalled();
    expect(auth.updateUser).not.toHaveBeenCalled();
  });

  it("does not mark onboarding complete if the profile write fails", async () => {
    profile.insert.mockResolvedValue({ error: new Error("unavailable") });
    expect(await saveWelcome("", new FormData())).toMatch(/could not be saved/);
    expect(auth.updateUser).not.toHaveBeenCalled();
    expect(mock.redirect).not.toHaveBeenCalled();
  });
});

describe("authenticated account proxy (mocked provider and upstream)", () => {
  it("blocks mismatched session identities without calling upstream", async () => {
    auth.getSession.mockResolvedValue({ data: { session: { user: { id: "other" }, access_token: "other-token" } } });
    const response = await cloudGet(new NextRequest(origin + "/api/cloud/installations"), context("installations"));
    expect(response.status).toBe(401);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    expect(upstream).not.toHaveBeenCalled();
  });

  it("forwards verified account credentials and returns private JSON", async () => {
    upstream.mockResolvedValue(Response.json([]));
    const response = await cloudGet(new NextRequest(origin + "/api/cloud/installations"), context("installations"));
    expect(response.status).toBe(200);
    expect(await response.json()).toEqual([]);
    expect(response.headers.get("cache-control")).toBe("private, no-store");
    const [url, options] = upstream.mock.calls[0];
    expect(String(url)).toBe("https://api.example/api/v1/account/installations");
    expect(options.headers.Authorization).toBe("Bearer synthetic-token");
  });

  it("blocks cross-origin writes before authentication or upstream access", async () => {
    const response = await cloudDelete(new NextRequest(origin + "/api/cloud/delete", {
      method: "DELETE", headers: { origin: "https://other.example" },
    }), context("delete"));
    expect(response.status).toBe(403);
    expect(mock.server).not.toHaveBeenCalled();
    expect(upstream).not.toHaveBeenCalled();
  });

  it("does not sign out for a failed deletion, but signs out for a 204", async () => {
    const request = () => new NextRequest(origin + "/api/cloud/delete", {
      method: "DELETE", headers: { origin },
    });
    upstream.mockResolvedValueOnce(new Response("<html>unavailable</html>", {
      status: 502, headers: { "content-type": "text/html" },
    }));
    const failed = await cloudDelete(request(), context("delete"));
    expect(failed.status).toBe(502);
    expect(failed.headers.get("content-type")).toContain("application/json");
    expect(auth.signOut).not.toHaveBeenCalled();
    upstream.mockResolvedValueOnce(new Response(null, { status: 204 }));
    expect((await cloudDelete(request(), context("delete"))).status).toBe(204);
    expect(auth.signOut).toHaveBeenCalledWith({ scope: "local" });
  });
});
