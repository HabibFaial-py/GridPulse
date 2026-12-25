# Architecture decisions

- Use a PostgreSQL queue and an externally triggered bounded worker. Job leases and
  idempotency keys survive instance restarts.
- Filter elapsed recommendations while labeling daily totals and the midnight
  charge assumption. The solver retains its verified day-ahead horizon.
- Persist a daily analysis before delivery. Retry definite transient failures and
  record ambiguous sends for review. Separate hourly Twin publication from public reads.

| Decision | Rationale |
| --- | --- |
| Modular monolith for energy logic | Domain validation and future dispatch share one model and deployment boundary. |
| App-local dependency lockfiles | uv and npm can reproduce their respective dependency graphs and run independently in CI. |
| Strict Pydantic domain models and a Zod wire contract | The API owns physical validation. Browser validation protects charting and metrics from incompatible responses. |
| Synthetic reference day generated from code | Fixed formulas and parameters produce a reviewable fixture without personal telemetry, service calls or random state. |
| Explicit local time and units | Aware timestamps and named unit suffixes preserve meaning across browser, API and future solver boundaries. |
| Direct browser access with explicit CORS | The demo reads public data from the configured backend origin without a web proxy or server credentials. |
| SciPy MILP with HiGHS for P0 dispatch | Appliance selection and operating constraints can combine discrete decisions with continuous energy flows in one problem. |
| Advisory product boundary | Scheduling results inform the household. Hardware actuation is outside the project scope. |
| Bounded weather cache | Coalesce identical date, location and orientation requests. Keep 32 recent entries, normally fresh for 30 minutes. Explicit refresh respects a one-minute cooldown. On provider failure, use matching data under six hours old and expose its age. An optional single-process snapshot restores validated forecasts and provider cooldowns across restarts on reusable storage. [Deployment](DEPLOYMENT.md#open-meteo-forecasts). |
| Paired Monte Carlo replay | Generate one seeded set of realized conditions. A causal AC dispatch simulator evaluates every strategy on those same conditions. At most four reserve policies require day-ahead optimization. |
| Reference baseline | Session 02 supplied a MILP planner. Session 03 adds a self-consumption baseline with solar-aware appliance scheduling and a day-ahead terminal-energy allowance. Both strategies use identical hardware and permissions. |
| Separate forecast and risk actions | A weather refresh can return a physical profile without running the solver. CPU analysis runs off the event loop with two concurrent computations per API process. |
| Account authorization | Next.js validates Supabase SSR sessions on the server. FastAPI verifies the token through Supabase Auth and forwards the verified caller's token to PostgREST so RLS remains active. |
| Saved forecast provenance | Each account run stores the installation snapshot, timestamp, forecast metadata, solver output and scenario aggregates. Guest storage retains eight compact runs. What-if edits operate on a copy. |
| Public Digital Twin | One curated installation supplies public data. Refreshes coalesce per process. An optional server-only key can publish computed results to a separate public table. |

See the [SciPy MILP reference](https://docs.scipy.org/doc/scipy/reference/generated/scipy.optimize.milp.html).
