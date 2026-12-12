---
name: GridPulse AI
description: A household energy planning application for Karachi.
colors:
  carbon: "#17211E"
  canvas: "#F4F7F2"
  energy: "#C4ED65"
  solar: "#E4AE58"
  grid: "#628CA7"
  battery: "#A6CC61"
  outage: "#A43B32"
---

# Design system

Carbon text and a pale green-gray canvas carry the reading load. The energy accent
marks the primary action and dark surfaces frame the interactive backup result
and the branded account layout. The pulse wordmark depicts a signal line with
marked endpoints. Manrope is locally hosted under the SIL Open Font License.
Use tabular numerals for times, costs and battery levels.

## Layout

The marketing layout uses original rooftop imagery generated for GridPulse,
an editable backup example, ruled walkthroughs and a separate footer. Account
pages share a focused form layout with brand context on wider screens.

The app uses its own rail on desktop and bottom navigation on phones. Home,
Backup, My Plan and My Home stay visible, with scenarios and account destinations
in More. Plain ruled rows surface the next action, and plan evidence opens on
demand. Keep text and controls visible in loading, outage and empty states.

## Energy graphics

The solar, grid and battery links in the interval diagram are directed and
activate only when that energy flow is present in the calculated dispatch.
The figure uses an interval selector with visible start and end times and
reads every value in text. Solar availability differs from solar used.
Labels accompany color. Outage timelines use red and the word outage.
Display percentages for known battery capacity and kWh for stored energy.
Always identify modeled figures and the solar source.

## Controls and feedback

Primary actions use the energy accent. Secondary actions use a neutral
border and text links are underlined. Provide visible keyboard focus.
Keep current results on screen during recalculation and show the plan date.
Show user-confirmed activity, weather availability and solver errors explicitly.
Offer quick household setup with detailed configuration as a separate path.

## Product context

[Product brief](PRODUCT.md)
