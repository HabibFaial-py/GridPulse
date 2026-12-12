"use client";

import Link from "next/link";
import { useActionState } from "react";
import { authenticate, type AuthAction } from "../app/auth/actions";

const captions = {
  login: "Sign in",
  register: "Create account",
  recover: "Send recovery link",
  reset: "Save new password",
  google: "Continue with Google",
};

export function AuthForm({
  action,
  google,
}: {
  action: Exclude<AuthAction, "google">;
  google: boolean;
}) {
  const [message, dispatch, busy] = useActionState(
    authenticate.bind(null, action),
    "",
  );
  const [oauthMessage, oauth] = useActionState(
    authenticate.bind(null, "google"),
    "",
  );
  return (
    <div className="card plan-form narrow">
      <form action={dispatch} className="fields">
        {action !== "reset" && (
          <label>
            Email
            <input
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={254}
            />
          </label>
        )}
        {action !== "recover" && (
          <label>
            {action === "reset" ? "New password" : "Password"}
            <input
              name="password"
              type="password"
              autoComplete={
                action === "login" ? "current-password" : "new-password"
              }
              required
              minLength={action === "login" ? 1 : 8}
              maxLength={256}
            />
          </label>
        )}
        <button className="primary-action" disabled={busy}>
          {busy ? "Submitting…" : captions[action]}
        </button>
        {message && <p role="status">{message}</p>}
      </form>
      {google && action === "login" && (
        <form action={oauth}>
          <button className="secondary-action">Continue with Google</button>
          {oauthMessage && <p role="status">{oauthMessage}</p>}
        </form>
      )}
      <p className="link-row">
        <Link href="/register">Register</Link>
        <Link href="/recover">Recover password</Link>
        <Link href="/onboarding">Continue as guest</Link>
      </p>
    </div>
  );
}
