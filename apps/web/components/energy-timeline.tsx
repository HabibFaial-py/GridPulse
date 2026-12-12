"use client";

import { useId, useState, type CSSProperties } from "react";
import { endOf, energy, meaningful, power, timeOf } from "../lib/energy-view";
import type { FlowPlan } from "./energy-flow";

export function EnergyTimeline({
  plan,
  demand,
  peakSlots,
  startSlot = 0,
}: {
  plan: FlowPlan;
  demand: number[];
  peakSlots: number[];
  startSlot?: number;
}) {
  const id = useId();
  const [selected, setSelected] = useState(0);
  const index = Math.min(selected, plan.intervals.length - 1);
  const row = plan.intervals[index];
  const dayMax = Math.max(
    1,
    ...demand.map((kw, i) => kw + plan.intervals[i].appliance_kw),
  );
  const solarMax = Math.max(
    1,
    ...plan.intervals.map((slot) => slot.solar_available_kw),
  );
  const tracks = [
    {
      name: "Solar output",
      tone: "--peak",
      values: plan.intervals.map((slot) => slot.solar_available_kw / solarMax),
    },
    {
      name: "Home demand",
      tone: "--ink",
      values: plan.intervals.map(
        (slot, i) => (demand[i] + slot.appliance_kw) / dayMax,
      ),
    },
    {
      name: "Peak tariff",
      tone: "--peak",
      values: plan.intervals.map((_, i) =>
        Number(peakSlots.includes(startSlot + i)),
      ),
    },
    {
      name: "Grid outage",
      tone: "--outage",
      values: plan.intervals.map((slot) => Number(!slot.grid_available)),
    },
    {
      name: "Grid import",
      tone: "--grid",
      values: plan.intervals.map((slot) =>
        Number(meaningful(slot.grid_import_kw)),
      ),
    },
    {
      name: "Battery charge",
      tone: "--green",
      values: plan.intervals.map((slot) =>
        Number(meaningful(slot.battery_charge_kw)),
      ),
    },
    {
      name: "Battery use",
      tone: "--grid",
      values: plan.intervals.map((slot) =>
        Number(meaningful(slot.battery_discharge_kw)),
      ),
    },
    {
      name: "Appliances",
      tone: "--green",
      values: plan.intervals.map((slot) =>
        Number(meaningful(slot.appliance_kw)),
      ),
    },
  ];
  return (
    <section className="timeline card">
      <h2>Plan by the half hour</h2>
      <div className="timeline-grid" aria-hidden="true">
        {tracks.map((track) => (
          <div className="contents" key={track.name}>
            <span className="timeline-label">{track.name}</span>
            <div
              className="timeline-rail"
              style={{ "--track": "var(" + track.tone + ")" } as CSSProperties}
            >
              {track.values.map((value, i) => (
                <i
                  key={i}
                  className={
                    (i === index ? "selected " : "") +
                    (meaningful(value) ? "active" : "")
                  }
                  style={{ height: Math.max(12, value * 100) + "%" }}
                />
              ))}
            </div>
          </div>
        ))}
      </div>
      <div className="timeline-axis" aria-hidden="true">
        {[0, 0.25, 0.5, 0.75].map((fraction) => (
          <span key={fraction}>
            {timeOf(
              plan.intervals[Math.floor(fraction * plan.intervals.length)]
                .start,
            )}
          </span>
        ))}
        <span>{endOf(plan.intervals.at(-1)!.start)}</span>
      </div>
      <label htmlFor={id}>Inspect a half-hour in Karachi time</label>
      <input
        id={id}
        type="range"
        min={0}
        max={plan.intervals.length - 1}
        value={index}
        aria-valuetext={timeOf(row.start) + " Karachi time"}
        onChange={(event) => setSelected(+event.target.value)}
      />
      <div className="timeline-inspector">
        <strong>
          {timeOf(row.start)}–{endOf(row.start)}
        </strong>{" "}
        · {row.grid_available ? "Grid available" : "Grid offline"} ·{" "}
        {peakSlots.includes(startSlot + index)
          ? "Peak tariff"
          : "Standard tariff"}
        <p>
          Solar {power(row.solar_available_kw)} · Home{" "}
          {power(demand[index] + row.appliance_kw)} · Grid imports{" "}
          {power(row.grid_import_kw)}
        </p>
        <p>
          Battery starts at {energy(plan.battery_energy_kwh[index])} · Charging{" "}
          {power(row.battery_charge_kw)} · Discharging{" "}
          {power(row.battery_discharge_kw)} · Flexible appliances{" "}
          {power(row.appliance_kw)}
        </p>
      </div>
    </section>
  );
}
