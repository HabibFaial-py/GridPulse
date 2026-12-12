# Reproducible evaluation plan

Milestone 0 verifies model invariants, deterministic data generation and application behavior. It establishes no performance, savings, reliability or forecasting results.

1. Version the scenarios, configuration, tariff provenance, dependency locks and any seeds. Record solver settings, transition conventions and hardware for runtime measurement.
2. Build a suite with daylight, low solar, constrained batteries, grid outages and infeasible appliance requests. Document synthetic and measured scenarios in each result.
3. Compare dispatch with grid-following, self-consumption and time-of-use heuristics under identical inputs, appliance service, battery limits and terminal energy policies.
4. Independently recompute interval feasibility, battery energy and cost. Report feasibility, solver termination and gap, costs, energy flows, curtailment and essential energy unserved. Treat unserved loads explicitly in price comparisons.
5. For forecasts on authentic measured data, use chronological splits and compare persistence, pvlib and any residual model with the same forecast issue time. Report MAE and bias by horizon and relevant operating conditions.
6. For later outage simulation, record the assumed probability model and sample count, compare common draws across strategies and report uncertainty. Describe limitations of extrapolating beyond the validation data.
