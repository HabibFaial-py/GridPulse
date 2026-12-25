# Project status

## V2.7.2 · Gemini reliability

- Built from main `52e9e22` including PR #7. Approved evaluators can opt into
  reference-only Copilot without private context. A failed turn offers a new
  local calculation. Energy Guide can order reviewed notes for fixed suggestions
  with `GUIDE_GEMINI_ENABLED=true`. Free-text retrieval stays local. Both paths
  require verified identity, exact evaluator membership, opt-in and the existing
  quota reservation before provider I/O. See [Render settings](DEPLOYMENT.md#render-evaluator-configuration).
- The SDK uses a reviewed model, typed function declarations and a constrained
  citation ID schema. Simulated HTTP 400, 429 and 503 responses verified safe
  recovery and single-attempt accounting. Hosted Gemini key acceptance, live
  quotas and staging two-account checks remain unverified.
- In `services/api` on Python 3.12.16, `uv sync --locked --python 3.12 --offline`
  succeeded. `uv run --locked --offline pytest -q tests/test_agent.py
  tests/test_energy_guide.py --tb=short` passed 24 tests with one existing
  Starlette TestClient warning. Ruff check and format check passed on six
  changed Python files. In `apps/web`, `npm.cmd ci --offline --no-audit --no-fund`,
  `npm.cmd run typecheck` and ESLint with `--max-warnings=0` on the four changed
  web files passed. Provider tests used mock HTTP transports.

## V2.7.1 · Weather reliability

- Based on main `8a1f031`. Open-Meteo now honors numeric and HTTP-date retry
  deadlines, pauses across request keys and bounds transient retries with
  exponential backoff and jitter. Exact-key fallback checks age again after
  waiting. The existing forecast API distinguishes live, cached, stale and
  explicitly selected sample solar.
- Optional [single-process forecast snapshots](DEPLOYMENT.md#open-meteo-forecasts)
  preserve retrieval times and provider pauses across restarts with reusable
  storage. The free preview defaults to memory.
- In `services/api`, `uv sync --locked --python 3.12 --offline` installed the
  locked environment with Python 3.12.16. `uv run --locked --offline pytest -q
  tests/test_weather_cache.py tests/test_energy_analysis.py tests/test_replanning.py
  tests/test_api.py::test_offline_analysis_response` passed 21 checks (5.61 s).
  Open-Meteo responses and failures were simulated with HTTPX MockTransport.
  `ruff check` and `ruff format --check` passed on the four touched Python files.
  Hosted restart recovery and live quota behavior remain unverified.

## V2.7 · Consumer experience preview

- Added browser-local Light, Dark and System appearance controls, including chart and form colors. `npm.cmd run build` (30 pages) and `npm.cmd run lint` passed. Chrome verified system changes, manual switching and persistence after reload on the landing and sign-in routes.
- Added the household landing page, welcome goals and city presets, three-step setup, five primary destinations and a saved-plan outlook. Explore includes the simulated Karachi Digital Twin and reference profile. The Guide retrieves reviewed sources independently of personal Copilot.
- New home drafts survive navigation inside the verified workspace only. Refresh or sign-out clears unsaved inputs. Saving a home is independent of planning. Live weather and private AI availability still depend on providers. Sample solar is explicit.
- In `apps/web`, `npm.cmd ci --prefer-offline --no-audit --no-fund`, `npm.cmd run typecheck`, `npm.cmd run lint` and `npm.cmd run build` passed locally (30 pages). The branch targets preview review only.

## V2.6 · Stabilization (functional candidate verified)

Feature freeze continues. See the [V2.6 stabilization evidence and release gates](V26_STABILIZATION.md). The first changes address account proxy request deadlines and cloud failure handling. Both disposable hosted Auth accounts confirmed and logged in; two-way household, bill, analysis, profile, and preference isolation and account cleanup passed. The operator updated the Supabase canonical Site URL and callback allowlist. A fresh disposable confirmation and provider login succeeded; hosted login, welcome landing, authenticated cloud proxy and logout passed HTTP integration. Same-browser recovery now succeeded: the operator reached the password form and welcome page, the previous password and session were rejected, and the disposable account was removed. Fresh registration, confirmation, completed onboarding, dashboard and authenticated V2.6 preview requests passed; the disposable account and associated records were removed. Populated private-plan testing is deferred while private mode is disabled. Production promotion and post-merge smoke verification are the remaining release steps.

S6.6 restored Render production routing after repeated HTML 502 (no-deploy)
responses using a single redeployment of existing main; the live revision,
health, CORS, signed-out account access, reviewed guide retrieval and body cap
then passed. The candidate adds shared frontend request failure handling and
private JSON proxy hardening; in-process rate limit and mocked Gemini/RAG tests
passed (128 API, 62 web including ten mocked Auth and cloud-route tests;
lint, types, production build and both CI jobs passed). S6.7 confirmed
production /health configuration, a live settings deployment and a direct
200 health probe. Cold-start/uptime evidence and email tracking review
remain operational follow-ups; private AI and recurring notifications
remain disabled.

## V2.5 · Energy Guide and major feature freeze

- S5.1 verified hosted login, refresh-token use, redirects, synthetic household and analysis persistence, API bill CRUD, and SmartScan save for Account B. Synthetic fixtures were cleaned up and authenticated browser contexts closed. Account A's hosted provider returned `invalid_credentials`. Bidirectional isolation and inbox verification remain open. See `docs/STABILIZATION.md`.

- S4.2 added API body-read deadlines and privacy headers on Auth callbacks. Browser smoke checks covered guest redirects, CORS, and scheduler rejection. A disposable PostgreSQL fixture passed owner-scoped bill CRUD, shared Copilot quota, plan confirmation and notification preference tests. The prior Linux API image passed a constrained offline smoke test at 181.2 MiB peak RSS. Hosted two-account testing and Brevo sender access remain open. Evidence and priorities are in `docs/STABILIZATION.md`.

- Energy Guide ships with citation-backed retrieval. Two quota-gated plain-generation attempts fell back, including an upstream HTTP 400 with Copilot's output cap. The optional Guide pathway was disabled before quota reservation. See `docs/STABILIZATION.md` for sanitized timings.

- Published a local, read-only SQLite FTS5 index with 28 reviewed notes from
  21 official sources. The 96 KiB index and source manifests are in the Python
  wheel. Raw acquisitions, extracted text and OCR results stay in the ignored
  D: drive cache. Current questions exclude archive records and date-sensitive
  answers abstain after the review window.
- The new `/energy-guide` page supports English, Urdu and Roman Urdu search,
  suggested questions, source links and citations. Real Chrome checks at
  1365 and 390 pixels covered navigation, search, citations, reset, an
  unsupported question, refresh, back/forward and guest authorization.
  Signed-in Gemini access was exercised with a mocked verified account and
  provider. The local Gemini key and evaluator list were absent.
- 22 focused API tests passed with the existing Starlette warning. The tests
  included 12 expected first-citation checks, archival and stale-source
  filtering, authentication, protected provider inputs, quotas and forged
  citations. Web typecheck, ESLint and the production build passed. A 20-request
  local sample recorded 9.37 ms median and 16.27 ms p95, with 144.4 MiB peak
  working set for the shared API process.
- Major feature development is frozen. Source maintenance, hosted verification
  and UX follow-ups are in the [stabilization backlog](ENERGY_GUIDE.md#stabilization-backlog).
- The 13 December S1 Playwright audit used Chrome at 1440 and 390 px against
  the local web app and API. Health checks returned HTTP 200. Browser runs
  covered guest planning, a 48-interval schedule, scenarios, Copilot, SmartScan,
  investment comparison, Guide citations and an email preview. The browser
  retained its previous plan during an injected HTTP 503. The
  [audit report](STABILIZATION.md) records one P1 stale forecast result, six
  P2 findings and the limits on authenticated checks.
- S2 resolved all seven audit findings and protected returning guest households
  from the default setup form. Playwright verified 1440 and 390 px layouts,
  delayed forecast responses, guest routing, and live local scenario and
  investment comparisons. Web typecheck and lint passed, as did 18 Vitest tests
  and six focused API tests on Python 3.12. See the [S2 results](STABILIZATION.md#s2-resolutions--13-december-2026).
- S3 simplified the household planning interface. Playwright verified responsive
  layouts, guest persistence, navigation, live planning and comparisons,
  SmartScan correction and Guide citations. Web typecheck, lint, 18 Vitest tests
  and one production build passed. See the [S3 audit and screenshots](STABILIZATION.md#s3-consumer-interface-refinement--14-december-2026).
- S4.1 verified the hosted Supabase Auth project and dry-ran two pending
  Copilot and SmartScan migrations. The Linux Docker build, non-root package smoke,
  Next.js production build and 32 focused API tests passed. Public-reference
  Copilot and Guide retrieval passed locally. The user approved the two
  production migrations. After Docker storage was relocated, the five-file
  backup on D: passed offline validation. The dry run matched only the approved
  migrations, which were applied. Production history, RLS, RPC grants and
  six existing Auth and household table fingerprints passed verification.
  Recovery steps, authorized test accounts and Gemini configuration are in the
  [S4.1 integration checklist](STABILIZATION.md#s41-cloud-configuration-and-activation--14-december-2026).
- The local API completed an authenticated Gemini reference investigation and
  follow-up. Supabase persisted five attempts and blocked further generation
  under a temporary local cap. Two live Guide attempts fell back to reviewed
  citations. The configured API caps were restored after the check.

## V2.4 · Historical simulation and solar investment

- Added the Solar Investment Planner, Historical Performance, print-to-PDF
  feasibility reports and a public, local-only Copilot benchmark tool. The
  planner uses up to four quotes and an existing-system reference, modeled
  islanded supply, budget and service limits, nominal cash flows, battery
  fade and replacement, and three sensitivity cases. See the
  [methodology](HISTORICAL_INVESTMENT.md).
- Acquired 2024 Karachi ERA5, April–May 2019 ERA5 and June 14–16, 2026 ERA5
  plus three individually initialized ECMWF IFS runs. These caches are
  ignored by Git. The 2024 irradiation check preserved all 8,784 hourly
  GTI values to within 2.3 × 10⁻¹³ Wh/m² after half-hour allocation.
- The local research CLI simulated 366 consecutive days per strategy across
  five strategies in 76.109 s and 143.6 MiB peak RSS. The weighted 12-day
  comparison took 1.875 s and 138.7 MiB. Weighted rule-based expenditure was
  15.82% above the detailed year and PV generation was 6.82% below. Forecast
  replay ran three days using individually archived runs and a conservative
  dissemination allowance. Five measured PRECON days were evaluated in
  a separate constructed scenario.
- The browser's three-quote example took 4.906–8.422 s across two verified
  runs. The API process peaked at 148.5 MiB. The illustrative 5 kWp / 5 kWh option met two hours of
  backup at PKR 900,000 upfront, PKR 125,136 estimated first-year savings,
  and an 8.0-year central simple payback. The 10 kWh quote had higher
  discounted lifetime cost despite greater modeled first-year savings.
  Chrome verified 1365-pixel and 390-pixel layouts, the historical page and
  the [generated PDF](v24-feasibility-example.pdf). A missing archive required
  explicit selection of synthetic weather before continuing.
- Ruff and 109 API tests passed, with one existing Starlette warning.
  Web typecheck, lint, 18 tests and production build passed. A Python wheel
  included the PRECON profile and public benchmark. The archive is optional
  on a hosted runtime, which can still show published benchmarks and use
  explicitly illustrative inputs. Hosted latency and the deferred V2.7
  production configuration were outside this verification.

## V2.3.5 · Activation and stabilization

- Local API enables public-reference AI Copilot with private context disabled.
  Live local HTTP turns completed PRECON demand estimation, MILP dispatch and
  plan proposal in 132 ms and 123 ms. A separate outage follow-up raised
  initial charge to 80% and reduced simulated unmet demand from 5.148 to
  4.198 kWh. Gemini requests and private household
  requests returned 403, and an invalid replan returned 422. The Gemini key
  and evaluator allowlist are missing. Provider availability and hosted quota
  enforcement still need a live evaluation.
- The workspace calls `/energy-copilot` AI Copilot and `/copilot` Daily
  Briefing. Bill review groups optional dates, meter and tariff details,
  charges and printed history. Validation opens the relevant group.
  Chrome at 390 and 1365 pixels verified PDF text and scanned PDF extraction
  across the two sizes. The mobile check corrected a date error, confirmed
  a changed usage value and reloaded the saved guest record.
  The public [LONGi Hi-MO 6 multi-model datasheet](https://static.longi.com/Hi_MO_6_Explorer_LR_5_72_HTH_560_585_M_V03_UT_b3ca936148.pdf#page=2)
  opened in the scanner, but no panel fields were populated. Manual entry
  remains available for this table layout.
- The bill migration applied in disposable PGlite. Owner insert, read, edit
  and delete passed under the authenticated SQL role. A second simulated
  identity could neither read nor change that bill. Hosted Supabase Auth and a
  remote migration dry run remain pending. No staging project or authorized
  staging test accounts were configured.
- Focused API pytest checks passed (11 tests), as did web typecheck, lint,
  SmartScan tests (6) and `npm.cmd run build`. `uv build --wheel` confirmed
  that the 2,333-byte PRECON median estimate ships in the Python package.
  A local `docker build` on the Render Dockerfile stopped when Docker's
  filesystem turned read-only during SciPy extraction.

## V2.3 · SmartScan and electricity bills · 13 December 2026

[SmartScan](SMARTSCAN.md) reads documents with PDF.js 6.5.438 and
Tesseract.js 7.0.0 in the browser and reviews the values before applying
them to the setup draft or saving them to bill history. Guest storage,
account-scoped bill routes, monthly comparisons and the existing PRECON
calibration path are integrated. Energy Copilot links to the tools.

- `uv run --locked pytest -q --tb=short` passed 105 tests with one
  Starlette TestClient deprecation warning. Ruff lint and format checks passed.
- `npm.cmd run typecheck`, `npm.cmd test` (18 tests), `npm.cmd run lint`
  and `npm.cmd run build` passed. The production build finished with a
  local Turbopack cache-write warning due to disk space.
- After moving to `D:\GridPulse-Workspace`, the web and API processes had
  launch commands referencing the new workspace. HTTP checks returned 200
  for `/`, `/dashboard`, `/bills`, `/health` and
  `/api/v1/demo/reference-household`. `POST /api/v1/demo/optimize` returned
  an optimal synthetic plan. Web typecheck, lint and all 18 tests passed
  again, as did all 105 API tests and both Ruff checks.
- Local PGlite applied the bill migration and tested duplicate periods,
  field constraints, editing and deleting records, cross-account isolation,
  foreign household rejection and account deletion cascade.
  Hosted Supabase storage is unverified. No remote migration was applied.
- Seven synthetic fixtures cover a digital PDF, a scanned PDF, a bill image,
  three equipment labels and an unclear image. In the final local Chrome
  run the three bill variants each read 212 kWh and PKR 12,915.50 in about
  0.31, 2.90 and 1.89 seconds respectively. All three equipment categories
  yielded the tested ratings. The unclear fixture stayed unclassified.
  Chrome also read the same synthetic label from JPEG and WebP
  conversions and returned to review when a scan was cancelled.
- Chrome verified guest bill create, edit, reload and delete, a 390-pixel
  layout without horizontal overflow, and no external recognition requests.
  Confirmed settings persisted as 10.24 kWh battery and 6.6 kWp solar.
  A reviewed 300 kWh 30-day input produced a 10 kWh representative
  day and an optimal MILP plan. Evaluation used synthetic files, not
  customer bills. [Desktop review](screenshots/smartscan-desktop-review.png),
  [mobile history](screenshots/smartscan-mobile-history.png) and
  [equipment confirmation](screenshots/smartscan-mobile-equipment.png).

## V2.2 · Energy Copilot · 13 December 2026

Implemented the [nine-tool agent](COPILOT.md) on `v2/demand-intelligence`.
The existing V2.1 work remains in the working tree. The new workspace is
`/energy-copilot`. Daily notifications still use `/copilot`. Both Copilot
activation and private local context default off. No deployment or hosted
database changes were made.

- Python 3.12.16, service-local uv environment. `uv run --locked pytest -q --tb=short`
  passed 104 tests with one Starlette TestClient deprecation warning.
  `ruff check src tests` and `ruff format --check src tests` passed (57 files).
- In `apps/web`, `npm.cmd run typecheck`, `npm.cmd run lint`, `npm.cmd test`
  (12 tests) and `npm.cmd run build` passed. Chrome at 1340 and 390 pixels
  verified scenario selection, reset, a Roman Urdu follow-up and a replan
  excluding a completed washer. [Desktop](screenshots/copilot-desktop.png),
  [comparison](screenshots/copilot-comparison.png), [mobile](screenshots/copilot-mobile.png)
  and [plan review](screenshots/copilot-plan.png).
- Single local samples with synthetic solar took 19 ms for an essentials-only
  outage, 88 ms for demand plus dispatch and proposal, and 126 ms for a
  three-battery comparison. A live Open-Meteo, PRECON and MILP turn for
  Karachi on 14 December took 858 ms. These measurements exclude Gemini.
- A mock provider and the locked Google SDK with intercepted HTTP verified
  tool rounds, signature and call ID preservation, restricted input and no
  retry on 429. No live Gemini requests were made. Local PostgreSQL checks
  covered migration, quotas, RLS and idempotent confirmation. Hosted auth,
  RLS and Gemini eligibility, access and latency still need staging verification.
  See [launch evidence](LAUNCH_RUNBOOK.md).

## V2.1 · Demand estimates

The development branch includes isolated Python training, 31 PRECON homes,
six private Karachi research homes and an opt-in 48-slot demand estimate.
The PRECON median profile achieved lower held-out MAE than the fitted
regressions. See [evaluation and limitations](ML_MODEL_CARD.md).

Local checks passed for the locked training pipeline, repeat export, 97 backend
tests, 12 web tests, lint, TypeScript and the Next.js production build. A
mobile Chrome guest session used a live solar forecast, a 600 kWh monthly
input, two appliances and 500 simulated scenarios. Its 20 kWh plan survived
a reload. Hosted account sign-in and cloud persistence require separate verification.

## Render CORS configuration

`GRIDPULSE_CORS_ORIGINS` accepts a single URL, comma-separated URLs or a JSON
array. Each entry still uses an explicit HTTP(S) origin. The fix handles
outer quotes that may be pasted into Render's environment editor.

Ruff lint and formatting checks passed, along with all 94 backend tests.
Regression coverage checks environment parsing and browser preflight behavior.

## Consumer product and marketing

The public site renders without waiting for a forecast. It includes an
interactive backup example, a household walkthrough and FAQs. A separate
account layout covers sign-in, registration, verification and recovery.
Household lookup after sign-in sends new users to setup and returning users
to Home while the existing ownership policies govern access.

The app uses a separate shell with Home, Backup, My Plan and My Home.
Quick setup collects equipment, appliances and expected outages. Home leads
with actionable windows and backup outlook. Backup responds immediately to
charge and appliance changes and offers optional weather-aware analysis.
Scenarios, risk, history and account settings are available under More.

Local Chrome checks verified guest planning from an actual weather forecast,
weather-aware backup, a same-day replan and a 10 to 15 kWh battery comparison.
The landing page rendered with the API blocked. The production build, ESLint,
TypeScript, 12 frontend tests and 85 backend tests passed. Auth screens and
callback routing were exercised locally. Account emails and the hosted
sign-in journey were outside this verification.

## Brevo email notifications

GridPulse generates HTML and plain-text daily plan emails from computed analyses.
Guests can preview them. Signed-in users can opt in with their verified email,
select a household and delivery time, queue a test and unsubscribe.

The existing PostgreSQL worker and GitHub scheduler now deliver through Brevo.
Migration `20261212000100_gridpulse_brevo_email.sql` was applied to the hosted
project after its dry run listed that migration alone. It preserves Telegram
history, revokes the old bot RPC privileges and keeps existing users opted out
of email until they choose to subscribe.

- Read-only catalog checks confirmed RLS on both new tables and the new RPC
  grants. A rolled-back hosted test verified recipient ownership, the test
  cooldown, daily deduplication, provider ID persistence, quota and unsubscribe.
  A follow-up query found zero verification accounts.
- Ruff lint and formatting, 85 backend tests, TypeScript, ESLint, nine frontend
  tests and the Next.js production build passed. Mobile Chrome generated a
  guest plan and rendered both email formats. The legacy webhook returned 404.
- Brevo credentials and sender verification are pending. Delivery remains
  disabled locally. No real email was sent. Brevo API acceptance is recorded
  separately from inbox delivery. Auth SMTP remains a separate setup step in
  the [launch runbook](LAUNCH_RUNBOOK.md).

## Live Supabase integration

The local frontend and API use the hosted Supabase project. The frontend
receives the project URL and publishable key. The API reads the private key
from its ignored environment file. The local Auth origin is
`http://127.0.0.1:3000` with exact verification and recovery callback URLs.
Email confirmation stays enabled.

- Supabase CLI v3 previewed and applied the accounts, public reference and
  automation migrations in order. Read-only catalog checks confirmed 12 RLS
  tables, the six public or owner policies, and the composite ownership
  foreign keys. Anonymous writes to these tables are denied.
- Production build, 82 backend tests and nine frontend tests passed. The
  local login, registration and recovery pages render with Auth enabled.
  Anonymous cloud requests and invalid access tokens return HTTP 401.
  The guest reference page renders, and the API published a reference analysis
  to the hosted database.
- Signed-in persistence, session refresh and cross-account behavior still
  need the browser check with verified accounts. The database catalog check
  verified policy definitions and privileges.
- Notification delivery was disabled during initial Supabase setup.
  Hosted Auth email delivery remains unverified.

## Decision-first product redesign

Today presents modeled appliance and outage actions, energy flows by half-hour,
and the underlying forecast and simulated risk on demand. Energy Plan adds an
inspectable timeline. Outage Planner combines an immediate constant-load
estimate with a separate weather-aware dispatch. What-If Lab runs paired
reference and changed scenarios. Quick setup, the public reference home and
the calculators work in guest mode.

`POST /api/v1/replan` starts the shared MILP at the next Karachi half-hour.
The user reports charge for that boundary and can update availability, demand,
remaining appliance time and activities they have completed. Guests keep the
latest revision on the device for the current day and configuration. Account
revisions stay on the current page. Revisions use deterministic dispatch, with
Monte Carlo results available for the original full-day analysis.

No hosted authentication, Telegram or scheduler configuration was required.
See the [product brief](../PRODUCT.md) and [design system](../DESIGN.md).

- Ruff lint and formatting passed with 82 backend tests. TypeScript, ESLint,
  nine frontend tests and the production Next.js build passed.
- Chrome verified guest setup, live weather analysis, interval inspection,
  revisions across Today and Energy Plan, device-local history, the public
  reference home, calculator input, weather-aware outage planning, paired
  What-If runs and synthetic fallback after a simulated network failure.
  Mobile navigation was checked at 390 px and 320 px.
- The local reference analysis for 2026-12-12 used weather-based solar, estimated
  24.75 kWh of generation and evaluated 500 outage scenarios. Simulated
  essential-load coverage was 97.8% optimized and 97.0% for the baseline
  under the illustrative outage assumptions.
- An Impeccable live scan found nested flow nodes and small labels in the
  initial render. The diagram was flattened, labels enlarged, and the landing
  page rescanned. The mobile review also caught duplicate links and a clipped
  navigation label, which were fixed and verified in Chrome.

## Session 05 · Energy Copilot and launch preparation

`/copilot` generates today's and tomorrow's plans and previews the same deterministic
message format used for Telegram. Today's message shows upcoming actions and labels
full-day totals and the midnight battery assumption. Accounts can link a private chat,
opt in, set the local delivery time and household, queue a test, disconnect or delete
their cloud account. The job runner and webhook require dedicated credentials.

Migration `20261211000300_gridpulse_automation.sql` adds job leasing, update deduplication,
account linking and durable notification state. Scheduled Twin publication retains the
latest completed snapshot on failures. GitHub Actions activation, Docker and Render
settings are documented in the [launch runbook](LAUNCH_RUNBOOK.md).

- Ruff lint/format and **80 backend tests** passed. TypeScript, ESLint, **9 frontend
  tests** and the production Next.js build passed.
- The production browser at 390 px completed no-credential guest onboarding, generated
  a 500-scenario plan and previewed its message. The Twin rendered and the guest
  settings page indicated that Telegram delivery requires an account.
- Embedded PostgreSQL applied all three migrations. A controlled run checked link
  confirmation, duplicate updates, account separation, timezone-based scheduling,
  idempotent enqueue, rate-limit retry, abandoned send recovery and account deletion.
  Hosted Supabase and Telegram delivery still require cloud configuration.
- Docker rebuilt successfully after a local disk-space issue. The non-root container
  passed its health check, generated a 500-scenario analysis over 48 slots, and previewed
  the message with a 512 MiB cap and one CPU. A post-run memory sample was **239 MiB**,
  which does not measure peak memory or establish hosting capacity.

## Session 04 · Guest workspace and Supabase integration

The local product includes household onboarding, an energy dashboard, schedule, What-If
simulator, outage risk, history, configuration, settings and public calculators. Guests
can save one household, preferences and up to eight analyses in the browser. The public
Karachi Digital Twin uses a separate curated input and caches computed results. The
original scientific workbench is available at `/reference`.

Supabase SSR auth and owner-scoped persistence are implemented. The two PostgreSQL
migrations define account and public reference records, explicit grants, ownership RLS,
composite foreign keys and atomic account preference writes. A cloud project, redirect
and email configuration, and two test accounts are required to verify cloud behavior.
[Setup procedure](DEPLOYMENT.md#optional-supabase-setup).

Local Windows verification completed with zero Supabase credentials. Chrome completed
guest setup at 390 px, changed solar and battery specifications, ran 500 scenarios,
opened all 48 schedule rows, compared a What-If run, reopened and deleted saved history,
and persisted preferences through reload. The calculator handled zero load, and the
protected account page showed the unavailable notice. The public Twin generated a real
weather-based analysis using Open-Meteo and the existing solver. Direct anonymous
installation, analysis and preference requests returned HTTP 401.

Locked uv sync, Ruff lint and format, 74 backend tests, TypeScript, ESLint, 9 frontend tests
and the Next.js production build passed. Both migrations parsed with PostgreSQL grammar.
They have yet to be applied to a database. Notification preferences are saved for a
future delivery integration.

## Session 03 · Weather-aware planning and outage risk

The dashboard uses Open-Meteo hourly weather, pvlib PVWatts, configurable estimated loads,
the existing MILP and paired NumPy scenario replay. It also supports synthetic and
user-adjusted inputs. A rule-based baseline and a bounded search over reserve preferences
share the same physical model and random conditions. The original reference endpoints
and interactive deterministic planner are available.

**Observed live run.** On December 11, 2026 at 18:47 PKT the application retrieved
Karachi weather for December 12. The 48 half-hour estimates produced 23.9644 kWh AC,
peaking at 3.7243 kW in the interval starting at noon. Estimated ambient temperature
ranged from 19.625 to 27.475 °C with mean cloud cover of 6.19%. The deterministic
plan imported 7.3068 kWh, ended at 6 kWh and cost PKR 308.32 at the illustrative tariff.
The deterministic baseline cost PKR 406.61.

| Observed outcome over 500 scenarios, seed 42 | Baseline | Selected optimized plan |
| --- | ---: | ---: |
| All essential demand served | 97.0% | 97.8% |
| Expected variable cost (PKR) | 382.70 | 343.23 |
| Expected essential energy unserved (kWh) | 0.00771 | 0.00365 |
| Expected total energy unserved (kWh) | 0.05571 | 0.02121 |
| Preferred 40% reserve breached | 17.4% | 100% |
| Expected peak-period import (kWh) | 4.54 | 3.03 |
| Expected terminal energy (kWh) | 5.60 | 5.74 |

The optimized reliability estimate had a Wilson 95% sampling interval of 96.10–98.77%.
The stochastic cost difference includes different service and ending energy. The tested
reserve settings fell short of the 98% sample target. The selected alternative was 20%
with the same 97.8% sampled reliability and PKR 336.62 expected cost. The paired simulation
took 50.7 ms and all dispatch, replay and candidate comparisons took 435.5 ms in this run,
excluding provider access, profile construction and HTTP serialization.

**Verification.** Locked uv sync, Ruff lint and format, 72 backend tests, strict TypeScript,
ESLint, 9 frontend tests and the Next.js production build passed. A production Chrome smoke
check exercised a real weather-based solve, the uncertainty chart, a mobile viewport,
adjusted synthetic solar and the explicit fallback after a simulated provider failure.
Tests cover hourly alignment, conserved irradiance, cache coalescing and stale expiry,
zero-error schedule replay, seeded outages, battery constraints and interrupted appliances.

The prototype uses typical PV and demand parameters and illustrative outage distributions.
There are no measured household production labels or feeder-specific calibration in this
repository. Provider access and cache contents are per process. See [data sources](DATA_SOURCES.md)
and [model conventions](ENERGY_MODEL.md) for interpretation.

## Session 02 · Interactive day-ahead dispatch

The reference dashboard solves a synthetic day through `POST /api/v1/demo/optimize`. Its policy controls set the grid connection limit, export and grid-charging permissions, illustrative export price, preferred reserve and minimum terminal charge. The independent Python engine uses SciPy 1.18.1 and HiGHS. It returns 48 balanced half-hour dispatches, 49 battery boundaries, continuous appliance runs, unmet energy and net grid cost.

On Windows, the locked uv environment synchronized successfully. Ruff lint and format checks passed, along with 67 pytest cases. TypeScript, ESLint, 9 frontend tests and the production Next.js build passed. Chrome exercised the actual API through the production dashboard, displayed 48 dispatch rows at 375 px width, and recalculated the plan after policy changes. The default scenario imported 4.4195 kWh, finished with 6 kWh stored and incurred an illustrative net grid cost of PKR 198.7975.

The model assumes advance knowledge of solar, demand and grid availability for the entire reference day. Baseline comparisons, weather integration and stochastic risk remain future work. See [model assumptions](ENERGY_MODEL.md).

## Milestone 0 · Foundation

GridPulse AI has an independent FastAPI service and Next.js web application, with service-local lockfiles, explicit environment defaults and GitHub Actions validation. The public dashboard reads the real local API and displays capacities, initial battery SoC, synthetic AC solar power and household fixed demand. The versioned API returns the validated Karachi reference day and publishes OpenAPI. The scenario is fully generated from deterministic code.

### Milestone 0 verification

Verification used Windows PowerShell, Python 3.12.16, uv 0.13.13, Node.js 26.14.0 and npm 11.21.3.

| Check | Result |
| --- | --- |
| `uv sync --locked` | Passed |
| `uv run --locked ruff check .` | Passed |
| `uv run --locked ruff format --check .` | Passed |
| `uv run --locked pytest` | 61 passed |
| `npm.cmd install` and `npm.cmd ci` | Passed |
| `npm.cmd run typecheck` | Passed |
| `npm.cmd run lint` | Passed with zero ESLint warnings |
| `npm.cmd test` | 7 passed |
| `npm.cmd run build` | Passed |
| Local Uvicorn startup and HTTP smoke | Health and reference requests returned 200. The response had 48 intervals from 00:00 to 23:30 at UTC+05:00. |
| Browser smoke against Next.js development and production servers with local FastAPI | Verified the local JSON request, both rendered charts, accessible data rows and 375 px layout. Simulated HTTP 503 and 204 responses verified the error, retry and empty states. |
| GitHub Actions | Workflow added. Hosted jobs have yet to run. |

ESLint 9.39.5 generates an npm deprecation notice. The bundled Next.js lint plugins still declare peer support through ESLint 9. Next.js and web dependency versions are recorded in `apps/web/package-lock.json`, and Python versions in `services/api/uv.lock`.

The Next.js configuration disables automatic agent-file generation. The repository uses the root `AGENTS.md` as its project guide.

The foundation uses synthetic day curves, a scripted grid schedule and an illustrative unverified tariff. Session 02 adds the first optimization results on that fixture. Future comparisons use the [evaluation methodology](BENCHMARKS.md).
