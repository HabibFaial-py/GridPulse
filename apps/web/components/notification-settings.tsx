"use client";

import Link from "next/link";
import { useEffect, useRef, useState, type FormEvent } from "react";
import {
  cloud,
  type Household,
  type Mode,
  type Preferences,
} from "../lib/workspace";

type NoticeStatus = {
  available: boolean;
  delivery_enabled: boolean;
  email: string | null;
  enabled: boolean;
  installation_id: string | null;
  timezone: string | null;
  delivery_time: string | null;
  plan_day: number | null;
  last_sent_at: string | null;
  latest_delivery: {
    status: string;
    type: string;
    scheduled_for: string;
    error_category: string | null;
  } | null;
  test_queued: boolean;
};

const deliveryLabels: Record<string, string> = {
  pending: "Queued",
  sending: "Submitting to Brevo",
  sent: "Accepted by Brevo",
  failed: "Failed",
  unknown: "Provider acceptance unconfirmed",
  cancelled: "Cancelled",
};

const failureLabels: Record<string, string> = {
  email_budget: "The daily email budget was reached.",
  brevo_rate_limit: "Brevo rate-limited the request.",
  brevo_rejected: "Brevo rejected the request.",
  window_or_attempt_limit: "The delivery window or attempt limit was reached.",
  subscription_changed: "The account email or subscription changed.",
};

export function NotificationSettings({
  mode,
  homes,
  preferences,
}: {
  mode: Mode;
  homes: Household[];
  preferences: Preferences;
}) {
  const section = useRef<HTMLElement>(null);
  useEffect(() => {
    if (window.location.hash === "#email-notifications") {
      section.current?.scrollIntoView({ block: "start" });
    }
  }, []);
  return (
    <section className="card notice" id="email-notifications" ref={section}>
      <h2>Email notifications</h2>
      {mode === "account" ? (
        <EmailControls homes={homes} preferences={preferences} />
      ) : (
        <p className="profile-note">
          Sign in with a verified email address to receive daily plans.{" "}
          <Link className="text-action" href="/copilot">
            Preview an email in Daily Briefing
          </Link>
          .
        </p>
      )}
    </section>
  );
}

function EmailControls({
  homes,
  preferences,
}: {
  homes: Household[];
  preferences: Preferences;
}) {
  const [status, setStatus] = useState<NoticeStatus | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const pending = useRef(false);
  useEffect(() => {
    let active = true;
    cloud<NoticeStatus>("notifications").then(
      (value) => {
        if (active) setStatus(value);
      },
      (cause) => {
        if (active) setError(cause.message);
      },
    );
    return () => {
      active = false;
    };
  }, []);

  async function send(path: string, method: string, body?: object) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await cloud<NoticeStatus>(path, method, body);
      setStatus(result);
      if (result.test_queued)
        setMessage("Test email queued for the next scheduler run.");
      else if (method === "PUT") setMessage("Email preferences saved.");
      else if (method === "DELETE") setMessage("Daily emails stopped.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Could not update email notifications.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }

  function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    void send("notifications", "PUT", {
      enabled: values.get("enabled") === "on",
      installation_id: values.get("installation_id") || null,
      timezone: values.get("timezone"),
      delivery_time: values.get("delivery_time"),
      plan_day: Number(values.get("plan_day")),
    });
  }

  if (!status)
    return error ? (
      <div>
        <p role="alert">{error}</p>
        <button
          type="button"
          className="secondary-action"
          disabled={busy}
          onClick={() => send("notifications", "GET")}
        >
          Retry status
        </button>
      </div>
    ) : (
      <p role="status">Loading email preferences…</p>
    );

  const preferencesKey = JSON.stringify([
    status.enabled,
    status.installation_id,
    status.timezone,
    status.delivery_time,
    status.plan_day,
  ]);
  const last = status.latest_delivery;
  const canTest =
    status.available && status.delivery_enabled && Boolean(status.email);
  return (
    <>
      <p className="profile-note">
        {status.email ? (
          <>
            Verified account email <strong>{status.email}</strong>
          </>
        ) : (
          "Verify your account email to enable delivery."
        )}
      </p>
      {!canTest && (
        <p className="profile-note">
          {!status.available
            ? "Email delivery is awaiting server configuration."
            : !status.delivery_enabled
              ? "Email delivery is paused on this server."
              : "Test emails go to your verified account email."}
        </p>
      )}
      <form key={preferencesKey} onSubmit={save}>
        <fieldset disabled={busy}>
          <div className="plan-inputs">
            <label>
              Household
              <select
                name="installation_id"
                defaultValue={
                  status.installation_id ??
                  preferences.default_installation_id ??
                  ""
                }
              >
                <option value="">Choose a household</option>
                {homes.map((home) => (
                  <option value={home.id} key={home.id}>
                    {home.name}
                  </option>
                ))}
              </select>
            </label>
            <label>
              Delivery time
              <input
                name="delivery_time"
                type="time"
                required
                defaultValue={(status.delivery_time ?? "08:00").slice(0, 5)}
              />
            </label>
            <label>
              Delivery timezone
              <input
                name="timezone"
                required
                maxLength={64}
                defaultValue={status.timezone ?? preferences.timezone}
              />
            </label>
            <label>
              Plan for
              <select name="plan_day" defaultValue={status.plan_day ?? 0}>
                <option value={0}>Today</option>
                <option value={1}>Tomorrow</option>
              </select>
            </label>
          </div>
          <label>
            <input
              type="checkbox"
              name="enabled"
              defaultChecked={status.enabled}
              disabled={!status.email || !homes.length}
            />{" "}
            Send me a daily energy plan by email
          </label>
          <div className="link-row">
            <button className="primary-action">Save email preferences</button>
            {status.enabled && (
              <button
                type="button"
                className="secondary-action"
                onClick={() => send("notifications", "DELETE")}
              >
                Stop daily emails
              </button>
            )}
          </div>
        </fieldset>
      </form>
      <div className="link-row">
        <Link href="/copilot" className="secondary-action">
          Open Daily Briefing
        </Link>
        {canTest && (
          <button
            type="button"
            className="secondary-action"
            disabled={busy}
            onClick={() => send("notifications/test", "POST")}
          >
            Send test email
          </button>
        )}
        <button
          type="button"
          className="secondary-action"
          disabled={busy}
          onClick={() => send("notifications", "GET")}
        >
          Refresh delivery status
        </button>
      </div>
      <dl className="review">
        <div>
          <dt>Latest {last?.type === "test" ? "test email" : "email"}</dt>
          <dd>
            {last
              ? (deliveryLabels[last.status] ?? "Unavailable")
              : "No email activity yet"}
          </dd>
        </div>
        {status.last_sent_at && (
          <div>
            <dt>Last provider acceptance</dt>
            <dd>
              {new Date(status.last_sent_at).toLocaleString("en-GB", {
                timeZone: status.timezone ?? preferences.timezone,
              })}{" "}
              · {status.timezone ?? preferences.timezone}
            </dd>
          </div>
        )}
      </dl>
      {last?.error_category && failureLabels[last.error_category] && (
        <p className="profile-note">{failureLabels[last.error_category]}</p>
      )}
      {message && <p role="status">{message}</p>}
      {error && <p role="alert">{error}</p>}
    </>
  );
}
