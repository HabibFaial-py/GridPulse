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
  connected: boolean;
  awaiting_confirmation?: boolean;
  enabled?: boolean;
  installation_id?: string | null;
  timezone?: string | null;
  delivery_time?: string | null;
  plan_day?: number | null;
  last_sent_at?: string | null;
  latest_delivery?: {
    status: string;
    type: string;
    scheduled_for: string;
    error_category: string | null;
  } | null;
  link?: string;
  test_queued?: boolean;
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
  return (
    <section className="card notice">
      <h2>Telegram notifications</h2>
      {mode === "account" ? (
        <TelegramControls homes={homes} preferences={preferences} />
      ) : (
        <p className="profile-note">
          Telegram delivery requires a connected account.{" "}
          <Link href="/copilot">Preview a message from your analysis</Link>.
        </p>
      )}
    </section>
  );
}

function TelegramControls({
  homes,
  preferences,
}: {
  homes: Household[];
  preferences: Preferences;
}) {
  const [status, setStatus] = useState<NoticeStatus | null>(null);
  const [link, setLink] = useState(""),
    [message, setMessage] = useState(""),
    [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const pending = useRef(false);
  useEffect(() => {
    let active = true;
    cloud<NoticeStatus>("notifications").then(
      (v) => {
        if (active) setStatus(v);
      },
      (e) => {
        if (active) setError(e.message);
      },
    );
    return () => {
      active = false;
    };
  }, []);
  async function send(path: string, method = "GET", body?: object) {
    if (pending.current) return;
    pending.current = true;
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await cloud<NoticeStatus>(path, method, body);
      setStatus(result);
      if (result.link) setLink(result.link);
      else if (method === "DELETE" || result.connected) setLink("");
      if (result.test_queued)
        setMessage("Test queued. Refresh status after the next scheduler run.");
      else if (method === "PUT") setMessage("Notification preferences saved.");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Telegram settings are unavailable.",
      );
    } finally {
      pending.current = false;
      setBusy(false);
    }
  }
  function save(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = new FormData(e.currentTarget);
    void send("notifications", "PUT", {
      enabled: form.get("enabled") === "on",
      installation_id: form.get("installation") || null,
      timezone: form.get("timezone"),
      delivery_time: form.get("time"),
      plan_day: Number(form.get("plan_day")),
    });
  }
  return (
    <>
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {!status && !error && (
        <p role="status">Checking Telegram configuration…</p>
      )}
      {status && !status.available && (
        <p>
          Telegram is unavailable on this installation.{" "}
          <Link href="/copilot">Preview a message</Link>.
        </p>
      )}
      {status?.available && (
        <>
          <p className="profile-note">
            {status.connected
              ? "Connected to a confirmed private chat."
              : "Telegram disconnected."}{" "}
            {!status.delivery_enabled &&
              "Daily and test delivery are paused by the server."}
          </p>
          {!status.connected && (
            <>
              <button
                disabled={busy}
                className="primary-action"
                onClick={() => send("notifications/link", "POST")}
              >
                Connect Telegram
              </button>
              {link.startsWith("https://t.me/") && (
                <p className="link-row">
                  <a
                    className="secondary-action"
                    href={link}
                    target="_blank"
                    rel="noopener noreferrer"
                  >
                    Open Telegram
                  </a>
                </p>
              )}
              {(link || status.awaiting_confirmation) && (
                <form
                  className="fields"
                  onSubmit={(e) => {
                    e.preventDefault();
                    const code = new FormData(e.currentTarget).get("code");
                    void send("notifications/confirm", "POST", { code });
                  }}
                >
                  <label>
                    Six-digit confirmation code
                    <input
                      name="code"
                      required
                      inputMode="numeric"
                      pattern="[0-9]{6}"
                      autoComplete="one-time-code"
                    />
                  </label>
                  <button className="secondary-action" disabled={busy}>
                    Confirm Telegram chat
                  </button>
                  <p className="profile-note">
                    Open the private chat and send Start to receive the code. A
                    link expires in ten minutes.
                  </p>
                </form>
              )}
            </>
          )}
          {status.connected && (
            <>
              <form
                onSubmit={save}
                key={[
                  status.installation_id,
                  status.timezone,
                  status.delivery_time,
                  status.plan_day,
                  status.enabled,
                ].join("|")}
              >
                <fieldset disabled={busy}>
                  <label>
                    <input
                      type="checkbox"
                      name="enabled"
                      defaultChecked={status.enabled}
                    />{" "}
                    Send a daily Telegram plan
                  </label>
                  <div className="plan-inputs">
                    <label>
                      Delivery household
                      <select
                        name="installation"
                        defaultValue={
                          status.installation_id ??
                          preferences.default_installation_id ??
                          ""
                        }
                      >
                        <option value="">Choose a household</option>
                        {homes.map((home) => (
                          <option key={home.id} value={home.id}>
                            {home.name}
                          </option>
                        ))}
                      </select>
                    </label>
                    <label>
                      Delivery timezone
                      <input
                        name="timezone"
                        maxLength={64}
                        required
                        defaultValue={status.timezone ?? preferences.timezone}
                      />
                    </label>
                    <label>
                      Delivery time
                      <input
                        type="time"
                        name="time"
                        required
                        defaultValue={(status.delivery_time ?? "08:00").slice(
                          0,
                          5,
                        )}
                      />
                    </label>
                    <label>
                      Plan to send
                      <select
                        name="plan_day"
                        defaultValue={status.plan_day ?? 0}
                      >
                        <option value={0}>Today</option>
                        <option value={1}>Tomorrow</option>
                      </select>
                    </label>
                  </div>
                  <button className="primary-action">
                    Save notification preferences
                  </button>
                </fieldset>
              </form>
              <div className="link-row">
                {status.delivery_enabled && (
                  <button
                    className="secondary-action"
                    disabled={busy}
                    onClick={() => send("notifications/test", "POST")}
                  >
                    Queue test notification
                  </button>
                )}
                <button
                  className="secondary-action"
                  disabled={busy}
                  onClick={() => send("notifications")}
                >
                  Refresh status
                </button>
                <button
                  className="secondary-action"
                  disabled={busy}
                  onClick={() => send("notifications", "DELETE")}
                >
                  Disconnect Telegram
                </button>
                <Link className="secondary-action" href="/copilot">
                  Preview daily message
                </Link>
              </div>
            </>
          )}
          {status.last_sent_at && (
            <p>
              Last confirmed delivery{" "}
              <time dateTime={status.last_sent_at}>
                {new Date(status.last_sent_at).toLocaleString()}
              </time>
            </p>
          )}
          {status.latest_delivery && (
            <p>
              Latest {status.latest_delivery.type} delivery ·{" "}
              {status.latest_delivery.status}
              {status.latest_delivery.error_category
                ? " · " +
                  status.latest_delivery.error_category.replaceAll("_", " ")
                : ""}
              .
            </p>
          )}
        </>
      )}
    </>
  );
}
