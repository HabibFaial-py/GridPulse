import Link from "next/link";
import { PulseMark, EnergyIcon } from "../../components/energy-icon";
import { LandingDemo } from "../../components/landing-demo";
import { ThemeToggle } from "../../components/theme";
import { redirect } from "next/navigation";
import { afterSignIn, supabaseServer } from "../../lib/supabase-server";

export default async function Home() {
  const client = await supabaseServer();
  const destination = client ? await afterSignIn(client) : "/login";
  if (destination !== "/login") redirect(destination);
  return (
    <main id="content" className="front">
      <section className="rooftop">
        <header>
          <span className="gp-brand"><PulseMark /> GridPulse AI</span>
          <div className="entry-actions">
            <ThemeToggle />
            <Link href="/login">Sign in <EnergyIcon name="arrow" /></Link>
          </div>
        </header>
        <div>
          <h1>Home energy,<br />made <em>simple.</em></h1>
          <p>Plan around power cuts, make the most of rooftop solar and understand your electricity bill in Pakistan.</p>
          <Link className="primary-action" href="/register">Get started <EnergyIcon name="arrow" /></Link>
        </div>
        <a href="#example">Try a backup estimate <EnergyIcon name="arrow" /></a>
      </section>
      <section id="example" className="front-section">
        <div>
          <h2>How long would the essentials stay on?</h2>
          <p>Switch on the TV to see how one appliance changes backup time in a sample home.</p>
        </div>
        <LandingDemo />
      </section>
      <section className="front-section">
        <h2>Start with what you have.</h2>
        <div>
          <p>Scan a bill on your device or ask the Energy Guide a question in English, Urdu or Roman Urdu.</p>
          <p>Have solar panels and a battery? Add your equipment to see suggested times for the washing machine or water pump.</p>
          <Link href="/register" className="primary-action">Create my account <EnergyIcon name="arrow" /></Link>
        </div>
      </section>
    </main>
  );
}
