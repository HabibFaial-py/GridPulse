import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { accountMode } from "../lib/supabase-server";
import { logout } from "../app/auth/actions";
import { PulseMark } from "./energy-icon";
import { WorkspaceNav } from "./workspace-nav";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  if ((await accountMode()) !== "account") redirect("/login");
  return (
    <div className="gp-workspace">
      <aside className="gp-sidebar">
        <Link href="/dashboard" className="gp-brand"><PulseMark /> GridPulse AI</Link>
        <WorkspaceNav />
        <form action={logout} className="gp-signout">
          <button type="submit">Sign out</button>
        </form>
      </aside>
      <main className="gp-main app-content" id="content" tabIndex={-1}>
        {children}
      </main>
    </div>
  );
}
