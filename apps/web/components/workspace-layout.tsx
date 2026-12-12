import type { ReactNode } from "react";
import Link from "next/link";
import { PulseMark } from "./energy-icon";
import { WorkspaceNav } from "./workspace-nav";

export default function WorkspaceLayout({ children }: { children: ReactNode }) {
  return (
    <div className="consumer-app">
      <header className="app-header">
        <div className="consumer-container">
          <Link href="/dashboard" className="brand consumer-brand">
            <PulseMark />
            GridPulse
          </Link>
          <WorkspaceNav />
        </div>
      </header>
      <main
        className="consumer-container app-content"
        id="content"
        tabIndex={-1}
      >
        {children}
      </main>
    </div>
  );
}
