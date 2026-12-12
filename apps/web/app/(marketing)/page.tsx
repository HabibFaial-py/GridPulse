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
          <h1>More from your solar. Less worry about outages.</h1>
          <p>
            Know when to run appliances, how much charge to save, and what your
            battery might cover when the power goes out.
          </p>
          <div className="link-row">
            <Link className="primary-action" href="/onboarding">
              Make my energy plan <EnergyIcon name="arrow" />
            </Link>
            <Link className="secondary-action" href="/outage">
              Check my backup
            </Link>
          </div>
          <p className="market-metadata">
            Start as a guest. Built around Karachi weather and household
            routines.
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

      <section className="market-benefits">
        <h2>Make the next energy decision with a plan.</h2>
        <div className="benefit-list">
          <article>
            <EnergyIcon name="sun" />
            <div>
              <h3>Use the sunny hours</h3>
              <p>
                Find a window to run the washer or pump around your estimated
                rooftop generation.
              </p>
            </div>
          </article>
          <article>
            <EnergyIcon name="battery" />
            <div>
              <h3>Keep power for what matters</h3>
              <p>
                See what your fridge, lights and fans might draw from the
                battery during a cut.
              </p>
            </div>
          </article>
          <article>
            <EnergyIcon name="plan" />
            <div>
              <h3>Adjust when the day changes</h3>
              <p>
                Tell GridPulse your starting charge or a new outage time and
                recalculate the remaining plan.
              </p>
            </div>
          </article>
        </div>
      </section>

      <section className="market-outage" id="backup-example">
        <div>
          <h2>Start with the appliances you need.</h2>
          <p>
            When the grid drops, a few extra appliances can make a big
            difference. Try switching the TV on in this example.
          </p>
          <p>
            Backup gives you a quick estimate. If you want to account for
            changing sunlight, you can also run a weather-based plan.
          </p>
        </div>
        <LandingDemo />
      </section>

      <section className="market-walkthrough" id="how-it-works">
        <div className="walkthrough-intro">
          <h2>From your rooftop to a daily plan.</h2>
          <p>See the full workflow with a modeled Karachi home.</p>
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
            <h3>Pick up a practical plan</h3>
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

      <section className="market-close">
        <div>
          <h2>Plan for your home.</h2>
          <p>Start with the equipment you already have.</p>
        </div>
        <Link className="primary-action" href="/onboarding">
          Get started <EnergyIcon name="arrow" />
        </Link>
      </section>
    </div>
  );
}
