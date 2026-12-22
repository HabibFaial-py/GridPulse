"use client";

import Link from "next/link";
import { useActionState, useState } from "react";
import { saveWelcome } from "../app/auth/welcome-actions";

import { goals, locations } from "../lib/personalization";

type Fields = { goal: string; city: string; name: string; age: string; country: string; referral: string };
const ages = ["Under 18", "18–24", "25–34", "35–44", "45–54", "55–64", "65+", "Prefer not to say"];
const referrals = ["Social media", "Friend or family", "Search engine", "University", "GitHub", "Other", "Prefer not to say"];

export function WelcomeForm({ edit, initial }: { edit: boolean; initial: Fields }) {
  const [step, setStep] = useState(1);
  const [values, setValues] = useState(initial);
  const [message, dispatch, busy] = useActionState(saveWelcome, "");
  function field(key: keyof Fields, value: string) {
    setValues((previous) => ({ ...previous, [key]: value }));
  }
  return (
    <form action={dispatch} className="gp-welcome-form">
      <p className="profile-note" aria-live="polite">Step {step} of 2</p>
      <div className="gp-welcome-progress" role="progressbar" aria-label="Welcome progress" aria-valuemin={0} aria-valuemax={2} aria-valuenow={step}>
        <span style={{ width: step * 50 + "%" }} />
      </div>
      <input type="hidden" name="city" value={values.city} />
      <input type="hidden" name="goal" value={values.goal} />
      <input type="hidden" name="name" value={values.name} />
      <input type="hidden" name="age" value={values.age} />
      <input type="hidden" name="country" value={values.country} />
      <input type="hidden" name="referral" value={values.referral} />
      {step === 1 ? (
        <div className="gp-welcome-form gp-welcome-fields" key="personal">
          <label>What should we call you?
            <input autoComplete="given-name" maxLength={80} value={values.name} onChange={(e) => field("name", e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.nativeEvent.isComposing) { e.preventDefault(); setStep(2); } }} placeholder="Your display name" disabled={busy} />
          </label>
          <label>Where is your home?
            <select value={values.city} onChange={e => field("city", e.target.value)} disabled={busy}>
              <option value="">Choose a city in Pakistan</option>
              {locations.map(({city}) => <option key={city}>{city}</option>)}
            </select>
          </label>
          <p className="profile-note">For other locations, set coordinates in Advanced settings. Schedules use Pakistan time.</p>
          <button type="button" className="primary-action" onClick={() => setStep(2)} disabled={busy}>Continue</button>
        </div>
      ) : (
        <div className="gp-welcome-form gp-welcome-fields" key="location">
          <fieldset className="choices" disabled={busy}>
            <legend>What would you like help with first?</legend>
            {goals.map(goal => (
              <label key={goal}>
                <input type="radio" name="priority" value={goal} checked={values.goal === goal} onChange={() => field("goal", goal)} />
                {goal}
              </label>
            ))}
          </fieldset>
          <details>
            <summary>More about you (optional)</summary>
            <label>Age range
              <select value={values.age} onChange={e => field("age", e.target.value)} disabled={busy}>
                <option value="">Select an age range</option>
                {ages.map(age => <option key={age}>{age}</option>)}
              </select>
            </label>
          <label>Country (optional)
            <input autoComplete="country-name" maxLength={80} value={values.country} onChange={(e) => field("country", e.target.value)} placeholder="Your country" disabled={busy} />
          </label>
          <label>How did you hear about us?
            <select value={values.referral} onChange={(e) => field("referral", e.target.value)} disabled={busy}>
              <option value="">Select a source</option>
              {referrals.map((source) => <option key={source}>{source}</option>)}
            </select>
          </label>
          </details>
          <div className="link-row">
            <button type="button" className="secondary-action" onClick={() => setStep(1)} disabled={busy}>Back</button>
            <button type="submit" name="intent" value={edit ? "save" : "setup"} className="primary-action" disabled={busy}>{busy ? "Saving…" : edit ? "Save changes" : "Set up my home"}</button>
          </div>
        </div>
      )}
      {message && <p className="auth-feedback" role="alert">{message}</p>}
      {edit ? <Link className="text-action" href="/account">Cancel</Link> :
        <button className="text-action" type="submit" name="intent" value="skip" disabled={busy}>Skip for now</button>}
    </form>
  );
}
