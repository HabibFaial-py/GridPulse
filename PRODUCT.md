# GridPulse AI

<!-- impeccable:product-schema 1 -->

## Platform

web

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

The public site explains the product and offers a backup example before anyone
starts a plan. New users can set up a home as guests. Signed-in users open
their saved home or start setup when they have none.

Home leads with what to do next and what backup may cover. Backup gives an
immediate estimate and an optional forecast-based plan. My Plan exposes the
schedule and modeled flows. My Home holds the household’s equipment and
assumptions. Scenarios, risk and history remain available in More.

## Accessibility and language

Use action labels, explicit units, readable text and a keyboard-operable
interval selector. Redundant decorative labels take space from instructions.
Navigation and controls must remain usable on a narrow phone. Use the same
terms for calculations and states across the public and signed-in surfaces.
