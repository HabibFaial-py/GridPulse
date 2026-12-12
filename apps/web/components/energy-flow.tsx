"use client";

import { useId, useState, type CSSProperties } from "react";
import type { Analysis } from "../lib/analysis-api";
import {
  endOf,
  energy,
  meaningful,
  percent,
  power,
  timeOf,
} from "../lib/energy-view";
import { EnergyIcon, type EnergyIconName } from "./energy-icon";

type FlowRow = Analysis["plan"]["intervals"][number];
export type FlowPlan = Pick<
  Analysis["plan"],
  "intervals" | "battery_energy_kwh"
>;

export function EnergyFlow({
  plan,
  capacity,
  demand,
  start,
  title = "Household energy flow",
  onSlot,
}: {
  plan: FlowPlan;
  capacity: number | null;
  demand: number[];
  start?: number;
  title?: string;
  onSlot?: (slot: number) => void;
}) {
  const rangeId = useId();
  const markerId = useId();
  const peak = plan.intervals.reduce(
    (best, row, i, rows) =>
      row.solar_available_kw > rows[best].solar_available_kw ? i : best,
    0,
  );
  const [position, setPosition] = useState(start ?? peak);
  const index = Math.min(position, plan.intervals.length - 1);
  const row = plan.intervals[index];
  const stored = plan.battery_energy_kwh[index];
  const solarUsed =
    row.solar_to_load_kw + row.solar_to_battery_kw + row.grid_export_kw;
  const load = demand[index] + row.appliance_kw;
  const unmet = row.unserved_essential_kw + row.unserved_nonessential_kw;
  const served = Math.max(0, load - unmet);
  const nodes: {
    name: string;
    kind: EnergyIconName;
    value: string;
    detail: string;
  }[] = [
    {
      name: "Solar",
      kind: "sun",
      value: power(solarUsed),
      detail: power(row.solar_available_kw) + " available",
    },
    {
      name: "Home",
      kind: "home",
      value: power(served),
      detail: meaningful(unmet) ? power(unmet) + " unmet" : "Demand served",
    },
    {
      name: "Grid",
      kind: "grid",
      value: power(Math.max(row.grid_import_kw, row.grid_export_kw)),
      detail: !row.grid_available
        ? "Modeled outage"
        : meaningful(row.grid_export_kw)
          ? "Exporting"
          : meaningful(row.grid_import_kw)
            ? "Importing"
            : "Available",
    },
    {
      name: "Battery",
      kind: "battery",
      value: capacity ? percent(stored / capacity) : energy(stored),
      detail: batteryLabel(row),
    },
  ];
  const lines = [
    { color: "solar", value: solarUsed, d: "M158 52H183Q200 52 200 68V83" },
    { color: "demand", value: served, d: "M200 85V68Q200 52 217 52H238" },
    {
      color: "grid",
      value: row.grid_import_kw + row.grid_export_kw,
      d: meaningful(row.grid_export_kw)
        ? "M200 95V112Q200 128 183 128H162"
        : "M158 128H183Q200 128 200 112V97",
    },
    {
      color: "battery",
      value: row.battery_charge_kw + row.battery_discharge_kw,
      d: meaningful(row.battery_discharge_kw)
        ? "M242 128H217Q200 128 200 112V97"
        : "M200 95V112Q200 128 217 128H238",
    },
  ];
  function select(slot: number) {
    setPosition(slot);
    onSlot?.(slot);
  }

  return (
    <section className="flow-panel" aria-label={title}>
      <header className="flow-heading">
        <div>
          <h2>{title}</h2>
          <p>Modeled power at the selected time</p>
        </div>
        <span>
          {timeOf(row.start)}–{endOf(row.start)}
        </span>
      </header>
      <div className="flow-diagram">
        <svg
          className="flow-paths"
          viewBox="0 0 400 180"
          preserveAspectRatio="none"
          aria-hidden="true"
        >
          <defs>
            <marker
              id={markerId}
              viewBox="0 0 8 8"
              refX="6"
              refY="4"
              markerWidth="4"
              markerHeight="4"
              orient="auto"
            >
              <path d="m0 0 8 4-8 4 2-4z" fill="context-stroke" />
            </marker>
          </defs>
          {lines.map((line) => (
            <path
              key={line.color}
              className={meaningful(line.value) ? "flow-active" : "flow-idle"}
              style={
                { "--flow-tone": "var(--" + line.color + ")" } as CSSProperties
              }
              d={line.d}
              fill="none"
              markerEnd={
                meaningful(line.value) ? "url(#" + markerId + ")" : undefined
              }
            />
          ))}
          <circle cx="200" cy="90" r="5" className="flow-junction" />
        </svg>
        {nodes.map((node) => (
          <div key={node.kind} className={"flow-node flow-" + node.kind}>
            <div>
              <EnergyIcon name={node.kind} />
              <span>{node.name}</span>
            </div>
            <strong>{node.value}</strong>
            <small>{node.detail}</small>
          </div>
        ))}
      </div>
      <div className="flow-time">
        <label htmlFor={rangeId}>
          Inspect time <span>Karachi</span>
        </label>
        <div className="flow-solar-bars" aria-hidden="true">
          {plan.intervals.map((interval, i) => (
            <i
              key={interval.start}
              className={i === index ? "selected" : ""}
              style={{
                height:
                  Math.max(
                    8,
                    (100 * interval.solar_available_kw) /
                      Math.max(1, plan.intervals[peak].solar_available_kw),
                  ) + "%",
              }}
            />
          ))}
        </div>
        <input
          id={rangeId}
          type="range"
          min={0}
          max={plan.intervals.length - 1}
          value={index}
          aria-valuetext={timeOf(row.start) + " Karachi time"}
          onChange={(e) => select(+e.target.value)}
        />
        <div className="flow-scale">
          <span>{timeOf(plan.intervals[0].start)}</span>
          <span>{energy(stored)} stored at start</span>
          <span>{endOf(plan.intervals.at(-1)!.start)}</span>
        </div>
      </div>
    </section>
  );
}

function batteryLabel(row: FlowRow) {
  if (meaningful(row.battery_charge_kw))
    return "Charging " + power(row.battery_charge_kw);
  if (meaningful(row.battery_discharge_kw))
    return "Supplying " + power(row.battery_discharge_kw);
  return "Holding charge";
}
