import Link from "next/link";
import type { ReactNode } from "react";
import { PulseMark } from "../../components/energy-icon";

export default function MarketingLayout({ children }: { children: ReactNode }) {
  return (
    <div className="market-shell">
      <header className="market-header">
        <div className="consumer-container">
          <Link className="brand consumer-brand" href="/">
            <PulseMark />
            GridPulse
          </Link>
          <nav className="market-menu" aria-label="Explore GridPulse">
            <Link href="/#how-it-works">How it works</Link>
            <Link href="/calculator">Calculators</Link>
            <Link href="/twin">Reference home</Link>
          </nav>
          <div className="market-account">
            <Link className="consumer-sign-in" href="/login">
              Sign in
            </Link>
            <Link className="text-action" href="/onboarding">
              Get started
            </Link>
          </div>
        </div>
      </header>
      <main
        id="content"
        tabIndex={-1}
        className="consumer-container market-content"
      >
        {children}
      </main>
      <footer className="market-footer">
        <div className="consumer-container">
          <div>
            <Link className="brand" href="/">
              <PulseMark />
              GridPulse
            </Link>
            <p>Solar and backup planning for homes in Pakistan.</p>
          </div>
          <nav aria-label="Product links">
            <Link href="/onboarding">Plan my home</Link>
            <Link href="/outage">Check battery backup</Link>
            <Link href="/calculator">Energy calculators</Link>
            <Link href="/twin">Explore the reference home</Link>
          </nav>
          <nav aria-label="Account links">
            <Link href="/login">Sign in</Link>
            <Link href="/register">Create account</Link>
          </nav>
        </div>
      </footer>
    </div>
  );
}
