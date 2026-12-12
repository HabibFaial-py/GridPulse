"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { EnergyIcon, type EnergyIconName } from "./energy-icon";

const primary: [string, string, EnergyIconName][] = [
  ["/dashboard", "Today", "home"],
  ["/schedule", "Energy Plan", "plan"],
  ["/outage", "Outage Planner", "battery"],
  ["/what-if", "What-If Lab", "sliders"],
  ["/household", "My Home", "grid"],
  ["/history", "History", "history"],
];
const other: [string, string, EnergyIconName][] = [
  ["/twin", "Public Demo", "sun"],
  ["/copilot", "Notifications", "bell"],
  ["/settings", "Settings", "settings"],
];

export function WorkspaceNav() {
  const path = usePathname();
  function link([href, name, icon]: [string, string, EnergyIconName]) {
    return (
      <Link
        href={href}
        key={href}
        aria-label={name}
        aria-current={
          path === href || (path === "/risk" && href === "/outage")
            ? "page"
            : undefined
        }
      >
        <EnergyIcon name={icon} />
        {href === "/outage" ? (
          <>
            <span className="outage-long">{name}</span>
            <span className="outage-short">Outages</span>
          </>
        ) : (
          <span>{name}</span>
        )}
      </Link>
    );
  }
  return (
    <nav className="workspace-nav" aria-label="Energy planning">
      <div className="nav-primary">{primary.map(link)}</div>
      <details className="mobile-more">
        <summary>More</summary>
        <div>{[...primary.slice(3), ...other].map(link)}</div>
      </details>
      <div className="nav-secondary">{other.map(link)}</div>
    </nav>
  );
}
