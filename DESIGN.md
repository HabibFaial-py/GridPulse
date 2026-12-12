---
name: GridPulse AI
description: A household energy planning application for Karachi.
colors:
  carbon: "#17211E"
  canvas: "#F6F7F3"
  energy: "#C4ED65"
  solar: "#E4AE58"
  grid: "#628CA7"
  battery: "#A6CC61"
  outage: "#A43B32"
---

# Design system

Carbon text on a warm neutral canvas carries the reading load. One dark
surface is reserved for inspecting energy flow or battery backup where
the bright energy and series colors can carry meaning. The pulse wordmark
is a signal line with marked endpoints. Manrope is locally hosted under
the SIL Open Font License. Use tabular numerals and compact labels for
quantities, times and ranges.

## Layout

Desktop planning uses a compact left navigation rail and an uninterrupted
main column. Mobile navigation keeps Today, Energy Plan and Outages visible
and exposes other destinations via More. Today leads with recommendations and the interval
diagram. Plain ruled rows display a checklist or comparison. Use full-border
surfaces for forms, important states and interacting with charts.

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
