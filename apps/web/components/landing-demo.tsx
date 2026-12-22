"use client";

import Link from "next/link";
import { useState } from "react";
import { formatRuntime } from "../lib/energy-view";

export function LandingDemo() {
  const [television, setTelevision] = useState(false);
  const usableKwh = 6 * (0.7 - 0.2) * 0.95;
  const loadWatts = television ? 450 : 300;
  const runtime = usableKwh / (loadWatts / 1000);
  return (
    <div className="market-example">
      <div className="market-example-top">
        <p>Example backup estimate</p>
        <strong aria-live="polite">About {formatRuntime(runtime)}</strong>
      </div>
      <div
        className="market-example-controls"
        role="group"
        aria-label="Example appliances"
      >
        <button
          type="button"
          aria-pressed={!television}
          onClick={() => setTelevision(false)}
        >
          Essentials
        </button>
        <button
          type="button"
          aria-pressed={television}
          onClick={() => setTelevision(true)}
        >
          Essentials + TV
        </button>
      </div>
      <p>
        {television
          ? "Adding a 150 W TV reduces the estimate."
          : "The fridge, fans, lights and router draw about 300 W in this example."}
      </p>
      <p className="market-example-note">
        Illustration using a 6 kWh battery at 70%, a 20% minimum, 95% discharge
        efficiency and zero solar.
      </p>
      <Link href="/register" className="text-action">
        Sign up to check my backup
      </Link>
    </div>
  );
}
