"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { authenticate } from "../app/auth/actions";
import { EMAIL_MAX, NEW_PASSWORD_MIN, PASSWORD_MAX, type AuthAction } from "../lib/auth-fields";

const captions = {
  login: "Sign in",
  register: "Create account",
  recover: "Send recovery link",
  reset: "Save new password",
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
  const [oauthMessage, oauth, oauthBusy] = useActionState(
    authenticate.bind(null, "google"),
    "",
  );
  const [visible, setVisible] = useState(false);
  const newPassword = action === "register" || action === "reset";
  return (
    <div className="auth-form">
      <form action={dispatch}>
        {action !== "reset" && (
          <label htmlFor="auth-email">
            Email address
            <input
              id="auth-email"
              name="email"
              type="email"
              autoComplete="email"
              required
              maxLength={EMAIL_MAX}
            />
          </label>
        )}
        {action !== "recover" && (
          <div className="auth-password">
            <div className="auth-label-row">
              <label htmlFor="auth-password">
                {action === "reset" ? "New password" : "Password"}
              </label>
              {action === "login" && (
                <Link href="/recover" className="text-action">
                  Forgot password?
                </Link>
              )}
            </div>
            <div className="auth-password-field">
              <input
                id="auth-password"
                name="password"
                type={visible ? "text" : "password"}
                autoComplete={
                  action === "login" ? "current-password" : "new-password"
                }
                required
                minLength={newPassword ? NEW_PASSWORD_MIN : 1}
                maxLength={PASSWORD_MAX}
                aria-describedby={newPassword ? "password-hint" : undefined}
              />
              <button
                type="button"
                onClick={() => setVisible(!visible)}
                aria-controls="auth-password"
                aria-label={visible ? "Hide password" : "Show password"}
              >
                {visible ? "Hide" : "Show"}
              </button>
            </div>
            {newPassword && (
              <p className="profile-note" id="password-hint">
                Use at least {NEW_PASSWORD_MIN} characters.
              </p>
            )}
          </div>
        )}
        {message && (
          <p className="auth-feedback" role="alert">
            {message}
          </p>
        )}
        <button
          className="primary-action auth-submit"
          disabled={busy || oauthBusy}
        >
          {busy ? "Please wait…" : captions[action]}
        </button>
      </form>
      {google && action === "login" && (
        <form action={oauth}>
          <button
            className="secondary-action auth-submit"
            disabled={oauthBusy || busy}
          >
            {oauthBusy ? "Opening Google…" : "Continue with Google"}
          </button>
          {oauthMessage && (
            <p className="auth-feedback" role="alert">
              {oauthMessage}
            </p>
          )}
        </form>
      )}
    </div>
  );
}
