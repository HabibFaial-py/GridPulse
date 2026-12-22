"use client";

import { createContext, useContext, useState, type ReactNode } from "react";
import type { Household } from "../lib/workspace";

export type Draft = {
  house: Household;
  step: number;
  peak: string;
  outages: string;
  equipment: string;
};

type Session = {
  city: string;
  goal: string;
  draft?: Draft;
  saveDraft: (draft?: Draft) => void;
};
const WorkspaceContext = createContext<Session>({ city: "", goal: "", saveDraft: () => {} });

export function useWorkspaceSession() {
  return useContext(WorkspaceContext);
}

// Keep unsaved account inputs in memory only, scoped to the verified layout.
export function WorkspaceSession({ city, goal, children }: {
  city: string;
  goal: string;
  children: ReactNode;
}) {
  const [draft, saveDraft] = useState<Draft>();
  return <WorkspaceContext.Provider value={{ city, goal, draft, saveDraft }}>{children}</WorkspaceContext.Provider>;
}
