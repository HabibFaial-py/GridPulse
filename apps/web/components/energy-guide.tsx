"use client";

import { useEffect, useRef, useState, type FormEvent } from "react";
import { AskNavigation } from "./workspace-nav";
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
  mode: z.enum(["retrieval", "abstained", "gemini"]),
  provider_notice: z.string().optional(),
  language: z.enum(["en", "ur"]),
  reviewed_on: z.string(),
  archive: z.boolean(),
  message: z.string().nullable(),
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

async function ask(input: object, signal: AbortSignal) {
  const base = process.env.NEXT_PUBLIC_API_BASE_URL ||
    (process.env.NODE_ENV === "development" ? "http://127.0.0.1:8000" : "");
  if (!base) throw new Error("The energy service is not configured. Please try again later.");
  const url = new URL("/api/v1/guide/search", base);
  let response: Response;
  try {
    response = await fetch(url, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      cache: "no-store",
      body: JSON.stringify(input),
      signal: AbortSignal.any([signal, AbortSignal.timeout(60_000)]),
    });
  } catch (cause) {
    if (signal.aborted) throw cause;
    throw new Error("The energy service could not respond. It may be starting up. Please try again.");
  }
  const body: unknown = await response.json().catch(() => null);
  if (!response.ok) {
    const error = z.object({ error: z.object({ message: z.string() }) }).safeParse(body);
    throw new Error(error.success ? error.data.error.message : "The guide is temporarily unavailable. Please try again.");
  }
  const parsed = answerSchema.safeParse(body);
  if (!parsed.success) throw new Error("The guide returned an unexpected response. Please try again.");
  return parsed.data;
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

type Exchange = { id: string; question: string; answer: GuideAnswer };

