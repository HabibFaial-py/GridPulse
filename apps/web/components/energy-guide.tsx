"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { z } from "zod";
import { cloud } from "../lib/workspace";

const suggestions = [
  ["net_billing", "How does net billing differ for new and existing agreements?"],
  ["bill_complaint", "How do I dispute an incorrect electricity bill?"],
  ["peak_off_peak", "How do peak and off-peak units appear on a K-Electric bill?"],
  ["solar_backup", "Will rooftop solar keep my home powered during an outage?"],
] as const;
type Template = (typeof suggestions)[number][0];

const citationSchema = z.object({
  id: z.string(),
  title: z.string(),
  publisher: z.string(),
  section: z.string(),
  page: z.number().nullable(),
  status: z.enum(["current", "amended", "historical", "proposed", "superseded", "guidance"]),
  published: z.string().nullable(),
  effective: z.string().nullable(),
  url: z.url().refine((url) => new URL(url).protocol === "https:"),
  note: z.string(),
});
const answerSchema = z.object({
  mode: z.enum(["retrieval", "gemini", "abstained"]),
  language: z.enum(["en", "ur"]),
  reviewed_on: z.string(),
  archive: z.boolean(),
  message: z.string().nullable(),
  provider_notice: z.string().optional(),
  answer: z.array(z.object({
    citation_id: z.string(),
    text: z.string(),
    language: z.enum(["en", "ur"]),
  })),
  citations: z.array(citationSchema),
}).refine((data) =>
  data.answer.every((part) => data.citations.some((citation) => citation.id === part.citation_id)),
);
type GuideAnswer = z.infer<typeof answerSchema>;

async function ask(path: string, input: object, signal: AbortSignal) {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";
  const url = path === "account"
    ? "/api/cloud/guide/answer"
    : new URL("/api/v1/guide/search", base);
  const response = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    cache: "no-store",
    body: JSON.stringify(input),
    signal: AbortSignal.any([signal, AbortSignal.timeout(15_000)]),
  });
  const body = await response.json();
  if (!response.ok) {
    const error = z.object({ error: z.object({ message: z.string() }) }).safeParse(body);
    throw new Error(error.success ? error.data.error.message : "The guide is temporarily unavailable.");
  }
  return answerSchema.parse(body);
}

function Sources({ answer }: { answer: GuideAnswer }) {
  const status = {
    current: "Current at review",
    amended: "Amended source",
    historical: "Historical",
    proposed: "Proposal",
    superseded: "Superseded",
    guidance: "Source guidance",
  };
  return (
    <details>
      <summary>Supporting sources ({answer.citations.length})</summary>
      <ol>
        {answer.citations.map((source) => (
          <li key={source.id}>
            <a href={source.url}>{source.title}</a>
            <p className="profile-note">
              {source.publisher} · {source.section}
              {source.page ? " · PDF page " + source.page : ""} · {status[source.status]}
            </p>
            <p className="profile-note">
              {source.published ? "Published " + source.published + ". " : ""}
              {source.effective ? "Effective " + source.effective + "." : "Effective date unspecified in this guide."}
            </p>
            <p>{source.note}</p>
          </li>
        ))}
      </ol>
    </details>
  );
}

