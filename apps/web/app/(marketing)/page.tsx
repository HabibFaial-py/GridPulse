import Image from "next/image";
import Link from "next/link";
import { EnergyIcon } from "../../components/energy-icon";
import { LandingDemo } from "../../components/landing-demo";

const questions = [
  [
    "Do I need to connect my inverter?",
    "No. Enter your equipment and household estimates yourself. GridPulse uses those details to make plans you can follow or adjust.",
  ],
  [
    "Can I check my backup without making an account?",
    "Yes. Set your battery charge and appliances in Backup to get an estimate right away. Guests can also save a household and recent plans on this device.",
  ],
  [
    "How does GridPulse estimate solar generation?",
    "GridPulse uses local weather forecasts and your solar equipment settings to estimate production. Clouds and site conditions can change actual output.",
  ],
  [
    "What if the power goes out at a different time?",
    "Open your plan and report the new outage window or battery charge. GridPulse can recalculate the rest of the day from the next half-hour.",
  ],
  [
    "How should I read the cost and backup estimates?",
    "Use them to compare options for your household. They depend on the loads, tariff, battery settings and outage assumptions you entered. Actual runtime and bills can vary.",
  ],
];

export default function Home() {
  return (
    <div className="market">
      <section className="market-hero">
        <div className="market-hero-copy">
          <h1>Plan your day around solar and power cuts.</h1>
          <p>
            See when to run your appliances and how long your battery might last
            in an outage.
          </p>
          <div className="link-row">
            <Link className="primary-action" href="/onboarding">
              Make my energy plan <EnergyIcon name="arrow" />
            </Link>
            <Link className="text-action" href="/outage">
              Check my backup
            </Link>
          </div>
          <p className="market-metadata">
            Start as a guest. Plans use Karachi weather.
          </p>
        </div>
        <figure className="market-photo">
          <Image
            src="/images/karachi-rooftop.webp"
            alt="Illustration of rooftop solar on a Karachi home"
            fill
            priority
            sizes="(min-width: 950px) 52vw, 92vw"
          />
        </figure>
      </section>

      <section className="market-outage" id="backup-example">
        <div>
          <h2>See what your battery can cover.</h2>
          <p>Turn on the TV in this example to see how one extra appliance changes backup time.</p>
        </div>
        <LandingDemo />
      </section>

      <section className="market-walkthrough" id="how-it-works">
        <div className="walkthrough-intro">
          <h2>How the daily plan works</h2>
          <p>Try a plan for a modeled Karachi home.</p>
          <Link href="/twin" className="text-action">
            Explore the reference home
          </Link>
        </div>
        <ol>
          <li>
            <h3>Tell us about your home</h3>
            <p>
              Start with panel size, battery capacity and the appliances you
              use. You can edit the assumptions later.
            </p>
          </li>
          <li>
            <h3>Plan around weather and outages</h3>
            <p>
              GridPulse combines the expected sunlight, outage windows and
              electricity prices you enter.
            </p>
          </li>
          <li>
            <h3>Choose what to run and when</h3>
            <p>
              Get timings for appliances, a backup outlook and an estimated
              electricity cost. Compare other scenarios when you need them.
            </p>
          </li>
        </ol>
      </section>

      <section className="market-faq" id="questions">
        <h2>Frequently asked questions</h2>
        <div>
          {questions.map(([question, answer]) => (
            <details key={question}>
              <summary>{question}</summary>
              <p>{answer}</p>
            </details>
          ))}
        </div>
      </section>

    </div>
  );
}
