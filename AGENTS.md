# GridPulse AI repository instructions

- Read the current milestone in `docs/STATUS.md` and consult `docs/ROADMAP.md` before expanding scope. Update status with completed work, commands and actual results. Record changes to architectural assumptions in the relevant persistent documentation.
- Keep FastAPI a modular monolith. Domain models own physical units and invariants. Feature modules own algorithms. Routes handle transport, and external services enter through integration or repository boundaries.
- Build and test with Python 3.12 using the service-local uv environment and lockfile. Use npm lockfile installs for the web app and `npm.cmd` in Windows PowerShell. Keep lockfile changes with dependency changes.
- Use kW for interval-average power, kWh for energy and fractions for efficiencies and state of charge. Use timezone-aware timestamps and Asia/Karachi local schedules. Update the energy model when assumptions change.
- Label simulated datasets and mark unverified tariffs explicitly. Record source, licensing, retrieval date, transforms and version for measured inputs. Use real paired measurements for residual-model evaluation, and split data chronologically.
- Validate input at transport boundaries and maintain consistent API errors. Add targeted regression coverage when changing invariants, model calculations or API payloads. Run relevant lint, tests and build checks before reporting completion.
- Keep secrets, private telemetry and bulk datasets out of Git and browser bundles. Use explicit CORS origins, restrict operational access and record any new credential in the appropriate example file by name only.
- Keep all recommendations advisory. Review assumptions, permissions and use terms before public deployment.
- Keep guest records on the device and account records behind verified Supabase sessions and owner-scoped database access. Never reuse an account token or private household to publish a public Digital Twin result.
- Keep email settings and tests behind verified identities, and the scheduler behind its dedicated secret. Treat uncertain sends as `unknown`. Document evidence for cloud checks in the launch runbook.
