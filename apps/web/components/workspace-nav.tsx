"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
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
  return (
    <nav className="gp-nav" aria-label="Main navigation">
      {groups.map(([label, destinations]) => (
        <div className="gp-nav-group" key={label} role="group" aria-label={label}>
          <p>{label}</p>
          {destinations.map(([href, name, icon]) => (
            <Link href={href} key={href} aria-current={path === href || (href === "/household" && path === "/onboarding") ? "page" : undefined}>
              <EnergyIcon name={icon} /><span>{name}</span>
            </Link>
          ))}
        </div>
      ))}
    </nav>
  );
}
