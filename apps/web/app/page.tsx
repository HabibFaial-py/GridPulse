import Link from "next/link";

export default function Home() {
  return (
    <section className="hero">
      <div>
        <p className="eyebrow">Karachi, Pakistan</p>
        <h1>Plan your home around solar and outages</h1>
        <p className="lede">
          Turn tomorrow’s solar forecast into a household plan. See when to charge your battery,
          run appliances and draw from the grid, and what happens when the power goes out.
        </p>
        <div className="link-row">
          <Link className="primary-action" href="/onboarding">Start household analysis</Link>
          <Link className="secondary-action" href="/twin">Explore the Karachi Digital Twin</Link>
        </div>
      </div>
      <div className="hero-art" aria-hidden="true">
        <div className="sun" />
        <div className="panels"><i /><i /><i /></div>
        <div className="horizon" />
      </div>
      <section className="landing-method">
        <h2>From forecast to daily plan</h2>
        <div className="landing-steps">
          <article><h3>Configure your household</h3><p>Set your solar panels, battery, appliances and electricity prices. Presets help you start with estimates.</p></article>
          <article><h3>Build a day-ahead schedule</h3><p>Use Karachi weather and estimated household demand to calculate charging periods and appliance runtimes.</p></article>
          <article><h3>Compare outage scenarios</h3><p>See how changes to battery reserve, demand and outage assumptions affect essential loads and cost.</p></article>
        </div>
        <p className="profile-note">GridPulse provides advisory schedules, modeled solar generation and conditional risk estimates based on weather and household assumptions.</p>
        <p className="link-row"><Link href="/reference">Open the reference analysis workbench</Link></p>
      </section>
    </section>
  );
}