export function EnergyGuide({ signedIn }: { signedIn: boolean }) {
  const [question, setQuestion] = useState("");
  const [template, setTemplate] = useState<Template | null>(null);
  const [result, setResult] = useState<GuideAnswer | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [canUseGemini, setCanUseGemini] = useState(false);
  const [eligible, setEligible] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const answerHeading = useRef<HTMLHeadingElement>(null);

  useEffect(() => {
    let live = true;
    if (signedIn) {
      void cloud<{ gemini: boolean }>("copilot/capabilities")
        .then((capabilities) => { if (live) setCanUseGemini(capabilities.gemini === true); })
        .catch(() => {});
    }
    return () => { live = false; pending.current?.abort(); };
  }, [signedIn]);

  function reset() {
    pending.current?.abort();
    pending.current = null;
    setBusy(false);
    setError("");
    setQuestion("");
    setTemplate(null);
    setResult(null);
    setEligible(false);
    input.current?.focus();
  }

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy || question.trim().length < 3) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    setResult(null);
    const fixed = template && suggestions.some(([id, text]) => id === template && text === question) ? template : null;
    try {
      let next;
      if (fixed && canUseGemini && eligible) {
        try {
          next = await ask("account", { template: fixed, eligible: true }, controller.signal);
        } catch {
          next = await ask("search", { template: fixed }, controller.signal);
          next.provider_notice = "Gemini is unavailable. Showing locally reviewed notes.";
        }
      } else {
        next = await ask("search", fixed ? { template: fixed } : { question }, controller.signal);
      }
      if (pending.current !== controller) return;
      setResult(next);
      requestAnimationFrame(() => answerHeading.current?.focus());
    } catch (cause) {
      if (!controller.signal.aborted) {
        setError(cause instanceof Error ? cause.message : "The guide is temporarily unavailable.");
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }

  return (
    <section className="energy-guide">
      <header>
        <h1>Energy Guide</h1>
        <p>Ask about Pakistani electricity bills, energy rules, solar, or batteries. Find answers with links to the official sources.</p>
      </header>
      <form onSubmit={submit}>
        <label htmlFor="energy-question">What would you like to know?</label>
        <textarea id="energy-question" ref={input} dir="auto" minLength={3} maxLength={360}
          required value={question} disabled={busy} aria-describedby="energy-guide-hint"
          placeholder="For example, how do I dispute a wrong meter reading?"
          onChange={(event) => { setQuestion(event.target.value); setTemplate(null); }} />
        <p className="profile-note" id="energy-guide-hint">
          Ask in English, Urdu or Roman Urdu. Leave out account numbers and personal details.
        </p>
        {canUseGemini && template && (
          <label>
            <input type="checkbox" checked={eligible} disabled={busy} onChange={(event) => setEligible(event.target.checked)} />{" "}
            I meet the Gemini evaluator requirements and want it to arrange these public source notes
          </label>
        )}
        <div className="link-row">
          <button className="primary-action" type="submit" disabled={busy || question.trim().length < 3}>Search official sources</button>
          <button className="secondary-action" type="button" onClick={reset} disabled={!question && !result && !error}>Clear question</button>
        </div>
      </form>
      <ul className="energy-guide-example-list" aria-label="Suggested questions">
        {suggestions.map(([id, text]) => (
          <li key={id}>
            <button className="text-action" type="button" disabled={busy}
              onClick={() => { setQuestion(text); setTemplate(id); setError(""); setResult(null); input.current?.focus(); }}>{text}</button>
          </li>
        ))}
      </ul>
      {busy && <p role="status">Looking up official sources…</p>}
      {error && <p role="alert">{error}</p>}
      {result && (
        <section className="energy-guide-result">
          <h2 ref={answerHeading} tabIndex={-1}>
            {result.mode === "abstained" ? "Answer unavailable" : result.mode === "gemini" ? "Source answer arranged by Gemini" : "Answer from reviewed sources"}
          </h2>
          <p className="profile-note">Sources reviewed {result.reviewed_on}{result.archive ? " · Archive material for historical reference" : ""}.</p>
          {result.provider_notice && <p role="status">{result.provider_notice}</p>}
          {result.message && <p lang={result.language} dir="auto">{result.message}</p>}
          {result.answer.map((part) => {
            const index = result.citations.findIndex((source) => source.id === part.citation_id);
            const source = result.citations[index];
            return (
              <p key={part.citation_id} lang={part.language} dir="auto">
                {part.text} <a href={source.url} aria-label={"Source " + (index + 1) + ": " + source.title}>[{index + 1}]</a>
              </p>
            );
          })}
          {result.citations.length > 0 && <Sources answer={result} />}
        </section>
      )}
    </section>
  );
}
