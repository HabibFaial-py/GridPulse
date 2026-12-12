# Roadmap

## P0 · Foundation and dispatch

- Deliver the validated synthetic reference household, public dashboard, lockfiles and CI.
- Implemented the dispatch input and result schemas, half-hour energy balance, battery dynamics, grid availability and appliance scheduling using SciPy MILP with HiGHS.
- Add feasible reference policies, solver status handling and independently checked results on documented synthetic scenarios. Define the terminal battery policy and service priority before comparing costs.

## P1 · Data, evaluation and public deployment

- Validate tariff provenance and ingest weather inputs through an Open-Meteo adapter, subject to deployment terms. Model AC generation using pvlib and document weather and PV assumptions.
- Build reproducible evaluation and NumPy-based outage scenario analysis with explicit uncertainty.
- Publish a Karachi Digital Twin based on simulated data with clear assumptions. Evaluate operational limits on Vercel and Render.
- Add Supabase authentication, tenant-isolated configuration storage and reviewed migrations.

## P2 · Personalization and scheduled delivery

- Evaluate optional residual correction using authentic, licensed and time-aligned measured PV production.
- Calibrate household demand models and uncertainty against consented data.
- Run daily advisory recommendations and optionally deliver them through Brevo with verified email consent, retry and deduplication.
