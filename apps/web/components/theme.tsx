"use client";

import { createContext, useContext, useId, useSyncExternalStore, type ReactNode } from "react";
import { EnergyIcon } from "./energy-icon";

const options = ["light", "dark", "system"] as const;
type Choice = (typeof options)[number];
const labels = { light: "Light", dark: "Dark", system: "System" };
const icons = { light: "sun", dark: "moon", system: "system" } as const;
const storageKey = "gridpulse.theme";
const Theme = createContext<Choice>("system");

function preference(): Choice {
  const value = document.documentElement.dataset.appearance;
  return value === "light" || value === "dark" ? value : "system";
}

function subscribe(notify: () => void) {
  const dark = window.matchMedia("(prefers-color-scheme: dark)");
  function update() {
    const choice = preference();
    const isDark = choice === "dark" || (choice === "system" && dark.matches);
    document.documentElement.dataset.theme = isDark ? "dark" : "light";
    notify();
  }
  function sync(event: StorageEvent) {
    if (event.key !== storageKey && event.key !== null) return;
    document.documentElement.dataset.appearance = event.newValue ?? "system";
    update();
  }
  update();
  dark.addEventListener("change", update);
  window.addEventListener("storage", sync);
  window.addEventListener("gridpulse-theme", update);
  return () => {
    dark.removeEventListener("change", update);
    window.removeEventListener("storage", sync);
    window.removeEventListener("gridpulse-theme", update);
  };
}

function choose(choice: Choice) {
  document.documentElement.dataset.appearance = choice;
  try {
    localStorage.setItem(storageKey, choice);
  } catch {
    // Keep the selected appearance for this visit if storage is blocked.
  }
  window.dispatchEvent(new Event("gridpulse-theme"));
}

export function ThemeProvider({ children }: { children: ReactNode }) {
  const choice = useSyncExternalStore<Choice>(subscribe, preference, () => "system");
  return <Theme.Provider value={choice}>{children}</Theme.Provider>;
}

export function ThemePicker({ compact = false }: { compact?: boolean }) {
  const choice = useContext(Theme);
  const group = useId();
  return (
    <fieldset className="theme-picker" data-compact={compact}>
      <legend className="sr-only">Appearance</legend>
      {options.map(option => (
        <label key={option} title={labels[option]}>
          <input className="sr-only" type="radio" name={group} value={option}
            checked={choice === option} onChange={() => choose(option)} />
          <EnergyIcon name={icons[option]} />
          <span className={compact ? "sr-only" : undefined}>{labels[option]}</span>
        </label>
      ))}
    </fieldset>
  );
}

export function ThemeToggle() {
  return (
    <button type="button" className="theme-toggle"
      onClick={() => choose(document.documentElement.dataset.theme === "dark" ? "light" : "dark")}>
      <span><EnergyIcon name="moon" />Switch to dark mode</span>
      <span><EnergyIcon name="sun" />Switch to light mode</span>
    </button>
  );
}
