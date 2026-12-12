"use client";

import Link from "next/link";
import { useState } from "react";
import { Numbers } from "./household-fields";

export function Calculator() {
  const [v, setV] = useState({
    watts: 1000,
    hours: 3,
    price: 35,
    capacity: 10,
    start: 60,
    floor: 20,
    eff: 95,
    load: 300,
  });
  const fields = (key: keyof typeof v, title: string, max: number, min = 0) => (
    <Numbers
      title={title}
      value={v[key]}
      max={max}
      min={min}
      set={(value) => {
        if (Number.isFinite(value) && value >= min && value <= max)
          setV((current) => ({ ...current, [key]: value }));
      }}
    />
  );
  const energy = (v.watts * v.hours) / 1000;
  const usable =
    (((v.capacity * Math.max(0, v.start - v.floor)) / 100) * v.eff) / 100;
  return (
    <section className="dashboard product">
      <h1>Electricity and battery calculator</h1>
      <p className="profile-meta">
        Estimate simple operating costs and backup duration using your own
        values.
      </p>
      <div className="chart-grid">
        <section className="card chart-card fields">
          <h2>Electricity cost</h2>
          {fields("watts", "Appliance power (W)", 100000)}
          {fields("hours", "Hours per day", 24)}
          {fields("price", "Variable tariff (PKR/kWh)", 1000)}
          <dl className="review">
            <div>
              <dt>Daily energy</dt>
              <dd>{energy.toFixed(2)} kWh</dd>
            </div>
            <div>
              <dt>Daily cost</dt>
              <dd>{(energy * v.price).toFixed(2)} PKR</dd>
            </div>
            <div>
              <dt>Monthly cost · 30 days</dt>
              <dd>{(energy * v.price * 30).toFixed(2)} PKR</dd>
            </div>
          </dl>
          <p className="profile-note">
            Uses a single energy price and constant daily runtime. Fixed
            charges, taxes and tariff tiers are excluded.
          </p>
        </section>
        <section className="card chart-card fields">
          <h2>Battery backup</h2>
          {fields("capacity", "Rated battery energy (kWh)", 250)}
          {fields("start", "Starting charge (%)", 100)}
          {fields("floor", "Minimum charge (%)", 100)}
          {fields("eff", "Discharge efficiency (%)", 100, 1)}
          {fields("load", "Essential load (W)", 100000)}
          {v.start < v.floor ? (
            <p role="alert">Starting charge is below the specified minimum.</p>
          ) : (
            <dl className="review">
              <div>
                <dt>Estimated usable AC energy</dt>
                <dd>{usable.toFixed(2)} kWh</dd>
              </div>
              <div>
                <dt>Estimated backup</dt>
                <dd>
                  {v.load
                    ? (usable / (v.load / 1000)).toFixed(2) + " hours"
                    : "Set a positive load to estimate runtime"}
                </dd>
              </div>
            </dl>
          )}
          <p className="profile-note">
            Assumes constant load and efficiency. Real battery and inverter
            limits can reduce runtime.
          </p>
        </section>
      </div>
      <p className="link-row">
        <Link className="primary-action" href="/onboarding">
          Configure a household
        </Link>
      </p>
    </section>
  );
}
