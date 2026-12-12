import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";
import "./globals.css";

export const metadata: Metadata = {
  title: { default: "GridPulse AI", template: "%s · GridPulse AI" },
  description: "Explore solar forecasts, household dispatch and modeled outage risk for Karachi, Pakistan.",
};

export default function RootLayout({ children }: Readonly<{ children: ReactNode }>) {
  return (
    <html lang="en">
      <body>
        <a href="#content" className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-10 focus:rounded focus:bg-white focus:p-3">
          Skip to content
        </a>
        <header className="site-header">
          <div className="shell header-inner">
            <Link href="/" className="brand">
              <span className="brand-mark" aria-hidden="true"><i /></span>
              GridPulse <span>AI</span>
            </Link>
            <nav aria-label="Public navigation">
              <Link href="/twin">Digital Twin</Link>
              <Link href="/calculator">Calculator</Link>
              <Link href="/dashboard">Workspace</Link>
              <Link href="/account">Account</Link>
            </nav>
          </div>
        </header>
        <main className="shell" id="content" tabIndex={-1}>{children}</main>
        <footer className="site-footer">
          <div className="shell">GridPulse AI <span>·</span> Household energy planning</div>
        </footer>
      </body>
    </html>
  );
}
