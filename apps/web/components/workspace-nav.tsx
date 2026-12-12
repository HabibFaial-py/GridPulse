import Link from "next/link";

export function WorkspaceNav() {
  return (
    <nav className="workspace-nav" aria-label="Workspace navigation">
      <Link href="/dashboard">Overview</Link>
      <Link href="/copilot">Copilot</Link>
      <Link href="/schedule">Schedule</Link>
      <Link href="/what-if">What-if</Link>
      <Link href="/risk">Risk</Link>
      <Link href="/history">History</Link>
      <Link href="/household">Household</Link>
      <Link href="/settings">Settings</Link>
    </nav>
  );
}
