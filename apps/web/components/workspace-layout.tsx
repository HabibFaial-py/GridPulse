import type { ReactNode } from "react";
import Link from "next/link";
import { redirect } from "next/navigation";
import { WorkspaceSession } from "./workspace-session";
import { supabaseServer } from "../lib/supabase-server";
import { PulseMark } from "./energy-icon";
import { WorkspaceNav } from "./workspace-nav";

export default async function WorkspaceLayout({ children }: { children: ReactNode }) {
  const client = await supabaseServer();
  const user = (await client?.auth.getUser())?.data.user;
  if (!user) redirect("/login");
  const welcome = user.user_metadata?.gridpulse_welcome;
  return (
    <div className="gp-workspace">
      <header className="mast">
        <div className="mast-inner">
          <Link href="/dashboard" className="gp-brand"><PulseMark /> GridPulse AI</Link>
          <WorkspaceNav />
        </div>
      </header>
      <main className="gp-main app-content" id="content" tabIndex={-1}>
        <WorkspaceSession key={user.id}
          city={typeof welcome?.city === "string" ? welcome.city : ""}
          goal={typeof welcome?.goal === "string" ? welcome.goal : ""}>
          {children}
        </WorkspaceSession>
      </main>
    </div>
  );
}
