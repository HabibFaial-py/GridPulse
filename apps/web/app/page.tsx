import Link from "next/link";
import { EnergyIcon } from "../components/energy-icon";
import { LandingDemo } from "../components/landing-demo";

export default function Home() {
  return (
    <div className="landing">
      <section className="landing-opening">
        <div>
          <h1>Know when to use energy.</h1>
          <p className="lede">
            Choose when to run appliances and how much battery to keep for
            outages. GridPulse builds a household plan from Karachi’s weather,
            your equipment and your electricity prices.
          </p>
          <div className="link-row">
            <Link className="primary-action" href="/onboarding">
              Create my energy plan <EnergyIcon name="arrow" />
            </Link>
            <Link className="text-action" href="/twin">
              Explore a reference household
            </Link>
          </div>
          <p className="profile-note">
            Start with your solar capacity, battery size and a few appliance
            estimates. No account needed.
          </p>
        </div>
        <LandingDemo />
      </section>
      <div className="landing-workflows">
        <Link href="/onboarding">
          <h2>
            <EnergyIcon name="plan" /> Plan the day
          </h2>
          <p>
            Find appliance windows, see when the battery should charge, and
            review estimated grid costs.
          </p>
        </Link>
        <Link href="/outage">
          <h2>
            <EnergyIcon name="battery" /> Check your backup
          </h2>
          <p>
            See how the appliances you need and the charge you have affect your
            estimated runtime.
          </p>
        </Link>
        <Link href="/what-if">
          <h2>
            <EnergyIcon name="sliders" /> Try a different setup
          </h2>
          <p>
            Compare a bigger battery, less sun or a longer outage before making
            a change.
          </p>
        </Link>
      </div>
      <p className="profile-note">
        GridPulse provides advisory plans based on forecasts and household
        assumptions. Equipment operation stays in your hands.
      </p>
    </div>
  );
}
