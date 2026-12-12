"use client";

import { useState, type FormEvent } from "react";
import { cloud } from "../lib/workspace";

export function DeleteAccount() {
  const [confirmation, setConfirmation] = useState(""),
    [busy, setBusy] = useState(false),
    [error, setError] = useState("");
  async function remove(e: FormEvent) {
    e.preventDefault();
    if (confirmation !== "DELETE" || busy) return;
    setBusy(true);
    setError("");
    try {
      await cloud("delete", "POST", { confirmation });
      window.location.replace("/");
    } catch (cause) {
      setError(
        cause instanceof Error
          ? cause.message
          : "Deletion could not be confirmed.",
      );
      setBusy(false);
    }
  }
  return (
    <details className="card notice">
      <summary>Delete account and cloud data</summary>
      <form className="fields" onSubmit={remove}>
        <p>
          This permanently removes the account, its installations and saved
          plans, and cancels future notifications.
        </p>
        <label>
          Type DELETE to confirm
          <input
            value={confirmation}
            onChange={(e) => setConfirmation(e.target.value)}
            required
            autoComplete="off"
          />
        </label>
        <button
          className="secondary-action"
          disabled={busy || confirmation !== "DELETE"}
        >
          Delete my account
        </button>
        {error && <p role="alert">{error}</p>}
      </form>
    </details>
  );
}