export function EnergyGuide({ signedIn }: { signedIn: boolean }) {
  const [canEvaluate, setCanEvaluate] = useState(false);
  const [gemini, setGemini] = useState(false);
  useEffect(() => {
    if (!signedIn) return;
    let active = true;
    cloud<{ guide_gemini: boolean }>("copilot/capabilities").then(
      (cap) => { if (active) setCanEvaluate(cap.guide_gemini === true); },
      () => { if (active) setCanEvaluate(false); },
    );
    return () => { active = false; };
  }, [signedIn]);
  const [question, setQuestion] = useState("");
  const [thread, setThread] = useState<Exchange[]>([]);
  const [waiting, setWaiting] = useState("");
  const [error, setError] = useState("");
  const pending = useRef<AbortController | null>(null);
  const input = useRef<HTMLTextAreaElement>(null);
  const end = useRef<HTMLDivElement>(null);
  const busy = Boolean(waiting);

  useEffect(() => () => pending.current?.abort(), []);
  useEffect(() => {
    if (thread.length || waiting) end.current?.scrollIntoView({ block: "nearest" });
  }, [thread, waiting]);

  function cancel() {
    pending.current?.abort();
    pending.current = null;
    setWaiting("");
  }

  function reset() {
    cancel();
    setThread([]);
    setGemini(false);
    setQuestion("");
    setError("");
    input.current?.focus();
  }

  async function send(text: string, template?: Template) {
    const trimmed = text.trim();
    if (pending.current || trimmed.length < 3 || trimmed.length > 360) return;
    const controller = new AbortController();
    pending.current = controller;
    setWaiting(trimmed);
    setError("");
    setQuestion(trimmed);
    try {
      let result: GuideAnswer;
      if (signedIn && canEvaluate && gemini && template) {
        try {
          const response = await cloud("guide/answer", "POST", { template, eligible: true });
          result = answerSchema.parse(response);
        } catch {
          if (controller.signal.aborted) return;
          result = await ask({ template }, controller.signal);
          result.provider_notice = "Gemini is unavailable. Showing reviewed sources.";
        }
      } else {
        result = await ask(template ? { template } : { question: trimmed }, controller.signal);
      }
      if (pending.current !== controller) return;
      setThread((current) => [...current, { id: crypto.randomUUID(), question: trimmed, answer: result }].slice(-20));
      setQuestion("");
    } catch (cause) {
      if (!controller.signal.aborted && pending.current === controller)
        setError(cause instanceof Error ? cause.message : "Could not retrieve an answer. Try again.");
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setWaiting("");
        input.current?.focus();
      }
    }
  }

  function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    void send(question);
  }

  return (
    <section className="energy-guide gp-chat">
      <AskNavigation />
      <header className="gp-chat-header">
        <div><h1>Energy Guide</h1><p>Search reviewed sources on electricity in Pakistan.</p></div>
        <button className="secondary-action" type="button" onClick={reset}>New chat</button>
      </header>
      <div className="gp-chat-thread" aria-label="Conversation">
        {!thread.length && !waiting && (
          <div className="gp-chat-welcome">
            <h2>What would you like to know?</h2>
            <p>Choose a question or write your own below.</p>
            {signedIn && canEvaluate && (
              <label className="profile-note">
                <input type="checkbox" checked={gemini} onChange={(e) => setGemini(e.target.checked)} />{" "}
                Let Gemini order reviewed notes for these suggested questions
              </label>
            )}
            <div className="gp-chat-starters">
              {suggestions.map(([id, text]) => (
                <button type="button" key={id} onClick={() => void send(text, id)}>{text}</button>
              ))}
            </div>
          </div>
        )}
        {thread.map(({ id, question: asked, answer }) => (
          <div className="gp-chat-exchange" key={id}>
            <div className="gp-chat-user" dir="auto"><span>You</span><p>{asked}</p></div>
            <article className="gp-chat-answer" aria-label="Energy Guide answer">
              <h2>Energy Guide</h2>
              {answer.mode === "gemini" && <p className="profile-note">Gemini ordered the reviewed notes.</p>}
              {answer.provider_notice && <p className="profile-note">{answer.provider_notice}</p>}
              {answer.message && <p lang={answer.language} dir="auto">{answer.message}</p>}
              {answer.answer.map((part) => {
                const index = answer.citations.findIndex((source) => source.id === part.citation_id);
                const source = answer.citations[index];
                return <p key={part.citation_id} lang={part.language} dir="auto">{part.text} <a href={source.url} target="_blank" rel="noopener noreferrer" aria-label={"Source " + (index + 1) + ": " + source.title}>[{index + 1}]</a></p>;
              })}
              {answer.mode === "abstained" && !answer.message && <p>No reviewed answer is available for this question.</p>}
              <p className="profile-note">Reviewed {answer.reviewed_on}{answer.archive ? " · Historical archive" : ""}</p>
              {answer.citations.length > 0 && <Sources answer={answer} />}
            </article>
          </div>
        ))}
        {waiting && <div className="gp-chat-exchange"><div className="gp-chat-user" dir="auto"><span>You</span><p>{waiting}</p></div><p role="status" className="gp-chat-answer">Checking reviewed sources… The service may take a little longer to wake up.</p></div>}
        <div ref={end} />
      </div>
      <form className="gp-chat-compose" onSubmit={submit}>
        {error && <p role="alert">{error}</p>}
        <label className="sr-only" htmlFor="energy-question">Your question</label>
        <textarea id="energy-question" ref={input} dir="auto" rows={2} minLength={3} maxLength={360} required value={question}
          disabled={busy} placeholder="Ask about electricity bills, net billing or solar…" onChange={(event) => setQuestion(event.target.value)}
          onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); void send(question); } }} />
        <div className="gp-chat-compose-row">
          <p className="profile-note">English, Urdu or Roman Urdu. Include the topic each time. Leave out personal details.</p>
          {busy ? <button type="button" className="secondary-action" onClick={cancel}>Cancel</button> :
            <button type="submit" className="primary-action" disabled={question.trim().length < 3}>Send question</button>}
        </div>
      </form>
      <p className="profile-note">Answers come from reviewed documents. Chat history stays on this page.</p>
    </section>
  );
}
