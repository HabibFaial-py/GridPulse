# Architecture

V2.3 adds [SmartScan](SMARTSCAN.md). PDF.js and Tesseract.js run in the
browser and read same-origin assets. The FastAPI bill API stores typed,
confirmed records using the authenticated user's Supabase token. Existing
planning inputs receive only compatible values through the household form.

The API is a modular monolith in `services/api`. The Next.js App Router project in `apps/web` is independently deployable. The public React dashboard makes a browser GET request to FastAPI, validates the wire response with Zod, projects the intervals into chart series and renders them with Recharts. FastAPI allows the configured web origins through CORS.

| Module | Responsibility | Milestone |
| --- | --- | --- |
| `api` | Versioned routes and structured HTTP errors | Implemented |
| `core` | Environment configuration | Implemented |
| `domain` | Energy units, system configs, tariff and temporal invariants | Implemented |
| `simulation` | Reference fixture, paired NumPy outage replay, self-consumption baseline and reserve evaluation | Implemented |
| `forecasting` | Standard hourly weather, pvlib solar, household presets and validated planning day | Implemented |
| `optimization` | Sparse day-ahead MILP, policy, dispatch results and continuous appliance runs | Implemented |
| Baseline policy | Rule-based control in the shared simulation kernel | Implemented |
| `evaluation` | Feasibility audit and reproducible comparison of scenarios | Planned |
| `repositories` | Supabase Auth validation, user-scoped PostgREST storage and public Digital Twin publication | Implemented, pending cloud verification |
| `integrations` | Async Open-Meteo provider and bounded cache | Weather implemented |
| `jobs` | Deterministic Copilot summaries and PostgreSQL-leased scheduling | Implemented |

Keeping future modules documented avoids stub packages. The application factory registers configuration, routing, OpenAPI, request logging and global CORS. Energy models have no dependency on FastAPI, Next.js or external services. Later algorithms can consume the validated interval and system models directly. Keep modeling results versioned separately from inputs.

The dashboard posts a validated policy to `/api/v1/demo/optimize`. The route supplies the canonical reference household to `optimize_dispatch`. Python callers can supply their own validated reference household directly. Each request builds its own sparse model. The browser validates the result, displays all 49 stored-energy boundaries and clears the previous result when the user changes the inputs. Infeasible policies return HTTP 422. Solver limits or numerical failures return HTTP 503.

Guest configuration and compact history live in browser storage. Account pages use
Supabase SSR cookies and route cloud requests through Next.js. FastAPI independently
validates the bearer token against the project's Auth API before forwarding the same
token to PostgREST. PostgreSQL enforces RLS and owner-consistent installation relationships.
The Digital Twin uses its own curated input and public tables. The worker's server-only
credential is used for job operations, publication, account deletion and two
restricted [Energy Copilot](COPILOT.md) functions. They reserve provider usage
and atomically confirm owner-checked proposals. Standard account reads and
writes remain caller-scoped. Brevo credentials stay inside the backend
notification transport.

GitHub Actions calls the scheduler endpoint. PostgreSQL claims jobs atomically and
tracks delivery status through lease expiry, retry and completion. An uncertain send
closes without automatic retry. The worker resolves each verified Supabase
email and reserves quota immediately before sending. Preferences and recipient
validation enforce explicit daily opt-in.
