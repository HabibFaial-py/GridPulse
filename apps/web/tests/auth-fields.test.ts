import { describe, expect, it } from "vitest";
import { validateAuthFields, NEW_PASSWORD_MIN, PASSWORD_MAX } from "../lib/auth-fields";

function form(email?: string, password?: string) {
  const values = new FormData();
  if (email !== undefined) values.set("email", email);
  if (password !== undefined) values.set("password", password);
  return values;
}

describe("server-side authentication fields", () => {
  it("enforces the same minimum and maximum for registration and password reset", () => {
    for (const action of ["register", "reset"] as const) {
      expect(validateAuthFields(action, form("test@example.com", "x".repeat(NEW_PASSWORD_MIN - 1))).ok).toBe(false);
      expect(validateAuthFields(action, form("test@example.com", "x".repeat(PASSWORD_MAX + 1))).ok).toBe(false);
      expect(validateAuthFields(action, form("test@example.com", "x".repeat(NEW_PASSWORD_MIN))).ok).toBe(true);
    }
  });

  it("does not apply new-password rules to existing logins", () => {
    expect(validateAuthFields("login", form(" test@example.com ", "x"))).toEqual({
      ok: true, email: "test@example.com", password: "x",
    });
    expect(validateAuthFields("login", form("test@example.com", "")).ok).toBe(false);
  });

  it("requires valid email for login, register and recover, and rejects uploaded fields", () => {
    for (const action of ["login", "register", "recover"] as const) {
      expect(validateAuthFields(action, form("not-an-email", "abcdefgh")).ok).toBe(false);
      expect(validateAuthFields(action, form(undefined, "abcdefgh")).ok).toBe(false);
    }
    const uploaded = form("test@example.com");
    uploaded.set("password", new Blob(["abcdefgh"]));
    expect(validateAuthFields("register", uploaded).ok).toBe(false);
  });

  it("ignores unused fields without imposing unrelated requirements", () => {
    expect(validateAuthFields("recover", form("test@example.com"))).toEqual({
      ok: true, email: "test@example.com", password: "",
    });
    expect(validateAuthFields("reset", form(undefined, "abcdefgh"))).toEqual({
      ok: true, email: "", password: "abcdefgh",
    });
    expect(validateAuthFields("google", form())).toEqual({ ok: true, email: "", password: "" });
  });
});
