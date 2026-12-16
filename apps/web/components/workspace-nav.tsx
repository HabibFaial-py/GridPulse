"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import { EnergyIcon, type EnergyIconName } from "./energy-icon";

type Destination = [string, string, EnergyIconName];
const groups: [string, Destination[]][] = [
  ["Your home", [
    ["/dashboard", "Overview", "home"],
    ["/schedule", "Energy planner", "plan"],
    ["/outage", "Backup planner", "battery"],
    ["/household", "My household", "grid"],
    ["/bills", "Bills & SmartScan", "grid"],
  ]],
  ["Intelligence", [
    ["/energy-guide", "Energy chatbot", "sun"],
    ["/energy-copilot", "AI Copilot", "plan"],
    ["/investment", "Solar investment", "sun"],
    ["/what-if", "Compare scenarios", "sliders"],
  ]],
  ["Account", [
    ["/history", "Plan history", "history"],
    ["/settings", "Settings", "settings"],
    ["/account", "My account", "home"],
  ]],
];

export function WorkspaceNav() {
  const path = usePathname();
  const [open, setOpen] = useState(false);
  return (
    <>
      <button className="gp-nav-toggle" type="button" aria-expanded={open} aria-controls="gp-main-nav" onClick={() => setOpen((value) => !value)}>
        <span>{open ? "Close navigation" : "Explore your workspace"}</span><span aria-hidden="true">{open ? "−" : "+"}</span>
      </button>
    <nav id="gp-main-nav" className="gp-nav" aria-label="Main navigation" data-open={open}>
      {groups.map(([label, destinations]) => (
        <div className="gp-nav-group" key={label} role="group" aria-label={label}>
          <p>{label}</p>
          {destinations.map(([href, name, icon]) => (
            <Link href={href} key={href} onClick={() => setOpen(false)} aria-current={path === href || (href === "/household" && path === "/onboarding") ? "page" : undefined}>
              <EnergyIcon name={icon} /><span>{name}</span>
            </Link>
          ))}
        </div>
      ))}
    </nav>
    </>
  );
}
