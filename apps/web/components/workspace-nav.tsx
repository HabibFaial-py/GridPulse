"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { EnergyIcon, type EnergyIconName } from "./energy-icon";

type Destination = [string, string, EnergyIconName];
const primary: Destination[] = [
  ["/dashboard", "Home", "home"],
  ["/outage", "Backup", "battery"],
  ["/schedule", "My Plan", "plan"],
  ["/household", "My Home", "grid"],
];
const advanced: [string, Destination[]][] = [
  ["Energy tools", [
    ["/investment", "Solar Investment Planner", "sun"],
    ["/bills", "Electricity bills", "grid"],
    ["/energy-copilot", "AI Copilot", "plan"],
    ["/what-if", "What-If Lab", "sliders"],
  ]],
  ["Insights and knowledge", [
    ["/copilot", "Daily Briefing", "bell"],
    ["/risk", "Outage risk analysis", "battery"],
    ["/history", "Plan history", "history"],
    ["/energy-guide", "Energy Guide", "sun"],
    ["/twin", "Reference home", "sun"],
  ]],
  ["Preferences", [
    ["/settings", "App Settings", "settings"],
    ["/account", "My Account", "home"],
  ]],
];

export function WorkspaceNav() {
  const path = usePathname();
  function link([href, name, icon]: Destination) {
    const active =
      path === href || (href === "/household" && path === "/onboarding");
    return (
      <Link href={href} key={href} aria-current={active ? "page" : undefined}>
        <EnergyIcon name={icon} />
        <span>{name}</span>
      </Link>
    );
  }
  return (
    <>
      <nav className="app-primary" aria-label="Main app navigation">
        {primary.map(link)}
      </nav>
      <details className="app-more" key={path}>
        <summary>More</summary>
        <nav aria-label="More app pages">
          {advanced.map(([label, destinations]) => (
            <div className="app-more-group" key={label} role="group" aria-label={label}>
              <p aria-hidden="true">{label}</p>
              {destinations.map(link)}
            </div>
          ))}
        </nav>
      </details>
    </>
  );
}
