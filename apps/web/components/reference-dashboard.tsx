"use client";

import { useEffect, useState } from "react";
import { fetchReferenceHousehold, type ReferenceHousehold } from "../lib/reference-api";
import { ProfileChart } from "./profile-chart";
import { DispatchPlanner } from "./dispatch-planner";

type RequestState =
  | { status: "loading" }
  | { status: "error" }
  | { status: "empty" }
  | { status: "ready"; reference: ReferenceHousehold };

export function ReferenceDashboard() {
  const [state, setState] = useState<RequestState>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    const controller = new AbortController();
    fetchReferenceHousehold(controller.signal).then(
      (reference) => {
        if (!controller.signal.aborted) {
          setState(reference ? { status: "ready", reference } : { status: "empty" });
        }
      },
      () => {
        if (!controller.signal.aborted) setState({ status: "error" });
      },
    );
    return () => controller.abort();
  }, [attempt]);

  function retry() {
    setState({ status: "loading" });
    setAttempt((previous) => previous + 1);
  }

  return (
    <section className="dashboard" aria-labelledby="dashboard-title">
      <p className="eyebrow"><span className="status-dot" /> Synthetic data</p>
      <h1 id="dashboard-title">Reference household</h1>
      {state.status === "loading" && <p className="card notice" role="status">Loading reference profile…</p>}
      {state.status === "error" && (
        <div className="card notice">
          <p role="alert">The reference profile could not be loaded.</p>
          <button className="primary-action" onClick={retry}>Try again</button>
        </div>
      )}
      {state.status === "empty" && (
        <div className="card notice">
          <p role="status">No reference profile is available.</p>
          <button className="primary-action" onClick={retry}>Check again</button>
        </div>
      )}
      {state.status === "ready" && <HouseholdProfile reference={state.reference} />}
    </section>
  );
}

export function HouseholdProfile({ reference }: { reference: ReferenceHousehold }) {
  const { battery, solar, household, intervals } = reference;
  const localTime = new Intl.DateTimeFormat("en-GB", {
    timeZone: household.timezone, hour: "2-digit", minute: "2-digit", hourCycle: "h23",
  });
  const date = new Intl.DateTimeFormat("en-GB", { dateStyle: "long", timeZone: "UTC" });
  const points = intervals.map((entry) => ({
    time: localTime.format(new Date(entry.start)),
    solar: entry.solar_generation_kw,
    demand: entry.essential_demand_kw + entry.other_fixed_demand_kw,
  }));
  const metrics = [
    { label: "Solar array", value: solar.rated_dc_kw, unit: "kW DC" },
    { label: "Battery capacity", value: battery.capacity_kwh, unit: "kWh" },
    { label: "Initial state of charge", value: Number((battery.initial_soc * 100).toFixed(1)), unit: "%" },
    { label: "Inverter capacity", value: solar.inverter_ac_kw, unit: "kW AC" },
  ];

  return (
    <>
      <p className="profile-meta">
        {household.location.city}, {household.location.country_code} · {date.format(new Date(reference.profile_date))}
        {" · "}{intervals.length} half-hour intervals
      </p>
      <dl className="metric-grid">
        {metrics.map(({ label, value, unit }) => (
          <div className="card metric" key={label}>
            <dt>{label}</dt>
            <dd>{value} <span>{unit}</span></dd>
          </div>
        ))}
      </dl>
      <div className="chart-grid">
        <ProfileChart title="Solar generation" description="Average AC power per half-hour."
          color="var(--chart-solar, #9b5d14)" series="solar" points={points} />
        <ProfileChart title="Household demand" description="Essential and other fixed loads per half-hour."
          color="var(--chart-demand, #13735e)" series="demand" points={points} />
      </div>
      <p className="profile-note">Times are shown in Asia/Karachi. The profile and tariffs are illustrative.</p>
      <DispatchPlanner reference={reference} />
    </>
  );
}
