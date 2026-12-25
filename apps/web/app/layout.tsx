import type { Metadata } from "next";
import type { ReactNode } from "react";
import "./globals.css";
import "./consumer.css";
import "./smartscan.css";
import "./account-workspace.css";
import "./experience.css";
import "./theme.css";
import { ThemeProvider } from "../components/theme";

export const metadata: Metadata = {
  title: { default: "GridPulse AI", template: "%s · GridPulse AI" },
  description:
    "Plan around solar, battery backup and power cuts with GridPulse.",
};

export default function RootLayout({ children }: { children: ReactNode }) {
  return (
    <html lang="en" suppressHydrationWarning>
      <head>
        {/* Resolve the device preference before the first paint. */}
        <script dangerouslySetInnerHTML={{ __html: `
          (() => {
            let choice;
            try { choice = localStorage.getItem("gridpulse.theme"); } catch {}
            document.documentElement.dataset.appearance = choice === "dark" || choice === "light" ? choice : "system";
            const dark = choice === "dark" || (choice !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
            document.documentElement.dataset.theme = dark ? "dark" : "light";
          })();
        ` }} />
      </head>
      <body>
        <a
          href="#content"
          className="sr-only focus:not-sr-only focus:fixed focus:top-3 focus:left-3 focus:z-50 focus:rounded focus:bg-white focus:p-3"
        >
          Skip to content
        </a>
        <ThemeProvider>{children}</ThemeProvider>
      </body>
    </html>
  );
}
