"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useRef } from "react";
import { logout } from "../app/auth/actions";
import { ThemePicker } from "./theme";
import { EnergyIcon, type EnergyIconName } from "./energy-icon";

type Destination = [string, string, EnergyIconName];
const primary: Destination[] = [
  ["/dashboard", "Home", "home"],
  ["/schedule", "Plan", "plan"],
  ["/outage", "Backup", "battery"],
  ["/bills", "Bills", "bill"],
  ["/energy-guide", "Ask GridPulse", "ask"],
];
const exploration: Destination[] = [
  ["/household", "My household", "home"],
  ["/investment", "Solar investment", "sun"],
  ["/what-if", "Compare scenarios", "sliders"],
  ["/twin", "Digital Twin", "grid"],
  ["/risk", "Outage risk", "battery"],
  ["/copilot", "Daily briefing", "clock"],
  ["/history", "Plan history", "history"],
  ["/historical-performance", "Historical performance", "history"],
];
const account: Destination[] = [
  ["/account", "My account", "person"],
  ["/settings", "Settings", "settings"],
];

export function WorkspaceNav() {
  const path = usePathname();
  const more = useRef<HTMLElement>(null);
  useEffect(() => {
    function closeOutside(event: PointerEvent) {
      const menu = more.current?.querySelector<HTMLDetailsElement>("details[open]");
      if (menu && event.target instanceof Node && !menu.contains(event.target)) menu.open = false;
    }
    document.addEventListener("pointerdown", closeOutside);
    return () => document.removeEventListener("pointerdown", closeOutside);
  }, []);
  function link([href, name, icon]: Destination) {
    const active = href === path || (href === "/energy-guide" && path === "/energy-copilot");
    return (
      <Link href={href} key={href} aria-label={name} aria-current={active ? "page" : undefined}
        onClick={event => {
          const menu = event.currentTarget.closest("details");
          if (menu) menu.open = false;
        }}>
        <EnergyIcon name={icon} /><span>{name}</span>
      </Link>
    );
  }
  function menu(label: string, icon: EnergyIconName, links: Destination[]) {
    return (
      <details name="menus" className="mast-menu"
        onBlur={event => {
          if (event.relatedTarget && !event.currentTarget.contains(event.relatedTarget)) event.currentTarget.open = false;
        }}
        onKeyDown={event => {
          if (event.key === "Escape") {
            event.currentTarget.open = false;
            event.currentTarget.querySelector("summary")?.focus();
          }
        }}>
        <summary aria-label={label}><EnergyIcon name={icon} /><span>{label}</span></summary>
        <div>
          {links.map(link)}
          {links === account && <ThemePicker compact />}
          {links === account && <form action={logout}><button type="submit">Sign out</button></form>}
        </div>
      </details>
    );
  }
  return (
    <>
      <nav aria-label="Main navigation" className="destinations">{primary.map(link)}</nav>
      <nav ref={more} aria-label="More options" className="more-tools">
        {menu("Explore", "explore", exploration)}
        {menu("Account", "person", account)}
      </nav>
    </>
  );
}

export function AskNavigation() {
  const path = usePathname();
  return (
    <nav className="ask-switch" aria-label="Ask GridPulse">
      <Link href="/energy-guide" aria-current={path === "/energy-guide" ? "page" : undefined}>Energy Guide</Link>
      <Link href="/energy-copilot" aria-current={path === "/energy-copilot" ? "page" : undefined}>Personal Copilot</Link>
    </nav>
  );
}
