# GridPulse AI

<!-- impeccable:product-schema 1 -->

## Platform

Responsive web planning application and public reference experiences.

## Users

Pakistani households with solar and batteries are the primary audience. The first
scheduling region is Karachi. Design for a household member on a phone who may
need an immediate answer during a power outage. System owners and people
considering equipment upgrades need more detailed controls and comparisons.

## Purpose

Help someone decide what to run today, when to run it, how long essential
appliances might stay powered, and how the plan changes when their input
changes. Give the strongest practical recommendation first with its time and
reason. Keep the schedule and scientific evidence available for inspection.

## Product boundaries

- Use weather-based physical solar estimates, modeled demand, dispatch and
  conditional outage simulations. Label provenance, local date and stale data.
- Ask users for charge when they need a plan based on current conditions.
  Full-day initial charge refers to midnight. A replan uses the reported
  estimate at the next half-hour.
- Show completed appliances only when the user confirms completion. The app
  receives no hardware telemetry. Actions are advisory.
- Keep account data private. Guests can plan, explore public results, and save
  household preferences and up to eight complete analyses on the device.
- Keep the reference household simulated and separate from account data.
  Tariff and outage defaults are illustrative.
- Compare scenarios with their time, assumptions, service level and charge.
  A daily estimate supports that day's decision.

## Interaction priorities

Today shows the next action and the modeled energy flow. Energy Plan exposes
intervals and equipment schedules. Outage Planner begins with an arithmetic
estimate users can adjust immediately, then offers a forecast-based plan.
What-If Lab compares scenarios on demand. My Home progressively exposes
configuration. History preserves the context of saved estimates.

## Accessibility and language

Use action labels, explicit units, readable text and a keyboard-operable
interval selector. Redundant decorative labels take space from instructions.
Navigation and controls must remain usable on a narrow phone. Use the same
terms for calculations and states across the public and signed-in surfaces.
