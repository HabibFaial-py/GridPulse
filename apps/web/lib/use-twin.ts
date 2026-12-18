"use client";

import { requestApiJson } from "./api-json";
import { useCallback, useEffect, useRef, useState } from "react";
import type { z } from "zod";
import { twinSchema } from "./workspace";

export function useTwin() {
  const [data, setData] = useState<z.infer<typeof twinSchema> | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(true);
  const pending = useRef<AbortController | null>(null);
  const load = useCallback(async (refresh = false) => {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError("");
    try {
      const origin =
        process.env.NEXT_PUBLIC_API_BASE_URL || "http://127.0.0.1:8000";
      const result = await requestApiJson(
        new URL("/api/v1/twin" + (refresh ? "?refresh=true" : ""), origin),
        {
          cache: "no-store",
          signal: AbortSignal.any([
            AbortSignal.timeout(110_000),
            controller.signal,
          ]),
        },
        { callerSignal: controller.signal, failureMessage: "The reference plan is temporarily unavailable." },
      );
      const parsed = twinSchema.safeParse(result);
      if (!parsed.success) throw new Error("The reference plan returned an unexpected response. Please try again.");
      setData(parsed.data);
    } catch (cause) {
      if (!controller.signal.aborted)
        setError(
          cause instanceof Error
            ? cause.message
            : "Unable to load the reference plan.",
        );
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy(false);
      }
    }
  }, []);
  useEffect(() => {
    void Promise.resolve().then(() => load());
    return () => {
      const active = pending.current;
      pending.current = null;
      active?.abort();
    };
  }, [load]);
  return { data, error, busy, load };
}
