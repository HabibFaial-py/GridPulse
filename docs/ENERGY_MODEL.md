# Energy model

## Remaining-day dispatch

A replan runs the same MILP from the next full half-hour in Karachi to midnight.
Its battery initial condition is the user's reported estimate for that boundary.
The response includes only remaining intervals and their battery boundaries.
The earlier portion of the current interval is outside the forecast. A grid
override affects only its specified future window, clipped at midnight.

Completed or skipped flexible loads are omitted. A reported running appliance
continues from the boundary for its entered remaining runtime. Any other
appliance run must fit its window in the remaining intervals. The default
ending charge continues to use the household's midnight assumption. Lowering
the ending target for a replan leaves the physical battery floor in force.
Replans report deterministic results. The saved full-day Monte Carlo outcomes
apply to the saved plan's assumptions.

The Outage Planner's immediate estimate uses constant AC load and solar
input. Battery AC energy equals usable stored energy times discharge
efficiency. Maximum AC power is constrained by the battery discharge limit
and inverter capacity remaining after serving load with solar. The weather-aware
estimate uses the actual solver and reports unmet demand in the affected intervals.

## Weather-based solar and estimated load

The physical model uses the provider's plane-of-array irradiance for the panel tilt
and orientation. Open-Meteo azimuth equals pvlib compass azimuth minus 180 degrees.
An hourly radiation value ending at 13:00 supplies the intervals starting at 12:00
and 12:30. Within each daylight hour, weights proportional to minute-sampled positive
solar elevation distribute irradiance while conserving its hourly integral. Fully
dark intervals produce zero. Temperature, cloud and wind use midpoint interpolation.
Faiman estimates cell temperature. PVWatts uses a −0.0037/°C power coefficient,
DC nameplate, 15% pre-inverter losses, 96% nominal conversion and AC clipping.
Cloud effects are already present in the irradiance. The synthetic option reuses the
reference curve on the selected local day. A scenario multiplier scales AC availability
before a final inverter cap. [Open-Meteo](https://open-meteo.com/en/docs) and [pvlib](https://pvlib-python.readthedocs.io/).

Small, medium and high presets scale reference device powers by 0.55, 1 and 1.8.
User-entered powers replace each preset value. Continuous essential loads and a
duty-cycle refrigerator form essential demand. Lighting, fans and AC follow fixed
daytime, evening and warm-hour schedules. Day/night multipliers apply to discretionary
fixed demand. Flexible appliances enter only through scheduled runs.

## Outage simulation and interpretation

Each day independently has the configured probability of an unexpected outage.
An affected day gets one plus Poisson(0.5) starts, uniformly sampled over 48 slots.
Durations are geometric in half-hours with the supplied mean. Overlaps merge and
scheduled outages always persist. Solar and demand use independent mean-one lognormal
multipliers, with stationary AR(1) log errors at lag-one correlation 0.8. Uncertainty
inputs are coefficients of variation. Solar respects the inverter cap. These are
illustrative distributions without feeder calibration.

Replay uses the planned run times and battery flows, current stored energy and current
realizations. Essential demand has first priority, followed by scheduled full-power
appliances and other fixed demand. An interrupted appliance fails its cycle and misses
the remaining scheduled slots. The baseline schedules appliances in high-solar windows,
uses PV locally, stores excess and protects a reserve when connected. It considers the
known forecast and scheduled outages when budgeting energy for the terminal target.
Both strategies can release reserves during shortages. Realized terminal charge can
differ from the day-ahead target. Every replay interval checks AC balance, shared
capacity, exclusive directions and physical battery limits.

| Metric | Definition |
| --- | --- |
| Essential reliability | Fraction of scenarios with daily unserved essential energy ≤ 0.000001 kWh. Its Wilson 95% interval describes finite sampling under the chosen model. |
| Reserve shortfall | Any interval-end stored energy below the preferred reserve by more than 0.000001 kWh. |
| Minimum SoC event | Any boundary, including midnight, at the physical minimum within 0.000001 kWh. |
| Expected energy and cost | Arithmetic scenario means. Total unserved energy includes missed appliance demand. Variable cost is imports less export credit, without fixed charges or penalties. |
| P10/P50/P90 | Empirical daily cost percentiles or pointwise boundary SoC percentiles. A trajectory band summarizes the ensemble at each time. |
| Battery utilization and peak imports | Total AC charge plus discharge energy and imported kWh during peak-price slots. Terminal charge is stored kWh at boundary 48. |
| Strategy cost difference | Baseline cost less optimized cost. Deterministic differences use the unperturbed planning day. Stochastic differences use paired draws. Service and terminal-energy differences are flagged. |

The reserve search evaluates the current preference and physical minimum, midpoint and
maximum. Among sampled policies meeting the reliability target it selects lowest expected
grid cost, breaking ties by mean minimum SoC and proximity to the current setting.
When none meet the target it first maximizes sampled reliability. Candidate selection
and comparison use the same draws. The recommendation is conditional on the tested
policies, illustrative model and seed.

| Quantity | Convention |
| --- | --- |
| Power | Interval average in kW. Solar array nameplate is DC and modeled generation is AC. |
| Energy | kWh. Multiply interval power in kW by interval duration in hours. A half-hour is 0.5 h. |
| State of charge and efficiency | Fractions between 0 and 1. Convert SoC to stored energy by multiplying by battery capacity. |
| Timestamp | Aware interval start. The reference day uses 48 consecutive 30-minute intervals in Asia/Karachi. |
| Appliance windows | Integer minutes since local midnight, start inclusive and end exclusive. The end may be 1440. One continuous runtime must fit a window. |
| Tariff | Price in the configured currency per kWh. An absent scenario export tariff maps to zero interval export compensation. |
| Orientation | Azimuth degrees clockwise from north and tilt degrees from horizontal. |

## Reference day

June 15, 2025 uses a 6 kW DC array, 5 kW AC inverter, 15% effective loss and 10 kWh battery. The initial SoC is 60%, the allowed range is 20–100% and each illustrative battery efficiency is 95%. A clipped sinusoidal curve sampled at interval midpoints produces daytime solar and zero solar outside 06:00–19:00. Essential demand varies above a 0.25 kW base. Smooth morning, afternoon and evening peaks generate other fixed demand. Grid availability is a synthetic schedule; the fixed demand chart excludes flexible appliances and does not reflect served load.

## SmartScan inputs

For a user-confirmed whole-home bill, SmartScan scales billed kWh by 30
divided by elapsed billing days. PRECON uses that number through the existing
30-day demand input and projects a representative population shape. Grid
imports for solar or net-metered homes are insufficient to estimate total
demand. Confirmed panel wattage and quantity give nominal DC capacity. Battery
volts and ampere-hours can give nominal energy per unit, independent of usable
energy. SmartScan keeps the optimizer’s existing constraints and tariff assumptions.

## Copilot scenarios

The fictional Karachi example uses the planner's 6 kWp solar, 5 kW inverter,
10 kWh battery, PRECON population profile and two flexible loads. The washer
needs one hour between 09:00 and 16:00. The pump needs half an hour between
11:00 and 15:00. The window comparison explicitly substitutes 06:00–12:00 and
18:00–24:00 for the first appliance. Cloud sensitivity scales the base solar
profile to 45%. It is a hypothetical stress test, independent of cloud observations.

Backup defaults to tomorrow at 19:00 for four hours and an assumed 60% charge
at outage onset, clipped to physical limits. It excludes flexible cycles and
the normal nonessential profile. Added ACs and fans draw constant illustrative
loads of 1.4 and 0.075 kW each. The replay isolates the outage and joins the
next day's forecast when needed. Runtime counts uninterrupted complete
half-hours before the first shortfall, capped at the outage duration. Unmet
kWh covers the whole window. A separate 100-draw simulation uses the same
seed and perturbation process per option. Its success measure requires all
modeled loads to be served. It differs from daily essential-load reliability.
Replanning requires a newly reported charge for the next boundary.

## Day-ahead dispatch

For interval duration `Δt` in hours, AC-side charge and discharge powers `P_charge` and `P_discharge`, and fractional efficiencies, the stored battery energy update is

```text
E_next = E_now + η_charge × P_charge × Δt − P_discharge × Δt / η_discharge
```

The AC balance equates available PV, grid imports and discharge to served fixed demand, flexible appliance power, charge, exports and curtailment. The model partitions PV into direct consumption, charging, direct export and curtailment. A grid outage sets imports and exports to zero.

The simplified hybrid inverter uses one conservative AC-equivalent throughput limit on the sum of utilized PV, battery discharge and grid charging. A unit of PV sent to storage counts once. Utility pass-through to household loads bypasses the inverter and counts toward the grid connection limit. Battery and grid mode binaries enforce exclusive directions. Export comes from the day's PV. Grid charging and export each require explicit enablement.

Stored energy stays inside the physical SoC bounds at all 49 boundaries. The final SoC floor defaults to the initial SoC. The preferred reserve applies at each interval end, with shortfall measured in kWh. A reserve above attainable energy incurs a penalty. A hard terminal target above attainable energy produces an infeasible result.

Each appliance selects one half-hour-aligned start with its entire uninterrupted runtime inside a single allowed window. Runtime must be an exact multiple of 30 minutes. The model assumes these runs are required, including on days with limited supply.

The solver first minimizes essential unserved energy, then other fixed unserved energy, then net grid cost plus operating preferences while preserving both service optima to numerical tolerance. The illustrative final objective charges 2 currency units per kWh-hour of reserve shortfall, 0.02 per kWh of battery throughput and 0.001 per kWh curtailed. These modeling weights influence dispatch. The displayed net grid cost includes only import charges less export compensation. All prices assume a simple interval energy tariff.

SciPy passes the sparse MILPs to HiGHS. The phases share a 15-second solve budget and request a zero relative optimality gap. The engine checks bounds, integrality and constraint residuals within an absolute numerical tolerance of 1e-6 before returning a plan. [SciPy MILP](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.milp.html).

## Historical dispatch and investment

The V2.4 historical simulation reuses the AC dispatch constraints and carries
stored energy between consecutive days. Historical input and financial
assumptions are documented in [Historical simulation and solar investment](HISTORICAL_INVESTMENT.md).
