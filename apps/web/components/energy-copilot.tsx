"use client";

import { requestApiJson } from "../lib/api-json";
import { AskNavigation } from "./workspace-nav";
import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { cloud, type Household } from "../lib/workspace";
import { EnergyIcon } from "./energy-icon";
import {
  CalculationView,
  Results,
  type ResponseData,
  type Calculation,
} from "./copilot-results";

const starters = [
  ["battery", "Will a 5 kWh battery cover a four-hour outage?"],
  ["clock", "When should I run the washing machine and water pump tomorrow?"],
  ["sun", "What if tomorrow is cloudy?"],
  ["sliders", "Compare one AC with two ACs during an evening outage."],
  ["plan", "Estimate demand and propose a daily plan."],
] as const;
type Capabilities = { enabled: boolean; private: boolean; gemini: boolean };
type Exchange = { question: string; data: ResponseData };
const base =
  (process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000") +
  "/api/v1/copilot/";

async function request<T>(
  account: boolean,
  path: string,
  signal: AbortSignal,
  body?: object,
): Promise<T> {
  const data = await requestApiJson(
    (account ? "/api/cloud/copilot/" : base) + path,
    {
      signal: AbortSignal.any([signal, AbortSignal.timeout(70000)]),
      cache: "no-store",
      ...(body
        ? {
            method: "POST",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(body),
          }
        : {}),
    },
    { callerSignal: signal, unauthorizedMessage: account ? "Please sign in again." : undefined },
  );
  return data as T;
}

function Proposal({
  data,
  onChange,
}: {
  data: ResponseData;
  onChange: () => void;
}) {
  const [review, setReview] = useState<ResponseData>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [saved, setSaved] = useState(false);
  const path = "copilot/proposals/" + data.id;
  const proposal = data.results.propose_plan!;
  const plan = data.results[proposal.result]!;
  async function act(action?: string) {
    setBusy(true);
    setError("");
    try {
      if (!action) setReview(await cloud<ResponseData>(path));
      else {
        await cloud(path + "/confirm", "POST", { confirmed: true, action });
        setSaved(true);
        if (action === "update_capacity") onChange();
      }
    } catch (e) {
      setError(
        e instanceof Error ? e.message : "Could not verify this proposal.",
      );
    } finally {
      setBusy(false);
    }
  }
  return (
    <section className="agent-review">
      <h3>Review proposed plan</h3>
      <p>
        Battery{" "}
        {proposal.original_kwh !== plan.capacity_kwh &&
          proposal.original_kwh + " → "}
        {plan.capacity_kwh} kWh · Estimated grid cost PKR{" "}
        {plan.cost_pkr?.toFixed(2)} · Unmet {plan.unmet_kwh.toFixed(2)} kWh
      </p>
      {data.reference ? (
        <p>
          Temporary reference only. Use <Link href="/schedule">My Plan</Link>{" "}
          for your own home.
        </p>
      ) : saved ? (
        <p role="status">
          Saved to Copilot plans. Earlier plans are unchanged.
        </p>
      ) : review ? (
        <>
          <p>
            Expires at {review.expires_at.slice(11, 16)} PKT. Saving a copy
            keeps the current equipment settings. Updating capacity also changes
            future calculations. No devices will be controlled.
          </p>
          <button
            className="primary-action"
            disabled={busy}
            onClick={() => act("save_plan")}
          >
            Confirm and save a copy
          </button>
          {proposal.can_update && (
            <button
              className="secondary-action"
              disabled={busy}
              onClick={() => act("update_capacity")}
            >
              Confirm capacity change and save
            </button>
          )}
          <button
            className="secondary-action"
            disabled={busy}
            onClick={() => setReview(undefined)}
          >
            Cancel
          </button>
        </>
      ) : (
        <button
          disabled={busy}
          className="secondary-action"
          onClick={() => act()}
        >
          Check and review changes
        </button>
      )}
      {error && <p role="alert">{error}</p>}
    </section>
  );
}

function SavedPlans({ home }: { home: string }) {
  const [plans, setPlans] =
    useState<{ created_at: string; snapshot: Calculation }[]>();
  const [error, setError] = useState("");
  return (
    <details
      onToggle={(e) => {
        if (e.currentTarget.open)
          cloud<NonNullable<typeof plans>>("copilot/plans/" + home).then(
            setPlans,
            () => setError("Could not load saved plans."),
          );
      }}
    >
      <summary>Saved Copilot plans</summary>
      {error ||
        (!plans
          ? "Loading…"
          : plans.length
            ? plans.map((p) => (
                <CalculationView key={p.created_at} row={p.snapshot} />
              ))
            : "No saved proposals yet.")}
    </details>
  );
}

export function EnergyCopilot({
  signedIn,
  topic,
}: {
  signedIn: boolean;
  topic?: string;
}) {
  const [cap, setCap] = useState<Capabilities>();
  const [homes, setHomes] = useState<Household[]>([]);
  const [homesLoaded, setHomesLoaded] = useState(false);
  const [home, setHome] = useState("");
  const [reference, setReference] = useState(false);
  const evaluating = Boolean(signedIn && cap?.gemini && reference);
  const available = evaluating || (cap?.private && home);

  const [synthetic, setSynthetic] = useState(false);
  const [lang, setLang] = useState("auto");
  const [items, setItems] = useState<Exchange[]>([]);
  const [message, setMessage] = useState<string>(
    topic === "backup"
      ? starters[0][1]
      : topic === "compare"
        ? starters[3][1]
        : topic === "plan"
          ? "Explain the daily energy plan."
          : "",
  );
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);
  const [charge, setCharge] = useState("");
  const [progress, setProgress] = useState<string[]>([]);
  const [completed, setCompleted] = useState<number[]>([]);
  const [grid, setGrid] = useState("as_planned");
  const [reload, setReload] = useState(0);
  const controller = useRef<AbortController | null>(null);
  const last = items.at(-1)?.data;
  const selected = evaluating ? undefined : homes.find((h) => h.id === home);
  const applianceNames = selected?.configuration.load.appliances?.map(
    (a) => a.name,
  ) ?? ["Washing machine", "Water pump"];
  useEffect(() => {
    const load = new AbortController();
    request<Capabilities>(signedIn, "capabilities", load.signal).then(
      (c) => {
        if (load.signal.aborted) return;
        setCap(c);
        if (c.private)
          cloud<Household[]>("installations").then((rows) => {
            if (load.signal.aborted) return;
            setHomes(rows);
            setHomesLoaded(true);
            setHome((previous) => rows.some((row) => row.id === previous) ? previous : rows[0]?.id ?? "");
          }, () => {
            if (!load.signal.aborted) setError("Your household could not be loaded.");
          });
      },
      () => {
        if (!load.signal.aborted)
          setError(
            "Copilot could not connect. Your usual tools are still available.",
          );
      },
    );
    return () => {
      load.abort();
      controller.current?.abort();
    };
  }, [signedIn, reload]);

  function reset() {
    controller.current?.abort();
    setBusy(false);
    setItems([]);
    setMessage("");
    setError("");
    setCharge("");
    setCompleted([]);
    setGrid("as_planned");
  }
  async function ask(question: string, local = false) {
    if (busy || !question.trim() || !available) return;
    const useGemini = evaluating && !local;
    const control = new AbortController();
    controller.current = control;
    const id = crypto.randomUUID();
    setProgress([]);
    let polling = false;
    const timer = window.setInterval(async () => {
      if (polling || control.signal.aborted) return;
      polling = true;
      try {
        const updates = await request<{ completed: string[] }>(
          signedIn,
          "progress/" + id,
          control.signal,
        );
        if (controller.current === control && updates.completed.length)
          setProgress(updates.completed);
      } catch {
        // Progress is optional. The turn itself reports errors.
      } finally {
        polling = false;
      }
    }, 1800);
    setBusy(true);
    setError("");
    setMessage(question);
    try {
      const data = await request<ResponseData>(
        signedIn,
        "turns",
        control.signal,
        {
          message: question,
          request_id: id,
          language: lang,
          previous: last?.provider === (useGemini ? "gemini" : "local") ? last.id : undefined,
          synthetic,
          gemini: useGemini,
          eligible: useGemini,
          installation_id: evaluating ? undefined : home,
          charge: charge === "" ? null : Number(charge),
          completed,
          grid,
        },
      );
      if (control.signal.aborted) return;
      setItems((history) => [...history, { question, data }].slice(-6));
      setMessage("");
      setCharge("");
      requestAnimationFrame(() =>
        document
          .querySelector(".agent-response")
          ?.scrollIntoView({ block: "start" }),
      );
    } catch (e) {
      if (!control.signal.aborted)
        setError(e instanceof Error ? e.message : "Calculation failed.");
    } finally {
      window.clearInterval(timer);
      if (controller.current === control) setBusy(false);
    }
  }

  const follow =
    last?.results.simulate_outage || last?.results.compare_scenarios
      ? [
          "What if I increase the charge to 80%?",
          "Compare 5, 10 and 15 kWh batteries.",
        ]
      : [
          "What if tomorrow is cloudy?",
          "Propose a plan with a 15 kWh battery.",
        ];
  const disabled = busy || !available;
  const optIn = signedIn && cap?.gemini && (
    <label className="profile-meta">
      <input
        type="checkbox"
        checked={reference}
        disabled={busy}
        onChange={(event) => {
          reset();
          setReference(event.target.checked);
        }}
      />{" "}
      Evaluate Gemini with a fictional home
    </label>
  );
  if (!available) return (
    <section className="dashboard product">
      <AskNavigation />
      <h1>Personal Copilot</h1>
      {optIn}
      <p className="notice card" role={error ? "alert" : "status"}>
        {error || (cap?.gemini && !cap.private
          ? "Select the fictional home to test Gemini with sample data."
          : !cap ? "Loading your Copilot settings…" : !cap.private
          ? "Personalized AI is currently unavailable. Search the Energy Guide for general questions, or use a calculator below."
          : homesLoaded ? "Set up a household to use personalized Copilot." : "Loading your saved household…")}
      </p>
      <div className="link-row">
        <Link className="secondary-action" href="/schedule">Open energy planner</Link>
        <Link className="primary-action" href="/energy-guide">Open Energy Guide</Link>
        <Link className="secondary-action" href="/outage">Calculate backup</Link>
        <Link className="secondary-action" href="/what-if">Compare scenarios</Link>
        <Link className="text-action" href={homesLoaded && !homes.length ? "/onboarding" : "/household"}>{homesLoaded && !homes.length ? "Set up my household" : "My household"}</Link>
      </div>
      {error && <button className="secondary-action" onClick={() => { setError(""); setReload((v) => v + 1); }}>Retry</button>}
    </section>
  );
  return (
    <section className="dashboard product agent">
      <AskNavigation />
      <div className="copilot-heading">
        <h1>Personal Copilot</h1>
        {(items.length > 0 || message || busy || error) && (
          <button className="text-action" onClick={reset}>Reset conversation</button>
        )}
      </div>
      {optIn}
      <p className="profile-meta">
        {evaluating
          ? "Use fictional examples only. Gemini selects tools from locally identified topics."
          : <>Ask about {selected?.name}. Copilot uses GridPulse calculations with Gemini turned off.</>}
      </p>
      <div className="agent-layout">
        <div id="agent-conversation">
          {items.slice(0, -1).map(({ data, question }) => (
            <details className="agent-past" key={data.id}>
              <summary dir="auto">{question}</summary>
              <Results data={data} />
            </details>
          ))}
          {last ? (
            <article className="card agent-response" key={last.id}>
              <p className="agent-question" dir="auto">
                {items.at(-1)?.question}
              </p>
              {evaluating && last.provider === "local" && (
                <p className="profile-meta">Calculated locally. Your next Gemini question starts a new conversation.</p>
              )}
              <Results data={last} />
              {last.results.propose_plan && (
                <Proposal
                  data={last}
                  onChange={() => setReload((v) => v + 1)}
                />
              )}
            </article>
          ) : null}
          {last && (
            <div className="agent-follow">
              {follow.map((q) => (
                <button
                  className="secondary-action"
                  key={q}
                  disabled={disabled}
                  onClick={() => ask(q)}
                >
                  {q}
                </button>
              ))}
            </div>
          )}
          {cap && !cap.enabled ? (
            <div className="notice card">
              <h3>AI Copilot is switched off</h3>
              <p>
                Try <Link href="/outage">Backup</Link> or{" "}
                <Link href="/schedule">My Plan</Link> for household
                calculations.
              </p>
            </div>
          ) : (
            <>
              {busy && (
                <p role="status" className="agent-status">
                  {progress.length
                    ? progress.join(" · ") + " · Continuing…"
                    : "Checking your request…"}{" "}
                  <button
                    onClick={() => {
                      controller.current?.abort();
                      setBusy(false);
                    }}
                  >
                    Cancel
                  </button>
                </p>
              )}
              {error && (
                <div role="alert" className="card notice">
                  <p>{error}</p>
                  {evaluating && message.trim() && (
                    <button className="secondary-action" disabled={busy} onClick={() => ask(message, true)}>
                      Calculate locally as a new fictional example
                    </button>
                  )}
                  <button
                    className="secondary-action"
                    onClick={() => {
                      if (!cap) {
                        setError("");
                        setReload((v) => v + 1);
                      } else ask(message);
                    }}
                  >
                    Retry
                  </button>
                </div>
              )}
              <form
                className="card agent-compose"
                onSubmit={(e) => {
                  e.preventDefault();
                  ask(message);
                }}
              >
                <textarea
                  aria-label="Energy question"
                  dir="auto"
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  disabled={busy}
                  required
                  maxLength={500}
                  rows={2}
                  placeholder="Ask in English, Urdu or Roman Urdu…"
                />
                <div>
                  <label>
                    <span className="agent-language">Reply</span>{" "}
                    <select
                      aria-label="Reply language"
                      value={lang}
                      onChange={(e) => setLang(e.target.value)}
                    >
                      <option value="auto">Auto</option>
                      <option value="en">English</option>
                      <option value="ur">اردو</option>
                      <option value="roman">Roman Urdu</option>
                    </select>
                  </label>
                  <button
                    className="primary-action"
                    disabled={disabled || !message.trim()}
                  >
                    Ask AI Copilot <EnergyIcon name="arrow" />
                  </button>
                </div>
              </form>
            </>
          )}
          {!last && cap?.enabled && (
            <details className="agent-start">
              <summary>Example questions</summary>
              {starters.map(([icon, q]) => (
                <button type="button" key={q} disabled={disabled} onClick={() => ask(q)}>
                  <EnergyIcon name={icon} />
                  <span>{q}</span>
                  <EnergyIcon name="arrow" />
                </button>
              ))}
            </details>
          )}
        </div>
        <aside>
          <details className="scan-copilot">
            <summary>Bills, equipment and solar tools</summary>
            <Link href="/bills">View electricity bills</Link>
            <Link href="/household">Scan equipment in My Home</Link>
            <Link href="/investment">Open Solar Investment Planner</Link>
          </details>
          <details className="agent-settings">
            <summary>Calculation settings</summary>
            <h2>{evaluating ? "Fictional home" : selected?.name}</h2>
            {cap?.private && !evaluating && (
              <label>
                Household
                <select
                  value={home}
                  disabled={busy}
                  onChange={(e) => {
                    reset();
                    setHome(e.target.value);
                  }}
                >
                  {homes.map((h) => (
                    <option key={h.id} value={h.id}>
                      {h.name}
                    </option>
                  ))}
                </select>
              </label>
            )}
            <label>
              Solar source
              <select
                disabled={busy}
                value={synthetic ? "synthetic" : "live"}
                onChange={(e) => setSynthetic(e.target.value === "synthetic")}
              >
                <option value="live">Open-Meteo forecast</option>
                <option value="synthetic">Simulated solar</option>
              </select>
            </label>
            <p>
              Times in Karachi. Unless specified, tests use tomorrow and a
              four-hour outage starting at 19:00. Tariffs are illustrative.
            </p>
            <details>
              <summary>Replan for today</summary>
              <label>
                Current charge (%)
                <input
                  type="number"
                  min="0"
                  max="100"
                  step="1"
                  value={charge}
                  onChange={(e) => setCharge(e.target.value)}
                />
              </label>
              <label>
                Grid
                <select value={grid} onChange={(e) => setGrid(e.target.value)}>
                  <option value="as_planned">As planned</option>
                  <option value="outage">Outage</option>
                  <option value="available">Available</option>
                </select>
              </label>
              <p>Mark completed activities</p>
              {applianceNames.map((name, i) => (
                <label key={i}>
                  <input
                    type="checkbox"
                    checked={completed.includes(i)}
                    onChange={(e) =>
                      setCompleted(
                        e.target.checked
                          ? [...completed, i]
                          : completed.filter((x) => x !== i),
                      )
                    }
                  />{" "}
                  {name}
                </label>
              ))}
              <button
                className="primary-action"
                disabled={disabled || charge === ""}
                onClick={() => ask("Replan the remaining day and propose a plan")}
              >
                Confirm and replan
              </button>
            </details>
            {home && (
              <>
                <SavedPlans home={home} />
                <button
                  className="secondary-action"
                  disabled={disabled}
                  onClick={() => ask("Show analysis history")}
                >
                  See analysis history
                </button>
              </>
            )}
            <p>Local tool selection. No household data is sent to an external model. Advisory only.</p>
          </details>
          <Link href="/schedule">Go to My Plan</Link>
        </aside>
      </div>
    </section>
  );
}
