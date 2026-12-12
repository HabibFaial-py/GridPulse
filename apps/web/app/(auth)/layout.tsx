import Image from "next/image";
import Link from "next/link";
import type { ReactNode } from "react";
import { PulseMark } from "../../components/energy-icon";

export default function AuthLayout({ children }: { children: ReactNode }) {
  return (
    <div className="auth-shell">
      <div className="auth-side">
        <header className="auth-header">
          <Link href="/" className="brand consumer-brand">
            <PulseMark />
            GridPulse
          </Link>
        </header>
        <main id="content" tabIndex={-1} className="auth-main">
          {children}
        </main>
      </div>
      <aside className="auth-story" aria-label="About GridPulse">
        <div className="auth-story-image">
          <Image
            src="/images/karachi-rooftop.webp"
            alt="Illustration of rooftop solar on a Karachi home"
            fill
            sizes="(min-width: 861px) 47vw, 1px"
          />
        </div>
        <p>Make a plan for the power you have.</p>
        <small>
          Plan appliance use and check your backup before an outage.
        </small>
      </aside>
    </div>
  );
}
