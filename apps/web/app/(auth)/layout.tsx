import Link from "next/link";
import type { ReactNode } from "react";
import { PulseMark } from "../../components/energy-icon";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="gp-auth">
      <aside className="gp-auth-intro">
        <Link href="/" className="gp-auth-brand"><PulseMark /> GridPulse AI</Link>
        <div>
          <p className="gp-eyebrow">YOUR PERSONAL ENERGY WORKSPACE</p>
          <h2>Make your home&apos;s energy work for you.</h2>
          <p>Plan around power cuts, understand your electricity bills and make better use of your solar and battery.</p>
          <div className="gp-auth-features"><span>01 · Plan your energy</span><span>02 · Prepare for outages</span><span>03 · Ask about electricity and solar</span></div>
        </div>
        <small>Planning estimates, not live equipment telemetry.</small>
      </aside>
      <main className="gp-auth-main" id="content" tabIndex={-1}>
        <Link href="/" className="gp-mobile-brand"><PulseMark /> GridPulse AI</Link>
        {children}
      </main>
    </div>
  );
}
