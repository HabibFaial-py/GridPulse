"use client";

import Link from "next/link";
import { planDate } from "../lib/energy-view";
import { useTwin } from "../lib/use-twin";
import { EnergyFlow } from "./energy-flow";

export function LandingDemo() {
  const { data, busy, error } = useTwin();
  if (!data)
    return (
      <div className="landing-demo-state">
        <h2>Explore a Karachi home’s energy flow</h2>
        <p role={error ? "alert" : "status"}>
          {busy ? "Calculating the public reference plan…" : error}
        </p>
        <Link className="secondary-action" href="/twin">
          Open the reference home
        </Link>
      </div>
    );
  const { analysis } = data;
  const demand = analysis.forecast.essential_kw.map(
    (kw, i) => kw + analysis.forecast.fixed_kw[i],
  );
  return (
    <div>
      <EnergyFlow
        key={data.generated_at}
        title="A Karachi home’s energy flow"
        plan={analysis.plan}
        capacity={data.system?.battery_kwh ?? null}
        demand={demand}
      />
      <p className="reference-demo-meta">
        {planDate(analysis.forecast.valid_from)} · Simulated household ·{" "}
        {analysis.forecast.status === "synthetic"
          ? "Synthetic solar"
          : data.cache_status === "stale" ||
              analysis.forecast.status === "stale"
            ? "Previously calculated weather-based plan"
            : "Weather-based solar"}
      </p>
    </div>
  );
}
