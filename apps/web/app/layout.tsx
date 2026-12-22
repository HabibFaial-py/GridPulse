import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./consumer.css";
import "./smartscan.css";
import "./account-workspace.css";
import "./experience.css";

export const metadata: Metadata = {
  title: { default: "GridPulse AI", template: "%s · GridPulse AI" },
  description:
    "Plan around solar, battery backup and power cuts with GridPulse.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en">
      <body>
        <a
          href="#content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded focus:bg-white focus:p-3"
        >
          Skip to content
        </a>
        {children}
      </body>
    </html>
  );
}
