"use client";

import { useEffect, useState } from "react";
import {
  analysisDetail,
  cloud,
  defaultPreferences,
  keys,
  readLocal,
  type Household,
  type Mode,
  type Preferences,
  type Saved,
} from "./workspace";

export function useWorkspace(mode: Mode) {
  const [state, setState] = useState<{
    homes: Household[];
    preferences: Preferences;
    history: Saved[];
  } | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    let active = true;
    async function load() {
      if (mode === "account") {
        const [homes, prefs, history] = await Promise.all([
          cloud<Household[]>("installations"),
          cloud<Partial<Preferences>>("preferences"),
          cloud<Saved[]>("analyses"),
        ]);
        return {
          homes,
          preferences: { ...defaultPreferences, ...prefs },
          history,
        };
      }
      const local = readLocal<Household | null>(keys.house, null);
      return {
        homes: local ? [{ ...local, id: "guest" }] : [],
        preferences: readLocal(keys.prefs, defaultPreferences),
        history: readLocal<Saved[]>(keys.history, []),
      };
    }
    load().then(
      (value) => {
        if (active) setState(value);
      },
      (cause) => {
        if (active) setError(cause.message);
      },
    );
    return () => {
      active = false;
    };
  }, [mode]);
  return { state, error, setState };
}

export function openRecord(record: Saved, mode: Mode) {
  return mode === "account" && !record.result
    ? analysisDetail(record.id)
    : Promise.resolve(record);
}
