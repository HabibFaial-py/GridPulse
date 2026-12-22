import Link from "next/link";
import type { ReactNode } from "react";
import { PulseMark } from "../../components/energy-icon";
import { ThemeToggle } from "../../components/theme";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="gp-auth">
      <aside className="gp-auth-intro">
        <Link href="/" className="gp-auth-brand"><PulseMark /> GridPulse AI</Link>
        <div>
          <h2>Plan for the day ahead.</h2>
          <p>Find a time for laundry, check battery backup or make sense of last month’s bill.</p>
        </div>
      </aside>
      <main className="gp-auth-main" id="content" tabIndex={-1}>
        <div className="entry-actions">
          <Link href="/" className="gp-mobile-brand"><PulseMark /> GridPulse AI</Link>
          <ThemeToggle />
        </div>
        {children}
      </main>
    </div>
  );
}
