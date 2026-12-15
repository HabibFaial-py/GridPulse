"use client";

import { useState } from "react";
import {
  pkr,
  type Candidate,
  type Investment,
  type Scenario,
} from "../lib/investment";

const decimal = new Intl.NumberFormat("en-PK", { maximumFractionDigits: 1 });
export const pct = (value: number | null | undefined) =>
  value == null ? "—" : decimal.format(value * 100) + "%";
const kwh = (value: number) => decimal.format(value) + " kWh";
const hours = (value: number | null) =>
  value == null ? "No modeled outage" : decimal.format(value) + " h";
const payback = (value: number | null) =>
  value == null ? "No payback" : decimal.format(value) + " yr";
const cases = ["conservative", "central", "favorable"] as const;
const benefits: Record<string, string> = {
  lowest_upfront: "Lowest upfront cost",
  lowest_lifetime: "Lowest lifetime cost",
  strongest_backup: "Strongest backup",
  balanced: "Balanced",
};
const limitation =
  "Indicative household planning assessment. Costs exclude taxes and bill adjustments. Export compensation and outages are assumptions. Equipment fit requires an installer’s assessment.";

function ScenarioTable({ candidate }: { candidate: Candidate }) {
  return (
    <table className="investment-table">
      <caption>Sensitivity comparison for {candidate.label}</caption>
      <thead>
        <tr>
          <th scope="col">Case</th>
          <th scope="col">Year-one savings</th>
          <th scope="col">Simple payback</th>
          <th scope="col">Lifetime cost</th>
          <th scope="col">Backup</th>
        </tr>
      </thead>
      <tbody>
        {cases.map((name) => {
          const run = candidate.scenarios[name];
          if (!run) return null;
          return (
            <tr key={name}>
              <th scope="row" className="investment-case">
                {name}
              </th>
              <td data-label="Year-one savings">
                {pkr(run.financial.annual_savings_pkr)}
              </td>
              <td data-label="Simple payback">
                {payback(run.financial.simple_payback_years)}
              </td>
              <td data-label="Lifetime cost">
                {pkr(run.financial.total_ownership_cost_pkr)}
              </td>
              <td data-label="Backup">
                {hours(run.energy.minimum_event_backup_hours)} ·{" "}
                {pct(run.energy.essential_coverage)} served
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function Alternatives({ result }: { result: Investment }) {
  return (
    <table className="investment-table">
      <caption>Configurations compared</caption>
      <thead>
        <tr>
          <th scope="col">Configuration</th>
          <th scope="col">Upfront cost</th>
          <th scope="col">Year-one grid energy</th>
          <th scope="col">Essential outage energy served</th>
          <th scope="col">Lifetime cost</th>
        </tr>
      </thead>
      <tbody>
        {result.candidates.map((candidate) => {
          const central = candidate.scenarios.central;
          return (
            <tr key={candidate.label}>
              <th scope="row">
                {candidate.label}
                <small>
                  {candidate.equipment.solar_kw} kWp solar ·{" "}
                  {candidate.equipment.battery_kwh} kWh battery ·{" "}
                  {candidate.equipment.inverter_kw} kW AC
                </small>
                {candidate.shortfalls.map((item) => (
                  <small key={item}>{item}</small>
                ))}
              </th>
              <td data-label="Upfront cost">{pkr(candidate.capital_pkr)}</td>
              <td data-label="Year-one grid energy">
                {central ? pkr(central.energy.net_grid_cost) : "—"}
              </td>
              <td data-label="Essential outage energy served">
                {pct(central?.energy.essential_coverage)}
              </td>
              <td data-label="Lifetime cost">
                {central
                  ? pkr(central.financial.total_ownership_cost_pkr)
                  : "—"}
              </td>
            </tr>
          );
        })}
      </tbody>
    </table>
  );
}

function CashFlow({ item }: { item: Scenario }) {
  return (
    <table className="investment-table">
      <caption>Annual projected cost and cumulative savings</caption>
      <thead>
        <tr>
          <th scope="col">Year</th>
          <th scope="col">Configuration cost</th>
          <th scope="col">Cumulative cash flow vs reference</th>
        </tr>
      </thead>
      <tbody>
        {item.financial.cumulative_cash_flow_pkr.map((value, index) => (
          <tr key={index}>
            <th scope="row">Year {index}</th>
            <td data-label="Configuration cost">
              {pkr(item.financial.annual_cost_pkr[index])}
            </td>
            <td data-label="Cumulative cash flow">{pkr(value)}</td>
          </tr>
        ))}
      </tbody>
    </table>
  );
}

function NominalAssumptions({ result }: { result: Investment }) {
  const a = result.assumptions;
  const f = a.finance;
  return (
    <>
      <ul>
        <li>
          {result.experiment}. {result.demand}
          {a.load.monthly_kwh
            ? " · " + kwh(a.load.monthly_kwh) + " per 30 days."
            : "."}
        </li>
        <li>
          {pkr(a.budget_pkr)} budget · {a.essential_kw} kW essential load ·{" "}
          {a.backup_hours} h uninterrupted backup target ·{" "}
          {pct(a.min_essential_coverage)} minimum essential outage coverage.
        </li>
        <li>
          {a.outage_slots / 2} h outages on {a.outage_days_per_week} days per
          week, starting at half-hour slot {a.outage_start_slot} Karachi time.
          Grid limit {a.grid_limit_kw} kW. Grid charging{" "}
          {a.allow_grid_charging ? "allowed" : "off"}.
        </li>
        <li>
          Imports {pkr(a.tariff.off_peak_price)}/kWh
          {a.tariff.mode === "time_of_use"
            ? " off-peak, " +
              pkr(a.tariff.peak_price) +
              "/kWh in peak slots " +
              a.tariff.peak_slots.join(", ")
            : " flat"}
          . Exports {pkr(a.tariff.export_price)}/kWh.
        </li>
        <li>
          {f.years}-year horizon · {pct(f.discount)} nominal discount · annual
          escalation {pct(f.grid_escalation)} imports,{" "}
          {pct(f.export_escalation)} exports and {pct(f.cost_escalation)}{" "}
          maintenance/replacements · annual load growth {pct(f.demand_growth)}.
        </li>
        <li>
          Year-one maintenance {pkr(f.maintenance_pkr)} and monthly fixed grid
          charges {pkr(f.fixed_grid_monthly_pkr)}. Inverter replacement{" "}
          {pkr(f.inverter_replacement_pkr)} every {f.inverter_life} years.
          Battery replacement {pkr(f.battery_replacement_per_kwh)}/nominal kWh.
          Residual value {pct(f.residual_fraction)} of upfront cost.
        </li>
        <li>
          Annual PV fade {pct(f.pv_degradation)}. Battery starts at{" "}
          {pct(f.existing_battery_health)} health for retained equipment, fades{" "}
          {pct(f.calendar_fade)} annually plus {pct(f.cycle_fade_per_1000)} per
          1,000 equivalent cycles, and is replaced at{" "}
          {pct(f.replacement_threshold)} health.
        </li>
        {a.load.appliances?.map((appliance) => (
          <li key={appliance.name}>
            {appliance.name}: {appliance.power_kw} kW for {appliance.slots / 2}{" "}
            h per cycle.
          </li>
        ))}
      </ul>
      <p>
        {result.weather
          ? "Open-Meteo ERA5, Karachi. Archive retrieved " +
            result.weather.retrieved_at.slice(0, 10) +
            ". Radiation is weather reanalysis. PV output is modeled."
          : "Illustrative daylight curve. This analysis uses synthetic weather."}
      </p>
      <p>
        Rule-based dispatch on 12 days in four weighted blocks. Each block
        starts at minimum battery charge. Results do not include the value of
        remaining charge. Backup is the shortest uninterrupted period of full
        essential service from the start of any sampled outage.
      </p>
      <p>
        In the 2024 reference experiment, the 12-day rule-based estimate was
        15.8% higher in grid expenditure and 6.8% lower in solar generation than
        the full-year simulation. Errors will vary by system and year.
      </p>
      <ul>
        {result.periods.map((period) => (
          <li key={period.label}>
            {period.label} · {period.start} to {period.end} · weight{" "}
            {decimal.format(period.weight)} per simulated day.
          </li>
        ))}
      </ul>
    </>
  );
}

function Report({
  result,
  selected,
  origin,
  summary,
}: {
  result: Investment;
  selected: Candidate;
  origin: string;
  summary: string;
}) {
  const entry = selected.scenarios.central;
  return (
    <article className="investment-report">
      <header>
        <p>GridPulse AI</p>
        <h1>Solar investment feasibility</h1>
        <p>
          {result.generated_at.slice(0, 10)} · {result.model} · Karachi,
          Pakistan
        </p>
      </header>
      <p>{limitation}</p>
      <h2>Summary</h2>
      <p>{summary}</p>
      <p>
        Report configuration: <strong>{selected.label}</strong>. {origin}
      </p>
      <h2>Household and financial assumptions</h2>
      <NominalAssumptions result={result} />
      <Alternatives result={result} />
      <h2>Seasonal production and sensitivity</h2>
      {entry && (
        <ul>
          {entry.seasonal.map((season) => (
            <li key={season.label}>
              {season.label} · {kwh(season.solar_kwh * season.weight)} PV
              generation (weighted)
            </li>
          ))}
        </ul>
      )}
      <ScenarioTable candidate={selected} />
      <ul>
        {(["conservative", "favorable"] as const).map((name) => {
          const assumptions = result.assumptions[name];
          return (
            <li key={name} className="investment-case">
              {name}: import {pct(assumptions.grid)}, export{" "}
              {pct(assumptions.export)}, solar {pct(assumptions.solar)}, capital{" "}
              {pct(assumptions.capital)} and replacement price{" "}
              {pct(assumptions.replacement)} of central. Annual demand growth
              adjusts by {pct(assumptions.growth_delta)} points. Outages change
              by {assumptions.outage_slots_delta / 2} h and{" "}
              {assumptions.outage_days_delta} days per week.
            </li>
          );
        })}
      </ul>
      {entry && (
        <>
          <p>
            Discounted payback{" "}
            {payback(entry.financial.discounted_payback_years)} · NPV{" "}
            {pkr(entry.financial.net_present_value_pkr)} · IRR{" "}
            {pct(entry.financial.irr)} · modeled battery replacement years{" "}
            {entry.financial.battery_replacement_years.join(", ") || "none"}.
          </p>
          <CashFlow item={entry} />
        </>
      )}
      <h2>Data and limitations</h2>
      <p>
        Weather attribution: Open-Meteo and Copernicus ERA5 (where selected),
        open-meteo.com/en/docs/historical-weather-api. Demand estimator: LUMS
        PRECON, CC0 as listed by Open Data Pakistan. Grid expenditure excludes
        variable bill adjustments and taxes. Tested scenarios are sensitivity
        cases rather than probabilities.
      </p>
    </article>
  );
}

export function InvestmentResults({
  result,
  detailed,
  origin,
  onDetail,
  onBack,
  onReviewQuotes,
}: {
  result: Investment;
  detailed: boolean;
  origin: string;
  onDetail: () => void;
  onBack: () => void;
  onReviewQuotes: () => void;
}) {
  const recommended = result.candidates.find(
    (candidate) => candidate.label === result.selections.recommended,
  );
  const awaitingReview = result.candidates.some(
    ({ reference, equipment, shortfalls }) =>
      !reference && equipment.installer_reviewed === false && shortfalls.length === 1,
  );
  const unranked = awaitingReview
    ? "Equipment compatibility needs installer review"
    : "No tested configuration qualified for ranking";
  const [label, setLabel] = useState("");
  const [scenario, setScenario] = useState<(typeof cases)[number]>("central");
  const selected =
    result.candidates.find((candidate) => candidate.label === label) ??
    recommended ??
    result.candidates[0];
  const projection = selected.scenarios[scenario];
  if (detailed)
    return (
      <>
        <div className="investment-detail investment-panel">
          <div className="investment-fields">
            <label>
              Configuration
              <select
                value={selected.label}
                onChange={(e) => setLabel(e.target.value)}
              >
                {result.candidates.map((candidate) => (
                  <option key={candidate.label}>{candidate.label}</option>
                ))}
              </select>
            </label>
            <label>
              Sensitivity case
              <select
                value={scenario}
                onChange={(e) => setScenario(e.target.value as typeof scenario)}
              >
                {cases.map((name) => (
                  <option key={name} value={name}>
                    {name[0].toUpperCase() + name.slice(1)}
                  </option>
                ))}
              </select>
            </label>
          </div>
          {projection ? (
            <>
              <div className="investment-metrics">
                <div>
                  <span>Discounted lifetime cost</span>
                  <strong>
                    {pkr(projection.financial.total_ownership_cost_pkr)}
                  </strong>
                </div>
                <div>
                  <span>Essential outage service</span>
                  <strong>{pct(projection.energy.essential_coverage)}</strong>
                </div>
                <div>
                  <span>Shortest backup</span>
                  <strong>
                    {hours(projection.energy.minimum_event_backup_hours)}
                  </strong>
                </div>
              </div>
              <h3>Seasonal solar generation</h3>
              <div className="investment-bars">
                {projection.seasonal.map((item) => (
                  <div key={item.label}>
                    <label>
                      {item.label}{" "}
                      <strong>{kwh(item.solar_kwh * item.weight)}</strong>
                      <meter
                        value={item.solar_kwh * item.weight}
                        max={Math.max(
                          1,
                          ...projection.seasonal.map(
                            (season) => season.solar_kwh * season.weight,
                          ),
                        )}
                      />
                    </label>
                  </div>
                ))}
              </div>
              <p className="profile-note">
                {kwh(projection.energy.battery_throughput_kwh)} annual AC
                battery throughput · {pct(projection.energy.self_consumption)}{" "}
                PV self-consumption ·{" "}
                {kwh(projection.energy.unmet_essential_kwh)} essential energy
                unserved.
              </p>
              <details>
                <summary>Cash flow and financial metrics</summary>
                <p>
                  NPV {pkr(projection.financial.net_present_value_pkr)} ·
                  discounted payback{" "}
                  {payback(projection.financial.discounted_payback_years)} · IRR{" "}
                  {pct(projection.financial.irr)}.
                </p>
                <p>
                  Year-one equivalent full cycles{" "}
                  {decimal.format(
                    projection.financial.year_one_equivalent_full_cycles,
                  )}{" "}
                  · modeled battery replacement years{" "}
                  {projection.financial.battery_replacement_years.join(", ") ||
                    "none"}
                  .
                </p>
                <div className="investment-scroll">
                  <CashFlow item={projection} />
                </div>
              </details>
            </>
          ) : (
            <p>This quote has no simulation for the selected case.</p>
          )}
          <div className="investment-scroll">
            <ScenarioTable candidate={selected} />
          </div>
          <p className="profile-note">
            Backup stops at the end of each modeled outage. Compare the service
            percentage when outage lengths differ across cases.
          </p>
          <details>
            <summary>Data and assumptions</summary>
            <NominalAssumptions result={result} />
          </details>
          <p className="profile-note">{limitation}</p>
          <div className="link-row">
            <button type="button" className="secondary-action" onClick={onBack}>
              Back to configurations
            </button>
            <button
              type="button"
              className="primary-action"
              onClick={() => window.print()}
            >
              Print or save PDF
            </button>
          </div>
        </div>
        <Report
          result={result}
          selected={selected}
          origin={origin}
          summary={recommended ? `Suggested from the configurations tested: ${recommended.label}.` : `${unranked}.`}
        />
      </>
    );
  const central = recommended?.scenarios.central;
  return (
    <section className="investment-panel investment-comparison">
      {recommended && central ? (
        <div className="investment-recommendation">
          <h3>{recommended.label}</h3>
          <p>
            Recommended for your budget and backup target ·{" "}
            {recommended.equipment.solar_kw} kWp solar ·{" "}
            {recommended.usable_battery_kwh.toFixed(1)} kWh usable battery.
          </p>
          <div className="investment-metrics">
            <div>
              <span>Estimated upfront cost</span>
              <strong>{pkr(recommended.capital_pkr)}</strong>
            </div>
            <div>
              <span>Year-one savings</span>
              <strong>{pkr(central.financial.annual_savings_pkr)}</strong>
            </div>
            <div>
              <span>Shortest modeled backup</span>
              <strong>
                {hours(central.energy.minimum_event_backup_hours)}
              </strong>
            </div>
          </div>
          <p>Estimated simple payback <strong>{payback(central.financial.simple_payback_years)}</strong></p>
          <div className="link-row">
            <button type="button" className="primary-action" onClick={onDetail}>View trade-offs and report</button>
          </div>
        </div>
      ) : (
        <div className="investment-alert">
          <h3>{unranked}</h3>
          <p>
            {awaitingReview
              ? "Some quotes meet the modeled technical and budget requirements. Review their compatibility before rerunning the comparison."
              : "Review the budget, backup and equipment shortfalls in the rows below before changing your inputs."}
          </p>
          <div className="link-row">
            <button type="button" className="primary-action" onClick={onReviewQuotes}>
              Review quotes and requirements
            </button>
            <button type="button" className="text-action" onClick={onDetail}>View trade-offs and report</button>
          </div>
        </div>
      )}
      <div className="investment-scroll">
        <Alternatives result={result} />
      </div>
      {result.pareto.length > 0 && (
        <details>
          <summary>Cost and reliability trade-offs</summary>
          <dl>
            {Object.entries(benefits).map(([key, title]) => (
              <div key={key}>
                <dt>{title}</dt>
                <dd>{result.selections[key]}</dd>
              </div>
            ))}
          </dl>
          <p>
            Configurations on the tested Pareto frontier:{" "}
            {result.pareto.join(", ")}.
          </p>
        </details>
      )}
      <p className="profile-note">
        {origin} {limitation}
      </p>
    </section>
  );
}
